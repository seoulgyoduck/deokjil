-- 덕질역 v22: 커뮤니티로 되돌리기
--   · 로그인한 회원만 활동해요 (글·댓글·공감·사진 공감·게임 랭킹). 익명 닉네임은 더 이상 만들지 않아요.
--     이미 달린 익명 댓글·랭킹 기록은 지우지 않고 그대로 보여요.
--   · 회원 누구나 글쓰기(공지사항은 운영진만), 내 글 수정·삭제
--   · 프로필(사진·자기소개), 포인트·등급·출석체크, 상점(칭호·닉네임 색)
--   · 알림, 쪽지, 스크랩, 차단, 신고, 문의·건의, 이용 정지
-- 기존 글·댓글·회원 데이터는 지우지 않아요. 표와 칸을 더하고, 권한 규칙(정책·트리거)만 바꿔요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v18~v21 다음에 실행)

-- 0) 공통 ----------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;

alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists avatar text not null default '';
alter table public.profiles add column if not exists points int not null default 0;
-- exp: 지금까지 모은 포인트(상점에서 써도 줄지 않아요). 등급은 exp 기준
alter table public.profiles add column if not exists exp int not null default 0;
alter table public.profiles add column if not exists title text not null default '';
alter table public.profiles add column if not exists name_color text not null default '';
alter table public.profiles add column if not exists notif_prefs jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists suspended_until timestamptz;
alter table public.profiles add column if not exists suspend_reason text not null default '';

-- 활동할 수 있는 회원: 회원(닉네임·인증 완료, 또는 운영진)이고 정지 중이 아님
create or replace function public.can_act() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_member() and not exists (
    select 1 from public.profiles where id = auth.uid() and suspended_until is not null and suspended_until > now());
$$;
grant execute on function public.can_act() to anon, authenticated;

create or replace function public.need_act() returns void
language plpgsql stable security definer set search_path = public as $$
declare su timestamptz;
begin
  if auth.uid() is null or not public.is_member() then raise exception '로그인한 회원만 할 수 있어요.'; end if;
  select suspended_until into su from public.profiles where id = auth.uid();
  if su is not null and su > now() then
    raise exception '이용이 정지된 계정이에요. (% 까지)', to_char(su at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI');
  end if;
end $$;

-- 금칙어가 들어 있는지
create or replace function public.has_bad_word(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.banned_words w
    where length(regexp_replace(lower(w.word), '[\s[:punct:][:digit:]]+', '', 'g')) > 0
      and regexp_replace(lower(coalesce(p, '')), '[\s[:punct:][:digit:]]+', '', 'g')
          like '%' || regexp_replace(lower(w.word), '[\s[:punct:][:digit:]]+', '', 'g') || '%');
$$;

-- 프로필 보호: 자기소개·사진·알림 설정만 직접 바꿀 수 있어요. 포인트·칭호·정지는 함수로만.
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('deokjil.sys', true), '') = '1' then return new; end if;
  new.id := old.id; new.nick := old.nick; new.created_at := old.created_at; new.verified := old.verified;
  if old.id = auth.uid() or old.role = 'admin' then new.role := old.role; end if;
  new.points := old.points; new.exp := old.exp; new.title := old.title; new.name_color := old.name_color;
  if not public.is_admin() then new.suspended_until := old.suspended_until; new.suspend_reason := old.suspend_reason; end if;
  if old.id <> auth.uid() and not public.is_admin() then
    new.bio := old.bio; new.avatar := old.avatar; new.notif_prefs := old.notif_prefs;
  end if;
  if char_length(new.bio) > 3000 then raise exception '자기소개는 3000자까지 쓸 수 있어요.'; end if;
  if char_length(new.avatar) > 200000 then raise exception '프로필 사진이 너무 커요.'; end if;
  return new;
end $$;

