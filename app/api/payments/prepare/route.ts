import { z } from "zod";
import { withErrors } from "@/lib/route";
import { getViewer, safeNextPath } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonError } from "@/lib/ndjson";
import { PRODUCTS, type ProductKey } from "@/lib/domain";
import { normalizePhone } from "@/lib/phone";
import { requestPayapp } from "@/lib/payapp";

const PrepareSchema = z.object({
  product: z.enum(Object.keys(PRODUCTS) as [ProductKey, ...ProductKey[]]),
  phone: z.string().max(20),
  next: z.string().max(500).optional(),
});

// 결제 시작: 주문을 서버에 먼저 기록하고, 서버가 페이앱에 결제를 요청한다. 금액은 서버가 정한다(브라우저 값을 믿지 않음).
// 페이앱이 돌려준 결제창 주소(payurl)로 브라우저를 보낸다. 크레딧은 여기서 주지 않는다 — 결제통보(feedback)에서만 준다.
async function handlePOST(request: Request) {
  const parsed = PrepareSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "상품과 휴대폰 번호를 확인해 주세요.");

  const viewer = await getViewer();
  if (!viewer.userId) return jsonError(401, "결제하려면 로그인이 필요해요.", "login_required");

  // 휴대폰 번호는 페이앱 결제 요청에 꼭 필요한 값(recvphone). 페이앱에 전달만 하고 우리 DB 에는 저장하지 않는다.
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return jsonError(400, "휴대폰 번호를 010-1234-5678 형식으로 입력해 주세요.", "bad_phone");

  const product = PRODUCTS[parsed.data.product];
  const orderId = `ord-${crypto.randomUUID()}`;
  const next = safeNextPath(parsed.data.next, "/credits");

  const admin = createAdminClient();
  const { error } = await admin.from("payments").insert({
    user_id: viewer.userId,
    order_id: orderId,
    product: parsed.data.product,
    amount: product.amount,
    credits_added: product.credits,
    status: "ready",
  });
  if (error) {
    console.error("[payments] prepare failed", error);
    return jsonError(500, "주문을 만들지 못했어요. 다시 시도해 주세요.");
  }

  // 결제통보·결제 후 돌아올 주소는 지금 접속한 주소 기준 (로그인 쿠키가 있는 도메인으로 돌아오게)
  const origin = new URL(request.url).origin;
  const result = await requestPayapp({
    // 페이앱 규칙: 상품명에 주소(URI)를 넣을 수 없어 "dot.PRD" 없이 상품 이름만 보낸다 (상점명은 판매자 설정에 있다)
    goodname: `${product.title} · 크레딧 ${product.credits}건`,
    price: product.amount,
    recvphone: phone,
    orderId,
    feedbackUrl: `${origin}/api/payments/payapp/feedback`,
    returnUrl: `${origin}/api/payments/payapp/return?order=${encodeURIComponent(orderId)}&next=${encodeURIComponent(next)}`,
  });

  if (!result.ok) {
    console.error("[payments] payapp payrequest failed", { orderId, errno: result.errno, message: result.message });
    await admin.from("payments").update({ status: "failed" }).eq("order_id", orderId).eq("status", "ready");
    return jsonError(502, `결제를 시작하지 못했어요. ${result.message}`, result.errno ? `payapp_${result.errno}` : "payapp");
  }

  // 결제통보는 주문번호(var1)와 결제요청번호(mul_no)가 둘 다 맞아야 처리한다. 저장하지 못하면 결제창으로 보내지 않는다.
  const { error: saveError } = await admin
    .from("payments")
    .update({ payapp_mul_no: result.mulNo })
    .eq("order_id", orderId)
    .eq("status", "ready");
  if (saveError) {
    console.error("[payments] save mul_no failed", { orderId, mulNo: result.mulNo, saveError });
    return jsonError(500, "주문을 저장하지 못했어요. 다시 시도해 주세요.");
  }

  return Response.json({ payUrl: result.payUrl });
}

export const POST = withErrors(handlePOST);
