-- 덕질역 v35: 덕질호 좌석 여러 장 예매 (v34 다음에 실행)
--   · 승차권은 train_tickets 에 한 장씩. 한 사람이 여러 좌석을 살 수 있어요 (최대 20장).
--   · 요금(포인트): 지금 가진 승차권 기준 첫 좌석 무료, 2번째 10P, 3번째 15P, 4번째부터 30P.
--     포인트는 add_points(reason 'shop')로 빼서 누적(exp)은 줄지 않아요. 반환해도 포인트는 돌려주지 않아요.
--   · 개찰·반환은 승차권마다. train_seats 는 이제 승무원 역할만 써요.
--   · 이 파일을 실행하면 지금까지의 탑승 기록은 모두 지워져요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요(그때마다 탑승 기록이 지워지진 않아요 — 첫 실행 때만).

create table if not exists public.train_tickets (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  car int not null,
  seat text not null,
  dest text not null default '성덕역',
  ticket_no bigint not null default nextval('public.train_ticket_no'),
  fare int not null default 0,
  paid_at timestamptz not null default now(),
  boarded_at timestamptz,
  unique (car, seat)
);
create index if not exists train_tickets_user on public.train_tickets (user_id);
alter table public.train_tickets enable row level security;
drop policy if exists train_tickets_read on public.train_tickets;
create policy train_tickets_read on public.train_tickets for select using (true);
grant select on public.train_tickets to anon, authenticated;

-- 예전(v33·v34) 좌석 기록 지우기 — 역할은 남겨요
update public.train_seats set car = null, seat = null, ticket_no = null, paid_at = null, boarded_at = null where car is not null or paid_at is not null;

drop function if exists public.buy_train_ticket(int, text, text);
drop function if exists public.board_train();
drop function if exists public.refund_train_ticket();

create or replace function public.train_ticket_price(n int) returns int language sql immutable as $$
  select case when n <= 1 then 0 when n = 2 then 10 when n = 3 then 15 else 30 end;
$$;
grant execute on function public.train_ticket_price(int) to anon, authenticated;

create or replace function public.buy_train_ticket(p_car int, p_seat text, p_dest text)
returns public.train_tickets language plpgsql security definer set search_path = public as $$
declare r public.train_tickets; s text := upper(btrim(coalesce(p_seat, ''))); n int; price int; pts int;
begin
  perform public.need_act();
  if coalesce(p_dest, '') not in ('성덕역', '입덕역', '덕업일치역', '굿즈역', '출사역', '정모역') then raise exception '도착역을 골라 주세요.'; end if;
  if p_car is null or p_car < 1 or p_car > 40 or s !~ '^([1-9]|1[0-5])[A-D]$' then raise exception '좌석을 확인해 주세요.'; end if;
  if p_car = 9 and s = '9D' then raise exception '9호차 9D는 봉인된 자리예요. 🌌'; end if;
  perform 1 from public.profiles where id = auth.uid() for update;   -- 같은 사람이 동시에 사는 것 막기
  select count(*) + 1 into n from public.train_tickets where user_id = auth.uid();
  if n > 20 then raise exception '승차권은 한 사람에 20장까지 살 수 있어요.'; end if;
  if exists (select 1 from public.train_tickets where car = p_car and seat = s) then
    raise exception '방금 다른 승객이 산 좌석이에요. 다른 좌석을 골라 주세요.';
  end if;
  price := public.train_ticket_price(n);
  select points into pts from public.profiles where id = auth.uid();
  if coalesce(pts, 0) < price then raise exception '포인트가 모자라요. (% 좌석째 요금 %P, 가진 포인트 %P)', n, price, coalesce(pts, 0); end if;
  insert into public.train_tickets (user_id, car, seat, dest, fare) values (auth.uid(), p_car, s, p_dest, price) returning * into r;
  if price > 0 then perform public.add_points(auth.uid(), -price, 'shop', 'train:' || r.ticket_no); end if;
  return r;
end $$;

create or replace function public.board_train(p_id bigint)
returns public.train_tickets language plpgsql security definer set search_path = public as $$
declare r public.train_tickets;
begin
  perform public.need_act();
  update public.train_tickets set boarded_at = coalesce(boarded_at, now()) where id = p_id and user_id = auth.uid() returning * into r;
  if r.id is null then raise exception '승차권을 찾을 수 없어요.'; end if;
  return r;
end $$;

create or replace function public.refund_train_ticket(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  delete from public.train_tickets where id = p_id and user_id = auth.uid();
end $$;

revoke all on function public.buy_train_ticket(int, text, text) from public, anon;
revoke all on function public.board_train(bigint) from public, anon;
revoke all on function public.refund_train_ticket(bigint) from public, anon;
grant execute on function public.buy_train_ticket(int, text, text) to authenticated;
grant execute on function public.board_train(bigint) to authenticated;
grant execute on function public.refund_train_ticket(bigint) to authenticated;
