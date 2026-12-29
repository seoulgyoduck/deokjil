-- v62: 덕톡 포럼 채널 — 글(post) = 포럼 아래 작은 채널(kind 'post', parent=포럼, name=제목, owner=글쓴이)
-- 첫 메시지가 본문, 그 뒤가 댓글. 권한은 포럼 채널 것을 그대로 따름(보내기=글쓰기·댓글). 태그는 포럼 tags, 글 applied.
-- 닫힌 글(closed)은 메시지 관리 권한이 있어야 댓글. 안 읽음은 내가 쓴 글만 셈.
alter table tk_channels drop constraint if exists tk_channels_kind_check;
alter table tk_channels add constraint tk_channels_kind_check check (kind in ('text','voice','category','dm','group','announce','forum','post'));
alter table tk_channels add column if not exists tags jsonb not null default '[]';
alter table tk_channels add column if not exists applied text[] not null default '{}';
alter table tk_channels add column if not exists closed boolean not null default false;
alter table tk_channels add column if not exists sticky boolean not null default false;
create index if not exists tk_channels_parent on tk_channels(parent) where kind = 'post';

-- 권한: 글은 포럼을 따름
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
  if c.kind = 'post' then
    if c.parent is null then return 0; end if;
    base := tk_chan_perms(c.parent, p_uid);
    if c.closed and base & 4 = 0 then base := base & ~2; end if;
    return base;
  end if;
  base := tk_server_perms(c.server, p_uid);
  if base = 0 or base = tk_all() then return base; end if;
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

-- 포럼 채널에는 바로 메시지를 못 보냄(글로만)
create or replace function tk_msg_guard() returns trigger language plpgsql as $$
begin
  if exists (select 1 from tk_channels where id = new.channel and kind = 'forum') then raise exception '포럼에는 글을 올려 주세요.'; end if;
  return new;
end $$;
drop trigger if exists tk_msg_guard on tk_messages;
create trigger tk_msg_guard before insert on tk_messages for each row execute function tk_msg_guard();

-- 태그 정리: [{id, name ≤20, emoji ≤8}] 20개까지
create or replace function tk_clean_tags(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', left(coalesce(nullif(t->>'id', ''), md5(t->>'name')), 24), 'name', left(btrim(t->>'name'), 20), 'emoji', left(coalesce(t->>'emoji', ''), 8)) order by o), '[]')
  from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) with ordinality x(t, o)
  where o <= 20 and btrim(coalesce(t->>'name', '')) <> '' $$;

