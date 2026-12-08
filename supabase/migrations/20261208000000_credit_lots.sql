-- 크레딧 묶음(원장) — 약관의 크레딧 사용 기한 지키기 (2026-12-08)
--
-- 왜: 이용약관 제7조 3항 — 유료 크레딧의 사용 기한은 결제일로부터 12개월이다.
--     무료로 받은 크레딧(개발자 지급·가입 선물)과 이 변경 전 잔액(legacy)은 기한을 붙이지 않는다.
--     지금까지는 profiles.credits 숫자 하나뿐이라 어떤 크레딧을 언제 결제했는지 알 수 없었다.
--
-- 어떻게:
-- - 크레딧을 받을 때마다 "묶음"(credit_lots) 한 줄을 남긴다: 결제 / 개발자 지급 / 가입 선물 / 이 변경 전 잔액.
--   amount 받은 수 · remaining 아직 남은 수 · expired 기한이 지나 사라진 수 · expires_at 이 시각부터 못 씀(null = 기한 없음)
-- - 크레딧을 쓸 때는 기한이 가까운 묶음부터 꺼낸다. 기한 없는 묶음은 맨 마지막에 쓴다.
-- - 기한이 지난 묶음은 하루 한 번 expire_credits() 가 정리한다(app/api/projects 의 하루 한 번 정리에서 부른다).
--   크레딧을 쓰려는 순간에도 그 사람의 기한 지난 묶음을 먼저 정리한다.
-- - profiles.credits 는 화면이 읽는 값이라 그대로 두고, 아래 함수들이 늘 "묶음 remaining 합계"와 같게 맞춘다.
-- - 크레딧이 바뀌는 일은 모두 이 파일의 함수 안에서 한 번에(원자적으로) 처리한다. 묶음 표는 브라우저에서 본인 것만 읽을 수 있다.
--
-- 기한 계산: 결제일(한국 날짜)부터 12개월 뒤 같은 날짜가 끝날 때까지 쓸 수 있다.
--   예) 2026-12-08 결제 → 2027-12-08 밤 12시 전까지 사용, expires_at = 2027-12-09 00:00 (한국 시간)
--
-- 적용: Supabase SQL Editor 에 이 파일 전체를 붙여 넣고 한 번 실행한다. 반드시 실결제(라이브 키) 시작 전에 적용한다
--       (적용 순간 남아 있는 잔액은 기한 없는 legacy 묶음으로 옮기기 때문. 지금까지의 결제는 모두 테스트 결제).
--       잔액과 묶음 합계가 하나라도 안 맞으면 전체가 취소된다.
-- 여러 번 실행해도 결과가 같다. 이미 적용했어도 다시 실행하면 함수와 기존 결제 묶음의 기한이 새 기준으로 맞춰진다.

begin;

-- 옮기는 동안 다른 곳에서 크레딧이 바뀌지 않게 잠근다 (이 실행이 끝나면 바로 풀린다)
lock table public.profiles in share row exclusive mode;

-- ─────────────────────────────────────────────
-- 1. 크레딧 묶음 표
-- ─────────────────────────────────────────────

create table if not exists public.credit_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- payment: 결제(source_id = payments.id) / grant: 개발자 지급(source_id = credit_grants.id)
  -- signup: 가입 선물 / legacy: 이 변경 전에 이미 있던 잔액
  source text not null check (source in ('payment', 'grant', 'signup', 'legacy')),
  source_id uuid,
  amount integer not null check (amount > 0),
  remaining integer not null check (remaining >= 0),
  expired integer not null default 0 check (expired >= 0),
  expires_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz not null default now(),
  constraint credit_lots_balance check (remaining + expired <= amount)
);

-- 같은 결제로 묶음이 두 번 생기지 않게
create unique index if not exists credit_lots_payment_uidx on public.credit_lots (source_id) where source = 'payment';
-- 쓸 때·화면에서: 한 사람의 남은 묶음
create index if not exists credit_lots_user_idx on public.credit_lots (user_id, expires_at) where remaining > 0;
-- 하루 한 번 정리: 기한 있는 남은 묶음
create index if not exists credit_lots_expiry_idx on public.credit_lots (expires_at) where remaining > 0 and expires_at is not null;