-- 1) 포인트 ----------------------------------------------------------------
create table if not exists public.point_log (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  delta int not null,
  reason text not null default '',
  ref text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists point_log_user on public.point_log (user_id, created_at desc);
alter table public.point_log enable row level security;
drop policy if exists point_log_read on public.point_log;
create policy point_log_read on public.point_log for select to authenticated using (user_id = auth.uid() or public.is_admin());

create or replace function public.add_points(p_uid uuid, p_delta int, p_reason text, p_ref text default '') returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if p_uid is null or p_delta = 0 then return null; end if;
  perform set_config('deokjil.sys', '1', true);
  update public.profiles set points = greatest(0, points + p_delta),
    exp = greatest(0, exp + case when p_reason = 'shop' then 0 else p_delta end) where id = p_uid returning points into v;
  perform set_config('deokjil.sys', '', true);
  if v is null then return null; end if;
  insert into public.point_log (user_id, delta, reason, ref) values (p_uid, p_delta, coalesce(p_reason, ''), coalesce(p_ref, ''));
  return v;
end $$;
revoke all on function public.add_points(uuid, int, text, text) from public, anon, authenticated;

-- 오늘(한국 시간) 같은 이유로 받은 횟수
create or replace function public.points_today(p_uid uuid, p_reason text) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.point_log
  where user_id = p_uid and reason = p_reason and delta > 0
    and created_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
$$;

-- 2) 글: 회원 누구나 (공지사항은 운영진만) -----------------------------------
-- 예전 "글 보호" 정책·트리거를 모두 걷어 내고 새로 만들어요 (글 데이터는 그대로)
do $$ declare r record; begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'posts' loop
    execute format('drop policy %I on public.posts', r.policyname);
  end loop;
  for r in select tgname from pg_trigger where tgrelid = 'public.posts'::regclass and not tgisinternal loop
    execute format('drop trigger %I on public.posts', r.tgname);
  end loop;
end $$;
alter table public.posts enable row level security;
alter table public.posts alter column author_nick set default '';
alter table public.posts alter column author_id drop not null;

create policy posts_read on public.posts for select using (true);
create policy posts_insert on public.posts for insert to authenticated with check (public.can_act());
create policy posts_update on public.posts for update to authenticated
  using (author_id = auth.uid() or public.is_admin()) with check (author_id = auth.uid() or public.is_admin());
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = auth.uid() or public.is_admin());
grant select on public.posts to anon, authenticated;
grant insert, update, delete on public.posts to authenticated;

-- 호출한 사람 권한으로 돌아요(security invoker): current_user 로 사이트에서 온 요청인지 가려요
create or replace function public.posts_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
declare staff boolean := public.is_writer();
begin
  -- SQL Editor·서버 함수(조회수 등)에서 바꾸는 건 그대로 둬요
  if coalesce(current_setting('deokjil.sys', true), '') = '1' or current_user not in ('authenticated', 'anon') then return new; end if;
  new.title := btrim(coalesce(new.title, '')); new.body := btrim(coalesce(new.body, ''));
  if new.title = '' or new.body = '' then raise exception '제목과 내용을 입력해 주세요.'; end if;
  if char_length(new.title) > 100 then raise exception '제목은 100자까지 쓸 수 있어요.'; end if;
  if char_length(new.body) > 50000 then raise exception '내용이 너무 길어요. (50000자까지)'; end if;
  if coalesce(array_length(new.tags, 1), 0) > 8 then raise exception '태그는 8개까지 달 수 있어요.'; end if;
  if tg_op = 'INSERT' then
    perform public.need_act();
    new.author_id := auth.uid();
    new.author_nick := coalesce((select nick from public.profiles where id = auth.uid()), '');
    new.views := 0; new.created_at := now();
    if not staff then
      if (select count(*) from public.posts where author_id = auth.uid() and created_at > now() - interval '1 minute') >= 1 then
        raise exception '글은 1분에 한 개까지 쓸 수 있어요.';
      end if;
      if (select count(*) from public.posts where author_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
        raise exception '글은 하루에 20개까지 쓸 수 있어요.';
      end if;
    end if;
  else
    if not public.is_admin() then perform public.need_act(); end if;
    new.id := old.id; new.author_id := old.author_id; new.author_nick := old.author_nick;
    new.created_at := old.created_at; new.views := old.views;
  end if;
  if not staff then
    if new.board = 'notice' then raise exception '공지사항은 운영진만 쓸 수 있어요.'; end if;
    new.pinned := coalesce(case when tg_op = 'UPDATE' then old.pinned end, false);
    new.publish_at := null;
    if public.has_bad_word(new.title || ' ' || new.body) then raise exception '쓸 수 없는 표현이 들어 있어요. 고쳐서 다시 올려 주세요.'; end if;
  end if;
  return new;
end $$;
create trigger posts_guard_trg before insert or update on public.posts
  for each row execute function public.posts_guard();

-- 글쓰기 포인트 (+10, 하루 5번까지)
create or replace function public.posts_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.author_id is not null and public.points_today(new.author_id, 'post') < 5 then
    perform public.add_points(new.author_id, 10, 'post', new.id::text);
  end if;
  return new;
end $$;
create trigger posts_after_insert_trg after insert on public.posts
  for each row execute function public.posts_after_insert();

-- 3) 댓글: 회원만 --------------------------------------------------------------
drop function if exists public.add_comment(text, uuid, text);
create function public.add_comment(p_target text, p_parent uuid, p_body text) returns public.comments
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); nk text; st text := 'ok';
  par uuid := p_parent; b text := btrim(coalesce(p_body, '')); r public.comments;
