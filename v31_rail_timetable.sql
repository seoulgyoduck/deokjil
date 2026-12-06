-- v31: 레일포털(국가철도공단 철도산업정보센터) 열차 시각표 · 혼잡도
-- 서버 함수 supabase/functions/rail 이 레일포털 Open API 로 노선·요일별 시각표를 받아 rail_timetable 에 저장해요(2주마다 새로).
-- 화면(js/railtime.js)은 이걸로 열차별 운행시각표 · 역 시간표 · 시각표 예상 위치 · 다이어그램을 그려요.
-- 인증키는 함수 비밀값 KRIC_SERVICE_KEY 에만 있어요.

create table if not exists public.rail_timetable (
  line text not null,
  day smallint not null check (day in (7, 8, 9)),          -- 7 토요일 · 8 평일 · 9 휴일 (레일포털 dayCd)
  data jsonb not null,
  stations int not null default 0,
  trains int not null default 0,
  built_at timestamptz not null default now(),
  primary key (line, day)
);
alter table public.rail_timetable enable row level security;
drop policy if exists rail_timetable_read on public.rail_timetable;
create policy rail_timetable_read on public.rail_timetable for select to anon, authenticated using (true);
revoke insert, update, delete on public.rail_timetable from anon, authenticated;

-- 노선 구성(역 코드) · 혼잡도 · 받는 중 표시 같은 작은 저장
create table if not exists public.rail_cache (
  key text primary key,
  data jsonb,
  fetched_at timestamptz not null default now()
);
alter table public.rail_cache enable row level security;
revoke all on public.rail_cache from anon, authenticated;

-- 하루 호출 수 (레일포털 인증키 한도 지키기). p_n 번 쓰려고 할 때 실제로 쓸 수 있는 횟수를 돌려줘요.
create table if not exists public.rail_quota (
  day date primary key,
  calls int not null default 0
);
alter table public.rail_quota enable row level security;
revoke all on public.rail_quota from anon, authenticated;

create or replace function public.rail_take_calls(p_n int, p_limit int) returns int
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Seoul')::date; c int; g int;
begin
  insert into public.rail_quota (day, calls) values (d, 0) on conflict (day) do nothing;
  select calls into c from public.rail_quota where day = d for update;
  g := greatest(0, least(p_n, p_limit - c));
  if g > 0 then update public.rail_quota set calls = calls + g where day = d; end if;
  delete from public.rail_quota where day < d - 30;
  return g;
end $$;
revoke all on function public.rail_take_calls(int, int) from public, anon, authenticated;
grant execute on function public.rail_take_calls(int, int) to service_role;
