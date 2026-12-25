-- v58 💳 교통카드 잔액 카드번호로 조회 (아이폰용)
-- 안드로이드 앱이 읽은 잔액을 카드번호(해시)로 저장 → 아이폰 등 어디서나 카드번호 입력으로 마지막 잔액을 봄.
-- 카드번호 자체는 저장하지 않고 sha256 해시만, 90일 넘게 안 읽은 카드는 조회할 때 지움. 표는 RLS 정책 없음(함수로만 읽고 씀).

create table if not exists public.card_reads (
  card_hash text primary key,
  kind text not null check (kind in ('kr','jp')),
  name text not null default '',
  bal integer not null,
  hist jsonb not null default '[]'::jsonb,
  read_at timestamptz not null,
  saved_by uuid references auth.users(id) on delete set null,
  saved_at timestamptz not null default now()
);
alter table public.card_reads enable row level security;

create table if not exists public.card_lookups (
  uid uuid not null,
  at timestamptz not null default now()
);
create index if not exists card_lookups_uid_at on public.card_lookups (uid, at);
alter table public.card_lookups enable row level security;

create or replace function public.card_hash(p text) returns text
language sql immutable set search_path = public as $$
  select encode(sha256(convert_to('deokjil-card:' || upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')), 'UTF8')), 'hex');
$$;
revoke all on function public.card_hash(text) from public, anon, authenticated;

-- 앱이 읽은 결과 저장 (더 최근에 읽은 것만 덮어씀)
create or replace function public.card_save(p_no text, p_kind text, p_name text, p_bal integer, p_hist jsonb, p_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare n text := upper(regexp_replace(coalesce(p_no, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  perform public.need_act();
  if length(n) < 8 or length(n) > 24 then raise exception '카드 번호가 이상해요.'; end if;
  if p_kind not in ('kr','jp') then raise exception '카드 종류가 이상해요.'; end if;
  if p_bal is null or p_bal < 0 or p_bal > 2000000 then raise exception '잔액이 이상해요.'; end if;
  if p_at is null or p_at > now() + interval '10 minutes' then p_at := now(); end if;
  if p_hist is null or jsonb_typeof(p_hist) <> 'array' then p_hist := '[]'::jsonb; end if;
  if jsonb_array_length(p_hist) > 20 or length(p_hist::text) > 8000 then raise exception '이용 기록이 너무 길어요.'; end if;
  insert into public.card_reads as c (card_hash, kind, name, bal, hist, read_at, saved_by, saved_at)
  values (public.card_hash(n), p_kind, left(coalesce(p_name, ''), 30), p_bal, p_hist, p_at, auth.uid(), now())
  on conflict (card_hash) do update set kind = excluded.kind, name = excluded.name, bal = excluded.bal, hist = excluded.hist,
    read_at = excluded.read_at, saved_by = excluded.saved_by, saved_at = now()
  where c.read_at <= excluded.read_at;
end $$;
grant execute on function public.card_save(text, text, text, integer, jsonb, timestamptz) to authenticated;

-- 카드번호로 마지막 잔액 조회 (회원만, 10분에 20번)
create or replace function public.card_lookup(p_no text)
returns table (kind text, name text, bal integer, hist jsonb, read_at timestamptz, mine boolean)
language plpgsql security definer set search_path = public as $$
declare n text := upper(regexp_replace(coalesce(p_no, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  perform public.need_act();
  if length(n) < 8 or length(n) > 24 then raise exception '카드 번호를 끝까지 적어 주세요.'; end if;
  if (select count(*) from public.card_lookups l where l.uid = auth.uid() and l.at > now() - interval '10 minutes') >= 20 then
    raise exception '조회를 너무 많이 했어요. 10분 뒤에 다시 해 주세요.';
  end if;
  insert into public.card_lookups (uid) values (auth.uid());
  delete from public.card_lookups where at < now() - interval '1 day';
  delete from public.card_reads r where r.read_at < now() - interval '90 days';
  return query select c.kind, c.name, c.bal, c.hist, c.read_at, c.saved_by = auth.uid()
    from public.card_reads c where c.card_hash = public.card_hash(n);
end $$;
grant execute on function public.card_lookup(text) to authenticated;

-- 서버에서 지우기 (카드번호를 아는 회원)
create or replace function public.card_forget(p_no text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  delete from public.card_reads where card_hash = public.card_hash(p_no);
end $$;
grant execute on function public.card_forget(text) to authenticated;
revoke execute on function public.card_save(text, text, text, integer, jsonb, timestamptz), public.card_lookup(text), public.card_forget(text) from anon, public;