begin
  perform public.need_act();
  if b = '' then raise exception '내용을 입력해 주세요.'; end if;
  if char_length(b) > 500 then raise exception '댓글은 500자까지 쓸 수 있어요.'; end if;
  if coalesce(p_target, '') = '' or char_length(p_target) > 64 then raise exception '잘못된 요청이에요.'; end if;
  if par is not null then   -- 대댓글은 1단계만
    select coalesce(c.parent_id, c.id) into par from public.comments c where c.id = p_parent and c.target = p_target;
    if par is null then raise exception '답글을 달 댓글이 없어요.'; end if;
  end if;
  select p.nick into nk from public.profiles p where p.id = uid;
  if not public.is_admin() then
    if exists (select 1 from public.comments where user_id = uid and created_at > now() - interval '10 seconds') then
      raise exception '너무 빨리 쓰고 있어요. 잠시 뒤에 다시 해 주세요.';
    end if;
    if (select count(*) from public.comments where user_id = uid and created_at > now() - interval '1 hour') >= 60 then
      raise exception '댓글을 너무 많이 썼어요. 잠시 뒤에 다시 해 주세요.';
    end if;
    if public.has_bad_word(b) then st := 'pending'; end if;
  end if;
  insert into public.comments (target, parent_id, user_id, nick, body, status)
  values (p_target, par, uid, nk, b, st) returning * into r;
  if public.points_today(uid, 'comment') < 20 then perform public.add_points(uid, 2, 'comment', r.id::text); end if;
  return r;
end $$;
revoke all on function public.add_comment(text, uuid, text) from public, anon;
grant execute on function public.add_comment(text, uuid, text) to authenticated;

-- 4) 공감: 회원만 (기존 toggle_like 를 감싸요. 공감 수 데이터는 그대로) ---------------
do $$ declare r record; args text; res text; begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'toggle_like_base') then
    for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'toggle_like' loop
      execute format('alter function %s rename to toggle_like_base', r.oid::regprocedure);
    end loop;
  end if;
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'toggle_like_base' loop
    args := pg_get_function_identity_arguments(r.oid);
    res := pg_get_function_result(r.oid);
    execute format('revoke all on function public.toggle_like_base(%s) from public, anon, authenticated', args);
    execute format($f$create or replace function public.toggle_like(%s) returns %s
      language plpgsql security definer set search_path = public as $b$
      begin
        perform public.need_act();
        %s public.toggle_like_base(%s);
      end $b$;$f$, args, res,
      case when res = 'void' then 'perform' else 'return' end,
      (select string_agg(split_part(a, ' ', 1), ', ') from unnest(string_to_array(args, ', ')) a));
    execute format('revoke all on function public.toggle_like(%s) from public, anon', args);
    execute format('grant execute on function public.toggle_like(%s) to authenticated', args);
  end loop;
