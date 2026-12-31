-- v66 덕톡 🔕 알림 설정 · 📱 푸시 알림
-- tk_notif: 사람마다 서버·카테고리·채널별 알림 단계(default/all/mention/none) + 음소거 끝 시각(infinity=계속).
--   실제 단계 = 채널 → 부모(스레드·글이면 채널, 채널이면 카테고리) → 그 위 → 서버 순으로 처음 정해진 값, 음소거 중이면 none.
--   아무것도 안 정했으면 개인 메시지는 all, 서버는 mention.
-- tk_push_subs: 기기 푸시 구독(Web Push). 메시지가 들어오면 트리거가 pg_net으로 talk-push 함수를 부르고,
--   함수(service_role)가 tk_push_targets(메시지)로 받을 사람·구독을 얻어 보냄. 메시지 하나는 한 번만(tk_push_log).
-- tk_push_vapid: 함수가 처음 만든 VAPID 키(정책 없음 = service_role만).

create table if not exists tk_notif (
  uid uuid not null references tk_users on delete cascade,
  target uuid not null,
  level text not null default 'default' check (level in ('default', 'all', 'mention', 'none')),
  muted_until timestamptz,
  primary key (uid, target)
);
alter table tk_notif enable row level security;
create policy tk_read on tk_notif for select to authenticated using (uid = auth.uid());

create or replace function tk_notif_set(p_target uuid, p_level text, p_until timestamptz default null) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid();
begin
  if p_level not in ('default', 'all', 'mention', 'none') then raise exception '알림 단계가 이상해요.'; end if;
  if (select count(*) from tk_notif where uid = me) >= 500 then raise exception '알림 설정이 너무 많아요.'; end if;
  insert into tk_notif(uid, target, level, muted_until) values (me, p_target, p_level, p_until)
    on conflict (uid, target) do update set level = excluded.level, muted_until = excluded.muted_until;
end $$;

