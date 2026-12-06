-- 덕질역 v33: 덕질호 승차권 — 회원마다 열차 좌석 한 자리 (#/train)
--   · 회원은 가입한 순서대로 자동으로 자리가 정해지고, 원하면 직접 호차·좌석과 승무원 역할을 골라요.
--   · 골라 앉은 자리만 이 표에 저장돼요. (자동 자리는 화면이 가입 순서로 계산)
--   · 9호차 9D(은하 전용석)는 봉인된 자리라 아무도 못 앉아요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v22 다음에 실행)

create table if not exists public.train_seats (
  user_id uuid primary key references auth.users(id) on delete cascade,
  car int,
  seat text,
  role text not null default '',
  updated_at timestamptz not null default now(),
  unique (car, seat)
);
alter table public.train_seats enable row level security;
drop policy if exists train_seats_read on public.train_seats;
create policy train_seats_read on public.train_seats for select using (true);
grant select on public.train_seats to anon, authenticated;

-- 자리·역할 고르기. 자리를 비우려면 p_car null, 역할만 바꾸려면 p_keep_seat true.
create or replace function public.pick_train_seat(p_car int, p_seat text, p_role text, p_keep_seat boolean default false)
returns public.train_seats language plpgsql security definer set search_path = public as $$
declare r public.train_seats; s text := upper(btrim(coalesce(p_seat, '')));
begin
  perform public.need_act();
  if coalesce(p_role, '') not in ('', '기관사', '부기관사', '차장', '객실승무원', '검표원', '홍보실장', '관제사', '정비사', '매점 카트', '철도 사진가', '꼬마 기관사') then
    raise exception '고를 수 없는 역할이에요.';
  end if;
  if p_keep_seat then
    insert into public.train_seats (user_id, role) values (auth.uid(), coalesce(p_role, ''))
    on conflict (user_id) do update set role = excluded.role, updated_at = now() returning * into r;
    return r;
  end if;
  if p_car is not null then
    if p_car < 1 or p_car > 40 or s !~ '^([1-9]|1[0-5])[A-D]$' then raise exception '자리를 확인해 주세요.'; end if;
    if p_car = 9 and s = '9D' then raise exception '9호차 9D는 봉인된 자리예요. 🌌'; end if;
    if exists (select 1 from public.train_seats where car = p_car and seat = s and user_id <> auth.uid()) then
      raise exception '이미 다른 승객이 골라 앉은 자리예요.';
    end if;
  else s := null; end if;
  insert into public.train_seats (user_id, car, seat, role) values (auth.uid(), p_car, s, coalesce(p_role, ''))
  on conflict (user_id) do update set car = excluded.car, seat = excluded.seat, role = excluded.role, updated_at = now() returning * into r;
  return r;
end $$;
revoke all on function public.pick_train_seat(int, text, text, boolean) from public, anon;
grant execute on function public.pick_train_seat(int, text, text, boolean) to authenticated;

-- 회원 명단(닉네임·가입일)은 profiles 를 그대로 읽어요.
