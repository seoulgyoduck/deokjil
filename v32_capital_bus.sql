-- v32: 수도권 버스 통합 (서울·인천) — 서버 함수 supabase/functions/capital-bus 가 씀
-- 공공데이터포털 개발계정은 API마다 하루 1,000회라 응답을 DB에 잠깐 저장해 모두가 같이 쓰고(bus_cache),
-- API 종류마다 하루 호출 수를 세요(bus_quota). 한도를 넘으면 마지막 저장값을 보여 줘요.

create table if not exists public.bus_cache (
  key text primary key,
  data jsonb,
  fetched_at timestamptz not null default now()
);
alter table public.bus_cache enable row level security;
revoke all on public.bus_cache from anon, authenticated;

create table if not exists public.bus_quota (
  day date not null,
  kind text not null,
  calls int not null default 0,
  primary key (day, kind)
);
alter table public.bus_quota enable row level security;
revoke all on public.bus_quota from anon, authenticated;

create or replace function public.bus_take_call(p_kind text, p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Seoul')::date; c int;
begin
  if p_kind !~ '^[a-z]{1,4}:[a-z]{2,12}$' then return false; end if;
  insert into public.bus_quota (day, kind, calls) values (d, p_kind, 0) on conflict (day, kind) do nothing;
  select calls into c from public.bus_quota where day = d and kind = p_kind for update;
  if c >= p_limit then return false; end if;
  update public.bus_quota set calls = calls + 1 where day = d and kind = p_kind;
  delete from public.bus_quota where day < d - 30;
  if random() < 0.01 then delete from public.bus_cache where fetched_at < now() - interval '3 days'; end if;
  return true;
end $$;
revoke all on function public.bus_take_call(text, int) from public, anon, authenticated;
grant execute on function public.bus_take_call(text, int) to service_role;