end $$;

-- 5) 출사 사진 공감: 회원만, 한 사람 한 번 -----------------------------------
create table if not exists public.showcase_likes (
  post_id uuid not null references public.showcase_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.showcase_likes enable row level security;
drop policy if exists showcase_likes_read on public.showcase_likes;
create policy showcase_likes_read on public.showcase_likes for select to authenticated using (user_id = auth.uid());
grant select on public.showcase_likes to authenticated;

create or replace function public.showcase_like(pid uuid, up boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  if up then
    insert into public.showcase_likes (post_id, user_id) select pid, auth.uid() where exists (select 1 from public.showcase_posts where id = pid and status = 'ok')
      on conflict do nothing;
    if found then update public.showcase_posts set likes = likes + 1 where id = pid; end if;
  else
    delete from public.showcase_likes where post_id = pid and user_id = auth.uid();
    if found then update public.showcase_posts set likes = greatest(0, likes - 1) where id = pid; end if;
  end if;
end $$;
revoke all on function public.showcase_like(uuid, boolean) from public, anon;
grant execute on function public.showcase_like(uuid, boolean) to authenticated;

-- 6) 게임 랭킹: 회원만 -------------------------------------------------------
create or replace function public.submit_score(p_game text, p_course text, p_train text, p_score int, p_grade text)
returns public.game_scores
language plpgsql security definer set search_path = public as $$
declare nick text; uid uuid := auth.uid(); r public.game_scores;
begin
  perform public.need_act();
  if p_game <> 'subway' or p_course not in ('practice', 'full') or p_train not in ('one', 'two') then
    raise exception '잘못된 요청이에요.';
  end if;
  if p_score is null or p_score < 0 or p_score > (case p_course when 'full' then 1000 else 450 end) then
    raise exception '점수가 올바르지 않아요.';
  end if;
  select p.nick into nick from public.profiles p where p.id = uid;
  if (select count(*) from public.game_scores where user_id = uid and created_at > now() - interval '1 hour') >= 20 then
    raise exception '너무 많이 올렸어요. 잠시 뒤에 다시 해 주세요.';
  end if;
  insert into public.game_scores (game, course, train, score, grade, nick, user_id, ip_hash)
  values (p_game, p_course, p_train, p_score, left(coalesce(p_grade, ''), 4), nick, uid, '') returning * into r;
  return r;
end $$;
revoke all on function public.submit_score(text, text, text, int, text) from public, anon;
grant execute on function public.submit_score(text, text, text, int, text) to authenticated;

-- 7) 출석체크 ---------------------------------------------------------------
create table if not exists public.checkins (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  streak int not null default 1,
  points int not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.checkins enable row level security;
drop policy if exists checkins_read on public.checkins;
create policy checkins_read on public.checkins for select to authenticated using (user_id = auth.uid() or public.is_admin());
grant select on public.checkins to authenticated;

-- 하루 5P + 연속 출석 보너스(1일마다 +1, 최대 +5), 7일마다 +20
create or replace function public.check_in() returns jsonb
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Seoul')::date; prev int; s int; pts int;
begin
  perform public.need_act();
  if exists (select 1 from public.checkins where user_id = auth.uid() and day = today) then
    select streak, points into s, pts from public.checkins where user_id = auth.uid() and day = today;
    return jsonb_build_object('already', true, 'streak', s, 'points', pts);
  end if;
  select streak into prev from public.checkins where user_id = auth.uid() and day = today - 1;
  s := coalesce(prev, 0) + 1;
  pts := 5 + least(s - 1, 5) + case when s % 7 = 0 then 20 else 0 end;
  insert into public.checkins (user_id, day, streak, points) values (auth.uid(), today, s, pts);
  perform public.add_points(auth.uid(), pts, 'checkin', today::text);
  return jsonb_build_object('already', false, 'streak', s, 'points', pts);
end $$;
grant execute on function public.check_in() to authenticated;

-- 8) 상점: 칭호 · 닉네임 색 ----------------------------------------------------
create table if not exists public.shop_items (
  id text primary key,
  kind text not null check (kind in ('title', 'color')),
  name text not null,
  description text not null default '',
  value text not null default '',
  price int not null check (price >= 0),
  active boolean not null default true,
  sort int not null default 0
);
alter table public.shop_items enable row level security;
drop policy if exists shop_read on public.shop_items;
create policy shop_read on public.shop_items for select using (true);
drop policy if exists shop_admin on public.shop_items;
create policy shop_admin on public.shop_items for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.shop_items to anon, authenticated;
grant insert, update, delete on public.shop_items to authenticated;

