-- v50 🚉 역 스탬프 랠리 (js/stamp.js, #/stamp)
--  · 역 근처(300m, 좌표 어림 역은 800m)에서 지금 위치로 도장. 정확한 위치는 저장 안 함(역·시각만).
--  · 서버가 거리 다시 계산 · 바로 전 도장과 시속 300km 넘으면 거절 · 하루 20역 · 한 시간 8역 · 오차 500m 넘으면 거절.
--  · 수상한 값(오차 0, 소수점 4자리 이하 좌표)은 flag 'suspect' 로 운영진 센터에 표시.
--  · 새 역 +3P (reason 'stamp'). 환승역은 한 번에 지나는 노선 모두.
--  · 노선을 다 찍으면 완주 신청: 그 노선 역에서 들어오는 열차 사진 + 위치 확인 → 운영진 승인 → 배지 + 보너스(역 수×3, 최소 30P).
--  · 역 목록은 node tools/stamp_stations.js 로 만들어요(data/stamp-stations.json 과 같은 내용).
create table if not exists public.stamp_stations (
  id text primary key, name text not null, lat double precision not null, lng double precision not null,
  lines text[] not null default '{}', approx boolean not null default false
);
alter table public.stamp_stations enable row level security;
drop policy if exists stamp_stations_read on public.stamp_stations;
create policy stamp_stations_read on public.stamp_stations for select using (true);
grant select on public.stamp_stations to anon, authenticated;

create table if not exists public.stamp_visits (
  user_id uuid not null references auth.users(id) on delete cascade,
  station_id text not null references public.stamp_stations(id) on delete cascade,
  at timestamptz not null default now(),
  seq int not null default 1,
  dist int not null default 0,
  acc int not null default 0,
  flag text not null default '',
  primary key (user_id, station_id)
);
create index if not exists stamp_visits_at on public.stamp_visits (user_id, at desc);
create index if not exists stamp_visits_st on public.stamp_visits (station_id);
alter table public.stamp_visits enable row level security;   -- 읽기·쓰기는 함수로만

create table if not exists public.stamp_badges (
  user_id uuid not null references auth.users(id) on delete cascade,
  line text not null,
  status text not null default 'pending' check (status in ('pending', 'ok', 'no')),
  photo text not null default '',
  station_id text not null default '',
  dist int not null default 0,
  note text not null default '',
  reward int not null default 0,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (user_id, line)
);
alter table public.stamp_badges enable row level security;

create table if not exists public.stamp_bans (user_id uuid primary key references auth.users(id) on delete cascade, reason text not null default '', at timestamptz not null default now());
alter table public.stamp_bans enable row level security;

-- 거리(m)
create or replace function public.stamp_m(a1 double precision, o1 double precision, a2 double precision, o2 double precision) returns double precision
language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(power(sin(radians(a2 - a1) / 2), 2) + cos(radians(a1)) * cos(radians(a2)) * power(sin(radians(o2 - o1) / 2), 2)));
$$;

-- 노선별 역 수
create or replace function public.stamp_line_totals() returns table (line text, total int)
language sql stable security definer set search_path = public as $$
  select l, count(*)::int from public.stamp_stations, unnest(lines) l group by l;
$$;
grant execute on function public.stamp_line_totals() to anon, authenticated;

-- 가까운 역들 (반경 안, 가까운 순)
create or replace function public.stamp_near(p_lat double precision, p_lng double precision, p_acc double precision)
returns table (id text, name text, lines text[], dist int, ok boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.lines, round(public.stamp_m(p_lat, p_lng, s.lat, s.lng))::int d,
    public.stamp_m(p_lat, p_lng, s.lat, s.lng) <= (case when s.approx then 800 else 300 end) + least(greatest(p_acc, 0), 150)
  from public.stamp_stations s
  where s.lat between p_lat - 0.05 and p_lat + 0.05 and s.lng between p_lng - 0.06 and p_lng + 0.06
  order by 4 limit 5;
$$;
revoke all on function public.stamp_near(double precision, double precision, double precision) from public, anon, authenticated;

-- 도장 찍기
create or replace function public.stamp_take(p_lat double precision, p_lng double precision, p_acc double precision, p_station text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st record; lastv record; near jsonb; n int; spd double precision; fl text := '';
  done jsonb := '[]'::jsonb; l text; tot int; mine int; d0 timestamptz := date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
begin
  perform public.need_act();
  if exists (select 1 from public.stamp_bans where user_id = uid) then raise exception '스탬프 랠리를 이용할 수 없는 계정이에요. 문의 게시판으로 알려 주세요.'; end if;
  if p_lat is null or p_lng is null or p_lat not between 33 and 39 or p_lng not between 124 and 132 then raise exception '위치를 확인하지 못했어요.'; end if;
  if p_acc is null or p_acc > 500 then
    return jsonb_build_object('ok', false, 'why', 'acc', 'msg', format('위치 오차가 너무 커요(%sm). 출구 근처나 지상에서 다시 해 주세요.', coalesce(round(p_acc)::text, '?')));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'lines', x.lines, 'dist', x.dist, 'ok', x.ok) order by x.dist), '[]') into near
    from public.stamp_near(p_lat, p_lng, p_acc) x;
  select x.id, x.name, x.lines, x.dist into st from public.stamp_near(p_lat, p_lng, p_acc) x
    where x.ok and (p_station is null or x.id = p_station) order by x.dist limit 1;
  if st.id is null then
    return jsonb_build_object('ok', false, 'why', 'far', 'near', near,
      'msg', case when jsonb_array_length(near) = 0 then '근처에 스탬프 랠리 역이 없어요. (수도권 전철역만 있어요)'
        else format('가장 가까운 역은 %s역(%sm)이에요. 역 300m 안에서 찍어 주세요.', near->0->>'name', near->0->>'dist') end);
  end if;
  -- 고를 역이 여럿이면 물어봐요
  if p_station is null and (select count(*) from jsonb_array_elements(near) e where (e->>'ok')::boolean) > 1 then
    return jsonb_build_object('ok', false, 'why', 'choose', 'near', near, 'msg', '어느 역에서 찍을까요?');
  end if;
  if exists (select 1 from public.stamp_visits where user_id = uid and station_id = st.id) then
    return jsonb_build_object('ok', true, 'already', true, 'station', st.id, 'name', st.name, 'lines', st.lines);
  end if;
  perform pg_advisory_xact_lock(hashtext('stamp:' || uid::text));
  if (select count(*) from public.stamp_visits where user_id = uid and at >= d0) >= 20 then raise exception '오늘은 20역까지 찍을 수 있어요. 내일 또 만나요!'; end if;
  if (select count(*) from public.stamp_visits where user_id = uid and at > now() - interval '1 hour') >= 8 then raise exception '한 시간에 8역까지 찍을 수 있어요. 조금 뒤에 다시 해 주세요.'; end if;
  select v.at, s.lat, s.lng, s.name into lastv from public.stamp_visits v join public.stamp_stations s on s.id = v.station_id
    where v.user_id = uid order by v.at desc limit 1;
  if lastv.at is not null then
    spd := public.stamp_m(lastv.lat, lastv.lng, p_lat, p_lng) / 1000 / greatest(extract(epoch from now() - lastv.at) / 3600, 1.0 / 60);
    if spd > 300 then raise exception '바로 전 도장(%역)에서 너무 빨리 왔어요. 조금 뒤에 다시 해 주세요.', lastv.name; end if;
  end if;
  if p_acc < 1 or (round(p_lat::numeric, 4) = p_lat::numeric and round(p_lng::numeric, 4) = p_lng::numeric) then fl := 'suspect'; end if;
  select count(*) + 1 into n from public.stamp_visits where station_id = st.id;
  insert into public.stamp_visits (user_id, station_id, seq, dist, acc, flag) values (uid, st.id, n, st.dist, round(p_acc)::int, fl);
  perform public.add_points(uid, 3, 'stamp', 'stamp:' || st.id);
  foreach l in array st.lines loop
    select count(*) into tot from public.stamp_stations where l = any(lines);
    select count(*) into mine from public.stamp_visits v join public.stamp_stations s on s.id = v.station_id where v.user_id = uid and l = any(s.lines);
    if mine >= tot then done := done || to_jsonb(l); end if;
  end loop;
  return jsonb_build_object('ok', true, 'station', st.id, 'name', st.name, 'lines', st.lines, 'seq', n, 'at', now(), 'points', 3, 'completed', done);
