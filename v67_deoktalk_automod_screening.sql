-- v67 덕톡 🛡 자동 관리(금칙어·링크·초대·멘션·도배) · 🚪 가입 심사
-- tk_automod: 서버마다 설정 하나(서버 관리 권한만 읽음). 메시지 넣기·고치기 전에 트리거 tk_automod_guard가 검사:
--   막기(block)면 보낸 사람에게 이유를 오류로 돌려주고, 가리기(mask)면 금칙어를 ●로 바꿔 그대로 올림.
--   메시지 관리 권한이 있는 사람·서버 주인·예외 역할·예외 채널은 검사 안 함. 개인 메시지는 검사 안 함.
-- 가입 심사: tk_servers.screening {mode: off|rules|approve, rules, min_age(분), deokjil_only}
--   들어오면 tk_members.pending = true → 볼 수만 있음(tk_server_perms가 보기만 돌려줌).
--   rules: 규칙에 동의하면 바로(tk_screen_accept) · approve: 추방 권한 있는 사람이 승인(tk_screen_approve).

alter table tk_members add column if not exists pending boolean not null default false;
alter table tk_servers add column if not exists screening jsonb not null default '{}';

create table if not exists tk_automod (
  server uuid primary key references tk_servers on delete cascade,
  on_ boolean not null default false,
  words text[] not null default '{}',
  word_action text not null default 'block' check (word_action in ('block', 'mask')),
  block_links boolean not null default false,
  allow_domains text[] not null default '{}',
  block_invites boolean not null default false,
  max_mentions int not null default 0,
  block_dup boolean not null default false,
  exempt_roles uuid[] not null default '{}',
  exempt_channels uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table tk_automod enable row level security;
create policy tk_read on tk_automod for select to authenticated using (tk_server_perms(server, auth.uid()) & 256 <> 0);

-- 심사 중이면 보기만
create or replace function tk_server_perms(p_server uuid, p_uid uuid) returns bigint language plpgsql stable security definer set search_path = public as $$
declare p bigint; pend boolean;
begin
  if p_uid is null then return 0; end if;
  if exists (select 1 from tk_servers where id = p_server and owner = p_uid) then return tk_all(); end if;
  select pending into pend from tk_members where server = p_server and uid = p_uid;
  if not found then return 0; end if;
  select coalesce(bit_or(r.perms), 0) into p from tk_roles r
   where r.server = p_server and (r.everyone or exists (select 1 from tk_member_roles mr where mr.role = r.id and mr.uid = p_uid));
  if pend then return p & 1; end if;
  if p & 512 <> 0 then return tk_all(); end if;
  return p;
end $$;

create or replace function tk_automod_set(p_server uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare w text[];
begin
  perform tk_uid(); perform tk_need(p_server, 256);
  select coalesce(array_agg(distinct x), '{}') into w from (select left(lower(btrim(x)), 50) x from jsonb_array_elements_text(coalesce(p->'words', '[]')) x where btrim(x) <> '' limit 300) s;
  insert into tk_automod(server, on_, words, word_action, block_links, allow_domains, block_invites, max_mentions, block_dup, exempt_roles, exempt_channels, updated_at)
  values (p_server, coalesce((p->>'on')::boolean, false), w, case when p->>'word_action' = 'mask' then 'mask' else 'block' end,
    coalesce((p->>'block_links')::boolean, false),
    (select coalesce(array_agg(distinct lower(btrim(x))), '{}') from (select x from jsonb_array_elements_text(coalesce(p->'allow_domains', '[]')) x where btrim(x) ~ '^[a-zA-Z0-9.-]{3,100}$' limit 50) s),
    coalesce((p->>'block_invites')::boolean, false), least(greatest(coalesce((p->>'max_mentions')::int, 0), 0), 50), coalesce((p->>'block_dup')::boolean, false),
    (select coalesce(array_agg(r.id), '{}') from tk_roles r where r.server = p_server and r.id::text in (select jsonb_array_elements_text(coalesce(p->'exempt_roles', '[]')))),
    (select coalesce(array_agg(c.id), '{}') from tk_channels c where c.server = p_server and c.id::text in (select jsonb_array_elements_text(coalesce(p->'exempt_channels', '[]')))),
    now())
  on conflict (server) do update set on_ = excluded.on_, words = excluded.words, word_action = excluded.word_action, block_links = excluded.block_links, allow_domains = excluded.allow_domains,
    block_invites = excluded.block_invites, max_mentions = excluded.max_mentions, block_dup = excluded.block_dup, exempt_roles = excluded.exempt_roles, exempt_channels = excluded.exempt_channels, updated_at = now();
end $$;

create or replace function tk_automod_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare c tk_channels; a tk_automod; srv uuid; norm text; w text; host text; ok boolean; d text; n int; src text;
begin
  if new.kind <> 'default' or coalesce(new.content, '') = '' then return new; end if;
  if tg_op = 'UPDATE' and new.content is not distinct from old.content then return new; end if;
  select * into c from tk_channels where id = new.channel;
  srv := c.server; if srv is null then return new; end if;
  select * into a from tk_automod where server = srv;
  if not found or not a.on_ then return new; end if;
  if c.id = any(a.exempt_channels) or c.parent = any(a.exempt_channels) then return new; end if;
  if new.author is not null then
    if tk_chan_perms(c.id, new.author) & 4 <> 0 then return new; end if;
    if exists (select 1 from tk_member_roles mr where mr.server = srv and mr.uid = new.author and mr.role = any(a.exempt_roles)) then return new; end if;
  end if;
  src := new.content;
  -- 금칙어: 띄어쓰기·기호를 빼고도 비교 (예: '나 쁜 말')
  if array_length(a.words, 1) > 0 then
    norm := regexp_replace(lower(src), '[\s\.\-_~!@#$%^&*()+=|\\/,;:''"`<>?\u200b]+', '', 'g');
    foreach w in array a.words loop
      if position(regexp_replace(w, '[\s\.\-_~!@#$%^&*()+=|\\/,;:''"`<>?]+', '', 'g') in norm) > 0 then
        if a.word_action = 'mask' and position(w in lower(src)) > 0 then
          src := regexp_replace(src, regexp_replace(w, '([.\\+*?\[^\]$(){}=!<>|:\-#/])', '\\\1', 'g'), repeat('●', char_length(w)), 'gi');
        else
          raise exception '🛡 자동 관리: 이 서버에서 쓸 수 없는 말이 들어 있어요.';
        end if;
      end if;
    end loop;
    new.content := src;
  end if;
  if a.block_invites and src ~* '(discord\.(gg|com/invite)/|discordapp\.com/invite/|/talk/#/invite/)' then
    raise exception '🛡 자동 관리: 이 서버에서는 초대 링크를 올릴 수 없어요.';
  end if;
  if a.block_links then
    for host in select lower(m[1]) from regexp_matches(src, '(?:https?://|www\.)([a-zA-Z0-9.-]+)', 'gi') m loop
      host := regexp_replace(host, '^www\.', '');
      ok := host = 'deokjil.xyz' or host like '%.deokjil.xyz';
      if not ok then foreach d in array a.allow_domains loop if host = d or host like '%.' || d then ok := true; end if; end loop; end if;
      if not ok then raise exception '🛡 자동 관리: 이 서버에서는 링크를 올릴 수 없어요. (허용: %)', coalesce(nullif(array_to_string(a.allow_domains, ', '), ''), '덕질역'); end if;
    end loop;
  end if;
  if a.max_mentions > 0 then
    n := (select count(*) from regexp_matches(src, '<@&?[0-9a-f-]{36}>', 'g')) + case when src ~ '(^|[^\u200b])@(everyone|here)' then a.max_mentions else 0 end;
    if n > a.max_mentions then raise exception '🛡 자동 관리: 한 메시지에 멘션은 %번까지예요.', a.max_mentions; end if;
  end if;
  if a.block_dup and tg_op = 'INSERT' and new.author is not null and char_length(src) >= 2 then
    if (select count(*) from (select content from tk_messages where channel = c.id and author = new.author and created_at > now() - interval '1 minute' order by id desc limit 2) x where x.content = src) >= 2 then
      raise exception '🛡 자동 관리: 같은 메시지를 너무 여러 번 보냈어요.';
    end if;
  end if;
  return new;
end $$;
create or replace trigger tk_automod_guard before insert or update of content on tk_messages for each row execute function tk_automod_guard();

/* ---------- 가입 심사 ---------- */
create or replace function tk_screening_set(p_server uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare mode text := coalesce(p->>'mode', 'off');
begin
  perform tk_uid(); perform tk_need(p_server, 256);
  if mode not in ('off', 'rules', 'approve') then mode := 'off'; end if;
  update tk_servers set screening = jsonb_build_object('mode', mode, 'rules', left(coalesce(p->>'rules', ''), 3000),
    'min_age', least(greatest(coalesce((p->>'min_age')::int, 0), 0), 60 * 24 * 30), 'deokjil_only', coalesce((p->>'deokjil_only')::boolean, false)) where id = p_server;
  if mode = 'off' then update tk_members set pending = false where server = p_server and pending; end if;
end $$;

create or replace function tk_member_screen() returns trigger language plpgsql security definer set search_path = public as $$
declare s tk_servers; u tk_users; age int;
begin
  select * into s from tk_servers where id = new.server;
  if not found or s.owner = new.uid or coalesce(s.screening->>'mode', 'off') = 'off' and coalesce((s.screening->>'min_age')::int, 0) = 0 and not coalesce((s.screening->>'deokjil_only')::boolean, false) then return new; end if;
  select * into u from tk_users where id = new.uid;
  if coalesce(u.bot, false) then return new; end if;
  age := coalesce((s.screening->>'min_age')::int, 0);
  if age > 0 and u.created_at > now() - make_interval(mins => age) then
    raise exception '🚪 이 서버는 덕톡 가입 뒤 % 지나야 들어올 수 있어요.', case when age >= 1440 then (age / 1440) || '일' when age >= 60 then (age / 60) || '시간' else age || '분' end;
  end if;
  if coalesce((s.screening->>'deokjil_only')::boolean, false) and coalesce(u.via, '') <> 'deokjil' then
    raise exception '🚪 이 서버는 덕질역 회원만 들어올 수 있어요. 덕질역 계정으로 덕톡 프로필을 만들어 주세요.';
  end if;
  if coalesce(s.screening->>'mode', 'off') <> 'off' then new.pending := true; end if;
  return new;
end $$;
create or replace trigger tk_member_screen before insert on tk_members for each row execute function tk_member_screen();

create or replace function tk_screen_accept(p_server uuid) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := tk_uid(); mode text;
begin
  select screening->>'mode' into mode from tk_servers where id = p_server;
  if mode is distinct from 'rules' then raise exception '운영진이 승인해야 들어올 수 있어요.'; end if;
  update tk_members set pending = false where server = p_server and uid = me;
end $$;
create or replace function tk_screen_approve(p_server uuid, p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tk_uid();
  if tk_server_perms(p_server, auth.uid()) & (32 | 256) = 0 then raise exception '추방 권한이 있어야 승인할 수 있어요.'; end if;
  update tk_members set pending = false where server = p_server and uid = p_uid;
end $$;

do $$ declare f text; begin
  foreach f in array array['tk_automod_set(uuid, jsonb)', 'tk_screening_set(uuid, jsonb)', 'tk_screen_accept(uuid)', 'tk_screen_approve(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function tk_automod_guard() from public, anon, authenticated';
  execute 'revoke all on function tk_member_screen() from public, anon, authenticated';
end $$;
