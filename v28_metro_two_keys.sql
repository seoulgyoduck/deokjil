-- 덕질역 v28: 실시간 지하철 인증키 두 개(위치정보 · 도착정보)의 하루 호출 수를 따로 세요
--   · metro_quota 에 kind 칸을 더해요: 'pos'(열차 위치정보 키), 'arr'(도착정보 키). 각각 하루 1,000회.
--   · 이미 센 숫자는 'pos' 로 남아요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v27 다음에 실행)

alter table public.metro_quota add column if not exists kind text not null default 'pos';
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'metro_quota_pkey'
             and pg_get_constraintdef(oid) not like '%kind%') then
    alter table public.metro_quota drop constraint metro_quota_pkey;
    alter table public.metro_quota add constraint metro_quota_pkey primary key (day, kind);
  end if;
end $$;

drop function if exists public.metro_take_call(int);
create or replace function public.metro_take_call(p_limit int, p_kind text default 'pos') returns boolean
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Seoul')::date; c int;
begin
  if p_kind not in ('pos', 'arr') then return false; end if;
  insert into public.metro_quota (day, kind, calls) values (d, p_kind, 0) on conflict (day, kind) do nothing;
  update public.metro_quota set calls = calls + 1 where day = d and kind = p_kind and calls < p_limit returning calls into c;
  delete from public.metro_quota where day < d - 30;
  return c is not null;
end $$;
revoke all on function public.metro_take_call(int, text) from public, anon, authenticated;
grant execute on function public.metro_take_call(int, text) to service_role;
