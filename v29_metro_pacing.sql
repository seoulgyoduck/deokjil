-- 덕질역 v29: 실시간 지하철 호출을 하루에 고르게 나눠 써요 (노선이 많아도 하루 1,000회 안에서)
--   · 호출 사이 간격 = (오늘 운행이 끝나는 새벽 1시까지 남은 시간) ÷ (오늘 남은 호출 수)
--     그 간격이 안 지났으면 서울 API를 부르지 않고 저장해 둔 자료를 다시 써요.
--   · p_force = true 는 아직 받은 자료가 하나도 없는 노선·역의 첫 호출이에요. 간격을 기다리지 않아요(남은 수만 봐요).
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v28 다음에 실행)

alter table public.metro_quota add column if not exists last_call timestamptz;

drop function if exists public.metro_take_call(int, text);
create or replace function public.metro_take_call(p_limit int, p_kind text default 'pos', p_force boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  kst timestamp := now() at time zone 'Asia/Seoul';
  d date := kst::date;
  day_end timestamp := case when extract(hour from kst) < 1 then d + interval '1 hour' else d + interval '25 hours' end;
  q public.metro_quota; gap double precision;
begin
  if p_kind not in ('pos', 'arr') then return false; end if;
  insert into public.metro_quota (day, kind, calls) values (d, p_kind, 0) on conflict (day, kind) do nothing;
  select * into q from public.metro_quota where day = d and kind = p_kind for update;
  if q.calls >= p_limit then return false; end if;
  gap := greatest(0, extract(epoch from (day_end - kst))) / greatest(1, p_limit - q.calls);
  if not p_force and q.last_call is not null and now() - q.last_call < make_interval(secs => gap) then return false; end if;
  update public.metro_quota set calls = calls + 1, last_call = now() where day = d and kind = p_kind;
  delete from public.metro_quota where day < d - 30;
  return true;
end $$;
revoke all on function public.metro_take_call(int, text, boolean) from public, anon, authenticated;
grant execute on function public.metro_take_call(int, text, boolean) to service_role;
