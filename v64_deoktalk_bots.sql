-- v64 덕톡 봇·웹훅
-- · 봇 = tk_users.bot 이 true 인 계정(auth.users 는 서버 함수 talk-bot 이 만듦, 로그인할 방법 없음)
-- · 봇 토큰·웹훅 토큰은 sha256 해시만 저장. 읽기는 RPC 로만(표에 select 정책 없음)
-- · 봇이 하는 일은 모두 서버 함수(service_role)가 tk_bot_do 로: 그 봇으로 auth.uid() 를 바꿔서 사람과 같은 tk_* 함수를 부름(권한·도배 막기 그대로)
-- · 메시지 meta: {wh:{id,name,avatar}, src:'discord'|'hook', embeds:[{title,description,url,color,footer,fields:[{name,value,inline}]}]}

alter table tk_users add column if not exists bot boolean not null default false;
alter table tk_messages add column if not exists meta jsonb;

create table if not exists tk_bots (
  id uuid primary key references tk_users on delete cascade,
  owner uuid references tk_users on delete cascade,          -- null = 덕톡 공식 봇
  token_hash text,
  public boolean not null default false,                     -- 아무 서버나 추가할 수 있음
  discord boolean not null default false,                    -- S봇: 디스코드 봇 토큰으로 증명
  description text check (char_length(description) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists tk_bots_owner on tk_bots(owner);
create table if not exists tk_webhooks (
  id uuid primary key default gen_random_uuid(),
  channel uuid not null references tk_channels on delete cascade,
  server uuid references tk_servers on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  avatar text,
  token_hash text not null,
  creator uuid references tk_users on delete set null,
  created_at timestamptz not null default now(),
  last_used timestamptz
);
create index if not exists tk_webhooks_channel on tk_webhooks(channel);
alter table tk_bots enable row level security;
alter table tk_webhooks enable row level security;

create or replace function tk_sha(p text) returns text language sql immutable as $$ select encode(extensions.digest(convert_to(coalesce(p, ''), 'UTF8'), 'sha256'), 'hex') $$;
-- 웹훅·봇 프로필 그림은 디스코드 CDN·덕톡 저장소·덕질역만(남의 서버로 보는 사람 IP가 새지 않게)
create or replace function tk_img_ok(p text) returns boolean language sql immutable as $$
  select p is null or p ~ '^https://(cdn\.discordapp\.com|media\.discordapp\.net|hwkcgmressjfwlxbrkpk\.supabase\.co/storage/v1/object/public/talk|deokjil\.xyz)/' $$;

-- 임베드 다듬기: 5개, 글자 수 자르기, 주소는 https 만
create or replace function tk_clean_embeds(p jsonb) returns jsonb language plpgsql immutable as $$
declare e jsonb; out jsonb := '[]'; f jsonb; fs jsonb; n int := 0; col int;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return null; end if;
  for e in select * from jsonb_array_elements(p) loop
    exit when n >= 5; if jsonb_typeof(e) <> 'object' then continue; end if;
    fs := '[]';
    if jsonb_typeof(e->'fields') = 'array' then
      for f in select * from jsonb_array_elements(e->'fields') limit 10 loop
        if jsonb_typeof(f) = 'object' and coalesce(f->>'name', '') <> '' then
          fs := fs || jsonb_build_array(jsonb_build_object('name', left(f->>'name', 256), 'value', left(coalesce(f->>'value', ''), 1024), 'inline', coalesce((f->>'inline')::boolean, false)));
        end if;
      end loop;
    end if;
    col := case when jsonb_typeof(e->'color') = 'number' then least(greatest((e->>'color')::numeric::int, 0), 16777215) end;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'title', left(nullif(e->>'title', ''), 256),
      'description', left(nullif(e->>'description', ''), 4096),
      'url', case when coalesce(e->>'url', '') ~ '^https?://' then left(e->>'url', 500) end,
      'color', col,
      'footer', left(nullif(coalesce(e->'footer'->>'text', case when jsonb_typeof(e->'footer') = 'string' then e->>'footer' end), ''), 2048),
      'author', left(nullif(coalesce(e->'author'->>'name', ''), ''), 256),
      'fields', case when jsonb_array_length(fs) > 0 then fs end)));
    n := n + 1;
  end loop;
  return case when jsonb_array_length(out) > 0 then out end;
end $$;

