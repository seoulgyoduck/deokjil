-- v65 덕톡 🧵 스레드 · 📊 투표 · 😀 서버 이모지
-- 스레드 = 포럼 글과 같은 작은 채널(kind 'post')인데 parent 가 일반·공지 채널이고 thread_of = 시작 메시지.
--   권한·안 읽음·지우기·제목 바꾸기·닫기는 포럼 글 것(tk_post_update/delete)을 그대로 씀. 시작 메시지엔 tk_messages.thread.
-- 투표 = 메시지 meta.poll {q, opts[], multi, ends}, 표는 tk_poll_votes(메시지·사람·보기 번호).
-- 서버 이모지 = tk_emojis, 본문에는 <:이름:id>, 반응에도 같은 글자(그래서 반응 emoji 길이를 64자로).

alter table tk_channels add column if not exists thread_of bigint references tk_messages on delete set null;
alter table tk_channels add column if not exists msg_count int not null default 0;
alter table tk_messages add column if not exists thread uuid references tk_channels on delete set null;
create unique index if not exists tk_channels_thread_of on tk_channels(thread_of) where thread_of is not null;

-- 글·스레드 메시지 수 (목록에 'N개' 보여 주기)
create or replace function tk_msg_count() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then update tk_channels set msg_count = msg_count + 1 where id = new.channel and kind = 'post';
  else update tk_channels set msg_count = greatest(msg_count - 1, 0) where id = old.channel and kind = 'post'; end if;
  return null;
end $$;
drop trigger if exists tk_msg_count on tk_messages;
create trigger tk_msg_count after insert or delete on tk_messages for each row when (true) execute function tk_msg_count();
update tk_channels c set msg_count = (select count(*) from tk_messages m where m.channel = c.id and m.kind = 'default') where c.kind = 'post';

create or replace function tk_thread_create(p_msg bigint, p_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); m tk_messages; c tk_channels; nid uuid; t text := left(btrim(coalesce(p_name, '')), 100);
begin
  select * into m from tk_messages where id = p_msg;
  if not found then raise exception '없는 메시지예요.'; end if;
  if m.thread is not null then return m.thread; end if;
  select * into c from tk_channels where id = m.channel;
  if c.server is null or c.kind not in ('text', 'announce') then raise exception '이 채널에서는 스레드를 만들 수 없어요.'; end if;
  if not tk_can(c.id, 1|2) then raise exception '이 채널에 메시지를 보낼 권한이 있어야 스레드를 만들 수 있어요.'; end if;
  if t = '' then t := left(coalesce(nullif(btrim(regexp_replace(m.content, '\s+', ' ', 'g')), ''), '스레드'), 40); end if;
  if (select count(*) from tk_channels where owner = me and thread_of is not null and created_at > now() - interval '10 minutes') >= 5 then raise exception '스레드는 10분에 5개까지 만들 수 있어요.'; end if;
  insert into tk_channels(server, kind, name, parent, owner, pos, thread_of) values (c.server, 'post', t, c.id, me, 0, p_msg) returning id into nid;
  update tk_messages set thread = nid where id = p_msg;
  return nid;
end $$;

/* ---------- 투표 ---------- */
create table if not exists tk_poll_votes (
  msg bigint not null references tk_messages on delete cascade,
  uid uuid not null references tk_users on delete cascade,
  opt smallint not null check (opt between 0 and 9),
  channel uuid not null,
  created_at timestamptz not null default now(),
  primary key (msg, uid, opt)
);
create index if not exists tk_poll_votes_msg on tk_poll_votes(msg);
alter table tk_poll_votes enable row level security;
drop policy if exists tk_read on tk_poll_votes;
create policy tk_read on tk_poll_votes for select to authenticated using (tk_can(channel, 1));

create or replace function tk_poll_create(p_ch uuid, p_q text, p_opts text[], p_multi boolean default false, p_hours int default 24) returns bigint language plpgsql security definer set search_path = public as $$
declare q text := left(btrim(coalesce(p_q, '')), 300); o text[]; mid bigint;
begin
  perform tk_uid();
  select array_agg(left(btrim(x), 55) order by i) into o from unnest(p_opts) with ordinality u(x, i) where btrim(coalesce(x, '')) <> '';
  if q = '' then raise exception '질문을 적어 주세요.'; end if;
  if coalesce(array_length(o, 1), 0) < 2 then raise exception '보기는 2개 이상이어야 해요.'; end if;
  if array_length(o, 1) > 10 then raise exception '보기는 10개까지예요.'; end if;
  mid := tk_send(p_ch, '📊 ' || q, null, '[]'::jsonb);
  update tk_messages set meta = coalesce(meta, '{}') || jsonb_build_object('poll', jsonb_build_object('q', q, 'opts', to_jsonb(o), 'multi', coalesce(p_multi, false),
    'ends', now() + make_interval(hours => least(greatest(coalesce(p_hours, 24), 1), 24 * 14)))) where id = mid;
  return mid;
