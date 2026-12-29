-- v60: 덕톡 — 디스코드 서버 구조 복제 (역할·카테고리·채널·주제·슬로우 모드·권한 덮어쓰기)
-- 메시지·멤버는 가져오지 않음. 화면(talk/import.js)이 디스코드 권한을 덕톡 권한 비트로 바꿔서 보냄.
-- p = { name, icon, description, everyone: 권한,
--       roles: [{k, name, color '#rrggbb', perms, hoist, mentionable}]  -- 위(높은 역할)부터
--       channels: [{k, kind text|voice|category|announce, name, topic, parent: k, slowmode, nsfw, ow: [{r: k|'@e', a, d}]}]  -- 카테고리가 먼저
--       system: 채널 k }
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
  -- 역할: 위부터 받으니 pos 를 큰 수부터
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
  -- 채널
  i := 0;
  for x in select * from jsonb_array_elements(coalesce(p->'channels', '[]')) loop
    k := coalesce(x->>'kind', 'text'); if k not in ('text','voice','category','announce') then k := 'text'; end if;
    nm := left(btrim(coalesce(x->>'name', '')), 100);
    if k in ('text','announce') then nm := lower(regexp_replace(nm, '\s+', '-', 'g')); end if;
    par := case when k <> 'category' and x->>'parent' is not null and cmap ? (x->>'parent') then (cmap->>(x->>'parent'))::uuid end;
    insert into tk_channels(server, kind, name, topic, parent, pos, slowmode, nsfw)
      values (s, k, coalesce(nullif(nm, ''), '채널'), nullif(left(coalesce(x->>'topic', ''), 1024), ''), par, i,
              greatest(0, least(21600, coalesce((x->>'slowmode')::int, 0))), coalesce((x->>'nsfw')::boolean, false))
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
  -- 글 채널이 하나도 없으면 #일반
  if first_text is null then insert into tk_channels(server, kind, name, pos) values (s, 'text', '일반', i) returning id into first_text; end if;
  sysch := case when p->>'system' is not null and cmap ? (p->>'system') then (cmap->>(p->>'system'))::uuid end;
  if sysch is null or not exists (select 1 from tk_channels where id = sysch and kind = 'text') then sysch := first_text; end if;
  update tk_servers set system_channel = sysch where id = s;
  perform tk_sys(sysch, me, 'created', (select name from tk_servers where id = s));
  return s;
end $$;
revoke all on function tk_server_import(jsonb) from public, anon;
grant execute on function tk_server_import(jsonb) to authenticated;
