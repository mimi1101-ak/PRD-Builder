-- 결제대행사 교체: 토스페이먼츠 → 페이앱(PayApp) (2026-12-09)
--
-- 왜: 결제를 페이앱 REST API 로 바꾼다 (lib/payapp.ts).
--   - 결제 요청: 서버가 주문을 먼저 기록하고 페이앱에 결제를 요청한다. 페이앱이 돌려준 결제요청번호(mul_no)를 주문에 적어 둔다.
--   - 결제 완료: 페이앱이 우리 서버로 보내는 "결제통보"(feedbackurl)에서만 크레딧을 준다 (app/api/payments/payapp/feedback).
--   - 환불: 개발자 도구에서 페이앱 결제 취소 API 를 부른다. 크레딧 회수와 취소 기록을 한 번에(원자적으로) 처리한다.
--
-- 바뀌는 것:
--   1. payments 에 칸 추가: payapp_mul_no(페이앱 결제요청번호), canceled_at(취소 일시). 상태에 'partially_canceled'(부분 취소) 추가.
--      예전 토스 칸(toss_payment_key)과 테스트 결제 기록은 그대로 둔다.
--   2. payment_cancels 표(결제 취소 기록) 새로 만들기. 브라우저에서는 읽을 수도 없다(서버 전용).
--   3. 함수: complete_payapp_payment(결제 완료 → 크레딧 지급), payapp_cancel_begin / payapp_cancel_finish(개발자 도구 환불),
--      payapp_mark_canceled(결제통보로 알게 된 취소)
--
-- 적용: Supabase SQL Editor 에 이 파일 전체를 붙여 넣고 한 번 실행한다. 20261208000000_credit_lots.sql 을 먼저 적용해야 한다.
-- 여러 번 실행해도 결과가 같다.

begin;

-- ─────────────────────────────────────────────
-- 1. payments 칸 추가
-- ─────────────────────────────────────────────

alter table public.payments add column if not exists payapp_mul_no bigint;
alter table public.payments add column if not exists canceled_at timestamptz;
create unique index if not exists payments_payapp_mul_no_uidx on public.payments (payapp_mul_no) where payapp_mul_no is not null;

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status in ('ready', 'done', 'failed', 'canceled', 'partially_canceled'));

-- ─────────────────────────────────────────────
-- 2. 결제 취소 기록
-- ─────────────────────────────────────────────