end $$;
create or replace function tk_poll_vote(p_msg bigint, p_opts int[]) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); m tk_messages; n int; x int;
begin
  select * into m from tk_messages where id = p_msg;
  if not found or m.meta->'poll' is null then raise exception '투표가 아니에요.'; end if;
  if not tk_can(m.channel, 1) then raise exception '권한이 없어요.'; end if;
  if (m.meta->'poll'->>'ends')::timestamptz < now() then raise exception '끝난 투표예요.'; end if;
  n := jsonb_array_length(m.meta->'poll'->'opts');
  p_opts := array(select distinct v from unnest(coalesce(p_opts, '{}')) v where v >= 0 and v < n);
  if not coalesce((m.meta->'poll'->>'multi')::boolean, false) and coalesce(array_length(p_opts, 1), 0) > 1 then p_opts := p_opts[1:1]; end if;
  delete from tk_poll_votes where msg = p_msg and uid = me;
  foreach x in array p_opts loop insert into tk_poll_votes(msg, uid, opt, channel) values (p_msg, me, x, m.channel); end loop;
end $$;
create or replace function tk_poll_end(p_msg bigint) returns void language plpgsql security definer set search_path = public as $$
declare m tk_messages;
begin
  perform tk_uid();
  select * into m from tk_messages where id = p_msg;
  if not found or m.meta->'poll' is null then raise exception '투표가 아니에요.'; end if;
  if m.author is distinct from auth.uid() and not tk_can(m.channel, 4) then raise exception '투표를 만든 사람만 끝낼 수 있어요.'; end if;
  update tk_messages set meta = jsonb_set(meta, '{poll,ends}', to_jsonb(now())) where id = p_msg;
end $$;

/* ---------- 서버 이모지 ---------- */
create table if not exists tk_emojis (
  id uuid primary key default gen_random_uuid(),
  server uuid not null references tk_servers on delete cascade,
  name text not null check (name ~ '^[a-z0-9_]{2,32}$'),
  url text not null,
  creator uuid references tk_users on delete set null,
  created_at timestamptz not null default now(),
  unique (server, name)
);
alter table tk_emojis enable row level security;
drop policy if exists tk_read on tk_emojis;
create policy tk_read on tk_emojis for select to authenticated using (tk_is_mem(server));
alter table tk_reactions drop constraint if exists tk_reactions_emoji_check;
alter table tk_reactions add constraint tk_reactions_emoji_check check (char_length(emoji) between 1 and 64);

create or replace function tk_emoji_add(p_server uuid, p_name text, p_url text) returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid; n text := lower(btrim(coalesce(p_name, '')));
begin
  perform tk_uid(); perform tk_need(p_server, 256);
  if n !~ '^[a-z0-9_]{2,32}$' then raise exception '이름은 영어 소문자·숫자·_ 2~32자예요.'; end if;
  if p_url !~ '^https://hwkcgmressjfwlxbrkpk\.supabase\.co/storage/v1/object/public/talk/' then raise exception '덕톡에 올린 그림만 쓸 수 있어요.'; end if;
  if (select count(*) from tk_emojis where server = p_server) >= 100 then raise exception '이모지는 서버마다 100개까지예요.'; end if;
  if exists (select 1 from tk_emojis where server = p_server and name = n) then raise exception '같은 이름의 이모지가 있어요.'; end if;
  insert into tk_emojis(server, name, url, creator) values (p_server, n, p_url, auth.uid()) returning id into nid;
  return nid;
end $$;
create or replace function tk_emoji_rename(p_id uuid, p_name text) returns void language plpgsql security definer set search_path = public as $$
declare s uuid; n text := lower(btrim(coalesce(p_name, '')));
begin
  perform tk_uid(); select server into s from tk_emojis where id = p_id;
  if s is null then raise exception '없는 이모지예요.'; end if;
  perform tk_need(s, 256);
  if n !~ '^[a-z0-9_]{2,32}$' then raise exception '이름은 영어 소문자·숫자·_ 2~32자예요.'; end if;
  if exists (select 1 from tk_emojis where server = s and name = n and id <> p_id) then raise exception '같은 이름의 이모지가 있어요.'; end if;
  update tk_emojis set name = n where id = p_id;
end $$;
create or replace function tk_emoji_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  perform tk_uid(); select server into s from tk_emojis where id = p_id;
  if s is null then return; end if;
  perform tk_need(s, 256);
  delete from tk_emojis where id = p_id;
end $$;

do $$ declare t text; begin
  foreach t in array array['tk_poll_votes', 'tk_emojis'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
alter table tk_poll_votes replica identity full;

do $$ declare f text; begin
  foreach f in array array['tk_thread_create(bigint, text)', 'tk_poll_create(uuid, text, text[], boolean, integer)', 'tk_poll_vote(bigint, integer[])', 'tk_poll_end(bigint)', 'tk_emoji_add(uuid, text, text)', 'tk_emoji_rename(uuid, text)', 'tk_emoji_delete(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function tk_msg_count() from public, anon, authenticated';
end $$;
