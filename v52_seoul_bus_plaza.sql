-- v52 서울 버스 노선·정류장 (서울 열린데이터광장 busRteInfo, 인증키 seoul_open_key)
-- capital-bus 함수가 7일마다 통째로 받아 넣어요. 공공데이터포털 하루 1,000회 한도를 실시간 도착·위치에만 쓰려고요.
create table if not exists public.seoul_bus_stops (
  route_id text not null, sn int not null, node_id text, ars_id text, name text,
  lng double precision, lat double precision, synced_at timestamptz not null default now(),
  primary key (route_id, sn)
);
create index if not exists seoul_bus_stops_ars on public.seoul_bus_stops (ars_id);
create index if not exists seoul_bus_stops_node on public.seoul_bus_stops (node_id);
create table if not exists public.seoul_bus_routes (
  route_id text primary key, rte_nm text not null, n int, start_nm text, end_nm text, turn_sn int,
  synced_at timestamptz not null default now()
);
create index if not exists seoul_bus_routes_nm on public.seoul_bus_routes (rte_nm);
alter table public.seoul_bus_stops enable row level security;
alter table public.seoul_bus_routes enable row level security;
-- 정책 없음: 함수(service_role)만 읽고 써요.
