-- 덕질역 v26: 경기버스 도착 예정 기록 (경기버스 한눈에 협력 기능)
--   · gg-bus Edge Function이 도착정보를 조회할 때마다 그 시점의 "도착 예정" 정보를 남겨요. 실제 도착 기록이 아니에요.
--   · 브라우저는 이 표를 직접 못 읽고 못 써요(정책 없음). 함수가 서버 전용 키로만 읽고 써요. 31일 지난 기록은 함수가 지워요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create table if not exists public.bus_arrival_history (
  id bigserial primary key,
  route_id text not null check (char_length(route_id) <= 32),
  station_id text not null check (char_length(station_id) <= 32),
  station_order int not null,
  route_number text not null default '',
  destination text not null default '',
  status text not null default '',
  first jsonb,
  second jsonb,
  observed_at timestamptz not null default now()
);
create index if not exists bus_arrival_history_lookup on public.bus_arrival_history (route_id, station_id, station_order, observed_at desc);
create index if not exists bus_arrival_history_time on public.bus_arrival_history (observed_at);
alter table public.bus_arrival_history enable row level security;
revoke all on public.bus_arrival_history from anon, authenticated;
