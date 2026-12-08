import { createAdminClient } from "@/lib/supabase/admin";
import { parsePayappDate, verifyPayappFeedback } from "@/lib/payapp";

// 페이앱 결제통보(feedbackurl) — 페이앱 서버가 결제 상태가 바뀔 때마다 POST 로 부른다. 사람은 이 주소를 보지 않는다.
// 크레딧은 여기서만 준다 (결제 후 돌아오는 화면에서는 절대 주지 않는다).
//
// 규칙 (https://docs.payapp.kr/dev_center01.html "결제통보")
// - 응답은 HTTP 200 + 본문 "SUCCESS". 그 밖의 응답이면 페이앱이 5분 간격으로 최대 10회 다시 보낸다.
// - 리다이렉트(302·자바스크립트 이동)를 하면 안 된다 → proxy.ts 의 세션 처리에서도 이 주소는 뺀다.
// - 같은 통보가 여러 번 올 수 있다 → 주문번호(var1)·결제요청번호(mul_no) 기준으로 한 번만 처리한다(SQL 함수가 보장).
//
// 다시 보내도 결과가 달라지지 않는 실패(위조·금액 불일치 등)도 "FAIL" 로 답한다: 페이앱 판매자 사이트에 통보 실패로 남아 확인할 수 있다.

const ORDER_RE = /^ord-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// pay_state 값
const PAID = "4"; // 결제완료
const REQUEST_CANCELED = ["8", "16", "31", "32"]; // 요청취소 (결제하지 않은 상태에서 취소)
const APPROVAL_CANCELED = ["9", "64"]; // 승인취소 (결제완료 뒤 전체 취소)
const PARTIAL_CANCELED = ["70", "71"]; // 부분취소
// 이 상태들에는 responsedate·hash 가 함께 온다 → hash 검증 필수
const SIGNED_STATES = [PAID, ...APPROVAL_CANCELED, ...PARTIAL_CANCELED];

function reply(body: "SUCCESS" | "FAIL") {
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function readForm(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const data = await request.formData();
    const form = new URLSearchParams();
    data.forEach((value, key) => {
      if (typeof value === "string") form.append(key, value);
    });
    return form;
  }
  return new URLSearchParams(await request.text());
}

async function handle(request: Request) {
  const form = await readForm(request);
  const state = form.get("pay_state") ?? "";
  const orderId = form.get("var1") ?? "";
  const mulNo = Number(form.get("mul_no"));
  const log = { state, orderId, mulNo: form.get("mul_no") };

  if (!verifyPayappFeedback(form, SIGNED_STATES.includes(state))) {
    console.warn("[payapp feedback] 검증 실패 (userid·linkkey·linkval·hash 불일치)", log);
    return reply("FAIL");
  }

  // 결제요청(1)·결제대기(10, 가상계좌) 등 처리할 것이 없는 상태
  if (![...SIGNED_STATES, ...REQUEST_CANCELED].includes(state)) return reply("SUCCESS");

  if (!ORDER_RE.test(orderId) || !Number.isSafeInteger(mulNo) || mulNo <= 0) {
    console.error("[payapp feedback] 주문번호·결제요청번호 형식 오류", log);
    return reply("FAIL");
  }

  const admin = createAdminClient();

  // ── 결제완료: 금액을 서버에 저장한 주문 금액과 대조한 뒤 크레딧 지급 ──
  if (state === PAID) {
    const { data: order, error } = await admin
      .from("payments")
      .select("amount, payapp_mul_no, created_at")
      .eq("order_id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) {
      console.error("[payapp feedback] 없는 주문", log);
      return reply("FAIL");
    }
    if (Number(order.payapp_mul_no) !== mulNo) {
      console.error("[payapp feedback] 결제요청번호 불일치", { ...log, saved: order.payapp_mul_no });
      return reply("FAIL");
    }
    const price = Number(form.get("price"));
    if (price !== order.amount) {
      console.error("[payapp feedback] 금액 불일치", { ...log, price: form.get("price"), amount: order.amount });
      return reply("FAIL");
    }

    // 사용 기한 = 결제일 + 12개월. 결제승인 일시를 쓰되, 형식을 모르거나 말이 안 되는 값이면 지금 시각(DB)을 쓴다.
    let paidAt = parsePayappDate(form.get("pay_date"));
    const created = Date.parse(order.created_at as string);
    if (paidAt && (paidAt.getTime() > Date.now() + 10 * 60_000 || paidAt.getTime() < created - 10 * 60_000)) paidAt = null;

    const { data, error: rpcError } = await admin.rpc("complete_payapp_payment", {
      p_order_id: orderId,
      p_mul_no: mulNo,
      p_amount: price,
      p_paid_at: paidAt?.toISOString() ?? null,
    });
    if (rpcError) throw rpcError; // 페이앱이 다시 보내게 FAIL
    const result = data as { granted: boolean; already?: boolean; no_user?: boolean; credits_added?: number };
    if (result.granted) {
      console.info("[payapp feedback] 크레딧 지급", { ...log, credits: result.credits_added });
    } else if (result.no_user) {
      console.warn("[payapp feedback] 탈퇴한 회원의 결제 — 크레딧을 줄 계정이 없음", log);
    } else if (!result.already) {
      console.error("[payapp feedback] 결제완료를 처리하지 못함 (주문 상태 확인 필요)", log);
      return reply("FAIL");
    }
    return reply("SUCCESS");
  }

  // ── 요청취소: 결제하지 않고 끝난 주문 정리 ──
  if (REQUEST_CANCELED.includes(state)) {
    const { error } = await admin
      .from("payments")
      .update({ status: "failed" })
      .eq("order_id", orderId)
      .eq("payapp_mul_no", mulNo)
      .eq("status", "ready");
    if (error) throw error;
    return reply("SUCCESS");
  }

  // ── 승인취소·부분취소: 결제 상태 바꾸기 (부분취소는 원거래 결제요청번호가 orig_mul_no 로 온다) ──
  const full = APPROVAL_CANCELED.includes(state);
  const originalMulNo = full ? mulNo : Number(form.get("orig_mul_no") || mulNo);
  const { data, error } = await admin.rpc("payapp_mark_canceled", {
    p_order_id: orderId,
    p_mul_no: originalMulNo,
    p_full: full,
  });
  if (error) throw error;
  const result = data as { ok: boolean; reason?: string; credits_revoked?: number; unrecorded_partial?: boolean };
  if (!result.ok) {
    console.error("[payapp feedback] 취소할 결제를 찾지 못함", { ...log, originalMulNo, reason: result.reason });
    return reply("FAIL");
  }
  if (result.credits_revoked) console.warn("[payapp feedback] 개발자 도구 밖에서 취소된 결제 — 남은 크레딧 회수", { ...log, credits: result.credits_revoked });
  if (result.unrecorded_partial) console.warn("[payapp feedback] 개발자 도구 밖에서 부분 취소됨 — 크레딧은 직접 확인 필요", log);
  return reply("SUCCESS");
}

export async function POST(request: Request) {
  try {
    return await handle(request);
  } catch (err) {
    console.error("[payapp feedback] 처리 중 오류", err);
    return reply("FAIL");
  }
}