insert into public.shop_items (id, kind, name, description, value, price, sort) values
  ('t_rookie',   'title', '🎫 첫차 승객',     '덕질역에 막 들어온 새내기', '첫차 승객', 50, 10),
  ('t_bus',      'title', '🚌 버스 덕후',     '노선버스라면 다 타 봤다',   '버스 덕후', 200, 20),
  ('t_rail',     'title', '🚆 철도 덕후',     '열차 소리만 들어도 안다',   '철도 덕후', 200, 30),
  ('t_photo',    'title', '📷 출사 장인',     '새벽 첫차 출사 단골',       '출사 장인', 300, 40),
  ('t_transfer', 'title', '🔁 환승의 달인',   '환승 경로는 내게 물어봐',   '환승의 달인', 500, 50),
  ('t_terminal', 'title', '🏁 종점 탐험가',   '종점까지 가 본 사람',       '종점 탐험가', 800, 60),
  ('t_driver',   'title', '🎖 명예 기관사',   '덕질역 최고의 명예',         '명예 기관사', 2000, 70),
  ('c_line2',    'color', '🟢 2호선 초록',    '닉네임을 초록색으로',        '#00a84d', 300, 110),
  ('c_line1',    'color', '🔵 1호선 남색',    '닉네임을 남색으로',          '#0052a4', 300, 120),
  ('c_line3',    'color', '🟠 3호선 주황',    '닉네임을 주황색으로',        '#ef7c1c', 300, 130),
  ('c_line4',    'color', '🔷 4호선 하늘',    '닉네임을 하늘색으로',        '#00a5de', 300, 140),
  ('c_line5',    'color', '🟣 5호선 보라',    '닉네임을 보라색으로',        '#996cac', 300, 150),
  ('c_bus',      'color', '🔴 광역버스 빨강', '닉네임을 빨간색으로',        '#e60012', 500, 160)
on conflict (id) do nothing;

create table if not exists public.inventory (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references public.shop_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.inventory enable row level security;
drop policy if exists inventory_read on public.inventory;
create policy inventory_read on public.inventory for select to authenticated using (user_id = auth.uid() or public.is_admin());
grant select on public.inventory to authenticated;

create or replace function public.buy_item(item text) returns int
language plpgsql security definer set search_path = public as $$
declare it public.shop_items; pts int;
begin
  perform public.need_act();
  select * into it from public.shop_items where id = item and active;
  if it.id is null then raise exception '판매하지 않는 물건이에요.'; end if;
  if exists (select 1 from public.inventory where user_id = auth.uid() and item_id = item) then raise exception '이미 가지고 있어요.'; end if;
  select points into pts from public.profiles where id = auth.uid() for update;
  if pts < it.price then raise exception '포인트가 모자라요. (% P 필요)', it.price; end if;
  insert into public.inventory (user_id, item_id) values (auth.uid(), item);
  return public.add_points(auth.uid(), -it.price, 'shop', item);
end $$;
grant execute on function public.buy_item(text) to authenticated;

create or replace function public.equip_item(item text) returns void
language plpgsql security definer set search_path = public as $$
declare it public.shop_items;
begin
  perform public.need_act();
  select * into it from public.shop_items where id = item;
  if it.id is null or not exists (select 1 from public.inventory where user_id = auth.uid() and item_id = item) then
    raise exception '가지고 있지 않은 물건이에요.';
  end if;
  perform set_config('deokjil.sys', '1', true);
  if it.kind = 'title' then update public.profiles set title = it.value where id = auth.uid();
  else update public.profiles set name_color = it.value where id = auth.uid(); end if;
end $$;
grant execute on function public.equip_item(text) to authenticated;

create or replace function public.clear_title(what text default 'title') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  perform set_config('deokjil.sys', '1', true);
  if what = 'color' then update public.profiles set name_color = '' where id = auth.uid();
  else update public.profiles set title = '' where id = auth.uid(); end if;
end $$;
grant execute on function public.clear_title(text) to authenticated;

-- 9) 알림 -------------------------------------------------------------------
create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  actor_nick text not null default '',
  text text not null default '',
  link text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists notif_read on public.notifications;
