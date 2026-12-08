// 사업자 정보. 사업자등록증과 글자 하나까지 같아야 한다 (결제 심사). 푸터·이용약관·개인정보처리방침에서 쓴다.
// 빈 값은 화면에 나오지 않는다.
export const BUSINESS = {
  name: "미야 스튜디오 (MIYA STUDIO)",
  owner: "양준영",
  registrationNo: "308-10-69260",
  mailOrderNo: "제2026-충북청주-2913호", // 통신판매업 신고번호
  // 공정거래위원회 사업자정보 공개 페이지 (wrkr_no = 사업자등록번호 숫자만)
  verifyUrl: "https://www.ftc.go.kr/bizCommPop.do?wrkr_no=3081069260",
  address: "충청북도 청주시 청원구 수암로88번길 13, 201호(우암동)",
  phone: "010-3743-8751",
  email: "heeyoung1101yang@naver.com",
  hosting: "Vercel Inc.", // 호스팅 제공자 (전자상거래법 시행령 표시 항목)
} as const;

// verifyUrl 이 있으면 푸터에서 값 옆에 "사업자정보확인" 링크를 붙인다.
export const BUSINESS_FIELDS: { label: string; value: string; verifyUrl?: string }[] = [
  { label: "상호", value: BUSINESS.name },
  { label: "대표자", value: BUSINESS.owner },
  { label: "사업자등록번호", value: BUSINESS.registrationNo },
  { label: "통신판매업신고", value: BUSINESS.mailOrderNo, verifyUrl: BUSINESS.verifyUrl },
  { label: "주소", value: BUSINESS.address },
  { label: "전화", value: BUSINESS.phone },
  { label: "이메일", value: BUSINESS.email },
  { label: "호스팅 제공자", value: BUSINESS.hosting },
].filter((f) => f.value);