-- 채널 만들기·고치기 (forum 추가, 글은 500개 셈에서 뺌, 포럼 태그)
create or replace function tk_channel_save(p_server uuid, p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid; k text := coalesce(p->>'kind', 'text'); nm text := btrim(coalesce(p->>'name', ''));
begin
  perform tk_uid(); perform tk_need(p_server, 8);
  if k in ('text','announce','forum') then nm := lower(regexp_replace(nm, '\s+', '-', 'g')); end if;
  if p_id is null then
    if k not in ('text','voice','category','announce','forum') then raise exception '채널 종류가 이상해요.'; end if;
    if (select count(*) from tk_channels where server = p_server and kind <> 'post') >= 500 then raise exception '채널은 500개까지예요.'; end if;
    insert into tk_channels(server, kind, name, topic, parent, pos, tags)
      values (p_server, k, coalesce(nullif(nm, ''), '새-채널'), nullif(p->>'topic', ''),
              case when k = 'category' then null else nullif(p->>'parent', '')::uuid end,
              coalesce((select max(pos) + 1 from tk_channels where server = p_server and kind <> 'post'), 0),
              case when k = 'forum' then tk_clean_tags(p->'tags') else '[]' end)
      returning id into nid;
    if coalesce((p->>'private')::boolean, false) then
      insert into tk_overwrites(channel, role, deny) select nid, id, 1 from tk_roles where server = p_server and everyone;
    end if;
    return nid;
  end if;
  if exists (select 1 from tk_channels where id = p_id and kind = 'post') then raise exception '글은 여기서 못 고쳐요.'; end if;
  update tk_channels set
    name = case when p ? 'name' and nm <> '' then nm else name end,
    topic = case when p ? 'topic' then nullif(p->>'topic', '') else topic end,
    slowmode = case when p ? 'slowmode' then greatest(0, least(21600, (p->>'slowmode')::int)) else slowmode end,
    nsfw = case when p ? 'nsfw' then (p->>'nsfw')::boolean else nsfw end,
    parent = case when p ? 'parent' and kind <> 'category' then nullif(p->>'parent', '')::uuid else parent end,
    tags = case when p ? 'tags' and kind = 'forum' then tk_clean_tags(p->'tags') else tags end
  where id = p_id and server = p_server;
  return p_id;
end $$;

-- 글쓰기: 제목·본문·태그(5개)·파일
create or replace function tk_post_create(p_forum uuid, p_title text, p_content text, p_tags text[] default '{}', p_files jsonb default '[]') returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); f tk_channels; nid uuid; t text := left(btrim(coalesce(p_title, '')), 100); tg text[];
begin
  select * into f from tk_channels where id = p_forum;
  if not found or f.kind <> 'forum' then raise exception '포럼 채널이 아니에요.'; end if;
  if not tk_can(p_forum, 1|2) then raise exception '이 포럼에 글을 쓸 권한이 없어요.'; end if;
  if t = '' then raise exception '제목을 써 주세요.'; end if;
  if (select count(*) from tk_channels where parent = p_forum and owner = me and created_at > now() - interval '10 minutes') >= 5 then raise exception '글은 10분에 5개까지 쓸 수 있어요.'; end if;
  select coalesce(array_agg(x), '{}') into tg from (select distinct x from unnest(coalesce(p_tags, '{}')) x
    where exists (select 1 from jsonb_array_elements(f.tags) e where e->>'id' = x) limit 5) s;
  insert into tk_channels(server, kind, name, parent, owner, pos, applied)
    values (f.server, 'post', t, p_forum, me, 0, tg) returning id into nid;
  perform tk_send(nid, p_content, null, p_files);
  return nid;
end $$;

-- 글 고치기: 제목·태그(글쓴이·메시지 관리), 닫기·고정(메시지 관리, 닫기는 글쓴이도)
create or replace function tk_post_update(p_post uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); c tk_channels; f tk_channels; mod boolean; tg text[];
begin
  select * into c from tk_channels where id = p_post and kind = 'post';
  if not found then raise exception '없는 글이에요.'; end if;
  select * into f from tk_channels where id = c.parent;
  mod := tk_can(c.parent, 4);
  if not mod and c.owner is distinct from me then raise exception '권한이 없어요.'; end if;
  if p ? 'sticky' and not mod then raise exception '고정은 메시지 관리 권한이 있어야 해요.'; end if;
  if p ? 'tags' then
    select coalesce(array_agg(x), '{}') into tg from (select distinct x from jsonb_array_elements_text(p->'tags') x
      where exists (select 1 from jsonb_array_elements(f.tags) e where e->>'id' = x) limit 5) s;
  end if;
  update tk_channels set
    name = case when p ? 'name' and btrim(p->>'name') <> '' then left(btrim(p->>'name'), 100) else name end,
    applied = case when p ? 'tags' then tg else applied end,
    closed = case when p ? 'closed' then (p->>'closed')::boolean else closed end,
    sticky = case when p ? 'sticky' then (p->>'sticky')::boolean else sticky end
  where id = p_post;
end $$;
create or replace function tk_post_delete(p_post uuid) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); c tk_channels;
begin
  select * into c from tk_channels where id = p_post and kind = 'post';
  if not found then return; end if;
  if c.owner is distinct from me and not tk_can(c.parent, 4) then raise exception '글쓴이나 메시지 관리 권한이 있는 사람만 지울 수 있어요.'; end if;
  delete from tk_channels where id = p_post;
end $$;

