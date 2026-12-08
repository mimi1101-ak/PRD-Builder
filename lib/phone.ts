// 휴대폰 번호 정리·검사 (결제 화면과 서버가 같이 쓴다)
// 하이픈·공백·괄호를 빼고 숫자만 남긴 뒤, 국내 휴대폰 번호 형식인지 본다.
//   010 + 8자리, 011·016·017·018·019 + 7~8자리
const MOBILE_RE = /^01(?:0\d{8}|[16789]\d{7,8})$/;

export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-().]/g, "");
  return MOBILE_RE.test(digits) ? digits : null;
}

// 입력 중 보기 좋게: 01012345678 → 010-1234-5678
export function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`;
  const mid = d.length === 11 ? 4 : 3;
  return `${d.slice(0, 3)}-${d.slice(3, 3 + mid)}-${d.slice(3 + mid)}`;
}
