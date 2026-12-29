-- v59 덕톡(talk.deokjil.xyz): 서버·채널 기반 대화 플랫폼
-- 테이블 앞머리 tk_. 쓰기는 모두 SECURITY DEFINER RPC, 읽기는 RLS(권한 비트 계산 tk_chan_perms).
-- 권한 비트: 1 보기 · 2 메시지 보내기 · 4 메시지 관리 · 8 채널 관리 · 16 역할 관리 · 32 추방 · 64 차단 · 128 초대 만들기
--           256 서버 관리 · 512 관리자 · 1024 @everyone · 2048 파일 첨부 · 4096 반응 · 8192 음성 접속 · 16384 말하기
--           32768 내 별명 바꾸기 · 65536 별명 관리 · 131072 타임아웃 · 262144 화면 공유·영상
create extension if not exists pgcrypto;

create table if not exists tk_users (
  id uuid primary key references auth.users on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9_.]{2,32}$'),
  name text not null check (char_length(name) between 1 and 32),
  avatar text, banner text check (banner is null or banner ~ '^#[0-9a-fA-F]{6}$'),
  about text check (char_length(about) <= 190),
  status text not null default 'online' check (status in ('online','idle','dnd','invisible')),
  custom_status text check (char_length(custom_status) <= 128),
  via text, created_at timestamptz not null default now()
);
create table if not exists tk_servers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  icon text, description text check (char_length(description) <= 300),
  owner uuid not null references tk_users on delete cascade,
  system_channel uuid, created_at timestamptz not null default now()
);
create table if not exists tk_members (
  server uuid not null references tk_servers on delete cascade,
  uid uuid not null references tk_users on delete cascade,
  nick text check (char_length(nick) <= 32),
  timeout_until timestamptz, joined_at timestamptz not null default now(),
  primary key (server, uid)
);
create index if not exists tk_members_uid on tk_members(uid);
create table if not exists tk_roles (
  id uuid primary key default gen_random_uuid(),
  server uuid not null references tk_servers on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  perms bigint not null default 0, pos int not null default 0,
  hoist boolean not null default false, mentionable boolean not null default false,
  everyone boolean not null default false
);
create index if not exists tk_roles_server on tk_roles(server);
create table if not exists tk_member_roles (
  server uuid not null, uid uuid not null, role uuid not null references tk_roles on delete cascade,
  primary key (uid, role), foreign key (server, uid) references tk_members on delete cascade
);
create index if not exists tk_member_roles_server on tk_member_roles(server);
create table if not exists tk_channels (
  id uuid primary key default gen_random_uuid(),
  server uuid references tk_servers on delete cascade,
  kind text not null check (kind in ('text','voice','category','dm','group','announce')),
  name text check (char_length(name) <= 100), topic text check (char_length(topic) <= 1024),
  parent uuid references tk_channels on delete set null, pos int not null default 0,
  slowmode int not null default 0 check (slowmode between 0 and 21600), nsfw boolean not null default false,
  owner uuid, icon text, last_msg bigint not null default 0, created_at timestamptz not null default now()
);
create index if not exists tk_channels_server on tk_channels(server);
create table if not exists tk_overwrites (
  channel uuid not null references tk_channels on delete cascade,
  role uuid not null references tk_roles on delete cascade,
  allow bigint not null default 0, deny bigint not null default 0,
  primary key (channel, role)
);
create table if not exists tk_dm (
  channel uuid not null references tk_channels on delete cascade,
  uid uuid not null references tk_users on delete cascade,
  hidden boolean not null default false,
  primary key (channel, uid)
);
create index if not exists tk_dm_uid on tk_dm(uid);
create table if not exists tk_messages (
  id bigint generated always as identity primary key,
  channel uuid not null references tk_channels on delete cascade,
  author uuid references tk_users on delete set null,
  content text not null default '' check (char_length(content) <= 4000),
  reply_to bigint, attachments jsonb not null default '[]',
  kind text not null default 'default', pinned boolean not null default false,
  edited_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists tk_messages_ch on tk_messages(channel, id desc);
create table if not exists tk_reactions (
  msg bigint not null references tk_messages on delete cascade,
  uid uuid not null references tk_users on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 32),
  channel uuid not null, created_at timestamptz not null default now(),
  primary key (msg, uid, emoji)
);
create table if not exists tk_invites (
  code text primary key, server uuid not null references tk_servers on delete cascade,
  creator uuid references tk_users on delete set null, uses int not null default 0,
  max_uses int, expires_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists tk_bans (
  server uuid not null references tk_servers on delete cascade, uid uuid not null references tk_users on delete cascade,
  reason text, by uuid, created_at timestamptz not null default now(), primary key (server, uid)
);
create table if not exists tk_friends (
  a uuid not null references tk_users on delete cascade, b uuid not null references tk_users on delete cascade,
  status text not null check (status in ('pending','accepted')), requester uuid not null,
  created_at timestamptz not null default now(), primary key (a, b), check (a < b)
);
create table if not exists tk_blocks (
  uid uuid not null references tk_users on delete cascade, target uuid not null references tk_users on delete cascade,
  primary key (uid, target)
);
create table if not exists tk_reads (
  uid uuid not null references tk_users on delete cascade, channel uuid not null references tk_channels on delete cascade,
  last_id bigint not null default 0, primary key (uid, channel)
);
create table if not exists tk_rate (uid uuid primary key, t timestamptz[] not null default '{}');

/* ---------- 권한 계산 ---------- */
create or replace function tk_all() returns bigint language sql immutable as $$ select 524287::bigint $$;
create or replace function tk_is_mem(p_server uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tk_members where server = p_server and uid = auth.uid()) $$;
create or replace function tk_in_dm(p_ch uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tk_dm where channel = p_ch and uid = auth.uid()) $$;
create or replace function tk_server_perms(p_server uuid, p_uid uuid) returns bigint language plpgsql stable security definer set search_path = public as $$
declare p bigint;
begin
  if p_uid is null then return 0; end if;
  if exists (select 1 from tk_servers where id = p_server and owner = p_uid) then return tk_all(); end if;
  if not exists (select 1 from tk_members where server = p_server and uid = p_uid) then return 0; end if;
  select coalesce(bit_or(r.perms), 0) into p from tk_roles r
   where r.server = p_server and (r.everyone or exists (select 1 from tk_member_roles mr where mr.role = r.id and mr.uid = p_uid));
  if p & 512 <> 0 then return tk_all(); end if;
  return p;
end $$;
-- 역할 높이: 그 사람이 가진 가장 높은 역할의 pos (주인은 아주 큰 값)
create or replace function tk_top(p_server uuid, p_uid uuid) returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from tk_servers where id = p_server and owner = p_uid) then 1000000
    else coalesce((select max(r.pos) from tk_member_roles mr join tk_roles r on r.id = mr.role where mr.server = p_server and mr.uid = p_uid), 0) end $$;