-- 글 목록: sort 'active'(최근 활동)·'new'(새 글), 태그·찾기, 고정 글 먼저
create or replace function tk_forum_posts(p_forum uuid, p_sort text default 'active', p_tag text default null, p_q text default null, p_offset int default 0)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not tk_can(p_forum, 1) then raise exception '볼 수 없는 포럼이에요.'; end if;
  select coalesce(json_agg(row_to_json(x)), '[]') into r from (
    select c.id, c.name, c.owner, c.applied, c.closed, c.sticky, c.created_at, c.last_msg,
      (select count(*) from tk_messages m where m.channel = c.id and m.kind = 'default') - 1 as n,
      (select max(m.created_at) from tk_messages m where m.channel = c.id) as last_at,
      (select json_build_object('id', m.id, 'content', left(m.content, 300), 'attachments', m.attachments) from tk_messages m where m.channel = c.id order by m.id limit 1) as first,
      (select count(distinct m.author) from tk_messages m where m.channel = c.id) as people
    from tk_channels c
    where c.parent = p_forum and c.kind = 'post'
      and (p_tag is null or p_tag = any(c.applied))
      and (p_q is null or p_q = '' or c.name ilike '%' || p_q || '%'
           or exists (select 1 from tk_messages m where m.channel = c.id and m.content ilike '%' || p_q || '%'))
    order by c.sticky desc, case when p_sort = 'new' then extract(epoch from c.created_at) else c.last_msg end desc
    offset greatest(coalesce(p_offset, 0), 0) limit 30) x;
  return r;
end $$;

-- 안 읽음: 포럼은 빼고, 글은 내가 쓴 것만
create or replace function tk_unread() returns table(channel uuid, n int, mentions int) language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, c.last_msg, coalesce(r.last_id, 0) as rd from tk_channels c
      left join tk_reads r on r.channel = c.id and r.uid = auth.uid()
     where c.kind not in ('category','voice','forum') and (c.kind <> 'post' or c.owner = auth.uid()) and c.last_msg > coalesce(r.last_id, 0)
       and ((c.server is null and tk_in_dm(c.id)) or (c.server is not null and tk_is_mem(c.server)))
  ), ok as (select * from mine where tk_can(id, 1))
  select ok.id, (select count(*)::int from (select 1 from tk_messages m where m.channel = ok.id and m.id > ok.rd and m.author is distinct from auth.uid() limit 99) x),
    (select count(*)::int from tk_messages m where m.channel = ok.id and m.id > ok.rd and m.author is distinct from auth.uid()
       and (m.content like '%<@' || auth.uid()::text || '>%' or m.content ~ ('(^|[^' || chr(8203) || '])@(everyone|here)')
         or exists (select 1 from tk_member_roles mr join tk_channels c2 on c2.id = ok.id where mr.server = c2.server and mr.uid = auth.uid() and m.content like '%<@&' || mr.role::text || '>%')
         or exists (select 1 from tk_channels c3 where c3.id = ok.id and c3.server is null)))
  from ok $$;

-- 디스코드 복제: 포럼·태그도
create or replace function tk_server_import(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); s uuid; ev uuid; x jsonb; o jsonb; nid uuid; rid uuid;
  rmap jsonb := '{}'; cmap jsonb := '{}'; nm text; k text; i int := 0; nr int; first_text uuid; sysch uuid; par uuid;