-- service_role 안에서 그 봇이 된 것처럼(auth.uid())
create or replace function tk_act_as(p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
end $$;

/* ---------- 봇 만들기·관리 (서버 함수가 부름) ---------- */
create or replace function tk_bot_register(p_owner uuid, p_uid uuid, p_handle text, p_name text, p_avatar text, p_hash text, p_public boolean, p_discord boolean default false) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_owner is not null and (select count(*) from tk_bots where owner = p_owner) >= 5 then raise exception '봇은 5개까지 만들 수 있어요.'; end if;
  if exists (select 1 from tk_users where handle = lower(p_handle)) then raise exception '이미 있는 사용자명이에요.'; end if;
  if not tk_img_ok(p_avatar) then p_avatar := null; end if;
  insert into tk_users(id, handle, name, avatar, bot, via) values (p_uid, lower(p_handle), p_name, p_avatar, true, case when p_discord then 'discord-bot' else 'bot' end);
  insert into tk_bots(id, owner, token_hash, public, discord) values (p_uid, p_owner, p_hash, coalesce(p_public, false), coalesce(p_discord, false));
end $$;
-- 토큰 확인: 'tkb.<봇id>.<비밀>' → 봇 id
create or replace function tk_bot_auth(p_token text) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  begin v := split_part(p_token, '.', 2)::uuid; exception when others then return null; end;
  if split_part(p_token, '.', 1) <> 'tkb' then return null; end if;
  return (select b.id from tk_bots b where b.id = v and b.token_hash = tk_sha(p_token));
end $$;
create or replace function tk_bot_discord() returns uuid language sql stable security definer set search_path = public as $$
  select id from tk_bots where discord order by created_at limit 1 $$;

-- 내 봇 목록·바꾸기 (사람이 화면에서)
create or replace function tk_bot_mine() returns table(id uuid, handle text, name text, avatar text, public boolean, description text, servers int, created_at timestamptz) language sql stable security definer set search_path = public as $$
  select u.id, u.handle, u.name, u.avatar, b.public, b.description, (select count(*)::int from tk_members m where m.uid = u.id), b.created_at
  from tk_bots b join tk_users u on u.id = b.id where b.owner = auth.uid() order by b.created_at $$;
create or replace function tk_bot_update(p_bot uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tk_uid();
  if not exists (select 1 from tk_bots where id = p_bot and owner = auth.uid()) then raise exception '내 봇이 아니에요.'; end if;
  if p ? 'name' then update tk_users set name = left(btrim(p->>'name'), 32) where id = p_bot and btrim(p->>'name') <> ''; end if;
  if p ? 'avatar' then update tk_users set avatar = case when tk_img_ok(nullif(p->>'avatar', '')) then nullif(p->>'avatar', '') end where id = p_bot; end if;
  if p ? 'about' then update tk_users set about = left(nullif(p->>'about', ''), 190) where id = p_bot; end if;
  if p ? 'public' then update tk_bots set public = (p->>'public')::boolean where id = p_bot; end if;
  if p ? 'description' then update tk_bots set description = left(nullif(p->>'description', ''), 300) where id = p_bot; end if;
end $$;
-- 봇 찾기(사용자명) — 공개 봇이거나 내 봇만
create or replace function tk_bot_find(p_handle text) returns table(id uuid, handle text, name text, avatar text, description text, official boolean) language sql stable security definer set search_path = public as $$
  select u.id, u.handle, u.name, u.avatar, b.description, b.owner is null
  from tk_bots b join tk_users u on u.id = b.id
  where (u.handle = lower(btrim(ltrim(p_handle, '@'))) or (coalesce(p_handle, '') = '' and b.public))
    and (b.public or b.owner = auth.uid()) limit 20 $$;
-- 서버에 봇 넣기 (서버 관리 권한)
create or replace function tk_bot_add(p_server uuid, p_bot uuid) returns void language plpgsql security definer set search_path = public as $$
declare sc uuid;
begin
  perform tk_uid(); perform tk_need(p_server, 256);
  if not exists (select 1 from tk_bots where id = p_bot and (public or owner = auth.uid())) then raise exception '넣을 수 없는 봇이에요.'; end if;
  if exists (select 1 from tk_members where server = p_server and uid = p_bot) then return; end if;
  if exists (select 1 from tk_bans where server = p_server and uid = p_bot) then raise exception '이 서버에서 차단된 봇이에요.'; end if;
  if (select count(*) from tk_members m join tk_users u on u.id = m.uid where m.server = p_server and u.bot) >= 20 then raise exception '봇은 서버마다 20개까지예요.'; end if;
  insert into tk_members(server, uid) values (p_server, p_bot);
  select system_channel into sc from tk_servers where id = p_server;
  perform tk_sys(sc, p_bot, 'join');
end $$;

/* ---------- 웹훅 ---------- */
create or replace function tk_webhook_list(p_ch uuid) returns table(id uuid, name text, avatar text, creator uuid, created_at timestamptz, last_used timestamptz) language plpgsql stable security definer set search_path = public as $$
begin
  perform tk_uid();
  if not tk_can(p_ch, 8) then raise exception '채널 관리 권한이 있어야 해요.'; end if;
  return query select w.id, w.name, w.avatar, w.creator, w.created_at, w.last_used from tk_webhooks w where w.channel = p_ch order by w.created_at;
end $$;
create or replace function tk_webhook_create(p_ch uuid, p_name text, p_avatar text default null) returns json language plpgsql security definer set search_path = public as $$
declare c tk_channels; tok text; wid uuid;
begin
  perform tk_uid();
  select * into c from tk_channels where id = p_ch;
  if not found or c.server is null or c.kind not in ('text', 'announce', 'forum', 'post') then raise exception '웹훅을 만들 수 없는 채널이에요.'; end if;
  if not tk_can(p_ch, 8) then raise exception '채널 관리 권한이 있어야 해요.'; end if;
  if (select count(*) from tk_webhooks where channel = p_ch) >= 10 then raise exception '웹훅은 채널마다 10개까지예요.'; end if;
  if btrim(coalesce(p_name, '')) = '' then p_name := '웹훅'; end if;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into tk_webhooks(channel, server, name, avatar, token_hash, creator)
    values (p_ch, c.server, left(btrim(p_name), 80), case when tk_img_ok(nullif(p_avatar, '')) then nullif(p_avatar, '') end, tk_sha(tok), auth.uid()) returning id into wid;
  return json_build_object('id', wid, 'token', tok);
end $$;
create or replace function tk_webhook_update(p_id uuid, p_name text, p_avatar text, p_reset boolean default false) returns text language plpgsql security definer set search_path = public as $$
declare w tk_webhooks; tok text;
begin
  perform tk_uid();
  select * into w from tk_webhooks where id = p_id;
  if not found or not tk_can(w.channel, 8) then raise exception '권한이 없어요.'; end if;
  update tk_webhooks set name = coalesce(nullif(left(btrim(p_name), 80), ''), name),
    avatar = case when tk_img_ok(nullif(p_avatar, '')) then nullif(p_avatar, '') else avatar end where id = p_id;
  if p_reset then tok := encode(extensions.gen_random_bytes(32), 'hex'); update tk_webhooks set token_hash = tk_sha(tok) where id = p_id; end if;
  return tok;
end $$;
create or replace function tk_webhook_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare w tk_webhooks;
begin
  perform tk_uid();
  select * into w from tk_webhooks where id = p_id;
  if not found then return; end if;
  if not tk_can(w.channel, 8) then raise exception '권한이 없어요.'; end if;
  delete from tk_webhooks where id = p_id;
end $$;
-- 웹훅으로 보내기 (서버 함수가 부름). 웹훅마다 5초에 8개
create or replace function tk_hook_send(p_id uuid, p_token text, p_content text, p_name text default null, p_avatar text default null, p_embeds jsonb default null, p_src text default null) returns bigint language plpgsql security definer set search_path = public as $$
declare w tk_webhooks; c tk_channels; ts timestamptz[]; mid bigint; emb jsonb;
begin
  select * into w from tk_webhooks where id = p_id and token_hash = tk_sha(p_token);
  if not found then raise exception 'WEBHOOK: 없는 웹훅이거나 토큰이 틀려요.'; end if;
  select * into c from tk_channels where id = w.channel;
  p_content := coalesce(p_content, ''); emb := tk_clean_embeds(p_embeds);
  if btrim(p_content) = '' and emb is null then raise exception '빈 메시지예요.'; end if;
  if char_length(p_content) > 4000 then p_content := left(p_content, 3999) || '…'; end if;
  p_content := regexp_replace(p_content, '@(everyone|here)', '@' || chr(8203) || '\1', 'g');
  insert into tk_rate(uid) values (w.id) on conflict do nothing;
  select array(select x from unnest(t) x where x > now() - interval '5 seconds') into ts from tk_rate where uid = w.id for update;
  if coalesce(array_length(ts, 1), 0) >= 8 then raise exception 'RATE: 너무 빨라요.'; end if;
  update tk_rate set t = ts || now() where uid = w.id;
  if c.kind = 'forum' then raise exception '포럼에는 웹훅으로 글을 못 올려요. 글(포스트) 채널 웹훅을 만들어 주세요.'; end if;
  insert into tk_messages(channel, author, content, meta) values (w.channel, null, p_content, jsonb_strip_nulls(jsonb_build_object(
    'wh', jsonb_build_object('id', w.id, 'name', coalesce(nullif(left(btrim(coalesce(p_name, '')), 80), ''), w.name), 'avatar', case when tk_img_ok(nullif(p_avatar, '')) and nullif(p_avatar, '') is not null then p_avatar else w.avatar end),
    'src', case when p_src in ('discord', 'hook') then p_src else 'hook' end, 'embeds', emb))) returning id into mid;
  update tk_channels set last_msg = mid where id = w.channel;
  update tk_webhooks set last_used = now() where id = w.id;
  return mid;
end $$;

/* ---------- 봇이 하는 일 (서버 함수가 부름) ---------- */
create or replace function tk_bot_do(p_bot uuid, p_action text, a jsonb default '{}') returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; mid bigint; ch uuid; aft bigint; mx bigint; n int; lim int; emb jsonb; wh json;
begin
  if not exists (select 1 from tk_bots where id = p_bot) then raise exception 'AUTH: 봇이 아니에요.'; end if;
  perform tk_act_as(p_bot);
  a := coalesce(a, '{}');
  if p_action = 'me' then
    select to_jsonb(x) into r from (select u.id, u.handle, u.name, u.avatar, u.about, b.public, b.owner is null as official from tk_users u join tk_bots b on b.id = u.id where u.id = p_bot) x;
  elsif p_action = 'servers' then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'icon', s.icon, 'owner', s.owner, 'perms', tk_server_perms(s.id, p_bot)) order by m.joined_at), '[]') into r
      from tk_members m join tk_servers s on s.id = m.server where m.uid = p_bot;
  elsif p_action = 'channels' then
    if not tk_is_mem((a->>'server')::uuid) then raise exception 'FORBIDDEN: 이 서버에 없어요.'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'topic', c.topic, 'parent', c.parent, 'pos', c.pos, 'perms', tk_chan_perms(c.id, p_bot)) order by c.pos), '[]') into r
      from tk_channels c where c.server = (a->>'server')::uuid and c.kind <> 'post' and (c.kind = 'category' or tk_can(c.id, 1));
  elsif p_action = 'members' then
    if not tk_is_mem((a->>'server')::uuid) then raise exception 'FORBIDDEN: 이 서버에 없어요.'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'handle', u.handle, 'name', u.name, 'nick', m.nick, 'bot', u.bot, 'avatar', u.avatar, 'joined_at', m.joined_at)), '[]') into r
      from (select * from tk_members where server = (a->>'server')::uuid order by joined_at limit least(coalesce((a->>'limit')::int, 100), 1000)) m join tk_users u on u.id = m.uid;
  elsif p_action = 'messages' then
    ch := (a->>'channel')::uuid; lim := least(greatest(coalesce((a->>'limit')::int, 50), 1), 100);
    if not tk_can(ch, 1) then raise exception 'FORBIDDEN: 볼 수 없는 채널이에요.'; end if;
    select coalesce(jsonb_agg(x order by (x->>'id')::bigint), '[]') into r from (
      select tk_msg_json(m) x from tk_messages m where m.channel = ch
        and (a->>'after' is null or m.id > (a->>'after')::bigint) and (a->>'before' is null or m.id < (a->>'before')::bigint)
        order by case when a->>'after' is not null then m.id end asc, m.id desc limit lim) q;
  elsif p_action = 'updates' then
    aft := coalesce((a->>'after')::bigint, 0);
    select coalesce(max(id), 0) into mx from tk_messages;
    if aft <= 0 then return jsonb_build_object('last', mx, 'messages', '[]'::jsonb); end if;
    select coalesce(jsonb_agg(tk_msg_json(m) order by m.id), '[]'), count(*), max(m.id) into r, n, mid from (
      select m.* from tk_messages m join tk_channels c on c.id = m.channel
      where m.id > aft and m.id <= least(mx, aft + 5000)
        and (c.server in (select server from tk_members where uid = p_bot) or exists (select 1 from tk_dm d where d.channel = c.id and d.uid = p_bot))
        and tk_can(m.channel, 1)
      order by m.id limit 100) m;
    return jsonb_build_object('last', case when n >= 100 then mid else greatest(aft, least(mx, aft + 5000)) end, 'messages', r);
  elsif p_action = 'send' then
    ch := (a->>'channel')::uuid; emb := tk_clean_embeds(a->'embeds');
    if btrim(coalesce(a->>'content', '')) = '' and emb is null then raise exception '빈 메시지예요.'; end if;
    mid := tk_send(ch, coalesce(nullif(a->>'content', ''), case when emb is not null then chr(8203) end), nullif(a->>'reply_to', '')::bigint, '[]'::jsonb);
    if emb is not null then update tk_messages set meta = jsonb_build_object('embeds', emb) where id = mid; end if;
    select tk_msg_json(m) into r from tk_messages m where m.id = mid;
  elsif p_action = 'edit' then
    perform tk_edit((a->>'id')::bigint, coalesce(nullif(a->>'content', ''), chr(8203)));
    if a ? 'embeds' then update tk_messages set meta = case when tk_clean_embeds(a->'embeds') is null then meta - 'embeds' else coalesce(meta, '{}') || jsonb_build_object('embeds', tk_clean_embeds(a->'embeds')) end where id = (a->>'id')::bigint and author = p_bot; end if;
    select tk_msg_json(m) into r from tk_messages m where m.id = (a->>'id')::bigint;
  elsif p_action = 'delete' then
    perform tk_delete((a->>'id')::bigint); r := '{"ok":true}';
  elsif p_action = 'react' then
    perform tk_react((a->>'id')::bigint, a->>'emoji', coalesce((a->>'on')::boolean, true)); r := '{"ok":true}';
  elsif p_action = 'webhook_create' then
    wh := tk_webhook_create((a->>'channel')::uuid, a->>'name', a->>'avatar'); r := wh::jsonb;
  elsif p_action = 'webhook_delete' then
    perform tk_webhook_delete((a->>'id')::uuid); r := '{"ok":true}';
  elsif p_action = 'leave' then
    delete from tk_members where server = (a->>'server')::uuid and uid = p_bot; r := '{"ok":true}';
  else raise exception 'BAD: 모르는 동작이에요.';
  end if;
  return r;