create table if not exists public.payment_cancels (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  -- 취소한 개발자 (개발자 도구에서 취소한 경우)
  admin_id uuid references auth.users (id) on delete set null,
  -- admin: 개발자 도구에서 취소 / payapp: 페이앱 판매자 사이트 등 밖에서 취소된 것을 결제통보로 알게 됨
  source text not null check (source in ('admin', 'payapp')),
  -- cancel: 결제 취소(paycancel, 즉시 취소) / request: 결제 취소 요청(paycancelreq, 판매자 정산이 끝난 뒤)
  mode text not null check (mode in ('cancel', 'request')),
  cancel_price integer not null check (cancel_price > 0),
  credits_revoked integer not null default 0 check (credits_revoked >= 0),
  memo text,
  -- pending: 페이앱에 요청 중 / done: 취소됨 / requested: 취소 요청이 접수됨(실제 취소는 결제통보로 확인) / failed: 페이앱이 거절(크레딧 되돌림)
  status text not null default 'pending' check (status in ('pending', 'done', 'requested', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists payment_cancels_payment_idx on public.payment_cancels (payment_id, created_at desc);

-- 정책 없음 = 브라우저(로그인 사용자 포함)는 읽기도 못 한다. 서버는 읽기만, 쓰기는 아래 함수만.
alter table public.payment_cancels enable row level security;
revoke all on public.payment_cancels from anon, authenticated;
revoke insert, update, delete, truncate on public.payment_cancels from service_role;
grant select on public.payment_cancels to service_role;

-- ─────────────────────────────────────────────
-- 3. 함수
-- ─────────────────────────────────────────────

-- 결제 완료(페이앱 결제통보 pay_state=4): 같은 주문은 딱 한 번만 크레딧을 준다(행 잠금 + status 조건).
-- 주문번호·결제요청번호·금액이 모두 서버에 저장한 값과 같아야 한다. 사용 기한 = 결제일(p_paid_at, 없으면 지금) + 12개월.
create or replace function public.complete_payapp_payment(
  p_order_id text,
  p_mul_no bigint,
  p_amount integer,
  p_paid_at timestamptz
)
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
     set status = 'done', approved_at = coalesce(p_paid_at, now())
   where order_id = p_order_id
     and payapp_mul_no = p_mul_no
     and amount = p_amount
     and status in ('ready', 'failed')
  returning id, user_id, credits_added, approved_at into v_payment, v_user, v_credits, v_paid_at;

  if not found then
    -- 이미 처리한 결제(통보가 여러 번 온 경우)인지 알려 준다
    return jsonb_build_object(
      'granted', false,
      'already', exists (
        select 1 from public.payments
         where order_id = p_order_id and payapp_mul_no = p_mul_no
           and status in ('done', 'canceled', 'partially_canceled')
      )
    );
  end if;

  v_expires := public.credit_payment_expiry(v_paid_at);
  -- 탈퇴한 회원(user_id 없음)이면 결제만 기록되고 크레딧은 줄 곳이 없다 (credit_add 가 null)
  if public.credit_add(v_user, v_credits, 'payment', v_payment, v_expires) is null then
    return jsonb_build_object('granted', false, 'no_user', true);
  end if;
  return jsonb_build_object('granted', true, 'credits_added', v_credits, 'expires_at', v_expires);
end;
$$;

-- 환불 1단계(개발자 도구): 개발자 확인 → 크레딧 회수 → 취소 기록(pending)을 한 번에.
-- 이 다음에 서버가 페이앱 취소 API 를 부르고, 결과를 payapp_cancel_finish 로 알려 준다.
-- 반환: { ok: true, cancel_id, mul_no, partial } 또는 { ok: false, reason, ... }
create or replace function public.payapp_cancel_begin(
  p_admin_id uuid,
  p_order_id text,
  p_mode text,
  p_cancel_price integer,
  p_credits integer,
  p_memo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.payments%rowtype;
  v_canceled integer;
  v_lot_id uuid;
  v_lot_remaining integer;
  v_cancel uuid;
begin
  perform 1 from public.profiles where id = p_admin_id and is_admin;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_admin');
  end if;
  if p_mode is null or p_mode not in ('cancel', 'request') then
    return jsonb_build_object('ok', false, 'reason', 'bad_mode');
  end if;
  if trim(coalesce(p_memo, '')) = '' then
    return jsonb_build_object('ok', false, 'reason', 'memo_required');
  end if;

  -- 잠금 순서: 결제 → 프로필 → 크레딧 묶음 (다른 크레딧 함수와 같은 순서라 서로 막히지 않는다)
  select * into v_pay from public.payments where order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_pay.payapp_mul_no is null then
    return jsonb_build_object('ok', false, 'reason', 'not_payapp');
  end if;
  if v_pay.status not in ('done', 'partially_canceled') then
    return jsonb_build_object('ok', false, 'reason', 'not_paid');
  end if;
  if exists (select 1 from public.payment_cancels where payment_id = v_pay.id and status = 'pending') then
    return jsonb_build_object('ok', false, 'reason', 'in_progress');
  end if;

  select coalesce(sum(cancel_price), 0) into v_canceled
    from public.payment_cancels
   where payment_id = v_pay.id and status in ('done', 'requested');
  if p_cancel_price is null or p_cancel_price < 1 or p_cancel_price > v_pay.amount - v_canceled then
    return jsonb_build_object('ok', false, 'reason', 'bad_price', 'cancelable', v_pay.amount - v_canceled);
  end if;
  if p_credits is null or p_credits < 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_credits');
  end if;

  if p_credits > 0 then
    perform 1 from public.profiles where id = v_pay.user_id for update;
    select id, remaining into v_lot_id, v_lot_remaining
      from public.credit_lots
     where source = 'payment' and source_id = v_pay.id
     for update;
    if v_lot_id is null or v_lot_remaining < p_credits then
      return jsonb_build_object('ok', false, 'reason', 'not_enough_credits', 'remaining', coalesce(v_lot_remaining, 0));
    end if;
    update public.credit_lots set remaining = remaining - p_credits where id = v_lot_id;
    perform public.credit_sync(v_pay.user_id);
  end if;

  insert into public.payment_cancels (payment_id, admin_id, source, mode, cancel_price, credits_revoked, memo)
  values (v_pay.id, p_admin_id, 'admin', p_mode, p_cancel_price, p_credits, left(trim(p_memo), 100))
  returning id into v_cancel;

  return jsonb_build_object(
    'ok', true,
    'cancel_id', v_cancel,
    'mul_no', v_pay.payapp_mul_no,
    -- 결제 금액 전체를 한 번에 취소할 때만 전체 취소, 나머지는 부분 취소
    'partial', p_cancel_price < v_pay.amount
  );
end;
$$;

-- 환불 2단계(개발자 도구): 페이앱 응답을 기록한다.
--   성공: 취소 기록을 done(즉시 취소) / requested(취소 요청 접수)로. 즉시 취소면 결제 상태도 바꾼다.
--   실패: 1단계에서 회수한 크레딧을 되돌리고 취소 기록을 failed 로.
create or replace function public.payapp_cancel_finish(p_cancel_id uuid, p_ok boolean, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_id uuid;
  v_c public.payment_cancels%rowtype;
  v_pay public.payments%rowtype;
  v_total integer;
begin
  select payment_id into v_payment_id from public.payment_cancels where id = p_cancel_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  -- 잠금 순서: 결제 → 취소 기록 → 프로필 → 크레딧 묶음
  select * into v_pay from public.payments where id = v_payment_id for update;
  select * into v_c from public.payment_cancels where id = p_cancel_id for update;
  if v_c.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_c.status);
  end if;

  if p_ok then
    update public.payment_cancels
       set status = case when mode = 'request' then 'requested' else 'done' end, finished_at = now()
     where id = p_cancel_id;
    if v_c.mode = 'cancel' then
      select coalesce(sum(cancel_price), 0) into v_total
        from public.payment_cancels
       where payment_id = v_pay.id and status in ('done', 'requested');
      update public.payments
         set status = case when v_total >= amount then 'canceled' else 'partially_canceled' end,
             canceled_at = coalesce(canceled_at, now())
       where id = v_pay.id and status in ('done', 'partially_canceled');
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if v_c.credits_revoked > 0 and v_pay.user_id is not null then
    perform 1 from public.profiles where id = v_pay.user_id for update;
    -- 그사이 기한이 지나 정리된 크레딧이 있으면 그만큼은 되돌리지 않는다 (remaining + expired <= amount)
    update public.credit_lots
       set remaining = remaining + least(v_c.credits_revoked, amount - remaining - expired)
     where source = 'payment' and source_id = v_pay.id;
    perform public.credit_sync(v_pay.user_id);
  end if;
  update public.payment_cancels
     set status = 'failed', error_message = left(coalesce(p_error, ''), 300), finished_at = now()
   where id = p_cancel_id;
  return jsonb_build_object('ok', true, 'restored', v_c.credits_revoked);
end;
$$;

-- 결제통보로 알게 된 취소(pay_state 9·64 승인취소, 70·71 부분취소): 결제 상태를 바꾼다. 여러 번 와도 결과가 같다.
-- 개발자 도구를 거치지 않은 전체 취소(페이앱 판매자 사이트에서 직접 취소 등)라면 이 결제로 받은 크레딧 중 남은 것을 회수하고 기록을 남긴다.
-- 부분 취소는 몇 건을 회수할지 알 수 없어 상태만 바꾼다 (환불은 개발자 도구에서 하기).
create or replace function public.payapp_mark_canceled(p_order_id text, p_mul_no bigint, p_full boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay public.payments%rowtype;
  v_lot_id uuid;
  v_n integer := 0;
  v_recorded boolean;
begin
  select * into v_pay from public.payments
   where order_id = p_order_id and payapp_mul_no = p_mul_no
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_pay.status not in ('done', 'partially_canceled', 'canceled') then
    return jsonb_build_object('ok', true, 'ignored', true, 'status', v_pay.status);
  end if;

  v_recorded := exists (
    select 1 from public.payment_cancels
     where payment_id = v_pay.id and status in ('pending', 'done', 'requested')
  );

  if p_full and not v_recorded then
    if v_pay.user_id is not null then
      perform 1 from public.profiles where id = v_pay.user_id for update;
      select id, remaining into v_lot_id, v_n
        from public.credit_lots
       where source = 'payment' and source_id = v_pay.id
       for update;
      if v_lot_id is not null and v_n > 0 then
        update public.credit_lots set remaining = 0 where id = v_lot_id;
        perform public.credit_sync(v_pay.user_id);
      else
        v_n := 0;
      end if;
    end if;
    insert into public.payment_cancels (payment_id, source, mode, cancel_price, credits_revoked, memo, status, finished_at)
    values (v_pay.id, 'payapp', 'cancel', v_pay.amount, v_n, '페이앱 결제통보로 확인한 전체 취소', 'done', now());
  end if;

  update public.payments
     set status = case when p_full then 'canceled' when status = 'canceled' then 'canceled' else 'partially_canceled' end,
         canceled_at = coalesce(canceled_at, now())
   where id = v_pay.id;

  return jsonb_build_object('ok', true, 'credits_revoked', v_n, 'unrecorded_partial', not p_full and not v_recorded);
end;
$$;

-- 함수 실행 권한: 서버(service_role)만
revoke execute on function public.complete_payapp_payment(text, bigint, integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.payapp_cancel_begin(uuid, text, text, integer, integer, text) from public, anon, authenticated;
revoke execute on function public.payapp_cancel_finish(uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.payapp_mark_canceled(text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.complete_payapp_payment(text, bigint, integer, timestamptz) to service_role;
grant execute on function public.payapp_cancel_begin(uuid, text, text, integer, integer, text) to service_role;
grant execute on function public.payapp_cancel_finish(uuid, boolean, text) to service_role;
grant execute on function public.payapp_mark_canceled(text, bigint, boolean) to service_role;

commit;

-- 되돌리기:
--   drop function if exists public.complete_payapp_payment(text, bigint, integer, timestamptz),
--     public.payapp_cancel_begin(uuid, text, text, integer, integer, text),
--     public.payapp_cancel_finish(uuid, boolean, text), public.payapp_mark_canceled(text, bigint, boolean);
--   drop table if exists public.payment_cancels;
--   (payments 의 새 칸과 상태 값은 남겨 둬도 예전 코드에 영향이 없다)