create or replace function tk_notif_level(p_uid uuid, p_ch uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare c tk_channels; ids uuid[]; t uuid; n tk_notif; p uuid;
begin
  select * into c from tk_channels where id = p_ch;
  if not found then return 'none'; end if;
  ids := array[c.id]; p := c.parent;
  while p is not null and array_length(ids, 1) < 4 loop ids := ids || p; select parent into p from tk_channels where id = p; end loop;
  if c.server is not null then ids := ids || c.server; end if;
  foreach t in array ids loop
    select * into n from tk_notif where uid = p_uid and target = t;
    if found then
      if n.muted_until is not null and n.muted_until > now() then return 'none'; end if;
      if n.level <> 'default' then return n.level; end if;
    end if;
  end loop;
  return case when c.server is null then 'all' else 'mention' end;
end $$;

/* ---------- 푸시 ---------- */
create table if not exists tk_push_subs (
  id bigint generated always as identity primary key,
  uid uuid not null references tk_users on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  ua text,
  created_at timestamptz not null default now(),
  last_ok timestamptz
);
create index if not exists tk_push_subs_uid on tk_push_subs(uid);
alter table tk_push_subs enable row level security;
create policy tk_read on tk_push_subs for select to authenticated using (uid = auth.uid());

create table if not exists tk_push_vapid (id int primary key default 1 check (id = 1), pub text not null, jwk jsonb not null, created_at timestamptz not null default now());
alter table tk_push_vapid enable row level security;
create table if not exists tk_push_log (msg bigint primary key, at timestamptz not null default now());
alter table tk_push_log enable row level security;

create or replace function tk_push_sub(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid();
begin
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 or char_length(p_p256dh) > 200 or char_length(p_auth) > 100 then raise exception '구독 정보가 이상해요.'; end if;
  if (select count(*) from tk_push_subs where uid = me and endpoint <> p_endpoint) >= 10 then raise exception '푸시는 기기 10개까지예요. 안 쓰는 기기에서 꺼 주세요.'; end if;
  insert into tk_push_subs(uid, endpoint, p256dh, auth, ua) values (me, p_endpoint, p_p256dh, p_auth, left(p_ua, 200))
    on conflict (endpoint) do update set uid = me, p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua;
end $$;
create or replace function tk_push_unsub(p_endpoint text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tk_uid();
  delete from tk_push_subs where endpoint = p_endpoint and uid = auth.uid();
end $$;

-- 받을 사람 고르기 (service_role만): 볼 권한·알림 단계·멘션·방해 금지·차단을 봄
create or replace function tk_push_targets(p_msg bigint) returns jsonb language plpgsql security definer set search_path = public as $$
declare m tk_messages; c tk_channels; s tk_servers; ev boolean; who text; title text; body text; url text; subs jsonb;
begin
  select * into m from tk_messages where id = p_msg;
  if not found or m.kind <> 'default' or m.created_at < now() - interval '3 minutes' then return null; end if;
  insert into tk_push_log(msg) values (p_msg) on conflict do nothing;
  if not found then return null; end if;
  delete from tk_push_log where at < now() - interval '1 day';
  select * into c from tk_channels where id = m.channel;
  if c.server is not null then select * into s from tk_servers where id = c.server; end if;
  ev := m.content ~ '(^|[^\u200b])@(everyone|here)';
  who := coalesce(m.meta->'wh'->>'name', (select coalesce(mb.nick, u.name) from tk_users u left join tk_members mb on mb.uid = u.id and mb.server = c.server where u.id = m.author), '덕톡');
  title := case when c.server is null then who when c.kind = 'post' then who || ' (' || c.name || ', ' || s.name || ')' else who || ' (#' || c.name || ', ' || s.name || ')' end;
  body := btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(m.content, '<:([a-z0-9_]+):[0-9a-f-]{36}>', ':\1:', 'g'), '<@&?[0-9a-f-]{36}>', '@…', 'g'), '<#[0-9a-f-]{36}>', '#…', 'g'), '\|\|[^|]*\|\|', '▒▒', 'g'));
  if body = '' or body = chr(8203) then body := case when jsonb_array_length(coalesce(m.attachments, '[]')) > 0 then '📎 첨부 파일' when m.meta ? 'embeds' then '📋 임베드' else '새 메시지' end; end if;
  url := '/talk/#/' || case when c.server is null then '@me/' else 's/' || c.server || '/' end || c.id || '/' || m.id;
  with cand as (
    select x.uid from (
      select d.uid from tk_dm d where c.server is null and d.channel = c.id
      union select mb.uid from tk_members mb where c.server is not null and mb.server = c.server
    ) x where x.uid is distinct from m.author
  ), ok as (
    select cand.uid from cand join tk_users u on u.id = cand.uid
    where coalesce(u.status, '') <> 'dnd' and not coalesce(u.bot, false)
      and exists (select 1 from tk_push_subs ps where ps.uid = cand.uid)
      and not exists (select 1 from tk_blocks b where b.uid = cand.uid and b.target = m.author)
      and tk_chan_perms(c.id, cand.uid) & 1 = 1
      and (case tk_notif_level(cand.uid, c.id)
             when 'all' then true
             when 'mention' then c.server is null or ev or position('<@' || cand.uid || '>' in m.content) > 0
               or exists (select 1 from tk_member_roles r where r.uid = cand.uid and r.server = c.server and position('<@&' || r.role || '>' in m.content) > 0)
             else false end)
    limit 2000
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', ps.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth)), '[]') into subs
    from tk_push_subs ps where ps.uid in (select uid from ok);
  if subs = '[]'::jsonb then return null; end if;
  return jsonb_build_object('title', left(title, 120), 'body', left(body, 180), 'url', url, 'tag', 'tk-' || c.id, 'subs', subs);
end $$;

-- 메시지가 들어오면 함수 부르기 (받을 사람이 있을 만할 때만)
create or replace function tk_push_hook() returns trigger language plpgsql security definer set search_path = public as $$
declare c tk_channels;
begin
  if not exists (select 1 from tk_push_subs) then return null; end if;
  select * into c from tk_channels where id = new.channel;
  if c.server is null or new.content ~ '<@|@(everyone|here)'
     or exists (select 1 from tk_notif n where n.level = 'all' and n.target in (c.id, c.parent, c.server, (select parent from tk_channels where id = c.parent))) then
    perform net.http_post(url := 'https://hwkcgmressjfwlxbrkpk.supabase.co/functions/v1/talk-push', body := jsonb_build_object('msg', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 8000);
  end if;
  return null;
end $$;
create or replace trigger tk_push_hook after insert on tk_messages for each row when (new.kind = 'default') execute function tk_push_hook();

do $$ declare f text; begin
  foreach f in array array['tk_notif_set(uuid, text, timestamptz)', 'tk_push_sub(text, text, text, text)', 'tk_push_unsub(text)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['tk_notif_level(uuid, uuid)', 'tk_push_targets(bigint)', 'tk_push_hook()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  execute 'grant execute on function tk_push_targets(bigint) to service_role';
end $$;
