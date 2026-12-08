import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // 정적 파일·이미지·페이앱 결제통보는 제외 (결제통보는 리다이렉트·쿠키 처리 없이 바로 응답해야 한다)
    "/((?!_next/static|_next/image|favicon.ico|api/payments/payapp/feedback|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