end $$;
-- 봇에게 주는 메시지 모양
create or replace function tk_msg_json(m tk_messages) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('id', m.id, 'channel', m.channel, 'server', c.server, 'channel_kind', c.kind, 'parent', c.parent,
    'author', case when m.author is not null then jsonb_build_object('id', u.id, 'handle', u.handle, 'name', coalesce(mb.nick, u.name), 'avatar', u.avatar, 'bot', u.bot) end,
    'webhook', m.meta->'wh', 'src', m.meta->>'src', 'embeds', m.meta->'embeds',
    'content', m.content, 'kind', m.kind, 'reply_to', m.reply_to, 'attachments', case when jsonb_array_length(m.attachments) > 0 then m.attachments end,
    'mentions_me', case when m.content like '%<@' || auth.uid()::text || '>%' then true end,
    'created_at', m.created_at, 'edited_at', m.edited_at))
  from tk_channels c left join tk_users u on u.id = m.author left join tk_members mb on mb.server = c.server and mb.uid = m.author where c.id = m.channel $$;

-- 사람이 쓰는 함수는 로그인한 사람, 서버 함수용은 service_role 만
do $$ declare f text; begin
  foreach f in array array['tk_bot_mine()', 'tk_bot_update(uuid, jsonb)', 'tk_bot_find(text)', 'tk_bot_add(uuid, uuid)', 'tk_webhook_list(uuid)', 'tk_webhook_create(uuid, text, text)', 'tk_webhook_update(uuid, text, text, boolean)', 'tk_webhook_delete(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['tk_act_as(uuid)', 'tk_bot_register(uuid, uuid, text, text, text, text, boolean, boolean)', 'tk_bot_auth(text)', 'tk_bot_discord()', 'tk_hook_send(uuid, text, text, text, text, jsonb, text)', 'tk_bot_do(uuid, text, jsonb)', 'tk_msg_json(tk_messages)', 'tk_sha(text)', 'tk_img_ok(text)', 'tk_clean_embeds(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f); execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 웹훅 주소로 어느 채널인지 (디스코드 잇기에서 씀, 서버 함수가 GET /hooks/:id/:token 으로)
create or replace function tk_hook_info(p_id uuid, p_token text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', w.id, 'name', w.name, 'channel', w.channel, 'server', w.server, 'channel_name', c.name, 'server_name', s.name)
  from tk_webhooks w join tk_channels c on c.id = w.channel left join tk_servers s on s.id = w.server
  where w.id = p_id and w.token_hash = tk_sha(p_token) $$;
revoke all on function tk_hook_info(uuid, text) from public, anon, authenticated;
grant execute on function tk_hook_info(uuid, text) to service_role;
