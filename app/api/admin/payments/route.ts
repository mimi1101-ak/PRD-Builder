import { withErrors } from "@/lib/route";
import { getViewer } from "@/lib/access";
import { isAdmin } from "@/lib/admin";
import { findPayments } from "@/lib/admin-payments";
import { jsonError } from "@/lib/ndjson";

// 개발자 도구: 이메일 또는 주문번호로 결제 찾기 (환불할 결제 고르기)
async function handleGET(request: Request) {
  const viewer = await getViewer();
  if (!viewer.userId || !(await isAdmin(viewer.userId))) return jsonError(404, "찾을 수 없어요.");

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 3 || q.length > 200) return jsonError(400, "이메일이나 주문번호를 입력해 주세요.");

  return Response.json({ payments: await findPayments(q) });
}

export const GET = withErrors(handleGET);