begin
  if jsonb_typeof(p) <> 'object' then raise exception '가져올 자료가 이상해요.'; end if;
  if (select count(*) from tk_members where uid = me) >= 200 then raise exception '서버는 200개까지 들어갈 수 있어요.'; end if;
  if (select count(*) from tk_servers where owner = me and created_at > now() - interval '1 hour') >= 5 then raise exception '서버는 한 시간에 5개까지 만들 수 있어요. 잠시 뒤에 해 주세요.'; end if;
  if jsonb_array_length(coalesce(p->'roles', '[]')) > 249 then raise exception '역할은 250개까지예요.'; end if;
  if jsonb_array_length(coalesce(p->'channels', '[]')) > 500 then raise exception '채널은 500개까지예요.'; end if;
  nm := left(btrim(coalesce(p->>'name', '')), 100); if nm = '' then nm := '가져온 서버'; end if;
  insert into tk_servers(name, icon, description, owner)
    values (nm, case when p->>'icon' ~ '^https://hwkcgmressjfwlxbrkpk\.supabase\.co/storage/v1/object/public/talk/' then p->>'icon' end,
            nullif(left(btrim(coalesce(p->>'description', '')), 300), ''), me) returning id into s;
  insert into tk_roles(server, name, perms, pos, everyone)
    values (s, '@everyone', coalesce((p->>'everyone')::bigint, 1|2|128|1024|2048|4096|8192|16384|32768|262144) & tk_all(), 0, true) returning id into ev;
  rmap := jsonb_build_object('@e', ev);
  insert into tk_members(server, uid) values (s, me);
  nr := jsonb_array_length(coalesce(p->'roles', '[]'));
  for x in select * from jsonb_array_elements(coalesce(p->'roles', '[]')) loop
    insert into tk_roles(server, name, color, perms, pos, hoist, mentionable)
      values (s, coalesce(nullif(left(btrim(x->>'name'), 100), ''), '역할'),
              case when x->>'color' ~ '^#[0-9a-fA-F]{6}$' then x->>'color' end,
              coalesce((x->>'perms')::bigint, 0) & tk_all(), nr - i,
              coalesce((x->>'hoist')::boolean, false), coalesce((x->>'mentionable')::boolean, false))
      returning id into rid;
    rmap := rmap || jsonb_build_object(coalesce(x->>'k', 'r' || i), rid); i := i + 1;
  end loop;
  i := 0;
  for x in select * from jsonb_array_elements(coalesce(p->'channels', '[]')) loop
    k := coalesce(x->>'kind', 'text'); if k not in ('text','voice','category','announce','forum') then k := 'text'; end if;
    nm := left(btrim(coalesce(x->>'name', '')), 100);
    if k in ('text','announce','forum') then nm := lower(regexp_replace(nm, '\s+', '-', 'g')); end if;
    par := case when k <> 'category' and x->>'parent' is not null and cmap ? (x->>'parent') then (cmap->>(x->>'parent'))::uuid end;
    insert into tk_channels(server, kind, name, topic, parent, pos, slowmode, nsfw, tags)
      values (s, k, coalesce(nullif(nm, ''), '채널'), nullif(left(coalesce(x->>'topic', ''), 1024), ''), par, i,
              greatest(0, least(21600, coalesce((x->>'slowmode')::int, 0))), coalesce((x->>'nsfw')::boolean, false),
              case when k = 'forum' then tk_clean_tags(x->'tags') else '[]' end)
      returning id into nid;
    cmap := cmap || jsonb_build_object(coalesce(x->>'k', 'c' || i), nid);
    if first_text is null and k = 'text' then first_text := nid; end if;
    for o in select * from jsonb_array_elements(coalesce(x->'ow', '[]')) loop
      if rmap ? (o->>'r') and (coalesce((o->>'a')::bigint, 0) <> 0 or coalesce((o->>'d')::bigint, 0) <> 0) then
        insert into tk_overwrites(channel, role, allow, deny)
          values (nid, (rmap->>(o->>'r'))::uuid, coalesce((o->>'a')::bigint, 0) & tk_all(), coalesce((o->>'d')::bigint, 0) & tk_all())
          on conflict (channel, role) do update set allow = excluded.allow, deny = excluded.deny;
      end if;
    end loop;
    i := i + 1;
  end loop;
  if first_text is null then insert into tk_channels(server, kind, name, pos) values (s, 'text', '일반', i) returning id into first_text; end if;
  sysch := case when p->>'system' is not null and cmap ? (p->>'system') then (cmap->>(p->>'system'))::uuid end;
  if sysch is null or not exists (select 1 from tk_channels where id = sysch and kind = 'text') then sysch := first_text; end if;
  update tk_servers set system_channel = sysch where id = s;
  perform tk_sys(sysch, me, 'created', (select name from tk_servers where id = s));
  return s;
end $$;

do $$ declare f text; begin
  foreach f in array array['tk_post_create(uuid,text,text,text[],jsonb)','tk_post_update(uuid,jsonb)','tk_post_delete(uuid)','tk_forum_posts(uuid,text,text,text,int)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop; end $$;
