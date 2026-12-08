import { z } from "zod";
import { withErrors } from "@/lib/route";
import { getViewer } from "@/lib/access";
import { isAdmin } from "@/lib/admin";
import { findPayments, ORDER_ID_RE } from "@/lib/admin-payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonError } from "@/lib/ndjson";
import { cancelPayapp } from "@/lib/payapp";

const CancelSchema = z.object({
  orderId: z.string().regex(ORDER_ID_RE),
  // cancel: 결제 취소(정산 전, 바로 취소) / request: 결제 취소 요청(판매자 정산이 끝난 뒤)
  mode: z.enum(["cancel", "request"]),
  cancelPrice: z.number().int().min(1).max(10_000_000),
  credits: z.number().int().min(0).max(100),
  memo: z.string().trim().min(1).max(100),
});

const REASONS: Record<string, string> = {
  bad_mode: "취소 방식을 골라 주세요.",
  memo_required: "취소 사유(메모)를 적어 주세요.",
  not_found: "주문을 찾을 수 없어요.",
  not_payapp: "페이앱 결제가 아니라서 여기서 취소할 수 없어요 (예전 토스 테스트 결제 등).",
  not_paid: "결제 완료 상태인 주문만 취소할 수 있어요.",
  in_progress: "이 주문의 취소가 이미 진행 중이에요. 잠시 뒤 다시 확인해 주세요.",
  bad_credits: "회수할 크레딧 수를 확인해 주세요.",
};

// 개발자 도구: 페이앱 결제 취소(환불).
// 1) payapp_cancel_begin: 크레딧 회수 + 취소 기록(진행 중)을 한 번에 → 2) 페이앱 취소 API → 3) payapp_cancel_finish: 결과 기록
//    (페이앱이 거절하면 회수한 크레딧을 되돌린다)
async function handlePOST(request: Request) {
  const viewer = await getViewer();
  if (!viewer.userId || !(await isAdmin(viewer.userId))) return jsonError(404, "찾을 수 없어요.");

  const parsed = CancelSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "주문번호·취소 금액·회수 크레딧·사유를 확인해 주세요.");
  const { orderId, mode, cancelPrice, credits, memo } = parsed.data;

  const admin = createAdminClient();
  const { data: begun, error } = await admin.rpc("payapp_cancel_begin", {
    p_admin_id: viewer.userId,
    p_order_id: orderId,
    p_mode: mode,
    p_cancel_price: cancelPrice,
    p_credits: credits,
    p_memo: memo,
  });
  if (error) throw error;
  const start = begun as {
    ok: boolean;
    reason?: string;
    cancelable?: number;
    remaining?: number;
    cancel_id?: string;
    mul_no?: number;
    partial?: boolean;
  };
  if (!start.ok) {
    if (start.reason === "not_admin") return jsonError(404, "찾을 수 없어요.");
    if (start.reason === "bad_price") {
      return jsonError(400, `취소 금액은 1원부터 ${(start.cancelable ?? 0).toLocaleString()}원까지 입력할 수 있어요.`);
    }
    if (start.reason === "not_enough_credits") {
      return jsonError(400, `회수할 크레딧이 이 결제로 받은 크레딧 중 남은 수(${start.remaining ?? 0}건)보다 많아요.`);
    }
    return jsonError(400, REASONS[start.reason ?? ""] ?? "취소를 시작하지 못했어요.");
  }

  let result: Awaited<ReturnType<typeof cancelPayapp>>;
  try {
    result = await cancelPayapp({
      mode,
      mulNo: Number(start.mul_no),
      memo,
      partial: !!start.partial,
      price: cancelPrice,
    });
  } catch (err) {
    // 응답을 못 받았다: 실제로 취소됐을 수도 있다. 크레딧은 되돌리고, 취소됐다면 결제통보(승인취소)가 와서 다시 회수된다.
    console.error("[admin cancel] payapp no response", { orderId, err });
    result = { ok: false, message: `페이앱 응답을 받지 못했어요 (${String(err)})`, errno: "NETWORK" };
  }

  const { error: finishError } = await admin.rpc("payapp_cancel_finish", {
    p_cancel_id: start.cancel_id,
    p_ok: result.ok,
    p_error: result.ok ? null : `${result.errno ? `[${result.errno}] ` : ""}${result.message}`,
  });
  if (finishError) {
    console.error("[admin cancel] finish failed", { orderId, cancelId: start.cancel_id, finishError });
    return jsonError(500, "페이앱 처리 결과를 저장하지 못했어요. 페이앱 판매자 사이트에서 취소 여부를 꼭 확인해 주세요.");
  }

  const payments = await findPayments(orderId);
  if (!result.ok) {
    const hint =
      result.errno === "NETWORK"
        ? " 페이앱 판매자 사이트에서 취소됐는지 확인해 주세요."
        : mode === "cancel"
          ? " 판매자 정산이 이미 끝난 결제라면 '취소 요청(정산 후)'으로 다시 시도해 주세요."
          : "";
    return Response.json(
      { error: `페이앱이 취소를 거절했어요: ${result.message}.${hint} 회수했던 크레딧은 되돌렸어요.`, code: "payapp", payments },
      { status: 502 },
    );
  }
  return Response.json({ ok: true, payments });
}

export const POST = withErrors(handlePOST);
