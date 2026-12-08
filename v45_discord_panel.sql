-- v45: 디스코드 출석 (S봇 /출석) + 덕질역 디스코드 서버 관리 패널 (#/discord, 함수 discord-panel)
--  · 봇 RPC 는 v43 처럼 봇 토큰(p_token)이 금고의 'discord_bot_token' 과 같을 때만 받아요.
--  · 패널 로그인: 디스코드에서 !otp / /otp → 봇이 discord_panel_otp 로 6자리 번호를 받아 DM → 사이트에 입력
--    → 함수 discord-panel 이 discord_panel_login(service_role 만)으로 확인하고 세션 토큰(24시간)을 줘요.
--  · 표는 모두 RLS 켜고 정책 없음 = 사이트(anon)에서 바로 못 읽어요. 함수(service_role)·SECURITY DEFINER RPC 만.

create or replace function public.discord_bot_ok(p_token text) returns boolean
language sql security definer set search_path = public stable as $$
  select public.discord_token() is not null and p_token is not distinct from public.discord_token()
$$;
revoke all on function public.discord_bot_ok(text) from public, anon, authenticated;

-- ---------- 출석 ----------
create table if not exists public.discord_attend (
  guild_id text not null, user_id text not null, day date not null, at timestamptz not null default now(),
  primary key (guild_id, user_id, day));
create index if not exists discord_attend_day on public.discord_attend (guild_id, day, at);
create table if not exists public.discord_attend_users (
  guild_id text not null, user_id text not null, name text, total int not null default 0, streak int not null default 0,
  best int not null default 0, last_day date, primary key (guild_id, user_id));
create table if not exists public.discord_guild_settings (
  guild_id text primary key, data jsonb not null default '{}', updated_at timestamptz not null default now());
alter table public.discord_attend enable row level security;
alter table public.discord_attend_users enable row level security;
alter table public.discord_guild_settings enable row level security;

create or replace function public.discord_attend(p_token text, p_guild text, p_user text, p_name text, p_channel text default null)
returns json language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Seoul')::date; s jsonb; u discord_attend_users; r int; fresh boolean;
begin
  if not discord_bot_ok(p_token) then raise exception '봇 토큰이 맞지 않아요.'; end if;
  select data into s from discord_guild_settings where guild_id = p_guild; s := coalesce(s, '{}');
  if coalesce(s->>'attend_channel', '') <> '' and p_channel is distinct from s->>'attend_channel' then
    return json_build_object('ok', false, 'reason', 'channel', 'channel', s->>'attend_channel');
  end if;
  insert into discord_attend (guild_id, user_id, day) values (p_guild, p_user, today) on conflict do nothing;
  fresh := found;
  if fresh then
    insert into discord_attend_users as x (guild_id, user_id, name, total, streak, best, last_day)
      values (p_guild, p_user, left(p_name, 64), 1, 1, 1, today)
      on conflict (guild_id, user_id) do update set name = excluded.name, total = x.total + 1,
        streak = case when x.last_day = today - 1 then x.streak + 1 else 1 end,
        best = greatest(x.best, case when x.last_day = today - 1 then x.streak + 1 else 1 end), last_day = today
      returning * into u;
  else
    select * into u from discord_attend_users where guild_id = p_guild and user_id = p_user;
  end if;
  select count(*) into r from discord_attend a where a.guild_id = p_guild and a.day = today
    and a.at <= (select at from discord_attend where guild_id = p_guild and user_id = p_user and day = today);
  return json_build_object('ok', true, 'already', not fresh, 'total', u.total, 'streak', u.streak, 'best', u.best, 'rank', r,
    'today', (select count(*) from discord_attend where guild_id = p_guild and day = today), 'settings', s);
end $$;

create or replace function public.discord_attend_info(p_token text, p_guild text, p_user text)
returns json language plpgsql security definer set search_path = public stable as $$
declare today date := (now() at time zone 'Asia/Seoul')::date; u discord_attend_users;
begin
  if not discord_bot_ok(p_token) then raise exception '봇 토큰이 맞지 않아요.'; end if;
  select * into u from discord_attend_users where guild_id = p_guild and user_id = p_user;
  return json_build_object('total', coalesce(u.total, 0), 'best', coalesce(u.best, 0), 'last_day', u.last_day,
    'streak', case when u.last_day >= today - 1 then u.streak else 0 end, 'today', u.last_day = today,
    'month', coalesce((select json_agg(extract(day from day)::int order by day) from discord_attend
       where guild_id = p_guild and user_id = p_user and day >= date_trunc('month', today)::date), '[]'),
    'year', today);
end $$;

create or replace function public.discord_attend_rank(p_token text, p_guild text, p_by text default 'total', p_limit int default 10)
returns json language plpgsql security definer set search_path = public stable as $$
declare today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if not discord_bot_ok(p_token) then raise exception '봇 토큰이 맞지 않아요.'; end if;
  return json_build_object('today', (select count(*) from discord_attend where guild_id = p_guild and day = today),
    'rows', coalesce((select json_agg(t) from (
      select user_id, name, total, best, case when last_day >= today - 1 then streak else 0 end as streak
      from discord_attend_users where guild_id = p_guild
        and (p_by <> 'streak' or last_day >= today - 1)
      order by case when p_by = 'streak' then case when last_day >= today - 1 then streak else 0 end else total end desc, best desc, user_id
      limit least(greatest(coalesce(p_limit, 10), 1), 50)) t), '[]'));
end $$;

revoke all on function public.discord_attend(text, text, text, text, text) from public;
revoke all on function public.discord_attend_info(text, text, text) from public;
revoke all on function public.discord_attend_rank(text, text, text, int) from public;
grant execute on function public.discord_attend(text, text, text, text, text) to anon, authenticated;
grant execute on function public.discord_attend_info(text, text, text) to anon, authenticated;
grant execute on function public.discord_attend_rank(text, text, text, int) to anon, authenticated;

-- ---------- 관리 패널 로그인 ----------
create table if not exists public.discord_panel_otps (
  code_hash text primary key, user_id text not null, name text, avatar text, guilds jsonb not null default '[]',
  expires_at timestamptz not null);
create table if not exists public.discord_panel_sessions (
  token_hash text primary key, user_id text not null, name text, avatar text, guilds jsonb not null default '[]',
  created_at timestamptz not null default now(), expires_at timestamptz not null);
create table if not exists public.discord_panel_fails (at timestamptz not null default now());
alter table public.discord_panel_otps enable row level security;
alter table public.discord_panel_sessions enable row level security;
alter table public.discord_panel_fails enable row level security;

-- 봇이 부름: 6자리 번호를 만들어 돌려줘요 (DB 에는 해시만, 5분, 사람마다 하나)
create or replace function public.discord_panel_otp(p_token text, p_user text, p_name text, p_avatar text, p_guilds jsonb)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare c text; i int;
begin
  if not discord_bot_ok(p_token) then raise exception '봇 토큰이 맞지 않아요.'; end if;
  if jsonb_typeof(p_guilds) <> 'array' or jsonb_array_length(p_guilds) = 0 then raise exception '서버 관리 권한이 있는 서버가 없어요.'; end if;
  delete from discord_panel_otps where user_id = p_user or expires_at < now();
  for i in 1..8 loop
    c := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
    insert into discord_panel_otps (code_hash, user_id, name, avatar, guilds, expires_at)
      values (encode(digest(c, 'sha256'), 'hex'), p_user, left(p_name, 64), p_avatar, p_guilds, now() + interval '5 minutes')
      on conflict do nothing;
    if found then return c; end if;
  end loop;
  raise exception '잠시 후 다시 해 주세요.';
end $$;
revoke all on function public.discord_panel_otp(text, text, text, text, jsonb) from public;
grant execute on function public.discord_panel_otp(text, text, text, text, jsonb) to anon, authenticated;

-- 함수(service_role)만: 번호 확인 → 세션 토큰. 틀린 번호는 10분에 30번까지(전체)
create or replace function public.discord_panel_login(p_code text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare o discord_panel_otps; t text;
begin
  if (select count(*) from discord_panel_fails where at > now() - interval '10 minutes') >= 30 then
    return json_build_object('error', '틀린 시도가 많아요. 10분 뒤에 다시 해 주세요.'); end if;
  delete from discord_panel_otps where code_hash = encode(digest(coalesce(p_code, ''), 'sha256'), 'hex') and expires_at > now()
    returning * into o;
  if o.user_id is null then
    insert into discord_panel_fails default values;
    delete from discord_panel_fails where at < now() - interval '1 day';
    return json_build_object('error', '인증번호가 맞지 않거나 5분이 지났어요.');   -- raise 하면 기록이 되돌려져서 return
  end if;
  t := encode(gen_random_bytes(32), 'hex');
  delete from discord_panel_sessions where expires_at < now();
  insert into discord_panel_sessions (token_hash, user_id, name, avatar, guilds, expires_at)
    values (encode(digest(t, 'sha256'), 'hex'), o.user_id, o.name, o.avatar, o.guilds, now() + interval '24 hours');
  return json_build_object('token', t, 'user', json_build_object('id', o.user_id, 'name', o.name, 'avatar', o.avatar), 'guilds', o.guilds);
end $$;
revoke all on function public.discord_panel_login(text) from public, anon, authenticated;
grant execute on function public.discord_panel_login(text) to service_role;