create policy notif_read on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notif_update on public.notifications;
create policy notif_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notif_delete on public.notifications;
create policy notif_delete on public.notifications for delete to authenticated using (user_id = auth.uid());
grant select, delete on public.notifications to authenticated;
grant update (read) on public.notifications to authenticated;

create or replace function public.notify(p_uid uuid, p_kind text, p_actor text, p_text text, p_link text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_uid is null or p_uid = auth.uid() then return; end if;
  if exists (select 1 from public.profiles where id = p_uid and (notif_prefs->>p_kind) = 'false') then return; end if;
  if exists (select 1 from public.blocks b join public.profiles a on a.nick = p_actor where b.user_id = p_uid and b.blocked_id = a.id) then return; end if;
  insert into public.notifications (user_id, kind, actor_nick, text, link) values (p_uid, p_kind, coalesce(p_actor, ''), left(coalesce(p_text, ''), 120), coalesce(p_link, ''));
  delete from public.notifications where user_id = p_uid and id not in (select id from public.notifications where user_id = p_uid order by id desc limit 200);
end $$;
revoke all on function public.notify(uuid, text, text, text, text) from public, anon, authenticated;

-- 10) 차단 ----------------------------------------------------------------------
create table if not exists public.blocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id),
  check (user_id <> blocked_id)
);
alter table public.blocks enable row level security;
drop policy if exists blocks_own on public.blocks;
create policy blocks_own on public.blocks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.blocks to authenticated;

-- 댓글이 달리면: 글쓴이에게 "댓글", 원댓글 쓴 사람에게 "답글"
create or replace function public.comments_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare pa uuid; pt text; ca uuid; lnk text;
begin
  if new.status <> 'ok' then return new; end if;
  if new.target = 'guestbook' then lnk := '#/guestbook';
  else
    select p.author_id, p.title into pa, pt from public.posts p where p.id::text = new.target;
    lnk := '#/post/' || new.target;
  end if;
  if new.parent_id is not null then
    select user_id into ca from public.comments where id = new.parent_id;
    perform public.notify(ca, 'reply', new.nick, new.body, lnk);
  end if;
  if pa is not null and pa is distinct from ca then
    perform public.notify(pa, 'comment', new.nick, '「' || left(coalesce(pt, ''), 30) || '」 ' || new.body, lnk);
  end if;
  return new;
end $$;
drop trigger if exists comments_notify_trg on public.comments;
create trigger comments_notify_trg after insert on public.comments for each row execute function public.comments_notify();

