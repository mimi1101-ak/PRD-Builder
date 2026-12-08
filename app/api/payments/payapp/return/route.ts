import { safeNextPath } from "@/lib/access";

// 페이앱 결제를 마치고 돌아오는 주소(returnurl). 페이앱이 GET 이나 POST 로 보낼 수 있어 둘 다 받아,
// 결제 결과 화면(/credits/complete)으로 넘긴다. 여기서는 아무것도 처리하지 않는다 — 크레딧 지급은 결제통보(feedback)에서만.
const ORDER_RE = /^ord-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function toResultPage(request: Request) {
  const url = new URL(request.url);
  const order = url.searchParams.get("order") ?? "";
  const next = safeNextPath(url.searchParams.get("next"), "/credits");
  const target = new URL("/credits/complete", url.origin);
  if (ORDER_RE.test(order)) target.searchParams.set("order", order);
  target.searchParams.set("next", next);
  // 303: POST 로 왔어도 결과 화면은 GET 으로 연다
  return Response.redirect(target, 303);
}

export async function GET(request: Request) {
  return toResultPage(request);
}

export async function POST(request: Request) {
  return toResultPage(request);
}
