-- 덕질역 v27: 실시간 지하철 호출 아끼기 (서울 실시간 지하철 API는 인증키 하나에 하루 1,000회)
--   · metro_cache: 노선별 마지막 열차 위치 응답. metro 함수의 모든 서버가 같이 써요.
--   · metro_quota: 한국 날짜별 서울 API 호출 수. metro_take_call()이 한도 안에서만 1 올려요.
--   · 브라우저는 두 표를 못 읽고 못 써요(정책 없음). metro 함수가 서버 전용 키로만 써요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create table if not exists public.metro_cache (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.metro_cache enable row level security;
revoke all on public.metro_cache from anon, authenticated;

create table if not exists public.metro_quota (
  day date primary key,
  calls int not null default 0
);
alter table public.metro_quota enable row level security;
revoke all on public.metro_quota from anon, authenticated;

-- 오늘(한국 시간) 호출 수가 p_limit 보다 적으면 1 올리고 true, 다 썼으면 false
create or replace function public.metro_take_call(p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Seoul')::date; c int;
begin
  insert into public.metro_quota (day, calls) values (d, 0) on conflict (day) do nothing;
  update public.metro_quota set calls = calls + 1 where day = d and calls < p_limit returning calls into c;
  delete from public.metro_quota where day < d - 30;
  return c is not null;
end $$;
revoke all on function public.metro_take_call(int) from public, anon, authenticated;
grant execute on function public.metro_take_call(int) to service_role;
