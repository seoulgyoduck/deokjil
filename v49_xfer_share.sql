-- v49 ⚡ 덕질전송 '☁️ 서버 보관' (js/xfer.js) — 최대 24시간 서버에 두고 8자리 번호로 받기
-- 무료 요금제(저장 1GB · 파일 하나 50MB · 다운로드 한 달 5GB)라서 한도:
--   파일 하나 50MB · 한 번에 200MB·300개 · 사람마다 보관 중 합계 300MB·10건 · 사이트 보관 중 합계 700MB · 받기 한 달 3GB
-- 파일: 비공개 버킷 xshare/<share id>/<순번>. 받기는 보관이 끝나기 전까지만(정책이 xfer_share_open 으로 확인).
-- 번호 찾기 실패는 사이트 전체 10분에 200번까지(8자리 맞히기 막기).
-- 지우기: supabase/functions/xfer-clean (15분마다) — 끝난 보관·올리다 만 것(1시간)·주인 없는 파일.

create table if not exists public.xfer_shares (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  owner uuid not null references auth.users on delete cascade,
  nick text,
  files jsonb not null,          -- [{name, size, type}]  name 은 '폴더/하위/파일' 일 수도
  total bigint not null,
  ready boolean not null default false,
  downloads int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.xfer_shares enable row level security;   -- 정책 없음: RPC 로만
create index if not exists xfer_shares_owner on public.xfer_shares (owner);
create index if not exists xfer_shares_exp on public.xfer_shares (expires_at);

create table if not exists public.xfer_meta (k text primary key, v bigint not null default 0, at timestamptz not null default now());
alter table public.xfer_meta enable row level security;

insert into storage.buckets (id, name, public, file_size_limit)
values ('xshare', 'xshare', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

/* 저장소 정책이 부르는 확인 함수 (보관 표는 RLS 로 잠겨 있어서 security definer) */
create or replace function public.xfer_can_put(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(p_name, '/'); s public.xfer_shares; i int;
begin
  if array_length(parts, 1) <> 2 or parts[2] !~ '^\d{1,3}$' then return false; end if;
  begin select * into s from public.xfer_shares where id = parts[1]::uuid; exception when others then return false; end;
  if s.id is null or s.owner <> auth.uid() or s.ready or s.expires_at < now() then return false; end if;
  i := parts[2]::int;
  return i < jsonb_array_length(s.files);
end $$;

create or replace function public.xfer_share_open(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(p_name, '/');
begin
  if array_length(parts, 1) <> 2 then return false; end if;
  return exists (select 1 from public.xfer_shares where id::text = parts[1] and ready and expires_at > now());
exception when others then return false;
end $$;
grant execute on function public.xfer_can_put(text), public.xfer_share_open(text) to anon, authenticated;

drop policy if exists xshare_insert on storage.objects;
create policy xshare_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'xshare' and public.xfer_can_put(name));
drop policy if exists xshare_select on storage.objects;
create policy xshare_select on storage.objects for select to anon, authenticated
  using (bucket_id = 'xshare' and public.xfer_share_open(name));
drop policy if exists xshare_delete on storage.objects;
create policy xshare_delete on storage.objects for delete to authenticated
  using (bucket_id = 'xshare' and owner = auth.uid());

/* 보관 만들기 → 번호. 파일은 그다음 클라이언트가 xshare/<id>/<순번> 으로 올리고 xfer_share_ready 로 마무리 */
create or replace function public.xfer_share_create(p_files jsonb, p_hours int default 24) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tot bigint := 0; n int; f jsonb; mine bigint; site bigint; cnt int; c text; r public.xfer_shares; nk text;
begin
  perform public.need_act();
  if jsonb_typeof(p_files) <> 'array' then raise exception '파일 목록이 이상해요.'; end if;
  n := jsonb_array_length(p_files);
  if n < 1 then raise exception '파일을 골라 주세요.'; end if;
  if n > 300 then raise exception '서버 보관은 한 번에 300개까지예요.'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if coalesce((f->>'size')::bigint, -1) < 0 then raise exception '파일 크기가 이상해요.'; end if;
    if (f->>'size')::bigint > 52428800 then raise exception '서버 보관은 파일마다 50MB까지예요 (%).', left(f->>'name', 80); end if;
    if length(coalesce(f->>'name', '')) not between 1 and 500 then raise exception '파일 이름이 이상해요.'; end if;
    tot := tot + (f->>'size')::bigint;
  end loop;
  if tot > 209715200 then raise exception '서버 보관은 한 번에 200MB까지예요.'; end if;
  select coalesce(sum(total), 0), count(*) into mine, cnt from public.xfer_shares where owner = auth.uid() and expires_at > now();
  if cnt >= 10 then raise exception '보관은 한 사람 10건까지예요. 내 보관함에서 지우고 다시 해 주세요.'; end if;
  if mine + tot > 314572800 then raise exception '내 보관함이 300MB까지예요 (지금 % MB 사용).', round(mine / 1048576.0); end if;
  select coalesce(sum(total), 0) into site from public.xfer_shares where expires_at > now();
  if site + tot > 734003200 then raise exception '덕질역 서버 보관함이 꽉 찼어요. 잠시 뒤에 하거나 ⚡ 바로 보내기를 써 주세요.'; end if;
  select nick into nk from public.profiles where id = auth.uid();
  for i in 1..20 loop
    c := lpad((floor(random() * 90000000) + 10000000)::bigint::text, 8, '0');
    begin
      insert into public.xfer_shares (code, owner, nick, files, total, expires_at)
      values (c, auth.uid(), nk,
              (select jsonb_agg(jsonb_build_object('name', left(x->>'name', 500), 'size', (x->>'size')::bigint, 'type', left(coalesce(x->>'type', ''), 100))) from jsonb_array_elements(p_files) x),
              tot, now() + make_interval(hours => greatest(1, least(24, coalesce(p_hours, 24)))))
      returning * into r;
      exit;
    exception when unique_violation then continue;
    end;
  end loop;
  if r.id is null then raise exception '번호를 만들지 못했어요. 다시 해 주세요.'; end if;
  return jsonb_build_object('id', r.id, 'code', r.code, 'expires_at', r.expires_at, 'created_at', r.created_at);
end $$;

/* 다 올렸으면: 올라간 파일 수·크기가 맞는지 보고 받을 수 있게 */
create or replace function public.xfer_share_ready(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, storage as $$
declare s public.xfer_shares; bad int;
begin
  select * into s from public.xfer_shares where id = p_id and owner = auth.uid() for update;
  if s.id is null then raise exception '그 보관이 없어요.'; end if;
  select count(*) into bad from generate_series(0, jsonb_array_length(s.files) - 1) i
   where not exists (select 1 from storage.objects o where o.bucket_id = 'xshare' and o.name = p_id::text || '/' || i
                       and coalesce((o.metadata->>'size')::bigint, -1) = (s.files->i->>'size')::bigint);
  if bad > 0 then raise exception '올라가지 않았거나 크기가 다른 파일이 %개 있어요. 다시 올려 주세요.', bad; end if;
  update public.xfer_shares set ready = true where id = p_id;
  return jsonb_build_object('ok', true, 'code', s.code, 'expires_at', s.expires_at);
end $$;

/* 번호로 찾기 (실패는 사이트 전체 10분 200번까지) */
create or replace function public.xfer_share_get(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s public.xfer_shares; m public.xfer_meta;
begin
  insert into public.xfer_meta (k, v, at) values ('fail', 0, now()) on conflict (k) do nothing;
  select * into m from public.xfer_meta where k = 'fail' for update;
  if m.at < now() - interval '10 minutes' then update public.xfer_meta set v = 0, at = now() where k = 'fail'; m.v := 0; end if;
  if m.v >= 200 then return jsonb_build_object('error', '번호를 너무 많이 틀렸어요. 10분 뒤 다시 해 주세요.'); end if;
  select * into s from public.xfer_shares where code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') and ready and expires_at > now();
  if s.id is null then
    update public.xfer_meta set v = v + 1 where k = 'fail';
    return jsonb_build_object('error', '그 번호로 보관된 파일이 없어요. 번호가 맞는지, 보관 시간이 끝나진 않았는지 확인해 보세요.');
  end if;
  return jsonb_build_object('id', s.id, 'code', s.code, 'nick', s.nick, 'files', s.files, 'total', s.total,
    'created_at', s.created_at, 'expires_at', s.expires_at, 'downloads', s.downloads);
end $$;

/* 받기 시작할 때 (받은 양 세기: 한 달 3GB) */
create or replace function public.xfer_share_dl(p_id uuid, p_idx int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s public.xfer_shares; sz bigint; mk text := 'egress:' || to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM'); used bigint;
begin
  select * into s from public.xfer_shares where id = p_id and ready and expires_at > now();
  if s.id is null then return jsonb_build_object('error', '보관 시간이 끝났거나 지워진 파일이에요.'); end if;
  if p_idx < 0 or p_idx >= jsonb_array_length(s.files) then return jsonb_build_object('error', '파일 번호가 이상해요.'); end if;
  sz := (s.files->p_idx->>'size')::bigint;
  insert into public.xfer_meta (k, v) values (mk, 0) on conflict (k) do nothing;
  select v into used from public.xfer_meta where xfer_meta.k = mk for update;
  if used + sz > 3221225472 then return jsonb_build_object('error', '이번 달 덕질역 서버 보관 받기 양(3GB)을 다 썼어요. 보낸 사람에게 ⚡ 바로 보내기로 다시 보내 달라고 해 주세요.'); end if;
  update public.xfer_meta set v = v + sz, at = now() where xfer_meta.k = mk;
  if p_idx = 0 then update public.xfer_shares set downloads = downloads + 1 where id = p_id; end if;
  return jsonb_build_object('ok', true);
end $$;

/* 내 보관함 · 지우기 · 사용량 */
create or replace function public.xfer_share_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shares', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'count', jsonb_array_length(files), 'first', files->0->>'name',
        'total', total, 'ready', ready, 'downloads', downloads, 'created_at', created_at, 'expires_at', expires_at) order by created_at desc)
      from public.xfer_shares where owner = auth.uid() and expires_at > now()), '[]'::jsonb),
    'mine', (select coalesce(sum(total), 0) from public.xfer_shares where owner = auth.uid() and expires_at > now()),
    'site', (select coalesce(sum(total), 0) from public.xfer_shares where expires_at > now()),
    'egress', (select coalesce(max(v), 0) from public.xfer_meta where k = 'egress:' || to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')));
$$;

create or replace function public.xfer_share_delete(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  delete from public.xfer_shares where id = p_id and (owner = auth.uid() or public.is_admin());
  return jsonb_build_object('ok', found);
end $$;

revoke all on function public.xfer_share_create(jsonb, int), public.xfer_share_ready(uuid), public.xfer_share_mine(), public.xfer_share_delete(uuid) from public, anon;
grant execute on function public.xfer_share_create(jsonb, int), public.xfer_share_ready(uuid), public.xfer_share_mine(), public.xfer_share_delete(uuid) to authenticated;
grant execute on function public.xfer_share_get(text), public.xfer_share_dl(uuid, int) to anon, authenticated;

/* 청소: 지울 파일 목록(두 버킷) + 끝난 보관 줄 지우기 — xfer-clean 함수만 */
drop function if exists public.xfer_old();
create or replace function public.xfer_old() returns table (bucket text, name text)
language sql stable security definer set search_path = public, storage as $$
  (select o.bucket_id, o.name from storage.objects o where o.bucket_id = 'xfer' and o.created_at < now() - interval '1 hour' limit 1000)
  union all
  (select o.bucket_id, o.name from storage.objects o
    left join public.xfer_shares s on s.id::text = split_part(o.name, '/', 1)
   where o.bucket_id = 'xshare' and (s.id is null or s.expires_at < now() or (not s.ready and s.created_at < now() - interval '1 hour'))
   limit 1000);
$$;
create or replace function public.xfer_purge() returns int
language sql volatile security definer set search_path = public as $$
  with d as (delete from public.xfer_shares where expires_at < now() - interval '30 minutes' or (not ready and created_at < now() - interval '2 hours') returning 1)
  select count(*)::int from d;
$$;
revoke all on function public.xfer_old(), public.xfer_purge() from public, anon, authenticated;
grant execute on function public.xfer_old(), public.xfer_purge() to service_role;

select cron.unschedule('xfer-clean') where exists (select 1 from cron.job where jobname = 'xfer-clean');
select cron.schedule('xfer-clean', '*/15 * * * *', $c$
  select net.http_post(url := 'https://hwkcgmressjfwlxbrkpk.supabase.co/functions/v1/xfer-clean', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000);
$c$);