create or replace function tk_chan_perms(p_ch uuid, p_uid uuid) returns bigint language plpgsql stable security definer set search_path = public as $$
declare c tk_channels; base bigint; src uuid; ea bigint := 0; ed bigint := 0; ra bigint := 0; rd bigint := 0; tu timestamptz;
begin
  if p_uid is null then return 0; end if;
  select * into c from tk_channels where id = p_ch;
  if not found then return 0; end if;
  if c.server is null then
    if exists (select 1 from tk_dm where channel = p_ch and uid = p_uid) then return 1|2|2048|4096|8192|16384|262144; end if;
    return 0;
  end if;
  base := tk_server_perms(c.server, p_uid);
  if base = 0 or base = tk_all() then return base; end if;
  -- 채널에 덮어쓰기가 없으면 카테고리 것을 따름(동기화)
  src := case when exists (select 1 from tk_overwrites where channel = p_ch) then p_ch else coalesce(c.parent, p_ch) end;
  select coalesce(bit_or(o.allow) filter (where r.everyone), 0), coalesce(bit_or(o.deny) filter (where r.everyone), 0),
         coalesce(bit_or(o.allow) filter (where not r.everyone), 0), coalesce(bit_or(o.deny) filter (where not r.everyone), 0)
    into ea, ed, ra, rd
    from tk_overwrites o join tk_roles r on r.id = o.role
   where o.channel = src and (r.everyone or exists (select 1 from tk_member_roles mr where mr.role = r.id and mr.uid = p_uid));
  base := (base & ~ed) | ea; base := (base & ~rd) | ra;
  if base & 1 = 0 then return 0; end if;
  select timeout_until into tu from tk_members where server = c.server and uid = p_uid;
  if tu is not null and tu > now() then base := base & ~(2|4096|8192|16384|262144); end if;
  return base;
end $$;
create or replace function tk_can(p_ch uuid, p_perm bigint) returns boolean language sql stable security definer set search_path = public as $$
  select (tk_chan_perms(p_ch, auth.uid()) & p_perm) = p_perm $$;
create or replace function tk_scan(p_server uuid, p_perm bigint) returns boolean language sql stable security definer set search_path = public as $$
  select (tk_server_perms(p_server, auth.uid()) & p_perm) = p_perm $$;

