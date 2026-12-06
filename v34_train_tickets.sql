-- 덕질역 v34: 덕질호 승차권 발매·개찰 (v33 다음에 실행)
--   · 자동 배정 없음. 회원이 발매기에서 도착역·좌석을 고르고 (가짜) 결제하면 승차권이 나와요.
--   · 승차권을 개찰구에 찍으면 탑승 완료(boarded_at). 한 사람에 승차권 하나, 다시 사면 예전 것은 반환.
--   · 승무원 역할은 set_train_role 로 따로 골라요. 예전 pick_train_seat 는 없앰.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

alter table public.train_seats add column if not exists dest text not null default '성덕역';
alter table public.train_seats add column if not exists ticket_no bigint;
alter table public.train_seats add column if not exists paid_at timestamptz;
alter table public.train_seats add column if not exists boarded_at timestamptz;
create sequence if not exists public.train_ticket_no start 1001;
-- 결제 없이 골라 앉은 예전 자리는 비워요
update public.train_seats set car = null, seat = null where paid_at is null and car is not null;

drop function if exists public.pick_train_seat(int, text, text, boolean);

create or replace function public.buy_train_ticket(p_car int, p_seat text, p_dest text)
returns public.train_seats language plpgsql security definer set search_path = public as $$
declare r public.train_seats; s text := upper(btrim(coalesce(p_seat, '')));
begin
  perform public.need_act();
  if coalesce(p_dest, '') not in ('성덕역', '입덕역', '덕업일치역', '굿즈역', '출사역', '정모역') then raise exception '도착역을 골라 주세요.'; end if;
  if p_car is null or p_car < 1 or p_car > 40 or s !~ '^([1-9]|1[0-5])[A-D]$' then raise exception '좌석을 확인해 주세요.'; end if;
  if p_car = 9 and s = '9D' then raise exception '9호차 9D는 봉인된 자리예요. 🌌'; end if;
  if exists (select 1 from public.train_seats where car = p_car and seat = s and user_id <> auth.uid()) then
    raise exception '방금 다른 승객이 산 좌석이에요. 다른 좌석을 골라 주세요.';
  end if;
  insert into public.train_seats (user_id, car, seat, dest, ticket_no, paid_at, boarded_at)
  values (auth.uid(), p_car, s, p_dest, nextval('public.train_ticket_no'), now(), null)
  on conflict (user_id) do update set car = excluded.car, seat = excluded.seat, dest = excluded.dest, ticket_no = excluded.ticket_no,
    paid_at = excluded.paid_at, boarded_at = null, updated_at = now()
  returning * into r;
  return r;
end $$;

create or replace function public.board_train()
returns public.train_seats language plpgsql security definer set search_path = public as $$
declare r public.train_seats;
begin
  perform public.need_act();
  update public.train_seats set boarded_at = coalesce(boarded_at, now()), updated_at = now()
   where user_id = auth.uid() and car is not null and paid_at is not null returning * into r;
  if r.user_id is null then raise exception '승차권이 없어요. 먼저 발매기에서 승차권을 사 주세요.'; end if;
  return r;
end $$;

create or replace function public.refund_train_ticket()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  update public.train_seats set car = null, seat = null, ticket_no = null, paid_at = null, boarded_at = null, updated_at = now() where user_id = auth.uid();
end $$;

create or replace function public.set_train_role(p_role text)
returns public.train_seats language plpgsql security definer set search_path = public as $$
declare r public.train_seats;
begin
  perform public.need_act();
  if coalesce(p_role, '') not in ('', '기관사', '부기관사', '차장', '객실승무원', '검표원', '홍보실장', '관제사', '정비사', '매점 카트', '철도 사진가', '꼬마 기관사') then
    raise exception '고를 수 없는 역할이에요.';
  end if;
  insert into public.train_seats (user_id, role) values (auth.uid(), coalesce(p_role, ''))
  on conflict (user_id) do update set role = excluded.role, updated_at = now() returning * into r;
  return r;
end $$;

revoke all on function public.buy_train_ticket(int, text, text) from public, anon;
revoke all on function public.board_train() from public, anon;
revoke all on function public.refund_train_ticket() from public, anon;
revoke all on function public.set_train_role(text) from public, anon;
grant execute on function public.buy_train_ticket(int, text, text) to authenticated;
grant execute on function public.board_train() to authenticated;
grant execute on function public.refund_train_ticket() to authenticated;
grant execute on function public.set_train_role(text) to authenticated;