end $$;
grant execute on function public.stamp_take(double precision, double precision, double precision, text) to authenticated;

-- 내 도장판
create or replace function public.stamp_my() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'visits', coalesce((select jsonb_agg(jsonb_build_object('station', station_id, 'at', at, 'seq', seq) order by at) from public.stamp_visits where user_id = auth.uid()), '[]'),
    'badges', coalesce((select jsonb_agg(jsonb_build_object('line', line, 'status', status, 'note', note, 'reward', reward, 'at', created_at, 'decided', decided_at)) from public.stamp_badges where user_id = auth.uid()), '[]'),
    'today', (select count(*) from public.stamp_visits where user_id = auth.uid() and at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'),
    'banned', exists (select 1 from public.stamp_bans where user_id = auth.uid()));
$$;
grant execute on function public.stamp_my() to authenticated;

-- 다른 회원 도장판 (날짜만)
create or replace function public.stamp_of(p_nick text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('userId', p.id, 'nick', p.nick,
    'visits', coalesce((select jsonb_agg(jsonb_build_object('station', station_id, 'at', to_char(at at time zone 'Asia/Seoul', 'YYYY-MM-DD'), 'seq', seq) order by at) from public.stamp_visits where user_id = p.id), '[]'),
    'badges', coalesce((select jsonb_agg(jsonb_build_object('line', line, 'status', status)) from public.stamp_badges where user_id = p.id and status = 'ok'), '[]'))
  from public.profiles p where p.nick = p_nick limit 1;
$$;
grant execute on function public.stamp_of(text) to anon, authenticated;

-- 순위 · 배지(완주 노선 수)
create or replace function public.stamp_ranking() returns table (user_id uuid, nick text, stations int, month int, lines int)
language sql stable security definer set search_path = public as $$
  select v.user_id, p.nick, count(*)::int,
    count(*) filter (where v.at >= date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')::int,
    (select count(*) from public.stamp_badges b where b.user_id = v.user_id and b.status = 'ok')::int
  from public.stamp_visits v join public.profiles p on p.id = v.user_id
  where not exists (select 1 from public.stamp_bans x where x.user_id = v.user_id)
  group by v.user_id, p.nick order by 3 desc, 4 desc limit 100;
$$;
grant execute on function public.stamp_ranking() to anon, authenticated;

create or replace function public.stamp_holders() returns table (user_id uuid, lines text[])
language sql stable security definer set search_path = public as $$
  select user_id, array_agg(line order by line) from public.stamp_badges where status = 'ok' group by user_id;
$$;
grant execute on function public.stamp_holders() to anon, authenticated;

-- 완주 신청: 노선 역을 다 찍었고, 지금 그 노선 역 근처에서 찍은 열차 사진
create or replace function public.stamp_claim(p_line text, p_photo text, p_lat double precision, p_lng double precision, p_acc double precision)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tot int; mine int; st record; b record;
begin
  perform public.need_act();
  if exists (select 1 from public.stamp_bans where user_id = uid) then raise exception '스탬프 랠리를 이용할 수 없는 계정이에요.'; end if;
  select count(*) into tot from public.stamp_stations where p_line = any(lines);
  if tot = 0 then raise exception '없는 노선이에요.'; end if;
  select count(*) into mine from public.stamp_visits v join public.stamp_stations s on s.id = v.station_id where v.user_id = uid and p_line = any(s.lines);
  if mine < tot then raise exception '%의 역을 아직 다 찍지 않았어요. (%/%)', p_line, mine, tot; end if;
  select * into b from public.stamp_badges where user_id = uid and line = p_line;
  if b.status in ('ok', 'pending') then raise exception '이미 신청했어요.'; end if;
  if coalesce(p_photo, '') !~ '^https://[a-z0-9.-]+\.supabase\.co/storage/v1/object/public/post-images/' or position(uid::text in p_photo) = 0 then raise exception '사진을 다시 올려 주세요.'; end if;
  if p_acc is null or p_acc > 500 then raise exception '위치 오차가 너무 커요. 지상이나 출구 근처에서 다시 해 주세요.'; end if;
  select x.id, x.dist into st from public.stamp_near(p_lat, p_lng, p_acc) x join public.stamp_stations s on s.id = x.id
    where x.ok and p_line = any(s.lines) order by x.dist limit 1;
  if st.id is null then raise exception '% 역 근처에서 신청해 주세요. (열차가 들어오는 모습을 그 자리에서 찍어요)', p_line; end if;
  insert into public.stamp_badges (user_id, line, status, photo, station_id, dist, created_at, note, decided_at)
  values (uid, p_line, 'pending', p_photo, st.id, st.dist, now(), '', null)
  on conflict (user_id, line) do update set status = 'pending', photo = excluded.photo, station_id = excluded.station_id, dist = excluded.dist, created_at = now(), note = '', decided_at = null;
  return jsonb_build_object('ok', true, 'station', st.id);
end $$;
grant execute on function public.stamp_claim(text, text, double precision, double precision, double precision) to authenticated;

-- 운영진: 완주 신청·수상한 도장
create or replace function public.stamp_admin() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 볼 수 있어요.'; end if;
  return jsonb_build_object(
    'claims', coalesce((select jsonb_agg(jsonb_build_object('userId', b.user_id, 'nick', p.nick, 'line', b.line, 'status', b.status, 'photo', b.photo, 'station', b.station_id, 'dist', b.dist,
        'at', b.created_at, 'note', b.note, 'decided', b.decided_at) order by b.status = 'pending' desc, b.created_at desc)
      from (select * from public.stamp_badges order by created_at desc limit 200) b left join public.profiles p on p.id = b.user_id), '[]'),
    'suspect', coalesce((select jsonb_agg(jsonb_build_object('userId', v.user_id, 'nick', p.nick, 'station', v.station_id, 'at', v.at, 'dist', v.dist, 'acc', v.acc, 'flag', v.flag) order by v.at desc)
      from (select * from public.stamp_visits where flag <> '' order by at desc limit 200) v left join public.profiles p on p.id = v.user_id), '[]'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('userId', v.user_id, 'nick', p.nick, 'station', v.station_id, 'at', v.at, 'dist', v.dist, 'acc', v.acc, 'flag', v.flag) order by v.at desc)
      from (select * from public.stamp_visits order by at desc limit 100) v left join public.profiles p on p.id = v.user_id), '[]'),
    'bans', coalesce((select jsonb_agg(jsonb_build_object('userId', x.user_id, 'nick', p.nick, 'reason', x.reason, 'at', x.at)) from public.stamp_bans x left join public.profiles p on p.id = x.user_id), '[]'),
    'stats', jsonb_build_object('visits', (select count(*) from public.stamp_visits), 'people', (select count(distinct user_id) from public.stamp_visits),
      'today', (select count(*) from public.stamp_visits where at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')));
end $$;
grant execute on function public.stamp_admin() to authenticated;

-- 운영진: 한 사람 도장 기록 전체(시각 포함)
create or replace function public.stamp_admin_user(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 볼 수 있어요.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('station', v.station_id, 'at', v.at, 'dist', v.dist, 'acc', v.acc, 'flag', v.flag) order by v.at)
    from public.stamp_visits v where v.user_id = p_uid), '[]');
end $$;
grant execute on function public.stamp_admin_user(uuid) to authenticated;

-- 운영진: 승인/거절
create or replace function public.stamp_review(p_uid uuid, p_line text, p_ok boolean, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare b record; tot int; give int := 0;
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  select * into b from public.stamp_badges where user_id = p_uid and line = p_line for update;
  if b.user_id is null then raise exception '신청을 찾을 수 없어요.'; end if;
  if b.status = 'ok' then raise exception '이미 승인했어요.'; end if;
  if p_ok then
    select count(*) into tot from public.stamp_stations where p_line = any(lines);
    give := greatest(30, tot * 3);
    perform public.add_points(p_uid, give, 'stamp', 'stamp-line:' || p_line);
  end if;
  update public.stamp_badges set status = case when p_ok then 'ok' else 'no' end, note = left(coalesce(p_note, ''), 200), reward = give, decided_at = now()
    where user_id = p_uid and line = p_line;
  perform public.notify(p_uid, 'system', '운영진', case when p_ok then format('🚉 %s 완주 배지를 받았어요! +%sP', p_line, give)
    else format('🚉 %s 완주 신청이 반려됐어요. %s', p_line, coalesce(p_note, '')) end, '#/stamp');
  return jsonb_build_object('ok', true, 'reward', give);
end $$;
grant execute on function public.stamp_review(uuid, text, boolean, text) to authenticated;

-- 운영진: 도장 하나 지우기 / 한 사람 모두 지우기(+포인트 회수, 이용 막기)
create or replace function public.stamp_wipe(p_uid uuid, p_station text default null, p_ban boolean default false, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int := 0; back int := 0;
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  if p_station is not null then
    delete from public.stamp_visits where user_id = p_uid and station_id = p_station; get diagnostics n = row_count;
    if n > 0 then perform public.add_points(p_uid, -3, 'stamp', 'stamp-del:' || p_station); end if;
    return jsonb_build_object('ok', true, 'removed', n);
  end if;
  select coalesce(sum(delta), 0) into back from public.point_log where user_id = p_uid and reason = 'stamp';
  delete from public.stamp_visits where user_id = p_uid; get diagnostics n = row_count;
  delete from public.stamp_badges where user_id = p_uid;
  if back > 0 then perform public.add_points(p_uid, -back, 'stamp', 'stamp-wipe'); end if;
  if p_ban then insert into public.stamp_bans (user_id, reason) values (p_uid, left(coalesce(p_reason, ''), 200)) on conflict (user_id) do update set reason = excluded.reason, at = now(); end if;
  perform public.notify(p_uid, 'system', '운영진', format('🚉 스탬프 랠리 기록이 운영진 확인으로 지워졌어요. %s', coalesce(p_reason, '')), '#/stamp');
  return jsonb_build_object('ok', true, 'removed', n, 'points', back);
end $$;
grant execute on function public.stamp_wipe(uuid, text, boolean, text) to authenticated;

create or replace function public.stamp_unban(p_uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  delete from public.stamp_bans where user_id = p_uid;
end $$;
grant execute on function public.stamp_unban(uuid) to authenticated;

-- 신고 종류에 'stamp'(회원 도장판) 추가
alter table public.content_reports drop constraint if exists content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check (kind in ('post', 'comment', 'user', 'market', 'formation', 'stamp'));
create or replace function public.content_report(p_kind text, p_id text, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  if p_kind not in ('post', 'comment', 'user', 'market', 'formation', 'stamp') then raise exception '잘못된 요청이에요.'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception '신고 이유를 골라 주세요.'; end if;
  if (select count(*) from public.content_reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception '오늘은 신고를 너무 많이 했어요.';
  end if;
  insert into public.content_reports (kind, target_id, reporter_id, reporter_nick, reason, note)
  values (p_kind, p_id, auth.uid(), (select nick from public.profiles where id = auth.uid()), left(p_reason, 40), left(coalesce(p_note, ''), 500))
  on conflict (kind, target_id, reporter_id) do nothing;
  if not found then raise exception '이미 신고했어요. 운영진이 확인할 거예요.'; end if;
end $$;
grant execute on function public.content_report(text, text, text, text) to authenticated;

-- 역 목록 (tools/stamp_stations.js 가 만든 것)
insert into public.stamp_stations (id, name, lat, lng, lines, approx) values
('연천', '연천', 38.10048, 127.07368, array['1호선'], false),
('전곡', '전곡', 38.02404, 127.07191, array['1호선'], false),
('청산', '청산', 37.99514, 127.0741, array['1호선'], false),
('소요산', '소요산', 37.94861, 127.06101, array['1호선'], false),
('동두천', '동두천', 37.92757, 127.05482, array['1호선'], false),
('보산', '보산', 37.91427, 127.05713, array['1호선'], false),
('동두천중앙', '동두천중앙', 37.90182, 127.05653, array['1호선'], false),
('지행', '지행', 37.89236, 127.05573, array['1호선'], false),
('덕정', '덕정', 37.84322, 127.06151, array['1호선'], false),
('덕계', '덕계', 37.81876, 127.05668, array['1호선'], false),
('양주', '양주', 37.77428, 127.04472, array['1호선'], false),
('녹양', '녹양', 37.75942, 127.04227, array['1호선'], false),
('가능', '가능', 37.74836, 127.04425, array['1호선'], false),
('의정부', '의정부', 37.73873, 127.04589, array['1호선'], false),
('회룡', '회룡', 37.72505, 127.04679, array['1호선'], false),
('망월사', '망월사', 37.7105, 127.04736, array['1호선'], false),
('도봉산', '도봉산', 37.6896, 127.04605, array['1호선','7호선'], false),
('도봉', '도봉', 37.67944, 127.04552, array['1호선'], false),
('방학', '방학', 37.66747, 127.0443, array['1호선'], false),
('창동', '창동', 37.65331, 127.0483, array['1호선','4호선'], false),
('녹천', '녹천', 37.6446, 127.05141, array['1호선'], false),
('월계', '월계', 37.63311, 127.05884, array['1호선'], false),
('광운대', '광운대', 37.6239, 127.062, array['1호선','경춘선'], false),
('석계', '석계', 37.61521, 127.06559, array['1호선','6호선'], false),
('신이문', '신이문', 37.60183, 127.06735, array['1호선'], false),
('외대앞', '외대앞', 37.59616, 127.06357, array['1호선'], false),
('회기', '회기', 37.5898, 127.05794, array['1호선','경의중앙선','경춘선'], false),
('청량리', '청량리', 37.58054, 127.04808, array['1호선','경의중앙선','경춘선','수인분당선'], false),
('제기동', '제기동', 37.57812, 127.0349, array['1호선'], false),
('신설동', '신설동', 37.57612, 127.02471, array['1호선','2호선','우이신설선'], false),
('동묘앞', '동묘앞', 37.57326, 127.01646, array['1호선','6호선'], false),
('동대문', '동대문', 37.57165, 127.01069, array['1호선','4호선'], false),
('종로5가', '종로5가', 37.57097, 127.0019, array['1호선'], false),
('종로3가', '종로3가', 37.57043, 126.9921, array['1호선','3호선','5호선'], false),
('종각', '종각', 37.5702, 126.98312, array['1호선'], false),
('서울', '서울', 37.55671, 126.97139, array['1호선','4호선','경의중앙선','공항철도'], false),
('남영', '남영', 37.5406, 126.97117, array['1호선'], false),
('용산', '용산', 37.52991, 126.9648, array['1호선','경의중앙선'], false),
('노량진', '노량진', 37.51407, 126.94167, array['1호선','9호선'], false),
('대방', '대방', 37.51339, 126.92641, array['1호선'], false),
('신길', '신길', 37.51702, 126.91774, array['1호선','5호선'], false),
('영등포', '영등포', 37.51576, 126.90741, array['1호선'], false),
('신도림', '신도림', 37.50898, 126.89151, array['1호선','2호선'], false),
('구로', '구로', 37.50318, 126.88204, array['1호선'], false),
('구일', '구일', 37.49597, 126.8692, array['1호선'], false),
('개봉', '개봉', 37.4947, 126.8585, array['1호선'], false),
('오류동', '오류동', 37.4944, 126.84455, array['1호선'], false),
('온수', '온수', 37.49227, 126.8234, array['1호선','7호선'], false),
('역곡', '역곡', 37.48514, 126.81162, array['1호선'], false),
('소사', '소사', 37.48275, 126.79565, array['1호선','서해선'], false),
('부천', '부천', 37.48407, 126.78278, array['1호선'], false),
('중동', '중동', 37.48666, 126.76447, array['1호선'], false),
('송내', '송내', 37.48763, 126.75305, array['1호선'], false),
('부개', '부개', 37.48848, 126.74055, array['1호선'], false),
('부평', '부평', 37.48946, 126.72458, array['1호선'], false),
('백운', '백운', 37.4833, 126.70718, array['1호선'], false),
('동암', '동암', 37.47084, 126.70302, array['1호선'], false),
('간석', '간석', 37.46469, 126.69341, array['1호선'], false),
('주안', '주안', 37.46504, 126.6807, array['1호선'], false),
('도화', '도화', 37.46615, 126.66846, array['1호선'], false),
('제물포', '제물포', 37.46681, 126.65717, array['1호선'], false),
('도원', '도원', 37.4686, 126.64282, array['1호선'], false),
('동인천', '동인천', 37.47541, 126.6326, array['1호선'], false),
('인천', '인천', 37.47636, 126.61742, array['1호선','수인분당선'], false),
('가산디지털단지', '가산디지털단지', 37.48157, 126.88263, array['1호선','7호선'], false),
('독산', '독산', 37.46599, 126.88951, array['1호선'], false),
('금천구청', '금천구청', 37.45576, 126.89434, array['1호선'], false),
('석수', '석수', 37.43516, 126.90223, array['1호선'], false),
('관악', '관악', 37.41958, 126.90848, array['1호선'], false),
('안양', '안양', 37.40193, 126.92265, array['1호선'], false),
('명학', '명학', 37.38444, 126.93558, array['1호선'], false),
('금정', '금정', 37.37196, 126.94341, array['1호선','4호선'], false),
('군포', '군포', 37.35373, 126.94852, array['1호선'], false),
('당정', '당정', 37.34338, 126.94839, array['1호선'], false),
('의왕', '의왕', 37.32065, 126.9481, array['1호선'], false),
('성균관대', '성균관대', 37.30034, 126.97086, array['1호선'], false),
('화서', '화서', 37.28399, 126.98958, array['1호선'], false),
('수원', '수원', 37.26608, 126.99923, array['1호선','수인분당선'], false),
('세류', '세류', 37.2441, 127.01377, array['1호선'], false),
('병점', '병점', 37.20682, 127.03327, array['1호선'], false),
('세마', '세마', 37.18729, 127.04328, array['1호선'], false),
('오산대', '오산대', 37.1694, 127.06308, array['1호선'], false),
('오산', '오산', 37.14547, 127.06671, array['1호선'], false),
('진위', '진위', 37.10977, 127.06234, array['1호선'], false),
('송탄', '송탄', 37.07538, 127.0544, array['1호선'], false),
('서정리', '서정리', 37.05646, 127.05284, array['1호선'], false),
('평택지제', '평택지제', 37.01882, 127.07027, array['1호선'], false),
('평택', '평택', 36.99582, 127.08254, array['1호선'], false),
('성환', '성환', 36.91578, 127.12701, array['1호선'], false),
('직산', '직산', 36.87092, 127.14377, array['1호선'], false),
('두정', '두정', 36.83379, 127.1489, array['1호선'], false),
('천안', '천안', 36.81024, 127.14642, array['1호선'], false),
('봉명', '봉명', 36.80158, 127.13632, array['1호선'], false),
('쌍용', '쌍용', 36.79375, 127.12136, array['1호선'], false),
('아산', '아산', 36.79219, 127.10438, array['1호선'], false),
('탕정', '탕정', 36.78827, 127.08445, array['1호선'], false),
('배방', '배방', 36.77754, 127.05275, array['1호선'], false),
('온양온천', '온양온천', 36.78042, 127.00371, array['1호선'], false),
('신창', '신창', 36.76921, 126.95013, array['1호선'], false),
('광명', '광명', 37.4162, 126.88482, array['1호선'], false),
('서동탄', '서동탄', 37.19568, 127.05189, array['1호선'], false),
('시청', '시청', 37.56521, 126.97721, array['2호선'], false),
('을지로입구', '을지로입구', 37.566, 126.98257, array['2호선'], false),
('을지로3가', '을지로3가', 37.56629, 126.99087, array['2호선'], false),
('을지로4가', '을지로4가', 37.56661, 126.99762, array['2호선','5호선'], false),
('동대문역사문화공원', '동대문역사문화공원', 37.56468, 127.00533, array['2호선','4호선','5호선'], false),
('신당', '신당', 37.56617, 127.01616, array['2호선','6호선'], false),
('상왕십리', '상왕십리', 37.56444, 127.02932, array['2호선'], false),
('왕십리', '왕십리', 37.56197, 127.03726, array['2호선','5호선','경의중앙선','수인분당선'], false),
('한양대', '한양대', 37.55576, 127.04366, array['2호선'], false),
('뚝섬', '뚝섬', 37.54718, 127.04741, array['2호선'], false),
('성수', '성수', 37.54463, 127.05598, array['2호선'], false),
('건대입구', '건대입구', 37.54041, 127.06923, array['2호선','7호선'], false),
('구의', '구의', 37.53716, 127.08621, array['2호선'], false),
('강변', '강변', 37.53516, 127.09468, array['2호선'], false),
('잠실나루', '잠실나루', 37.52069, 127.10384, array['2호선'], false),
('잠실', '잠실', 37.51465, 127.10427, array['2호선','8호선'], false),
('잠실새내', '잠실새내', 37.51165, 127.08622, array['2호선'], false),
('종합운동장', '종합운동장', 37.51116, 127.07692, array['2호선','9호선'], false),
('삼성', '삼성', 37.50883, 127.0632, array['2호선'], false),
('선릉', '선릉', 37.50448, 127.04894, array['2호선','수인분당선'], false),
('역삼', '역삼', 37.50066, 127.03643, array['2호선'], false),
('강남', '강남', 37.49805, 127.02795, array['2호선','신분당선'], false),
('교대', '교대', 37.49396, 127.01443, array['2호선','3호선'], false),
('서초', '서초', 37.49191, 127.00768, array['2호선'], false),
('방배', '방배', 37.48147, 126.99763, array['2호선'], false),
('사당', '사당', 37.47654, 126.98163, array['2호선','4호선'], false),
('낙성대', '낙성대', 37.47713, 126.96358, array['2호선'], false),
('서울대입구', '서울대입구', 37.48123, 126.95274, array['2호선'], false),
('봉천', '봉천', 37.48242, 126.9417, array['2호선'], false),
('신림', '신림', 37.48422, 126.92957, array['2호선'], false),
('신대방', '신대방', 37.4876, 126.91348, array['2호선'], false),
('구로디지털단지', '구로디지털단지', 37.48529, 126.90146, array['2호선'], false),
('대림', '대림', 37.49298, 126.897, array['2호선','7호선'], false),
('문래', '문래', 37.51799, 126.89477, array['2호선'], false),
('영등포구청', '영등포구청', 37.52421, 126.89502, array['2호선','5호선'], false),
('당산', '당산', 37.53384, 126.90222, array['2호선','9호선'], false),
('합정', '합정', 37.54903, 126.91355, array['2호선','6호선'], false),
('홍대입구', '홍대입구', 37.55675, 126.92364, array['2호선','경의중앙선','공항철도'], false),
('신촌', '신촌', 37.55515, 126.93689, array['2호선','경의중앙선'], false),
('이대', '이대', 37.55673, 126.9459, array['2호선'], false),
('아현', '아현', 37.55741, 126.95608, array['2호선'], false),
('충정로', '충정로', 37.56006, 126.96278, array['2호선','5호선'], false),
('용답', '용답', 37.56207, 127.05088, array['2호선'], false),
('신답', '신답', 37.56985, 127.04705, array['2호선'], false),
('용두', '용두', 37.57401, 127.03811, array['2호선'], false),
('도림천', '도림천', 37.51456, 126.88259, array['2호선'], false),
('양천구청', '양천구청', 37.51233, 126.86559, array['2호선'], false),
('신정네거리', '신정네거리', 37.52022, 126.85285, array['2호선'], false),
('까치산', '까치산', 37.5322, 126.84645, array['2호선','5호선'], false),
('대화', '대화', 37.67588, 126.74776, array['3호선'], false),
('주엽', '주엽', 37.67014, 126.76123, array['3호선'], false),
('정발산', '정발산', 37.65971, 126.77325, array['3호선'], false),
('마두', '마두', 37.65219, 126.77764, array['3호선'], false),
('백석', '백석', 37.64297, 126.78811, array['3호선'], false),
('대곡', '대곡', 37.63163, 126.8098, array['3호선','경의중앙선','서해선'], false),
('화정', '화정', 37.63471, 126.8325, array['3호선'], false),
('원당', '원당', 37.6531, 126.84289, array['3호선'], false),
('원흥', '원흥', 37.65071, 126.87324, array['3호선'], false),
('삼송', '삼송', 37.6531, 126.89556, array['3호선'], false),
('지축', '지축', 37.64815, 126.91375, array['3호선'], false),
('구파발', '구파발', 37.63661, 126.91883, array['3호선'], false),
('연신내', '연신내', 37.6193, 126.92096, array['3호선','6호선'], false),
('불광', '불광', 37.61092, 126.9295, array['3호선','6호선'], false),
('녹번', '녹번', 37.60088, 126.93576, array['3호선'], false),
('홍제', '홍제', 37.58885, 126.94409, array['3호선'], false),
('무악재', '무악재', 37.58266, 126.95013, array['3호선'], false),
('독립문', '독립문', 37.57453, 126.9579, array['3호선'], false),
('경복궁', '경복궁', 37.57584, 126.97358, array['3호선'], false),
('안국', '안국', 37.57656, 126.98547, array['3호선'], false),
('충무로', '충무로', 37.56138, 126.99417, array['3호선','4호선'], false),
('동대입구', '동대입구', 37.55906, 127.00527, array['3호선'], false),
('약수', '약수', 37.55455, 127.01086, array['3호선','6호선'], false),
('금호', '금호', 37.54827, 127.01578, array['3호선'], false),
('옥수', '옥수', 37.54165, 127.0173, array['3호선','경의중앙선'], false),
('압구정', '압구정', 37.52617, 127.0285, array['3호선'], false),
('신사', '신사', 37.51644, 127.02025, array['3호선','신분당선'], false),
('잠원', '잠원', 37.51299, 127.01161, array['3호선'], false),
('고속터미널', '고속터미널', 37.50593, 127.00404, array['3호선','7호선','9호선'], false),
('남부터미널', '남부터미널', 37.48494, 127.01629, array['3호선'], false),
('양재', '양재', 37.48445, 127.0341, array['3호선','신분당선'], false),
('매봉', '매봉', 37.48711, 127.04691, array['3호선'], false),
('도곡', '도곡', 37.49091, 127.05539, array['3호선','수인분당선'], false),
('대치', '대치', 37.4946, 127.06345, array['3호선'], false),
('학여울', '학여울', 37.49679, 127.07086, array['3호선'], false),
('대청', '대청', 37.49361, 127.07953, array['3호선'], false),
('일원', '일원', 37.48389, 127.08416, array['3호선'], false),
('수서', '수서', 37.48763, 127.10112, array['3호선','수인분당선'], false),
('가락시장', '가락시장', 37.49232, 127.1177, array['3호선','8호선'], false),
('경찰병원', '경찰병원', 37.49575, 127.1242, array['3호선'], false),
('오금', '오금', 37.50223, 127.1277, array['3호선','5호선'], false),
('진접', '진접', 37.72047, 127.20317, array['4호선'], false),
('오남', '오남', 37.70541, 127.19164, array['4호선'], false),
('별내별가람', '별내별가람', 37.66783, 127.11617, array['4호선'], false),
('불암산', '불암산', 37.67009, 127.079, array['4호선'], false),
('상계', '상계', 37.66058, 127.0732, array['4호선'], false),
('노원', '노원', 37.65627, 127.06318, array['4호선','7호선'], false),
('쌍문', '쌍문', 37.64827, 127.03438, array['4호선'], false),
('수유', '수유', 37.63773, 127.02537, array['4호선'], false),
('미아', '미아', 37.62644, 127.02615, array['4호선'], false),
('미아사거리', '미아사거리', 37.61328, 127.03008, array['4호선'], false),
('길음', '길음', 37.60339, 127.02505, array['4호선'], false),
('성신여대입구', '성신여대입구', 37.59288, 127.01691, array['4호선','우이신설선'], false),
('한성대입구', '한성대입구', 37.58838, 127.00595, array['4호선'], false),
('혜화', '혜화', 37.58212, 127.00193, array['4호선'], false),
('명동', '명동', 37.56095, 126.98627, array['4호선'], false),
('회현', '회현', 37.5587, 126.97835, array['4호선'], false),
('숙대입구', '숙대입구', 37.54478, 126.9721, array['4호선'], false),
('삼각지', '삼각지', 37.53556, 126.974, array['4호선','6호선'], false),
('신용산', '신용산', 37.52909, 126.96788, array['4호선'], false),
('이촌', '이촌', 37.52919, 126.96798, array['4호선','경의중앙선'], false),
('동작', '동작', 37.50357, 126.98017, array['4호선','9호선'], false),
('총신대입구', '총신대입구', 37.48752, 126.98231, array['4호선'], false),
('남태령', '남태령', 37.46434, 126.98908, array['4호선'], false),
('선바위', '선바위', 37.45185, 127.00216, array['4호선'], false),
('경마공원', '경마공원', 37.44399, 127.0079, array['4호선'], false),
('대공원', '대공원', 37.43572, 127.00647, array['4호선'], false),
('과천', '과천', 37.43281, 126.9964, array['4호선'], false),
('정부과천청사', '정부과천청사', 37.42645, 126.9898, array['4호선'], false),
('인덕원', '인덕원', 37.4019, 126.97672, array['4호선'], false),
('평촌', '평촌', 37.39435, 126.96388, array['4호선'], false),
('범계', '범계', 37.38978, 126.95075, array['4호선'], false),
('산본', '산본', 37.35802, 126.93297, array['4호선'], false),
('수리산', '수리산', 37.3503, 126.92554, array['4호선'], false),
('대야미', '대야미', 37.3283, 126.91716, array['4호선'], false),
('반월', '반월', 37.31224, 126.90368, array['4호선'], false),
('상록수', '상록수', 37.30284, 126.86653, array['4호선'], false),
('한대앞', '한대앞', 37.30969, 126.85366, array['4호선','수인분당선'], false),
('중앙', '중앙', 37.31605, 126.83853, array['4호선','수인분당선'], false),
('고잔', '고잔', 37.31682, 126.82309, array['4호선','수인분당선'], false),
('초지', '초지', 37.32008, 126.80805, array['4호선','수인분당선','서해선'], false),
('안산', '안산', 37.32701, 126.78875, array['4호선','수인분당선'], false),
('신길온천', '신길온천', 37.33749, 126.76731, array['4호선','수인분당선'], false),
('정왕', '정왕', 37.35182, 126.74284, array['4호선','수인분당선'], false),
('오이도', '오이도', 37.36177, 126.73844, array['4호선','수인분당선'], false),
('방화', '방화', 37.57767, 126.81282, array['5호선'], false),
('개화산', '개화산', 37.57246, 126.80684, array['5호선'], false),
('김포공항', '김포공항', 37.56212, 126.80406, array['5호선','9호선','공항철도','서해선'], false),
('송정', '송정', 37.5612, 126.81205, array['5호선'], false),
('마곡', '마곡', 37.55865, 126.83769, array['5호선'], false),
('발산', '발산', 37.55869, 126.83763, array['5호선'], false),
('우장산', '우장산', 37.54886, 126.83633, array['5호선'], false),
('화곡', '화곡', 37.54158, 126.84044, array['5호선'], false),
('신정', '신정', 37.525, 126.85618, array['5호선'], false),
('목동', '목동', 37.52609, 126.8643, array['5호선'], false),
('오목교', '오목교', 37.52456, 126.87505, array['5호선'], false),
('양평', '양평', 37.52561, 126.88618, array['5호선'], false),
('영등포시장', '영등포시장', 37.52276, 126.90514, array['5호선'], false),
('여의도', '여의도', 37.52174, 126.92417, array['5호선','9호선'], false),
('여의나루', '여의나루', 37.52705, 126.93281, array['5호선'], false),
('마포', '마포', 37.53972, 126.94604, array['5호선'], false),
('공덕', '공덕', 37.54271, 126.95163, array['5호선','6호선','경의중앙선','공항철도'], false),
('애오개', '애오개', 37.55359, 126.95673, array['5호선'], false),
('서대문', '서대문', 37.56581, 126.96664, array['5호선'], false),
('광화문', '광화문', 37.57164, 126.97657, array['5호선'], false),
('청구', '청구', 37.56024, 127.01379, array['5호선','6호선'], false),
('신금호', '신금호', 37.5545, 127.0204, array['5호선'], false),
('행당', '행당', 37.5573, 127.02948, array['5호선'], false),
('마장', '마장', 37.56607, 127.04292, array['5호선'], false),
('답십리', '답십리', 37.56683, 127.05266, array['5호선'], false),
('장한평', '장한평', 37.56144, 127.0646, array['5호선'], false),
('군자', '군자', 37.55715, 127.07948, array['5호선','7호선'], false),
('아차산', '아차산', 37.55201, 127.08961, array['5호선'], false),
('광나루', '광나루', 37.5453, 127.10348, array['5호선'], false),
('천호', '천호', 37.53857, 127.12354, array['5호선','8호선'], false),
('강동', '강동', 37.53581, 127.13249, array['5호선'], false),
('길동', '길동', 37.53802, 127.14008, array['5호선'], false),
('굽은다리', '굽은다리', 37.54544, 127.14284, array['5호선'], false),
('명일', '명일', 37.55132, 127.144, array['5호선'], false),
('고덕', '고덕', 37.555, 127.15421, array['5호선'], false),
('상일동', '상일동', 37.55671, 127.16638, array['5호선'], false),
('강일', '강일', 37.55752, 127.17602, array['5호선'], false),
('미사', '미사', 37.56309, 127.19295, array['5호선'], false),
('하남풍산', '하남풍산', 37.5522, 127.2039, array['5호선'], false),
('하남시청', '하남시청', 37.54172, 127.2069, array['5호선'], false),
('하남검단산', '하남검단산', 37.53973, 127.22343, array['5호선'], false),
('둔촌동', '둔촌동', 37.52779, 127.13622, array['5호선'], false),
('올림픽공원', '올림픽공원', 37.51622, 127.13096, array['5호선','9호선'], false),
('방이', '방이', 37.50875, 127.12605, array['5호선'], false),
('개롱', '개롱', 37.4981, 127.13482, array['5호선'], false),
('거여', '거여', 37.49321, 127.14398, array['5호선'], false),
('마천', '마천', 37.49497, 127.15278, array['5호선'], false),
('응암', '응암', 37.59859, 126.91558, array['6호선'], false),
('새절', '새절', 37.59115, 126.91361, array['6호선'], false),
('증산', '증산', 37.58399, 126.90978, array['6호선'], false),
('디지털미디어시티', '디지털미디어시티', 37.57796, 126.90042, array['6호선','경의중앙선','공항철도'], false),
('월드컵경기장', '월드컵경기장', 37.56944, 126.89908, array['6호선'], false),
('마포구청', '마포구청', 37.56353, 126.90336, array['6호선'], false),
('망원', '망원', 37.55603, 126.91013, array['6호선'], false),
('상수', '상수', 37.5477, 126.92292, array['6호선'], false),
('광흥창', '광흥창', 37.54746, 126.93197, array['6호선'], false),
('대흥', '대흥', 37.54773, 126.94221, array['6호선'], false),
('효창공원앞', '효창공원앞', 37.53928, 126.96135, array['6호선','경의중앙선'], false),
('녹사평', '녹사평', 37.53469, 126.98665, array['6호선'], false),
('이태원', '이태원', 37.53448, 126.99437, array['6호선'], false),
('한강진', '한강진', 37.53956, 127.00173, array['6호선'], false),
('버티고개', '버티고개', 37.54793, 127.00695, array['6호선'], false),
('창신', '창신', 37.57977, 127.01525, array['6호선'], false),
('보문', '보문', 37.58551, 127.01939, array['6호선','우이신설선'], false),
('안암', '안암', 37.58626, 127.02903, array['6호선'], false),
('고려대', '고려대', 37.59034, 127.03626, array['6호선'], false),
('월곡', '월곡', 37.60192, 127.04149, array['6호선'], false),
('상월곡', '상월곡', 37.60639, 127.04851, array['6호선'], false),
('돌곶이', '돌곶이', 37.61052, 127.05642, array['6호선'], false),
('태릉입구', '태릉입구', 37.61732, 127.07474, array['6호선','7호선'], false),
('화랑대', '화랑대', 37.61988, 127.08411, array['6호선'], false),
('봉화산', '봉화산', 37.61743, 127.09123, array['6호선'], false),
('신내', '신내', 37.61286, 127.10328, array['6호선','경춘선'], false),
('역촌', '역촌', 37.60605, 126.92276, array['6호선'], false),
('독바위', '독바위', 37.61841, 126.93304, array['6호선'], false),
('구산', '구산', 37.6112, 126.91725, array['6호선'], false),
('장암', '장암', 37.70015, 127.05313, array['7호선'], false),
('수락산', '수락산', 37.6778, 127.05531, array['7호선'], false),
('마들', '마들', 37.66499, 127.0577, array['7호선'], false),
('중계', '중계', 37.64505, 127.06408, array['7호선'], false),
('하계', '하계', 37.63636, 127.068, array['7호선'], false),
('공릉', '공릉', 37.62564, 127.07297, array['7호선'], false),
('먹골', '먹골', 37.61064, 127.07772, array['7호선'], false),
('중화', '중화', 37.6026, 127.07925, array['7호선'], false),
('상봉', '상봉', 37.59675, 127.08555, array['7호선','경의중앙선','경춘선'], false),
('면목', '면목', 37.58867, 127.0875, array['7호선'], false),
('사가정', '사가정', 37.58091, 127.0885, array['7호선'], false),
('용마산', '용마산', 37.57375, 127.0868, array['7호선'], false),
('중곡', '중곡', 37.56588, 127.08429, array['7호선'], false),
('어린이대공원', '어린이대공원', 37.54796, 127.07465, array['7호선'], false),
('뚝섬유원지', '뚝섬유원지', 37.53156, 127.06671, array['7호선'], false),
('청담', '청담', 37.5191, 127.05185, array['7호선'], false),
('강남구청', '강남구청', 37.51657, 127.04157, array['7호선','수인분당선'], false),
('학동', '학동', 37.51426, 127.03174, array['7호선'], false),
('논현', '논현', 37.51111, 127.02138, array['7호선','신분당선'], false),
('반포', '반포', 37.50817, 127.01172, array['7호선'], false),
('내방', '내방', 37.48764, 126.99354, array['7호선'], false),
('이수', '이수', 37.48526, 126.98177, array['7호선'], false),
('남성', '남성', 37.48469, 126.97111, array['7호선'], false),
('숭실대입구', '숭실대입구', 37.49626, 126.95365, array['7호선'], false),
('상도', '상도', 37.50279, 126.94795, array['7호선'], false),
('장승배기', '장승배기', 37.50485, 126.93903, array['7호선'], false),
('신대방삼거리', '신대방삼거리', 37.49972, 126.92822, array['7호선'], false),
('보라매', '보라매', 37.50031, 126.92049, array['7호선'], false),
('신풍', '신풍', 37.50011, 126.90981, array['7호선'], false),
('남구로', '남구로', 37.48618, 126.88737, array['7호선'], false),
('철산', '철산', 37.47616, 126.86822, array['7호선'], false),
('광명사거리', '광명사거리', 37.47927, 126.85485, array['7호선'], false),
('천왕', '천왕', 37.4867, 126.83868, array['7호선'], false),
('까치울', '까치울', 37.50624, 126.81095, array['7호선'], false),
('부천종합운동장', '부천종합운동장', 37.50585, 126.7975, array['7호선','서해선'], false),
('춘의', '춘의', 37.50365, 126.78707, array['7호선'], false),
('신중동', '신중동', 37.50308, 126.77616, array['7호선'], false),
('부천시청', '부천시청', 37.50461, 126.76356, array['7호선'], false),
('상동', '상동', 37.50577, 126.75308, array['7호선'], false),
('삼산체육관', '삼산체육관', 37.50643, 126.74208, array['7호선'], false),
('굴포천', '굴포천', 37.50695, 126.73148, array['7호선'], false),
('부평구청', '부평구청', 37.50752, 126.72136, array['7호선'], false),
('산곡', '산곡', 37.50855, 126.70351, array['7호선'], false),
('석남', '석남', 37.50721, 126.6763, array['7호선'], false),
('별내', '별내', 37.64222, 127.12721, array['8호선','경춘선'], false),
('다산', '다산', 37.62437, 127.1498, array['8호선'], false),
('동구릉', '동구릉', 37.61056, 127.13506, array['8호선'], false),
('구리', '구리', 37.60256, 127.14073, array['8호선','경의중앙선'], false),
('장자호수공원', '장자호수공원', 37.58722, 127.13793, array['8호선'], false),
('암사역사공원', '암사역사공원', 37.55717, 127.13756, array['8호선'], false),
('암사', '암사', 37.55013, 127.12752, array['8호선'], false),
('강동구청', '강동구청', 37.53035, 127.12046, array['8호선'], false),
('몽촌토성', '몽촌토성', 37.51769, 127.11274, array['8호선'], false),
('석촌', '석촌', 37.5054, 127.10699, array['8호선','9호선'], false),
('송파', '송파', 37.49978, 127.11212, array['8호선'], false),
('문정', '문정', 37.48593, 127.12247, array['8호선'], false),
('장지', '장지', 37.47861, 127.12623, array['8호선'], false),
('복정', '복정', 37.47102, 127.12675, array['8호선','수인분당선'], false),
('남위례', '남위례', 37.46284, 127.13905, array['8호선'], false),
('산성', '산성', 37.45689, 127.14993, array['8호선'], false),
('남한산성입구', '남한산성입구', 37.45157, 127.15985, array['8호선'], false),
('단대오거리', '단대오거리', 37.44506, 127.15673, array['8호선'], false),
('신흥', '신흥', 37.44095, 127.14759, array['8호선'], false),
('수진', '수진', 37.43758, 127.14094, array['8호선'], false),
('모란', '모란', 37.43399, 127.12992, array['8호선','수인분당선'], false),
('개화', '개화', 37.57859, 126.79783, array['9호선'], false),
('공항시장', '공항시장', 37.56373, 126.81068, array['9호선'], false),
('신방화', '신방화', 37.5675, 126.81667, array['9호선'], false),
('마곡나루', '마곡나루', 37.56672, 126.82761, array['9호선','공항철도'], false),
('양천향교', '양천향교', 37.56833, 126.84139, array['9호선'], false),
('가양', '가양', 37.56111, 126.85508, array['9호선'], false),
('증미', '증미', 37.55785, 126.86107, array['9호선'], false),
('등촌', '등촌', 37.55111, 126.86472, array['9호선'], false),
('염창', '염창', 37.54694, 126.87472, array['9호선'], false),
('신목동', '신목동', 37.54417, 126.88306, array['9호선'], false),
('선유도', '선유도', 37.53778, 126.89389, array['9호선'], false),
('국회의사당', '국회의사당', 37.5281, 126.91787, array['9호선'], false),
('샛강', '샛강', 37.5173, 126.9284, array['9호선'], false),
('노들', '노들', 37.51273, 126.9531, array['9호선'], false),
('흑석', '흑석', 37.50889, 126.96361, array['9호선'], false),
('구반포', '구반포', 37.50139, 126.98722, array['9호선'], false),
('신반포', '신반포', 37.5035, 126.99604, array['9호선'], false),
('사평', '사평', 37.50416, 127.01522, array['9호선'], false),
('신논현', '신논현', 37.50444, 127.02442, array['9호선','신분당선'], false),
('언주', '언주', 37.50729, 127.03387, array['9호선'], false),
('선정릉', '선정릉', 37.51028, 127.04376, array['9호선','수인분당선'], false),
('삼성중앙', '삼성중앙', 37.51301, 127.05328, array['9호선'], false),
('봉은사', '봉은사', 37.51422, 127.06024, array['9호선'], false),
('삼전', '삼전', 37.50453, 127.08721, array['9호선'], false),
('석촌고분', '석촌고분', 37.50244, 127.09661, array['9호선'], false),
('송파나루', '송파나루', 37.51055, 127.11245, array['9호선'], false),
('한성백제', '한성백제', 37.51637, 127.11621, array['9호선'], false),
('둔촌오륜', '둔촌오륜', 37.51934, 127.13862, array['9호선'], false),
('중앙보훈병원', '중앙보훈병원', 37.52881, 127.14849, array['9호선'], false),
('문산', '문산', 37.85457, 126.78753, array['경의중앙선'], false),
('파주', '파주', 37.81539, 126.79243, array['경의중앙선'], false),
('월롱', '월롱', 37.7962, 126.79257, array['경의중앙선'], false),
('금촌', '금촌', 37.76611, 126.77451, array['경의중앙선'], false),
('금릉', '금릉', 37.75129, 126.7654, array['경의중앙선'], false),
('운정', '운정', 37.72544, 126.76708, array['경의중앙선'], false),
('야당', '야당', 37.71275, 126.76153, array['경의중앙선'], false),
('탄현', '탄현', 37.69411, 126.76108, array['경의중앙선'], false),
('일산', '일산', 37.68223, 126.76952, array['경의중앙선','서해선'], false),
('풍산', '풍산', 37.67217, 126.78636, array['경의중앙선','서해선'], false),
('백마', '백마', 37.65835, 126.7944, array['경의중앙선','서해선'], false),
('곡산', '곡산', 37.64573, 126.80188, array['경의중앙선','서해선'], false),
('능곡', '능곡', 37.61874, 126.8206, array['경의중앙선','서해선'], false),
('행신', '행신', 37.61212, 126.83406, array['경의중앙선'], false),
('강매', '강매', 37.6124, 126.84454, array['경의중앙선'], false),
('화전', '화전', 37.59663, 126.87011, array['경의중앙선'], true),
('수색', '수색', 37.58085, 126.89568, array['경의중앙선'], false),
('가좌', '가좌', 37.56861, 126.91484, array['경의중앙선'], false),
('서강대', '서강대', 37.55213, 126.93539, array['경의중앙선'], false),
('서빙고', '서빙고', 37.51961, 126.98836, array['경의중앙선'], false),
('한남', '한남', 37.52936, 127.00898, array['경의중앙선'], false),
('응봉', '응봉', 37.55043, 127.03482, array['경의중앙선'], false),
('중랑', '중랑', 37.59495, 127.07615, array['경의중앙선','경춘선'], false),
('망우', '망우', 37.59929, 127.09232, array['경의중앙선','경춘선'], false),
('양원', '양원', 37.60128, 127.11785, array['경의중앙선'], true),
('도농', '도농', 37.60876, 127.16111, array['경의중앙선'], false),
('양정', '양정', 37.60427, 127.1946, array['경의중앙선'], false),
('덕소', '덕소', 37.58689, 127.20883, array['경의중앙선'], false),
('도심', '도심', 37.57963, 127.2228, array['경의중앙선'], false),
('팔당', '팔당', 37.54732, 127.2439, array['경의중앙선'], false),
('운길산', '운길산', 37.55466, 127.31009, array['경의중앙선'], false),
('양수', '양수', 37.546, 127.32895, array['경의중앙선'], false),
('신원', '신원', 37.52592, 127.37274, array['경의중앙선'], false),
('국수', '국수', 37.51617, 127.3994, array['경의중앙선'], false),
('아신', '아신', 37.51395, 127.44324, array['경의중앙선'], false),
('오빈', '오빈', 37.50606, 127.47405, array['경의중앙선'], false),
('양평#2', '양평', 37.49267, 127.49186, array['경의중앙선'], false),
('원덕', '원덕', 37.46858, 127.54747, array['경의중앙선'], false),
('용문', '용문', 37.48208, 127.59425, array['경의중앙선'], false),
('지평', '지평', 37.4765, 127.62968, array['경의중앙선'], false),
('계양', '계양', 37.57154, 126.73632, array['공항철도'], false),
('검암', '검암', 37.56861, 126.67568, array['공항철도'], false),
('청라국제도시', '청라국제도시', 37.55651, 126.62472, array['공항철도'], false),
('영종', '영종', 37.5121, 126.52425, array['공항철도'], false),
('운서', '운서', 37.49284, 126.49366, array['공항철도'], false),
('공항화물청사', '공항화물청사', 37.45903, 126.47743, array['공항철도'], false),
('인천공항1터미널', '인천공항1터미널', 37.44761, 126.45234, array['공항철도'], false),
('인천공항2터미널', '인천공항2터미널', 37.46866, 126.43341, array['공항철도'], false),
('갈매', '갈매', 37.63414, 127.1148, array['경춘선'], false),
('퇴계원', '퇴계원', 37.64832, 127.14386, array['경춘선'], false),
('사릉', '사릉', 37.65114, 127.17684, array['경춘선'], false),
('금곡', '금곡', 37.63741, 127.20793, array['경춘선'], false),
('평내호평', '평내호평', 37.65323, 127.24445, array['경춘선'], false),
('천마산', '천마산', 37.65899, 127.28573, array['경춘선'], false),
('마석', '마석', 37.65233, 127.31171, array['경춘선'], false),
('대성리', '대성리', 37.68391, 127.37917, array['경춘선'], false),
('청평', '청평', 37.73548, 127.42654, array['경춘선'], false),
('상천', '상천', 37.77031, 127.4542, array['경춘선'], false),
('가평', '가평', 37.81452, 127.51069, array['경춘선'], false),
('굴봉산', '굴봉산', 37.83209, 127.55773, array['경춘선'], false),
('백양리', '백양리', 37.83088, 127.58908, array['경춘선'], false),
('강촌', '강촌', 37.80573, 127.63405, array['경춘선'], false),
('김유정', '김유정', 37.81847, 127.7143, array['경춘선'], false),
('남춘천', '남춘천', 37.86407, 127.72376, array['경춘선'], false),
('춘천', '춘천', 37.88439, 127.7166, array['경춘선'], false),
('서울숲', '서울숲', 37.54365, 127.04469, array['수인분당선'], false),
('압구정로데오', '압구정로데오', 37.52739, 127.04055, array['수인분당선'], false),
('한티', '한티', 37.49621, 127.05288, array['수인분당선'], false),
('구룡', '구룡', 37.48698, 127.0595, array['수인분당선'], false),
('개포동', '개포동', 37.48911, 127.06603, array['수인분당선'], false),
('대모산입구', '대모산입구', 37.49135, 127.0727, array['수인분당선'], false),
('가천대', '가천대', 37.44878, 127.12668, array['수인분당선'], false),
('태평', '태평', 37.43984, 127.12775, array['수인분당선'], false),
('야탑', '야탑', 37.41132, 127.12866, array['수인분당선'], false),
('이매', '이매', 37.39585, 127.12827, array['수인분당선','경강선'], false),
('서현', '서현', 37.38493, 127.12325, array['수인분당선'], false),
('수내', '수내', 37.37844, 127.11422, array['수인분당선'], false),
('정자', '정자', 37.36821, 127.10839, array['수인분당선','신분당선'], false),
('미금', '미금', 37.35118, 127.1089, array['수인분당선','신분당선'], false),
('오리', '오리', 37.33983, 127.10899, array['수인분당선'], false),
('죽전', '죽전', 37.32458, 127.10738, array['수인분당선'], false),
('보정', '보정', 37.31274, 127.10822, array['수인분당선'], false),
('구성', '구성', 37.29901, 127.10566, array['수인분당선'], false),
('신갈', '신갈', 37.28613, 127.11131, array['수인분당선'], false),
('기흥', '기흥', 37.27566, 127.11594, array['수인분당선'], false),
('상갈', '상갈', 37.2618, 127.10872, array['수인분당선'], false),
('청명', '청명', 37.25948, 127.07895, array['수인분당선'], false),
('영통', '영통', 37.25152, 127.07134, array['수인분당선'], false),
('망포', '망포', 37.24579, 127.05737, array['수인분당선'], false),
('매탄권선', '매탄권선', 37.25246, 127.04082, array['수인분당선'], false),
('수원시청', '수원시청', 37.26194, 127.03074, array['수인분당선'], false),
('매교', '매교', 37.2655, 127.01566, array['수인분당선'], false),
('고색', '고색', 37.24983, 126.98059, array['수인분당선'], false),
('오목천', '오목천', 37.24301, 126.96364, array['수인분당선'], false),
('어천', '어천', 37.25008, 126.90881, array['수인분당선'], false),
('야목', '야목', 37.26121, 126.88403, array['수인분당선'], false),
('사리', '사리', 37.29081, 126.85717, array['수인분당선'], false),
('달월', '달월', 37.37999, 126.74543, array['수인분당선'], false),
('월곶', '월곶', 37.39189, 126.74274, array['수인분당선'], false),
('소래포구', '소래포구', 37.40096, 126.73353, array['수인분당선'], false),
('인천논현', '인천논현', 37.40064, 126.72249, array['수인분당선'], false),
('호구포', '호구포', 37.40162, 126.70868, array['수인분당선'], false),
('남동인더스파크', '남동인더스파크', 37.40767, 126.69561, array['수인분당선'], false),
('원인재', '원인재', 37.41236, 126.68789, array['수인분당선'], false),
('연수', '연수', 37.41777, 126.67899, array['수인분당선'], false),
('송도', '송도', 37.42971, 126.65449, array['수인분당선'], false),
('인하대', '인하대', 37.44819, 126.64983, array['수인분당선'], false),
('숭의', '숭의', 37.46089, 126.63804, array['수인분당선'], false),
('신포', '신포', 37.46844, 126.62451, array['수인분당선'], false),
('양재시민의숲', '양재시민의숲', 37.47096, 127.03842, array['신분당선'], false),
('청계산입구', '청계산입구', 37.44871, 127.05434, array['신분당선'], false),
('판교', '판교', 37.39571, 127.11121, array['신분당선','경강선'], false),
('동천', '동천', 37.33868, 127.10279, array['신분당선'], false),
('수지구청', '수지구청', 37.32301, 127.09558, array['신분당선'], false),
('성복', '성복', 37.31404, 127.08076, array['신분당선'], false),
('상현', '상현', 37.29869, 127.06958, array['신분당선'], false),
('광교중앙', '광교중앙', 37.28774, 127.05263, array['신분당선'], false),
('광교', '광교', 37.30173, 127.04486, array['신분당선'], false),
('북한산우이', '북한산우이', 37.66284, 127.01272, array['우이신설선'], false),
('솔밭공원', '솔밭공원', 37.65607, 127.01326, array['우이신설선'], false),
('4.19민주묘지', '4.19민주묘지', 37.64954, 127.01371, array['우이신설선'], false),
('가오리', '가오리', 37.64162, 127.01681, array['우이신설선'], false),
('화계', '화계', 37.63428, 127.0175, array['우이신설선'], false),
('삼양', '삼양', 37.62706, 127.01817, array['우이신설선'], false),
('삼양사거리', '삼양사거리', 37.62144, 127.02049, array['우이신설선'], false),
('솔샘', '솔샘', 37.62037, 127.01357, array['우이신설선'], false),
('북한산보국문', '북한산보국문', 37.61233, 127.00816, array['우이신설선'], false),
('정릉', '정릉', 37.60278, 127.01345, array['우이신설선'], false),
('원종', '원종', 37.52406, 126.80484, array['서해선'], false),
('소새울', '소새울', 37.4685, 126.79723, array['서해선'], false),
('시흥대야', '시흥대야', 37.45048, 126.79314, array['서해선'], false),
('신천', '신천', 37.43911, 126.78683, array['서해선'], false),
('신현', '신현', 37.40914, 126.78788, array['서해선'], false),
('시흥시청', '시흥시청', 37.38141, 126.80595, array['서해선'], false),
('시흥능곡', '시흥능곡', 37.36999, 126.80859, array['서해선'], false),
('달미', '달미', 37.349, 126.80932, array['서해선'], false),
('선부', '선부', 37.33459, 126.81, array['서해선'], false),
('시우', '시우', 37.3131, 126.7955, array['서해선'], false),
('원시', '원시', 37.30265, 126.78679, array['서해선'], false),
('성남', '성남', 37.39471, 127.11949, array['경강선'], false),
('삼동', '삼동', 37.40873, 127.20345, array['경강선'], false),
('경기광주', '경기광주', 37.39897, 127.2532, array['경강선'], false),
('초월', '초월', 37.37339, 127.3, array['경강선'], false),
('곤지암', '곤지암', 37.35052, 127.34619, array['경강선'], false),
('신둔도예촌', '신둔도예촌', 37.3155, 127.40525, array['경강선'], false),
('이천', '이천', 37.26422, 127.44213, array['경강선'], false),
('부발', '부발', 37.26041, 127.4903, array['경강선'], false),
('세종대왕릉', '세종대왕릉', 37.29364, 127.57076, array['경강선'], false),
('여주', '여주', 37.28288, 127.62857, array['경강선'], false)
on conflict (id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng, lines = excluded.lines, approx = excluded.approx;