/* ---------- RLS: 읽기만 ---------- */
do $$ declare t text; begin
  foreach t in array array['tk_users','tk_servers','tk_members','tk_roles','tk_member_roles','tk_channels','tk_overwrites','tk_dm','tk_messages','tk_reactions','tk_invites','tk_bans','tk_friends','tk_blocks','tk_reads','tk_rate'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists tk_read on %I', t);
  end loop;
end $$;
create policy tk_read on tk_users for select to authenticated using (true);
create policy tk_read on tk_servers for select to authenticated using (tk_is_mem(id));
create policy tk_read on tk_members for select to authenticated using (tk_is_mem(server));
create policy tk_read on tk_roles for select to authenticated using (tk_is_mem(server));
create policy tk_read on tk_member_roles for select to authenticated using (tk_is_mem(server));
create policy tk_read on tk_channels for select to authenticated using (case when server is null then tk_in_dm(id) when kind = 'category' then tk_is_mem(server) else tk_can(id, 1) end);
create policy tk_read on tk_overwrites for select to authenticated using (exists (select 1 from tk_channels c where c.id = channel and tk_is_mem(c.server)));
create policy tk_read on tk_dm for select to authenticated using (tk_in_dm(channel));
create policy tk_read on tk_messages for select to authenticated using (tk_can(channel, 1));
create policy tk_read on tk_reactions for select to authenticated using (tk_can(channel, 1));
create policy tk_read on tk_invites for select to authenticated using (tk_is_mem(server));
create policy tk_read on tk_bans for select to authenticated using (tk_scan(server, 64));
create policy tk_read on tk_friends for select to authenticated using (auth.uid() in (a, b));
create policy tk_read on tk_blocks for select to authenticated using (uid = auth.uid());
create policy tk_read on tk_reads for select to authenticated using (uid = auth.uid());

/* ---------- 실시간 ---------- */
alter table tk_messages replica identity default;
do $$ declare t text; begin
  foreach t in array array['tk_messages','tk_reactions','tk_channels','tk_members','tk_member_roles','tk_roles','tk_servers','tk_friends','tk_dm','tk_overwrites'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
-- 비공개 방송 채널: tk:online(로그인한 사람 모두) · tk:c:<채널>(입력 중·음성 신호, 그 채널을 볼 수 있는 사람만)
create or replace function tk_topic_ok(p_topic text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare id uuid;
begin
  if auth.uid() is null then return false; end if;
  if p_topic = 'tk:online' then return exists (select 1 from tk_users where tk_users.id = auth.uid()); end if;
  if p_topic like 'tk:c:%' then
    begin id := substr(p_topic, 6)::uuid; exception when others then return false; end;
    return tk_can(id, 1);
  end if;
  if p_topic like 'tk:v:%' then
    begin id := substr(p_topic, 6)::uuid; exception when others then return false; end;
    return tk_can(id, 8193);
  end if;
  return false;
end $$;
drop policy if exists tk_rt_read on realtime.messages;
drop policy if exists tk_rt_write on realtime.messages;
create policy tk_rt_read on realtime.messages for select to authenticated using (realtime.topic() like 'tk:%' and public.tk_topic_ok(realtime.topic()));
create policy tk_rt_write on realtime.messages for insert to authenticated with check (realtime.topic() like 'tk:%' and public.tk_topic_ok(realtime.topic()));

/* ---------- 저장소: 첨부·프로필 사진 (공개 버킷, 내 폴더에만 올림, 25MB) ---------- */
insert into storage.buckets (id, name, public, file_size_limit) values ('talk', 'talk', true, 26214400)
  on conflict (id) do update set public = true, file_size_limit = 26214400;
drop policy if exists tk_up on storage.objects;
create policy tk_up on storage.objects for insert to authenticated with check (bucket_id = 'talk' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists tk_del on storage.objects;
create policy tk_del on storage.objects for delete to authenticated using (bucket_id = 'talk' and (storage.foldername(name))[1] = auth.uid()::text);

/* ---------- 도구 ---------- */
create or replace function tk_uid() returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  if not exists (select 1 from tk_users where id = auth.uid()) then raise exception '먼저 덕톡 프로필을 만들어 주세요.'; end if;
  return auth.uid();
end $$;
create or replace function tk_need(p_server uuid, p_perm bigint) returns void language plpgsql stable security definer set search_path = public as $$
begin if not tk_scan(p_server, p_perm) then raise exception '권한이 없어요.'; end if; end $$;
create or replace function tk_code(n int) returns text language sql volatile as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (random() * 54)::int, 1), '') from generate_series(1, n) $$;
-- 도배 막기: 5초에 8개
create or replace function tk_throttle() returns void language plpgsql security definer set search_path = public as $$
declare ts timestamptz[];
begin
  insert into tk_rate(uid) values (auth.uid()) on conflict do nothing;
  select array(select x from unnest(t) x where x > now() - interval '5 seconds') into ts from tk_rate where uid = auth.uid() for update;
  if coalesce(array_length(ts, 1), 0) >= 8 then raise exception '너무 빨라요. 잠깐 쉬었다가 보내 주세요.'; end if;
  update tk_rate set t = ts || now() where uid = auth.uid();
end $$;
create or replace function tk_sys(p_ch uuid, p_author uuid, p_kind text, p_content text default '') returns void language plpgsql security definer set search_path = public as $$
declare mid bigint;
begin
  if p_ch is null then return; end if;
  insert into tk_messages(channel, author, content, kind) values (p_ch, p_author, coalesce(p_content, ''), p_kind) returning id into mid;
  update tk_channels set last_msg = mid where id = p_ch;
end $$;

/* ---------- 프로필 ---------- */
create or replace function tk_me() returns tk_users language sql stable security definer set search_path = public as $$
  select * from tk_users where id = auth.uid() $$;
-- 처음 만들 때 덕질역 닉네임·사진을 기본값으로 쓸 수 있게
create or replace function tk_suggest() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('nick', p.nick, 'avatar', p.avatar,
    'provider', (select raw_app_meta_data->>'provider' from auth.users where id = auth.uid()),
    'meta', (select json_build_object('name', coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', raw_user_meta_data->>'user_name'), 'avatar', raw_user_meta_data->>'avatar_url', 'user_name', raw_user_meta_data->>'user_name') from auth.users where id = auth.uid()))
  from (select 1) x left join profiles p on p.id = auth.uid() $$;
create or replace function tk_setup(p_handle text, p_name text, p_avatar text default null, p_via text default null) returns tk_users language plpgsql security definer set search_path = public as $$
declare r tk_users;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  p_handle := lower(btrim(p_handle)); p_name := btrim(p_name);
  if p_handle !~ '^[a-z0-9_.]{2,32}$' then raise exception '사용자명은 영어 소문자·숫자·_·. 2~32글자예요.'; end if;
  if char_length(p_name) not between 1 and 32 then raise exception '표시 이름은 1~32글자예요.'; end if;
  if exists (select 1 from tk_users where handle = p_handle and id <> auth.uid()) then raise exception '이미 쓰는 사용자명이에요.'; end if;
  insert into tk_users(id, handle, name, avatar, via) values (auth.uid(), p_handle, p_name, nullif(p_avatar, ''), p_via)
    on conflict (id) do update set handle = excluded.handle, name = excluded.name
    returning * into r;
  return r;
end $$;
create or replace function tk_profile(p jsonb) returns tk_users language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); r tk_users; h text;
begin
  if p ? 'handle' then h := lower(btrim(p->>'handle'));
    if h !~ '^[a-z0-9_.]{2,32}$' then raise exception '사용자명은 영어 소문자·숫자·_·. 2~32글자예요.'; end if;
    if exists (select 1 from tk_users where handle = h and id <> me) then raise exception '이미 쓰는 사용자명이에요.'; end if;
    update tk_users set handle = h where id = me; end if;
  update tk_users set
    name = case when p ? 'name' then btrim(p->>'name') else name end,
    avatar = case when p ? 'avatar' then nullif(p->>'avatar', '') else avatar end,
    banner = case when p ? 'banner' then nullif(p->>'banner', '') else banner end,
    about = case when p ? 'about' then nullif(p->>'about', '') else about end,
    status = case when p ? 'status' then p->>'status' else status end,
    custom_status = case when p ? 'custom_status' then nullif(p->>'custom_status', '') else custom_status end
  where id = me returning * into r;
  return r;
end $$;

/* ---------- 서버 ---------- */
create or replace function tk_server_create(p_name text, p_icon text default null) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); s uuid; cat1 uuid; cat2 uuid; gen uuid;
begin
  if (select count(*) from tk_members where uid = me) >= 200 then raise exception '서버는 200개까지 들어갈 수 있어요.'; end if;
  insert into tk_servers(name, icon, owner) values (btrim(p_name), nullif(p_icon, ''), me) returning id into s;
  insert into tk_roles(server, name, perms, pos, everyone) values (s, '@everyone', 1|2|128|1024|2048|4096|8192|16384|32768|262144, 0, true);
  insert into tk_members(server, uid) values (s, me);
  insert into tk_channels(server, kind, name, pos) values (s, 'category', '채팅 채널', 0) returning id into cat1;
  insert into tk_channels(server, kind, name, pos) values (s, 'category', '음성 채널', 1) returning id into cat2;
  insert into tk_channels(server, kind, name, parent, pos) values (s, 'text', '일반', cat1, 0) returning id into gen;
  insert into tk_channels(server, kind, name, parent, pos) values (s, 'voice', '일반', cat2, 0);
  update tk_servers set system_channel = gen where id = s;
  perform tk_sys(gen, me, 'created', btrim(p_name));
  return s;
end $$;
create or replace function tk_server_update(p_server uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tk_uid(); perform tk_need(p_server, 256);
  update tk_servers set
    name = case when p ? 'name' then btrim(p->>'name') else name end,
    icon = case when p ? 'icon' then nullif(p->>'icon', '') else icon end,
    description = case when p ? 'description' then nullif(p->>'description', '') else description end,
    system_channel = case when p ? 'system_channel' then nullif(p->>'system_channel', '')::uuid else system_channel end
  where id = p_server;
end $$;
create or replace function tk_server_delete(p_server uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from tk_servers where id = p_server and owner = tk_uid()) then raise exception '서버 주인만 지울 수 있어요.'; end if;
  delete from tk_servers where id = p_server;
end $$;
create or replace function tk_transfer(p_server uuid, p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from tk_servers where id = p_server and owner = tk_uid()) then raise exception '서버 주인만 넘길 수 있어요.'; end if;
  if not exists (select 1 from tk_members where server = p_server and uid = p_uid) then raise exception '서버 멤버가 아니에요.'; end if;
  update tk_servers set owner = p_uid where id = p_server;
end $$;

/* ---------- 초대 ---------- */
create or replace function tk_invite_create(p_server uuid, p_max int default null, p_hours int default 168) returns text language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); c text;
begin
  perform tk_need(p_server, 128);
  loop c := tk_code(8); exit when not exists (select 1 from tk_invites where code = c); end loop;
  insert into tk_invites(code, server, creator, max_uses, expires_at)
    values (c, p_server, me, nullif(p_max, 0), case when coalesce(p_hours, 0) > 0 then now() + make_interval(hours => p_hours) end);
  return c;
end $$;
create or replace function tk_invite_info(p_code text) returns json language sql stable security definer set search_path = public as $$
  select json_build_object('code', i.code, 'server', s.id, 'name', s.name, 'icon', s.icon, 'description', s.description,
    'members', (select count(*) from tk_members m where m.server = s.id),
    'inviter', (select name from tk_users where id = i.creator),
    'joined', exists (select 1 from tk_members m where m.server = s.id and m.uid = auth.uid()),
    'expired', (i.expires_at is not null and i.expires_at < now()) or (i.max_uses is not null and i.uses >= i.max_uses))
  from tk_invites i join tk_servers s on s.id = i.server where i.code = p_code $$;
create or replace function tk_join(p_code text) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); i tk_invites; sc uuid;
begin
  select * into i from tk_invites where code = p_code for update;
  if not found then raise exception '없는 초대 코드예요.'; end if;
  if exists (select 1 from tk_members where server = i.server and uid = me) then return i.server; end if;
  if (i.expires_at is not null and i.expires_at < now()) or (i.max_uses is not null and i.uses >= i.max_uses) then raise exception '만료된 초대예요.'; end if;
  if exists (select 1 from tk_bans where server = i.server and uid = me) then raise exception '이 서버에서 차단됐어요.'; end if;
  if (select count(*) from tk_members where uid = me) >= 200 then raise exception '서버는 200개까지 들어갈 수 있어요.'; end if;
  insert into tk_members(server, uid) values (i.server, me);
  update tk_invites set uses = uses + 1 where code = p_code;
  select system_channel into sc from tk_servers where id = i.server;
  perform tk_sys(sc, me, 'join');
  return i.server;
end $$;
create or replace function tk_invite_delete(p_code text) returns void language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  perform tk_uid(); select server into s from tk_invites where code = p_code;
  if s is null then return; end if;
  if not (tk_scan(s, 256) or exists (select 1 from tk_invites where code = p_code and creator = auth.uid())) then raise exception '권한이 없어요.'; end if;
  delete from tk_invites where code = p_code;
end $$;
create or replace function tk_leave(p_server uuid) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid();
begin
  if exists (select 1 from tk_servers where id = p_server and owner = me) then raise exception '서버 주인은 나갈 수 없어요. 주인을 넘기거나 서버를 지워 주세요.'; end if;
  delete from tk_members where server = p_server and uid = me;
end $$;

/* ---------- 멤버 관리 ---------- */
create or replace function tk_above(p_server uuid, p_target uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from tk_servers where id = p_server and owner = p_target) then raise exception '서버 주인에게는 할 수 없어요.'; end if;
  if tk_top(p_server, auth.uid()) <= tk_top(p_server, p_target) then raise exception '나보다 높거나 같은 역할에게는 할 수 없어요.'; end if;
end $$;
create or replace function tk_kick(p_server uuid, p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform tk_uid(); perform tk_need(p_server, 32); perform tk_above(p_server, p_uid);
  delete from tk_members where server = p_server and uid = p_uid; end $$;
create or replace function tk_ban(p_server uuid, p_uid uuid, p_reason text default null, p_purge boolean default false) returns void language plpgsql security definer set search_path = public as $$
begin perform tk_uid(); perform tk_need(p_server, 64); perform tk_above(p_server, p_uid);
  insert into tk_bans(server, uid, reason, by) values (p_server, p_uid, nullif(p_reason, ''), auth.uid()) on conflict do nothing;
  delete from tk_members where server = p_server and uid = p_uid;
  if p_purge then delete from tk_messages m using tk_channels c where c.id = m.channel and c.server = p_server and m.author = p_uid and m.created_at > now() - interval '1 day'; end if;
end $$;
create or replace function tk_unban(p_server uuid, p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform tk_uid(); perform tk_need(p_server, 64); delete from tk_bans where server = p_server and uid = p_uid; end $$;
create or replace function tk_timeout(p_server uuid, p_uid uuid, p_minutes int) returns void language plpgsql security definer set search_path = public as $$
begin perform tk_uid(); perform tk_need(p_server, 131072); perform tk_above(p_server, p_uid);
  update tk_members set timeout_until = case when coalesce(p_minutes, 0) > 0 then now() + make_interval(mins => least(p_minutes, 40320)) end where server = p_server and uid = p_uid; end $$;
create or replace function tk_nick(p_server uuid, p_uid uuid, p_nick text) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid();
begin
  if p_uid = me then if not tk_scan(p_server, 32768) and not tk_scan(p_server, 65536) then raise exception '권한이 없어요.'; end if;
  else perform tk_need(p_server, 65536); perform tk_above(p_server, p_uid); end if;
  update tk_members set nick = nullif(btrim(p_nick), '') where server = p_server and uid = p_uid;
end $$;

/* ---------- 역할 ---------- */
create or replace function tk_role_save(p_server uuid, p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); mine bigint; r tk_roles; nid uuid; want bigint;
begin
  perform tk_need(p_server, 16);
  mine := tk_server_perms(p_server, me);
  want := coalesce((p->>'perms')::bigint, 0) & tk_all();
  if p_id is null then
    if (select count(*) from tk_roles where server = p_server) >= 250 then raise exception '역할은 250개까지예요.'; end if;
    if want & ~mine <> 0 then raise exception '내가 없는 권한은 줄 수 없어요.'; end if;
    insert into tk_roles(server, name, color, perms, pos, hoist, mentionable)
      values (p_server, coalesce(nullif(btrim(p->>'name'), ''), '새 역할'), nullif(p->>'color', ''), want,
              least(tk_top(p_server, me) - 1, coalesce((select max(pos) from tk_roles where server = p_server), 0) + 1),
              coalesce((p->>'hoist')::boolean, false), coalesce((p->>'mentionable')::boolean, false))
      returning id into nid;
    return nid;
  end if;
  select * into r from tk_roles where id = p_id and server = p_server;
  if not found then raise exception '없는 역할이에요.'; end if;
  if not r.everyone and r.pos >= tk_top(p_server, me) then raise exception '나보다 높거나 같은 역할은 고칠 수 없어요.'; end if;
  if p ? 'perms' and (want # r.perms) & ~mine <> 0 then raise exception '내가 없는 권한은 바꿀 수 없어요.'; end if;
  update tk_roles set
    name = case when p ? 'name' and not r.everyone then coalesce(nullif(btrim(p->>'name'), ''), name) else name end,
    color = case when p ? 'color' then nullif(p->>'color', '') else color end,
    perms = case when p ? 'perms' then want else perms end,
    hoist = case when p ? 'hoist' then (p->>'hoist')::boolean else hoist end,
    mentionable = case when p ? 'mentionable' then (p->>'mentionable')::boolean else mentionable end
  where id = p_id;
  return p_id;
end $$;
create or replace function tk_role_delete(p_role uuid) returns void language plpgsql security definer set search_path = public as $$
declare r tk_roles;
begin
  perform tk_uid(); select * into r from tk_roles where id = p_role;
  if not found then return; end if;
  perform tk_need(r.server, 16);
  if r.everyone then raise exception '@everyone은 지울 수 없어요.'; end if;
  if r.pos >= tk_top(r.server, auth.uid()) then raise exception '나보다 높거나 같은 역할은 지울 수 없어요.'; end if;
  delete from tk_roles where id = p_role;
end $$;
-- 순서: ids 앞쪽이 높은 역할
create or replace function tk_role_order(p_server uuid, p_ids uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare n int := array_length(p_ids, 1); i int; top int;
begin
  perform tk_uid(); perform tk_need(p_server, 16); top := tk_top(p_server, auth.uid());
  for i in 1..coalesce(n, 0) loop
    update tk_roles set pos = n - i + 1 where id = p_ids[i] and server = p_server and not everyone and (top = 1000000 or pos < top) and n - i + 1 < top;
  end loop;
end $$;
create or replace function tk_role_assign(p_server uuid, p_uid uuid, p_role uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare r tk_roles;
begin
  perform tk_uid(); perform tk_need(p_server, 16);
  select * into r from tk_roles where id = p_role and server = p_server;
  if not found or r.everyone then raise exception '없는 역할이에요.'; end if;
  if r.pos >= tk_top(p_server, auth.uid()) then raise exception '나보다 높거나 같은 역할은 줄 수 없어요.'; end if;
  if p_on then insert into tk_member_roles(server, uid, role) values (p_server, p_uid, p_role) on conflict do nothing;
  else delete from tk_member_roles where uid = p_uid and role = p_role; end if;
end $$;

/* ---------- 채널 ---------- */
create or replace function tk_channel_save(p_server uuid, p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid; k text := coalesce(p->>'kind', 'text'); nm text := btrim(coalesce(p->>'name', ''));
begin
  perform tk_uid(); perform tk_need(p_server, 8);
  if k in ('text','announce') then nm := lower(regexp_replace(nm, '\s+', '-', 'g')); end if;
  if p_id is null then
    if k not in ('text','voice','category','announce') then raise exception '채널 종류가 이상해요.'; end if;
    if (select count(*) from tk_channels where server = p_server) >= 500 then raise exception '채널은 500개까지예요.'; end if;
    insert into tk_channels(server, kind, name, topic, parent, pos)
      values (p_server, k, coalesce(nullif(nm, ''), '새-채널'), nullif(p->>'topic', ''),
              case when k = 'category' then null else nullif(p->>'parent', '')::uuid end,
              coalesce((select max(pos) + 1 from tk_channels where server = p_server), 0))
      returning id into nid;
    if coalesce((p->>'private')::boolean, false) then
      insert into tk_overwrites(channel, role, deny) select nid, id, 1 from tk_roles where server = p_server and everyone;
    end if;
    return nid;
  end if;
  update tk_channels set
    name = case when p ? 'name' and nm <> '' then nm else name end,
    topic = case when p ? 'topic' then nullif(p->>'topic', '') else topic end,
    slowmode = case when p ? 'slowmode' then greatest(0, least(21600, (p->>'slowmode')::int)) else slowmode end,
    nsfw = case when p ? 'nsfw' then (p->>'nsfw')::boolean else nsfw end,
    parent = case when p ? 'parent' and kind <> 'category' then nullif(p->>'parent', '')::uuid else parent end
  where id = p_id and server = p_server;
  return p_id;
end $$;
create or replace function tk_channel_delete(p_ch uuid) returns void language plpgsql security definer set search_path = public as $$
declare s uuid;
begin perform tk_uid(); select server into s from tk_channels where id = p_ch;
  if s is null then raise exception '서버 채널이 아니에요.'; end if;
  perform tk_need(s, 8); delete from tk_channels where id = p_ch; end $$;
-- items: [{id, parent, pos}]
create or replace function tk_channel_order(p_server uuid, items jsonb) returns void language plpgsql security definer set search_path = public as $$
declare it jsonb;
begin perform tk_uid(); perform tk_need(p_server, 8);
  for it in select * from jsonb_array_elements(items) loop
    update tk_channels set pos = (it->>'pos')::int, parent = case when kind = 'category' then null else nullif(it->>'parent', '')::uuid end
     where id = (it->>'id')::uuid and server = p_server;
  end loop; end $$;
create or replace function tk_overwrite(p_ch uuid, p_role uuid, p_allow bigint, p_deny bigint) returns void language plpgsql security definer set search_path = public as $$
declare s uuid;
begin perform tk_uid(); select server into s from tk_channels where id = p_ch;
  if s is null then raise exception '서버 채널이 아니에요.'; end if;
  if not (tk_scan(s, 16) or tk_scan(s, 8)) then raise exception '권한이 없어요.'; end if;
  if not exists (select 1 from tk_roles where id = p_role and server = s) then raise exception '없는 역할이에요.'; end if;
  if coalesce(p_allow, 0) = 0 and coalesce(p_deny, 0) = 0 then delete from tk_overwrites where channel = p_ch and role = p_role;
  else insert into tk_overwrites(channel, role, allow, deny) values (p_ch, p_role, p_allow & tk_all(), p_deny & tk_all())
    on conflict (channel, role) do update set allow = excluded.allow, deny = excluded.deny; end if;
end $$;
-- 채널을 카테고리 권한과 맞춤(덮어쓰기 지움)
create or replace function tk_channel_sync(p_ch uuid) returns void language plpgsql security definer set search_path = public as $$
declare s uuid;
begin perform tk_uid(); select server into s from tk_channels where id = p_ch; perform tk_need(s, 8);
  delete from tk_overwrites where channel = p_ch; end $$;

/* ---------- 메시지 ---------- */
create or replace function tk_send(p_ch uuid, p_content text, p_reply bigint default null, p_files jsonb default '[]') returns bigint language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); c tk_channels; perm bigint; mid bigint; last timestamptz; other uuid;
begin
  select * into c from tk_channels where id = p_ch;
  if not found or c.kind in ('category', 'voice') then raise exception '메시지를 보낼 수 없는 채널이에요.'; end if;
  perm := tk_chan_perms(p_ch, me);
  if perm & 2 = 0 then raise exception '이 채널에 메시지를 보낼 권한이 없어요.'; end if;
  if c.kind = 'announce' and perm & 4 = 0 then raise exception '공지 채널은 메시지 관리 권한이 있어야 써요.'; end if;
  p_content := coalesce(p_content, ''); p_files := coalesce(p_files, '[]'::jsonb);
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 10 then raise exception '파일은 10개까지예요.'; end if;
  if jsonb_array_length(p_files) > 0 and perm & 2048 = 0 then raise exception '파일을 올릴 권한이 없어요.'; end if;
  if btrim(p_content) = '' and jsonb_array_length(p_files) = 0 then raise exception '빈 메시지예요.'; end if;
  if char_length(p_content) > 4000 then raise exception '메시지는 4000글자까지예요.'; end if;
  if perm & 1024 = 0 then p_content := regexp_replace(p_content, '@(everyone|here)', '@' || chr(8203) || '\1', 'g'); end if;
  -- 파일은 덕톡 저장소 주소만
  if exists (select 1 from jsonb_array_elements(p_files) f where coalesce(f->>'url', '') !~ '^https://hwkcgmressjfwlxbrkpk\.supabase\.co/storage/v1/object/public/talk/') then raise exception '파일 주소가 이상해요.'; end if;
  if c.server is null then
    select uid into other from tk_dm where channel = p_ch and uid <> me limit 1;
    if c.kind = 'dm' and exists (select 1 from tk_blocks where uid = other and target = me) then raise exception '이 사람에게는 메시지를 보낼 수 없어요.'; end if;
    update tk_dm set hidden = false where channel = p_ch;
  end if;
  if c.slowmode > 0 and perm & 4 = 0 then
    select max(created_at) into last from tk_messages where channel = p_ch and author = me;
    if last is not null and last > now() - make_interval(secs => c.slowmode) then raise exception '슬로우 모드: %초 뒤에 보낼 수 있어요.', ceil(extract(epoch from (last + make_interval(secs => c.slowmode) - now()))); end if;
  end if;
  perform tk_throttle();
  insert into tk_messages(channel, author, content, reply_to, attachments)
    values (p_ch, me, p_content, case when p_reply is not null and exists (select 1 from tk_messages where id = p_reply and channel = p_ch) then p_reply end, p_files)
    returning id into mid;
  update tk_channels set last_msg = mid where id = p_ch;
  insert into tk_reads(uid, channel, last_id) values (me, p_ch, mid) on conflict (uid, channel) do update set last_id = greatest(tk_reads.last_id, mid);
  return mid;
end $$;
create or replace function tk_edit(p_id bigint, p_content text) returns void language plpgsql security definer set search_path = public as $$
declare m tk_messages;
begin
  select * into m from tk_messages where id = p_id;
  if not found or m.author is distinct from tk_uid() or m.kind <> 'default' then raise exception '내 메시지만 고칠 수 있어요.'; end if;
  if char_length(coalesce(p_content, '')) > 4000 then raise exception '메시지는 4000글자까지예요.'; end if;
  if btrim(coalesce(p_content, '')) = '' and jsonb_array_length(m.attachments) = 0 then raise exception '빈 메시지예요.'; end if;
  if not tk_can(m.channel, 1024) then p_content := regexp_replace(p_content, '@(everyone|here)', '@' || chr(8203) || '\1', 'g'); end if;
  update tk_messages set content = p_content, edited_at = now() where id = p_id;
end $$;
create or replace function tk_delete(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare m tk_messages;
begin
  select * into m from tk_messages where id = p_id;
  if not found then return; end if;
  if m.author is distinct from tk_uid() and not tk_can(m.channel, 4) then raise exception '권한이 없어요.'; end if;
  delete from tk_messages where id = p_id;
end $$;
create or replace function tk_pin(p_id bigint, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare m tk_messages;
begin
  select * into m from tk_messages where id = p_id;
  if not found then raise exception '없는 메시지예요.'; end if;
  perform tk_uid();
  if not (tk_can(m.channel, 4) or tk_in_dm(m.channel)) then raise exception '권한이 없어요.'; end if;
  if p_on and (select count(*) from tk_messages where channel = m.channel and pinned) >= 50 then raise exception '고정은 채널마다 50개까지예요.'; end if;
  update tk_messages set pinned = p_on where id = p_id;
  if p_on then perform tk_sys(m.channel, auth.uid(), 'pin', p_id::text); end if;
end $$;
create or replace function tk_react(p_id bigint, p_emoji text, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare m tk_messages;
begin
  select * into m from tk_messages where id = p_id;
  if not found then raise exception '없는 메시지예요.'; end if;
  perform tk_uid();
  if p_on then
    if not tk_can(m.channel, 4096) then raise exception '반응을 달 권한이 없어요.'; end if;
    if (select count(distinct emoji) from tk_reactions where msg = p_id) >= 20 and not exists (select 1 from tk_reactions where msg = p_id and emoji = p_emoji) then raise exception '반응은 20종류까지예요.'; end if;
    insert into tk_reactions(msg, uid, emoji, channel) values (p_id, auth.uid(), p_emoji, m.channel) on conflict do nothing;
  else delete from tk_reactions where msg = p_id and uid = auth.uid() and emoji = p_emoji; end if;
end $$;
create or replace function tk_read(p_ch uuid, p_last bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not tk_can(p_ch, 1) then return; end if;
  insert into tk_reads(uid, channel, last_id) values (auth.uid(), p_ch, p_last)
    on conflict (uid, channel) do update set last_id = greatest(tk_reads.last_id, excluded.last_id);
end $$;
-- 안 읽은 채널: 채널 · 안 읽은 수(최대 99) · 나를 부른 수
create or replace function tk_unread() returns table(channel uuid, n int, mentions int) language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, c.last_msg, coalesce(r.last_id, 0) as rd from tk_channels c
      left join tk_reads r on r.channel = c.id and r.uid = auth.uid()
     where c.kind not in ('category','voice') and c.last_msg > coalesce(r.last_id, 0)
       and ((c.server is null and tk_in_dm(c.id)) or (c.server is not null and tk_is_mem(c.server)))
  ), ok as (select * from mine where tk_can(id, 1))
  select ok.id, (select count(*)::int from (select 1 from tk_messages m where m.channel = ok.id and m.id > ok.rd and m.author is distinct from auth.uid() limit 99) x),
    (select count(*)::int from tk_messages m where m.channel = ok.id and m.id > ok.rd and m.author is distinct from auth.uid()
       and (m.content like '%<@' || auth.uid()::text || '>%' or m.content ~ '(^|[^' || chr(8203) || '])@(everyone|here)'
         or exists (select 1 from tk_member_roles mr join tk_channels c2 on c2.id = ok.id where mr.server = c2.server and mr.uid = auth.uid() and m.content like '%<@&' || mr.role::text || '>%')
         or exists (select 1 from tk_channels c3 where c3.id = ok.id and c3.server is null)))
  from ok $$;
create or replace function tk_search(p_server uuid, p_q text, p_limit int default 25) returns setof tk_messages language sql stable security definer set search_path = public as $$
  select m.* from tk_messages m join tk_channels c on c.id = m.channel
   where ((p_server is null and c.server is null and tk_in_dm(c.id)) or (c.server = p_server and tk_is_mem(p_server)))
     and m.kind = 'default' and m.content ilike '%' || replace(replace(p_q, '%', '\%'), '_', '\_') || '%' and tk_can(c.id, 1)
   order by m.id desc limit least(coalesce(p_limit, 25), 50) $$;

/* ---------- 개인 메시지·친구·차단 ---------- */
create or replace function tk_dm_open(p_uid uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); ch uuid;
begin
  if p_uid = me then raise exception '나에게는 보낼 수 없어요.'; end if;
  if not exists (select 1 from tk_users where id = p_uid) then raise exception '없는 사람이에요.'; end if;
  select d1.channel into ch from tk_dm d1 join tk_dm d2 on d2.channel = d1.channel join tk_channels c on c.id = d1.channel
   where c.kind = 'dm' and d1.uid = me and d2.uid = p_uid limit 1;
  if ch is null then
    insert into tk_channels(kind) values ('dm') returning id into ch;
    insert into tk_dm(channel, uid) values (ch, me), (ch, p_uid);
  else update tk_dm set hidden = false where channel = ch and uid = me; end if;
  return ch;
end $$;
create or replace function tk_group_create(p_uids uuid[], p_name text default null) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); ch uuid; u uuid;
begin
  if coalesce(array_length(p_uids, 1), 0) < 1 or array_length(p_uids, 1) > 9 then raise exception '그룹 메시지는 나 포함 10명까지예요.'; end if;
  insert into tk_channels(kind, name, owner) values ('group', nullif(btrim(p_name), ''), me) returning id into ch;
  insert into tk_dm(channel, uid) values (ch, me);
  foreach u in array p_uids loop if u <> me and exists (select 1 from tk_users where id = u) then insert into tk_dm(channel, uid) values (ch, u) on conflict do nothing; end if; end loop;
  return ch;
end $$;
create or replace function tk_group_leave(p_ch uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform tk_uid(); delete from tk_dm d using tk_channels c where c.id = d.channel and c.kind = 'group' and d.channel = p_ch and d.uid = auth.uid();
  if not exists (select 1 from tk_dm where channel = p_ch) then delete from tk_channels where id = p_ch and kind = 'group'; end if; end $$;
create or replace function tk_dm_hide(p_ch uuid) returns void language sql security definer set search_path = public as $$
  update tk_dm set hidden = true where channel = p_ch and uid = auth.uid() $$;
create or replace function tk_friend(p_target uuid, p_action text) returns text language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); x uuid := least(me, p_target); y uuid := greatest(me, p_target); f tk_friends;
begin
  if p_target = me then raise exception '나 자신이에요.'; end if;
  select * into f from tk_friends where a = x and b = y;
  if p_action = 'add' then
    if exists (select 1 from tk_blocks where uid = p_target and target = me) then raise exception '친구 요청을 보낼 수 없어요.'; end if;
    if found then
      if f.status = 'pending' and f.requester <> me then update tk_friends set status = 'accepted' where a = x and b = y; return 'accepted'; end if;
      return f.status;
    end if;
    insert into tk_friends(a, b, status, requester) values (x, y, 'pending', me); return 'pending';
  elsif p_action = 'accept' then
    if not found or f.requester = me then raise exception '받은 친구 요청이 없어요.'; end if;
    update tk_friends set status = 'accepted' where a = x and b = y; return 'accepted';
  elsif p_action = 'remove' then delete from tk_friends where a = x and b = y; return 'removed';
  elsif p_action = 'block' then delete from tk_friends where a = x and b = y; insert into tk_blocks values (me, p_target) on conflict do nothing; return 'blocked';
  elsif p_action = 'unblock' then delete from tk_blocks where uid = me and target = p_target; return 'unblocked';
  end if;
  raise exception '알 수 없는 동작이에요.';
end $$;
create or replace function tk_find_user(p_handle text) returns uuid language sql stable security definer set search_path = public as $$
  select id from tk_users where handle = lower(btrim(p_handle)) $$;

-- 다른 사람이 만든 함수 이름과 겹치지 않게 public 실행 권한은 로그인한 사람만
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tk\_%' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
grant execute on function tk_invite_info(text) to anon;