-- 11) 쪽지 ----------------------------------------------------------------------
create table if not exists public.dms (
  id bigserial primary key,
  from_id uuid references auth.users(id) on delete set null,
  to_id uuid references auth.users(id) on delete set null,
  from_nick text not null default '',
  to_nick text not null default '',
  body text not null,
  read_at timestamptz,
  del_from boolean not null default false,
  del_to boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists dms_to on public.dms (to_id, created_at desc);
create index if not exists dms_from on public.dms (from_id, created_at desc);
alter table public.dms enable row level security;
drop policy if exists dms_read on public.dms;
create policy dms_read on public.dms for select to authenticated
  using ((from_id = auth.uid() and not del_from) or (to_id = auth.uid() and not del_to));
grant select on public.dms to authenticated;

create or replace function public.dm_send(to_nick text, body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tn text; me_nick text; b text := btrim(coalesce(body, '')); nid bigint;
begin
  perform public.need_act();
  select id, nick into tid, tn from public.profiles where lower(nick) = lower(btrim(to_nick));
  if tid is null then raise exception '그런 닉네임의 회원이 없어요.'; end if;
  if tid = auth.uid() then raise exception '나에게는 쪽지를 보낼 수 없어요.'; end if;
  if b = '' then raise exception '내용을 입력해 주세요.'; end if;
  if char_length(b) > 1000 then raise exception '쪽지는 1000자까지 보낼 수 있어요.'; end if;
  if exists (select 1 from public.blocks where user_id = tid and blocked_id = auth.uid()) then raise exception '이 회원에게는 쪽지를 보낼 수 없어요.'; end if;
  if not public.is_admin() and (select count(*) from public.dms where from_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then
    raise exception '쪽지를 너무 많이 보냈어요. 잠시 뒤에 다시 해 주세요.';
  end if;
  select nick into me_nick from public.profiles where id = auth.uid();
  insert into public.dms (from_id, to_id, from_nick, to_nick, body) values (auth.uid(), tid, me_nick, tn, b) returning id into nid;
  perform public.notify(tid, 'dm', me_nick, b, '#/messages/' || me_nick);
  return nid;
end $$;
grant execute on function public.dm_send(text, text) to authenticated;

create or replace function public.dm_read(other uuid) returns void
language sql security definer set search_path = public as $$
  update public.dms set read_at = now() where to_id = auth.uid() and from_id = other and read_at is null;
$$;
grant execute on function public.dm_read(uuid) to authenticated;

create or replace function public.dm_delete(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.dms set del_from = true where id = p_id and from_id = auth.uid();
  update public.dms set del_to = true where id = p_id and to_id = auth.uid();
  delete from public.dms where id = p_id and del_from and del_to;
end $$;
grant execute on function public.dm_delete(bigint) to authenticated;

-- 12) 스크랩 -----------------------------------------------------------------------
create table if not exists public.bookmarks (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
alter table public.bookmarks enable row level security;
drop policy if exists bookmarks_own on public.bookmarks;
create policy bookmarks_own on public.bookmarks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.bookmarks to authenticated;

-- 13) 신고 ---------------------------------------------------------------------------
create table if not exists public.content_reports (
  id bigserial primary key,
  kind text not null check (kind in ('post', 'comment', 'user', 'market')),
  target_id text not null,
  reporter_id uuid references auth.users(id) on delete set null,
  reporter_nick text not null default '',
  reason text not null,
  note text not null default '',
  done boolean not null default false,
  created_at timestamptz not null default now(),
  unique (kind, target_id, reporter_id)
);
alter table public.content_reports enable row level security;
drop policy if exists reports_staff on public.content_reports;
create policy reports_staff on public.content_reports for select to authenticated using (public.is_admin());
drop policy if exists reports_staff_upd on public.content_reports;
create policy reports_staff_upd on public.content_reports for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists reports_staff_del on public.content_reports;
create policy reports_staff_del on public.content_reports for delete to authenticated using (public.is_admin());
grant select, delete on public.content_reports to authenticated;
grant update (done) on public.content_reports to authenticated;

create or replace function public.content_report(p_kind text, p_id text, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  if p_kind not in ('post', 'comment', 'user', 'market') then raise exception '잘못된 요청이에요.'; end if;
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

-- 14) 문의·건의 -------------------------------------------------------------------------
create table if not exists public.inquiries (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete cascade,
  nick text not null default '',
  category text not null default '문의',
  title text not null,
  body text not null,
  reply text not null default '',
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  created_at timestamptz not null default now(),
  replied_at timestamptz
);
alter table public.inquiries enable row level security;
drop policy if exists inq_read on public.inquiries;
create policy inq_read on public.inquiries for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists inq_insert on public.inquiries;
create policy inq_insert on public.inquiries for insert to authenticated with check (user_id = auth.uid() and public.is_member());
drop policy if exists inq_update on public.inquiries;
create policy inq_update on public.inquiries for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists inq_delete on public.inquiries;
create policy inq_delete on public.inquiries for delete to authenticated using (public.is_admin() or (user_id = auth.uid() and status = 'open'));
grant select, insert, delete on public.inquiries to authenticated;
grant update (reply, status) on public.inquiries to authenticated;
grant usage, select on sequence public.inquiries_id_seq to authenticated;

create or replace function public.inquiries_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.nick := coalesce((select nick from public.profiles where id = auth.uid()), '');
    new.reply := ''; new.status := 'open'; new.created_at := now(); new.replied_at := null;
    new.title := btrim(new.title); new.body := btrim(new.body);
    if new.category not in ('문의', '건의', '오류 신고', '기타') then new.category := '문의'; end if;
    if new.title = '' or char_length(new.title) > 60 then raise exception '제목은 1~60자로 써 주세요.'; end if;
    if new.body = '' or char_length(new.body) > 3000 then raise exception '내용은 1~3000자로 써 주세요.'; end if;
    if (select count(*) from public.inquiries where user_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then
      raise exception '문의는 하루에 5개까지 보낼 수 있어요.';
    end if;
  elsif new.reply is distinct from old.reply and btrim(new.reply) <> '' then
    new.replied_at := now();
    if new.status = 'open' then new.status := 'answered'; end if;
    perform public.notify(new.user_id, 'inquiry', '운영진', '문의 「' || left(new.title, 30) || '」에 답변이 달렸어요.', '#/inquiry');
  end if;
  return new;
end $$;
drop trigger if exists inquiries_guard_trg on public.inquiries;
create trigger inquiries_guard_trg before insert or update on public.inquiries for each row execute function public.inquiries_guard();

-- 15) 운영진: 정지 · 포인트 조정 · 회원 통계 ----------------------------------------------
create or replace function public.set_suspension(p_uid uuid, p_days int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  if exists (select 1 from public.profiles where id = p_uid and role in ('admin', 'author')) then raise exception '운영진은 정지할 수 없어요.'; end if;
  perform set_config('deokjil.sys', '1', true);
  update public.profiles set
    suspended_until = case when coalesce(p_days, 0) <= 0 then null else now() + make_interval(days => p_days) end,
    suspend_reason = case when coalesce(p_days, 0) <= 0 then '' else left(coalesce(p_reason, ''), 200) end
  where id = p_uid;
  if coalesce(p_days, 0) > 0 then
    perform public.notify(p_uid, 'system', '운영진', '이용이 ' || p_days || '일 정지됐어요. 이유: ' || coalesce(p_reason, ''), '#/me');
  end if;
end $$;
grant execute on function public.set_suspension(uuid, int, text) to authenticated;

create or replace function public.staff_adjust_points(p_uid uuid, p_delta int, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  perform public.notify(p_uid, 'system', '운영진', '포인트 ' || case when p_delta > 0 then '+' else '' end || p_delta || 'P: ' || coalesce(p_reason, ''), '#/me');
  return public.add_points(p_uid, p_delta, 'staff', left(coalesce(p_reason, ''), 100));
end $$;
grant execute on function public.staff_adjust_points(uuid, int, text) to authenticated;

create or replace function public.member_stats(uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'posts', (select count(*) from public.posts where author_id = uid),
    'comments', (select count(*) from public.comments where user_id = uid and status = 'ok'),
    'checkins', (select count(*) from public.checkins where user_id = uid));
$$;
grant execute on function public.member_stats(uuid) to anon, authenticated;

-- 16) 탈퇴: 쓴 글은 "탈퇴한 회원" 글로 남겨요 (원하면 지우기) ------------------------------
drop function if exists public.delete_me();
create or replace function public.delete_me(p_delete_posts boolean default false) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'author')) then
    raise exception '운영진 계정은 탈퇴할 수 없어요.';
  end if;
  perform set_config('deokjil.sys', '1', true);
  if p_delete_posts then delete from public.posts where author_id = auth.uid();
  else update public.posts set author_id = null, author_nick = '탈퇴한 회원' where author_id = auth.uid(); end if;
  delete from public.comments where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;
grant execute on function public.delete_me(boolean) to authenticated;
