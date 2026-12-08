// 환경변수 읽기. 키는 서버 환경변수에만 둔다 (PRD 9장 보안).
// NEXT_PUBLIC_ 으로 시작하는 값만 브라우저에 노출된다.

export class ConfigError extends Error {}

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new ConfigError(`환경변수 ${name} 가 설정되지 않았습니다. .env.local 을 확인하세요 (.env.example 참고).`);
  }
  return value;
}

export function supabaseUrl() {
  return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabasePublishableKey() {
  return required(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

// 서버 전용
export function supabaseSecretKey() {
  return required("SUPABASE_SECRET_KEY", process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY);
}

// 페이앱(PayApp) 판매자 연동 정보 — 판매자 관리 사이트 "설정" > "연동 정보". 모두 서버 전용 (NEXT_PUBLIC_ 금지)
export function payappUserId() {
  return required("PAYAPP_USERID", process.env.PAYAPP_USERID);
}

export function payappLinkKey() {
  return required("PAYAPP_LINKKEY", process.env.PAYAPP_LINKKEY);
}

export function payappLinkVal() {
  return required("PAYAPP_LINKVAL", process.env.PAYAPP_LINKVAL);
}

// "결제 KEY"(requestkey): 결제통보 hash 검증과 결제 취소 요청 서명에 쓴다
export function payappRequestKey() {
  return required("PAYAPP_REQUESTKEY", process.env.PAYAPP_REQUESTKEY);
}

// 결제에 필요한 값이 모두 있는지 (없으면 크레딧 화면이 "결제 준비 중"으로 보인다)
export function payappConfigured() {
  return Boolean(
    process.env.PAYAPP_USERID &&
      process.env.PAYAPP_LINKKEY &&
      process.env.PAYAPP_LINKVAL &&
      process.env.PAYAPP_REQUESTKEY,
  );
}

export const CHAT_MODEL = process.env.ANTHROPIC_CHAT_MODEL || "claude-haiku-4-5";
export const DOC_MODEL = process.env.ANTHROPIC_DOC_MODEL || "claude-opus-5-5";
export const DOC_EFFORT = (process.env.ANTHROPIC_DOC_EFFORT || "low") as "low" | "medium" | "high" | "xhigh" | "max";
