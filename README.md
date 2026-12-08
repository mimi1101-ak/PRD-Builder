# dot.PRD — 질문형 PRD 생성기

아이디어 한 줄 → AI 기획자의 질문 5~10개 → 최종 확인 → **PRD · 작업 단계 · CLAUDE.md**.
요구사항 원문은 [`docs/PRD.md`](docs/PRD.md).

## 1. 지금 상태

| 항목 | 상태 |
| --- | --- |
| Supabase 프로젝트 `prd-builder` (서울) | 생성 완료, 테이블 5개 + RLS + SQL 함수 적용 |
| `.env.local` | Supabase 주소·공개 키 입력됨. **비밀 키 3종은 직접 입력 필요** |
| 구글·카카오 로그인 | Supabase 대시보드에서 직접 켜야 함 (아래 3번) |

## 2. 실행

```bash
npm install
npm run dev
```

`.env.local`에 아래 값을 채운 뒤 http://localhost:3000 을 엽니다.

> `npm run dev` 는 Windows 인증서 저장소를 쓰도록(`--use-system-ca`) 설정돼 있습니다. Avast 같은 백신이 HTTPS 를 검사하면
> Supabase 연결이 `unable to verify the first certificate` 로 실패하는데, 이 설정이 그 문제를 막아 줍니다.
> 페이앱 값(PAYAPP_*)이 하나라도 비어 있으면 크레딧 화면이 "결제 준비 중"으로 보이고, 나머지 기능은 그대로 동작합니다.

| 변수 | 어디서 | 비고 |
| --- | --- | --- |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret keys | 서버 전용 |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys | 월 사용 한도·알림도 여기서 설정 (PRD 9장) |
| `PAYAPP_USERID`, `PAYAPP_LINKKEY`, `PAYAPP_LINKVAL`, `PAYAPP_REQUESTKEY` | 페이앱 판매자 관리 사이트 → 설정 → 연동 정보 (아이디, 연동 KEY, 연동 VALUE, 결제 KEY) | 모두 서버 전용 |

## 3. 로그인 설정 (Supabase 대시보드)

1. **Authentication → URL Configuration**
   - Site URL: `http://localhost:3000` (배포 후에는 실제 주소)
   - Redirect URLs: `http://localhost:3000/**` (배포 후 `https://내도메인/**` 추가)
2. **Authentication → Sign In / Providers → Google**: Google Cloud 콘솔에서 OAuth 클라이언트를 만들고 Client ID·Secret 입력.
   승인된 리디렉션 URI: `https://nxejnobwhfhvkdytjxcm.supabase.co/auth/v1/callback`
3. **Authentication → Sign In / Providers → Kakao**: Kakao Developers 앱의 REST API 키(Client ID)와 Client Secret 입력.
   - 카카오 로그인 Redirect URI: `https://nxejnobwhfhvkdytjxcm.supabase.co/auth/v1/callback`
   - 이메일 동의항목은 비즈 앱 심사가 필요하므로, 심사 전이면 Supabase Kakao 설정에서 **Allow users without an email**을 켭니다.

## 4. 결제 (페이앱 REST API)

- 구매 화면에서 휴대폰 번호 입력 → `/api/payments/prepare` 가 주문을 기록하고 페이앱에 `cmd=payrequest` 요청 (주문번호는 `var1`)
  → 응답의 결제창 주소(`payurl`)로 이동. 휴대폰 번호는 페이앱에 전달만 하고 DB 에 저장하지 않습니다.
- **크레딧 지급은 결제통보(`/api/payments/payapp/feedback`)에서만**: userid·연동 KEY·연동 VALUE·hash 확인 → 금액을 서버 주문과 대조
  → `complete_payapp_payment` SQL 함수가 주문번호·결제요청번호(mul_no) 기준으로 한 번만 지급 (사용 기한 = 결제일 + 12개월).
  응답은 HTTP 200 + `SUCCESS`, 리다이렉트 없음.
- 결제 후 돌아오는 주소(`/api/payments/payapp/return` → `/credits/complete`)는 주문 상태(완료/대기)만 보여 줍니다.
- 환불: 개발자 도구(`/admin`) → 결제 취소. 페이앱 `paycancel`(정산 전) / `paycancelreq`(정산 후)를 부르고 크레딧을 함께 회수합니다.
- DB: `supabase/migrations/20261209000000_payapp.sql` 을 SQL Editor 에서 실행해야 합니다.
- 로컬(localhost)에서는 페이앱이 결제통보를 보낼 수 없어 크레딧이 지급되지 않습니다. 결제 테스트는 배포 주소에서 합니다.

## 5. 배포 (Vercel)

환경변수(Supabase 3개, Anthropic 1개, 페이앱 4개)를 Vercel → Settings → Environment Variables 에 그대로 넣고, Supabase Redirect URLs 에 배포 주소를 추가합니다.

## 6. 구조

- `app/` 화면·API (`/api/chat` 인터뷰, `/api/documents/*` 문서, `/api/payments/*` 결제)
- `lib/prompts/interview.md`, `lib/prompts/documents.md` — 프롬프트 원문. **질문·문서 품질은 이 파일만 고치면 됩니다.**
- `supabase/migrations/` — DB 스키마·RLS·크레딧 함수
- 모델: 질문 `claude-haiku-4-5`, 문서 `claude-opus-5-5` (`.env.local`에서 바꿀 수 있음)
