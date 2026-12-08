import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { payappLinkKey, payappLinkVal, payappRequestKey, payappUserId } from "@/lib/env";

// 페이앱(PayApp) REST API — 서버에서만 부른다 (https://docs.payapp.kr/dev_center01.html)
// 요청: FORM POST(UTF-8) / 응답: URL 인코딩된 key=value 쌍 (state=1 이면 성공)
const PAYAPP_API = "https://api.payapp.kr/oapi/v2";

type PayappResponse = Record<string, string>;

async function payappPost(params: Record<string, string>): Promise<PayappResponse> {
  const res = await fetch(PAYAPP_API, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
    body: new URLSearchParams(params).toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) return { state: "0", errorMessage: `페이앱 응답 오류 (HTTP ${res.status})`, errno: "HTTP" };
  return Object.fromEntries(new URLSearchParams(text));
}

// 한국 시간 yyyymmddhhiiss (페이앱 서버 시간 기준 ±15분 안이어야 한다)
function kstTimestamp(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}${parts.second}`;
}

// 위변조 방지 해시: sha256(userid + 일시 + 결제 KEY)
function payappHash(datetime: string) {
  return createHash("sha256").update(payappUserId() + datetime + payappRequestKey()).digest("hex");
}

// 문자열을 같은 시간이 걸리게 비교 (비밀 값을 한 글자씩 맞혀 보는 공격 막기)
function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ─────────────────────────────────────────────
// 결제 요청 (cmd=payrequest)
// ─────────────────────────────────────────────

export type PayRequestResult =
  | { ok: true; mulNo: number; payUrl: string }
  | { ok: false; message: string; errno: string };

export async function requestPayapp(input: {
  goodname: string;
  price: number;
  recvphone: string;
  orderId: string; // var1 로 보내 결제통보에서 주문을 찾는다
  feedbackUrl: string;
  returnUrl: string;
}): Promise<PayRequestResult> {
  const data = await payappPost({
    cmd: "payrequest",
    userid: payappUserId(),
    goodname: input.goodname,
    price: String(input.price),
    recvphone: input.recvphone,
    feedbackurl: input.feedbackUrl,
    returnurl: input.returnUrl,
    var1: input.orderId,
    smsuse: "n", // 결제창으로 바로 보내므로 결제요청 문자는 보내지 않는다
    // 신용·체크카드 + 간편결제(카카오페이·네이버페이·토스페이). 판매자 사이트 "결제 설정"이 우선한다.
    // 휴대전화·계좌이체·가상계좌·내통장결제는 넣지 않는다: 부분 환불이 어렵거나 환불에 계좌 정보가 필요하다.
    openpaytype: "card,kakaopay,naverpay,tosspay",
    checkretry: "y", // 결제통보 응답이 SUCCESS 가 아니면 페이앱이 다시 보낸다 (5분 간격 최대 10회)
  });

  const mulNo = Number(data.mul_no);
  const payUrl = data.payurl ?? "";
  if (data.state !== "1" || !Number.isSafeInteger(mulNo) || mulNo <= 0 || !isPayappUrl(payUrl)) {
    return { ok: false, message: data.errorMessage || "결제를 요청하지 못했어요.", errno: data.errno ?? "" };
  }
  return { ok: true, mulNo, payUrl };
}

// 구매자를 보낼 결제창 주소가 페이앱 주소인지 (다른 사이트로 보내지 않게)
function isPayappUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && /(^|\.)payapp\.kr$/.test(url.hostname);
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────
// 결제 취소 (cmd=paycancel) · 결제 취소 요청 (cmd=paycancelreq)
// paycancel: 판매자 정산 전 — 바로 취소된다.
// paycancelreq: 판매자 정산이 끝난 뒤 — 요청만 접수되고, 정산금을 돌려준 뒤 실제 취소는 결제통보(feedbackurl)로 알려 온다.
// ─────────────────────────────────────────────

export type CancelMode = "cancel" | "request";

export async function cancelPayapp(input: {
  mode: CancelMode;
  mulNo: number;
  memo: string;
  partial: boolean;
  price: number; // 부분 취소일 때 취소 금액
}): Promise<{ ok: true } | { ok: false; message: string; errno: string }> {
  const requestdate = kstTimestamp();
  const data = await payappPost({
    cmd: input.mode === "request" ? "paycancelreq" : "paycancel",
    userid: payappUserId(),
    linkkey: payappLinkKey(),
    requestdate,
    hash: payappHash(requestdate),
    mul_no: String(input.mulNo),
    cancelmemo: input.memo,
    partcancel: input.partial ? "1" : "0",
    ...(input.partial ? { cancelprice: String(input.price) } : {}),
  });
  if (data.state !== "1") {
    return { ok: false, message: data.errorMessage || "결제를 취소하지 못했어요.", errno: data.errno ?? "" };
  }
  return { ok: true };
}

// ─────────────────────────────────────────────
// 결제통보 (feedbackurl) 검증
// ─────────────────────────────────────────────

// 결제통보가 진짜 페이앱에서 온 것인지: userid·연동 KEY·연동 VALUE 가 같고, hash 가 맞아야 한다.
// hash(responsedate 포함)는 결제·취소 상태 통보에만 온다 → requireHash 로 그 상태에서는 반드시 검사한다.
export function verifyPayappFeedback(form: URLSearchParams, requireHash: boolean): boolean {
  const userid = form.get("userid") ?? "";
  const linkkey = form.get("linkkey") ?? "";
  const linkval = form.get("linkval") ?? "";
  if (!safeEqual(userid, payappUserId()) || !safeEqual(linkkey, payappLinkKey()) || !safeEqual(linkval, payappLinkVal())) {
    return false;
  }

  const responsedate = form.get("responsedate") ?? "";
  const hash = (form.get("hash") ?? "").toLowerCase();
  if (!responsedate && !hash) return !requireHash;
  if (!/^\d{14}$/.test(responsedate) || !/^[0-9a-f]{64}$/.test(hash)) return false;
  return safeEqual(hash, payappHash(responsedate));
}

// pay_date(결제승인 일시, 한국 시간 "YYYY-MM-DD HH:MM:SS" 또는 "YYYYMMDDHHMMSS") → Date. 모르는 형식이면 null (DB 가 지금 시각을 쓴다)
export function parsePayappDate(value: string | null): Date | null {
  if (!value) return null;
  const m = value.trim().match(/^(\d{4})-?(\d{2})-?(\d{2})[ T]?(\d{2}):?(\d{2}):?(\d{2})$/);
  if (!m) return null;
  const date = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+09:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}