-- 로그인한 사용자는 자기 묶음만 읽기. 쓰기는 아래 함수만 — 서버 키(service_role)로도 표를 직접 고칠 수 없다.
alter table public.credit_lots enable row level security;
revoke all on public.credit_lots from anon, authenticated;
revoke insert, update, delete, truncate on public.credit_lots from service_role;
grant select on public.credit_lots to authenticated, service_role;
drop policy if exists "credit_lots_select_own" on public.credit_lots;
create policy "credit_lots_select_own" on public.credit_lots
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- ─────────────────────────────────────────────
-- 2. 안쪽에서만 쓰는 도우미 함수 (다른 함수가 부른다. 서버도 직접 부를 수 없다)
-- ─────────────────────────────────────────────

-- 결제 시각 → 사용 기한(결제일 + 12개월 되는 날의 다음 날 0시, 한국 시간). 결제 시각이 없으면 지금을 결제 시각으로 본다.
create or replace function public.credit_payment_expiry(p_paid_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select ((((coalesce(p_paid_at, now()) at time zone 'Asia/Seoul')::date + interval '12 months')::date + 1)::timestamp)
           at time zone 'Asia/Seoul';
$$;

-- profiles.credits 를 묶음 remaining 합계로 맞춘다. 반환: 새 잔액
create or replace function public.credit_sync(p_user_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  update public.profiles p
     set credits = coalesce((select sum(l.remaining) from public.credit_lots l where l.user_id = p.id), 0)
   where p.id = p_user_id
  returning p.credits;
$$;

-- 묶음 하나 넣기. 반환: 새 잔액 (사용자가 없으면 아무것도 바꾸지 않고 null)
create or replace function public.credit_add(
  p_user_id uuid,
  p_amount integer,
  p_source text,
  p_source_id uuid,
  p_expires_at timestamptz
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 한 사람의 크레딧은 한 번에 한 작업만 바꾼다 (프로필 행 잠금)
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    return null;
  end if;

  insert into public.credit_lots (user_id, source, source_id, amount, remaining, expires_at)
  values (p_user_id, p_source, p_source_id, p_amount, p_amount, p_expires_at);
  return public.credit_sync(p_user_id);
end;
$$;

-- 이 사람의 기한 지난 묶음 정리. 반환: 사라진 크레딧 수
create or replace function public.credit_expire_user(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired integer;
begin
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    return 0;
  end if;

  select coalesce(sum(remaining), 0) into v_expired
    from public.credit_lots
   where user_id = p_user_id and remaining > 0 and expires_at <= now();
  if v_expired = 0 then
    return 0;
  end if;

  update public.credit_lots
     set expired = expired + remaining, remaining = 0, expired_at = now()
   where user_id = p_user_id and remaining > 0 and expires_at <= now();
  perform public.credit_sync(p_user_id);
  return v_expired;
end;
$$;

-- 크레딧 쓰기: 기한이 가까운 묶음부터 p_amount 만큼 꺼낸다(기한 없는 묶음은 마지막).
-- 모자라면 하나도 꺼내지 않고 false (기한 지난 묶음 정리는 남는다).
create or replace function public.credit_spend(p_user_id uuid, p_amount integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_left integer := p_amount;
  v_take integer;
  v_lot record;
begin
  if p_amount is null or p_amount < 1 then
    return false;
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    return false;
  end if;

  -- 하루 한 번 정리보다 먼저 쓰려고 하면, 기한 지난 것부터 치운다
  perform public.credit_expire_user(p_user_id);

  if (select coalesce(sum(remaining), 0) from public.credit_lots where user_id = p_user_id) < p_amount then
    return false;
  end if;

  for v_lot in
    select id, remaining
      from public.credit_lots
     where user_id = p_user_id and remaining > 0
     order by expires_at asc nulls last, created_at, id
  loop
    v_take := least(v_lot.remaining, v_left);
    update public.credit_lots set remaining = remaining - v_take where id = v_lot.id;
    v_left := v_left - v_take;
    exit when v_left = 0;
  end loop;

  perform public.credit_sync(p_user_id);
  return true;
end;
$$;

-- 가입할 때 기본값으로 크레딧이 들어가면(베타 때처럼 profiles.credits 기본값을 0보다 크게 바꾼 경우)
-- 그만큼 "가입 선물" 묶음을 만든다. 지금 기본값은 0 이라 평소에는 아무 일도 하지 않는다.
create or replace function public.credit_lots_on_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.credits > 0 then
    insert into public.credit_lots (user_id, source, amount, remaining)
    values (new.id, 'signup', new.credits, new.credits);
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_signup_credit_lot on public.profiles;
create trigger profiles_signup_credit_lot
  after insert on public.profiles
  for each row execute function public.credit_lots_on_profile_insert();

-- ─────────────────────────────────────────────
-- 3. 크레딧을 바꾸는 서버 함수들 — 묶음을 거치도록 바꾼다 (부르는 방법·반환 값은 이전과 같다)
-- ─────────────────────────────────────────────

-- 결제 승인 완료 처리: 같은 주문은 딱 한 번만 지급한다(행 잠금 + status 조건).
-- 모든 결제분에 사용 기한(결제일로부터 12개월)이 붙는다.
create or replace function public.complete_payment(p_order_id text, p_payment_key text, p_amount integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment uuid;
  v_user uuid;
  v_credits integer;
  v_paid_at timestamptz;
  v_expires timestamptz;
begin
  update public.payments
     set status = 'done', toss_payment_key = p_payment_key, approved_at = now()
   where order_id = p_order_id
     and status in ('ready', 'failed')
     and amount = p_amount
  returning id, user_id, credits_added, approved_at into v_payment, v_user, v_credits, v_paid_at;

  if not found then
    return jsonb_build_object('granted', false);
  end if;

  v_expires := public.credit_payment_expiry(v_paid_at);
  perform public.credit_add(v_user, v_credits, 'payment', v_payment, v_expires);
  return jsonb_build_object('granted', true, 'credits_added', v_credits, 'expires_at', v_expires);
end;
$$;

-- 크레딧 넣어 주기(개발자 도구): 개발자 확인 + 기록 + 묶음 추가를 한 번에. 기한 없음.
-- 반환: 받은 사람의 새 크레딧 (실패하면 null)
create or replace function public.grant_credits(p_admin_id uuid, p_user_id uuid, p_amount integer, p_memo text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant uuid;
begin
  if p_amount is null or p_amount < 1 or p_amount > 100 then
    return null;
  end if;
  perform 1 from public.profiles where id = p_admin_id and is_admin;
  if not found then
    return null;
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if not found then
    return null;
  end if;

  insert into public.credit_grants (granted_by, user_id, amount, memo)
  values (p_admin_id, p_user_id, p_amount, nullif(left(trim(coalesce(p_memo, '')), 100), ''))
  returning id into v_grant;
  return public.credit_add(p_user_id, p_amount, 'grant', v_grant, null);
end;
$$;

-- 프로젝트 잠금 해제: 크레딧 1 차감 + unlocked=true 를 한 번에. 개발자 계정은 차감하지 않는다.
-- 반환: 'unlocked' | 'already' | 'no_credit' | 'not_found'
create or replace function public.unlock_project(p_project_id uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unlocked boolean;
begin
  select unlocked into v_unlocked
    from public.projects
   where id = p_project_id and user_id = p_user_id
   for update;
  if not found then
    return 'not_found';
  end if;
  if v_unlocked then
    return 'already';
  end if;

  perform 1 from public.profiles where id = p_user_id and is_admin;
  if not found then
    if not public.credit_spend(p_user_id, 1) then
      return 'no_credit';
    end if;
  end if;

  update public.projects set unlocked = true, updated_at = now()
   where id = p_project_id;
  return 'unlocked';
end;
$$;

-- 화면 미리보기 저장 + 크레딧 1 차감을 한 번에. 개발자 계정은 차감하지 않는다.
-- 반환: 'ready' | 'already' | 'no_credit' | 'not_found'
create or replace function public.complete_preview(p_project_id uuid, p_user_id uuid, p_content jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_charge boolean;
begin
  perform 1 from public.projects where id = p_project_id and user_id = p_user_id;
  if not found then
    return 'not_found';
  end if;

  select status into v_status
    from public.previews
   where project_id = p_project_id
   for update;
  if not found then
    return 'not_found';
  end if;
  if v_status = 'ready' then
    return 'already';
  end if;

  perform 1 from public.profiles where id = p_user_id and is_admin;
  v_charge := not found;
  if v_charge then
    if not public.credit_spend(p_user_id, 1) then
      return 'no_credit';
    end if;
  end if;

  update public.previews
     set content = p_content, status = 'ready', credit_used = v_charge, updated_at = now()
   where project_id = p_project_id;
  return 'ready';
end;
$$;

-- 하루 한 번: 기한이 지난 묶음을 모두 정리한다. SQL Editor 에서 select public.expire_credits(); 로 직접 돌려도 된다.
-- 반환: { users: 크레딧이 사라진 사람 수, credits_expired: 사라진 크레딧 수 }
create or replace function public.expire_credits()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_n integer;
  v_users integer := 0;
  v_credits integer := 0;
begin
  for v_user in
    select distinct user_id
      from public.credit_lots
     where remaining > 0 and expires_at <= now()
     order by user_id
  loop
    v_n := public.credit_expire_user(v_user);
    if v_n > 0 then
      v_users := v_users + 1;
      v_credits := v_credits + v_n;
    end if;
  end loop;
  return jsonb_build_object('users', v_users, 'credits_expired', v_credits);
end;
$$;

-- 함수 실행 권한: 도우미는 아무도 직접 못 부르고, 나머지는 서버(service_role)만.
revoke execute on function public.credit_payment_expiry(timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.credit_sync(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.credit_add(uuid, integer, text, uuid, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.credit_expire_user(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.credit_spend(uuid, integer) from public, anon, authenticated, service_role;
revoke execute on function public.credit_lots_on_profile_insert() from public, anon, authenticated, service_role;

revoke execute on function public.complete_payment(text, text, integer) from public, anon, authenticated;
revoke execute on function public.grant_credits(uuid, uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.unlock_project(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.complete_preview(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.expire_credits() from public, anon, authenticated;
grant execute on function public.complete_payment(text, text, integer) to service_role;
grant execute on function public.grant_credits(uuid, uuid, integer, text) to service_role;
grant execute on function public.unlock_project(uuid, uuid) to service_role;
grant execute on function public.complete_preview(uuid, uuid, jsonb) to service_role;
grant execute on function public.expire_credits() to service_role;

-- ─────────────────────────────────────────────
-- 4. 지금 남은 크레딧을 "기한 없음" 묶음으로 옮기기 (이미 묶음이 있는 사람은 건너뛴다)
-- ─────────────────────────────────────────────

insert into public.credit_lots (user_id, source, amount, remaining)
select p.id, 'legacy', p.credits, p.credits
  from public.profiles p
 where p.credits > 0
   and not exists (select 1 from public.credit_lots l where l.user_id = p.id);

-- ─────────────────────────────────────────────
-- 5. 기한 없이 만들어진 결제 묶음에 기한 붙이기 (예전 기준 "2027-01-08 전 결제는 기한 없음"으로 이미 적용한 경우)
--    무료 묶음(grant·signup·legacy)은 건드리지 않는다.
-- ─────────────────────────────────────────────

update public.credit_lots l
   set expires_at = public.credit_payment_expiry(p.approved_at)
  from public.payments p
 where l.source = 'payment'
   and l.source_id = p.id
   and l.expires_at is null;

-- 잔액과 묶음 합계가 하나라도 다르면 전체를 취소한다
do $$
declare
  v_bad integer;
begin
  select count(*) into v_bad
    from public.profiles p
   where p.credits <> coalesce((select sum(l.remaining) from public.credit_lots l where l.user_id = p.id), 0);
  if v_bad > 0 then
    raise exception '크레딧 잔액과 묶음 합계가 다른 계정이 %개 있어요. 적용을 취소했어요.', v_bad;
  end if;
end;
$$;

commit;

-- 적용 뒤 확인 (0 이 나오면 정상):
--   select count(*) from public.profiles p
--    where p.credits <> coalesce((select sum(l.remaining) from public.credit_lots l where l.user_id = p.id), 0);
--
-- 되돌리기: 20261006000000_init.sql(complete_payment) · 20261007100000_developer_tools.sql(grant_credits, unlock_project)
--   · 20261103000000_app_preview.sql(complete_preview) 의 함수 정의를 create or replace 로 다시 실행한 뒤
--   drop trigger if exists profiles_signup_credit_lot on public.profiles;
--   drop function if exists public.expire_credits(), public.credit_spend(uuid, integer), public.credit_expire_user(uuid),
--     public.credit_add(uuid, integer, text, uuid, timestamptz), public.credit_sync(uuid),
--     public.credit_payment_expiry(timestamptz), public.credit_lots_on_profile_insert();
--   drop table if exists public.credit_lots;
--   (profiles.credits 잔액은 그대로 남는다. 단, 되돌리면 사용 기한은 더 이상 지켜지지 않는다.)
