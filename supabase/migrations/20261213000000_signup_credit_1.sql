-- 가입 크레딧 1건 (2026-12-13)
-- 처음 가입(첫 로그인)하면 크레딧 1건으로 시작한다. 이미 가입한 계정의 잔액은 바뀌지 않는다.
--
-- 어떻게: 프로필은 가입 트리거(handle_new_user)와 로그인 콜백(app/auth/callback 의 upsert)에서 credits 를 넣지 않고 만든다.
--   그래서 기본값만 바꾸면 두 곳 모두 1건으로 시작하고, profiles_signup_credit_lot 트리거(20261208000000_credit_lots.sql)가
--   같은 수만큼 "가입 선물" 묶음(source = 'signup', 사용 기한 없음)을 만든다. 무료로 받은 크레딧이라 환불 대상이 아니다(/refund).
-- 화면 안내 문구는 lib/domain.ts 의 SIGNUP_CREDITS 를 읽는다. 수를 바꾸면 둘을 함께 바꾼다.
--
-- 배경: 20261028000000_prd_preview.sql 에서 0으로 돌렸지만 운영 DB 는 3으로 남아 있었다.
--   2026-12-13 에 확인해 0으로 고친 뒤, 같은 날 1건 지급으로 정했다.
--
-- 적용: Supabase SQL Editor(주소에 프로젝트 id nxejnobwhfhvkdytjxcm 이 든 화면)에서 실행. 여러 번 실행해도 결과가 같다.
-- 끄기: alter table public.profiles alter column credits set default 0;

alter table public.profiles alter column credits set default 1;

-- 적용 뒤 확인 (기본값 1, 트리거 1 이 나오면 정상. 트리거가 0이면 크레딧 묶음 마이그레이션부터 적용한다):
--   select
--     (select column_default from information_schema.columns
--       where table_schema = 'public' and table_name = 'profiles' and column_name = 'credits') as 기본값,
--     (select count(*) from pg_trigger where tgname = 'profiles_signup_credit_lot') as 가입선물_트리거;
