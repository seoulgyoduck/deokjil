-- 덕질역 v23: 덕질 장터(중고거래) · 나의 노선도
--   · 장터: 회원만 글쓰기. 연락은 쪽지로. 서로 다른 3명이 신고하면 자동으로 숨기고, 숨겨진 글이 2개 이상이면 7일간 새 글 금지.
--     새내기(누적 100P 미만)는 판매중 글 3개, 그 위는 10개까지. 하루 5개까지.
--   · 나의 노선도: 타 본 노선·역·버스 체크, 이동 기록(환승). 나만 볼 수 있어요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v22 다음에 실행)

-- 1) 장터 -------------------------------------------------------------------
create table if not exists public.market_items (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid references auth.users(id) on delete cascade,
  seller_nick text not null default '',
  title text not null,
  category text not null default 'etc',
  price int not null default 0 check (price between 0 and 99999999),
  cond text not null default 'used',
  method text not null default 'both',
  region text not null default '',
  body text not null default '',
  images text[] not null default '{}',
  status text not null default 'selling' check (status in ('selling', 'reserved', 'sold', 'hidden', 'removed')),
  buyer_id uuid references auth.users(id) on delete set null,
  buyer_nick text not null default '',
  hidden_why text not null default '',
  views int not null default 0,
  created_at timestamptz not null default now(),
  bumped_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists market_items_list on public.market_items (status, bumped_at desc);
create index if not exists market_items_seller on public.market_items (seller_id, created_at desc);
alter table public.market_items enable row level security;
drop policy if exists market_read on public.market_items;
create policy market_read on public.market_items for select
  using (status in ('selling', 'reserved', 'sold') or seller_id = auth.uid() or public.is_admin());
grant select on public.market_items to anon, authenticated;

create table if not exists public.market_reports (
  id bigserial primary key,
  item_id uuid not null references public.market_items(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null,
  note text not null default '',
  dismissed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (item_id, reporter_id)
);
alter table public.market_reports enable row level security;
drop policy if exists market_reports_staff on public.market_reports;
create policy market_reports_staff on public.market_reports for select to authenticated using (public.is_admin());
grant select on public.market_reports to authenticated;

create table if not exists public.market_reviews (
  id bigserial primary key,
  item_id uuid not null references public.market_items(id) on delete cascade,
  seller_id uuid references auth.users(id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewer_nick text not null default '',
  rating int not null check (rating between 1 and 3),
  body text not null default '',
  created_at timestamptz not null default now(),
  unique (item_id, reviewer_id)
);
alter table public.market_reviews enable row level security;
drop policy if exists market_reviews_read on public.market_reviews;
create policy market_reviews_read on public.market_reviews for select using (true);
grant select on public.market_reviews to anon, authenticated;

create table if not exists public.market_bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until timestamptz not null,
  reason text not null default ''
);
alter table public.market_bans enable row level security;
drop policy if exists market_bans_read on public.market_bans;
create policy market_bans_read on public.market_bans for select to authenticated using (user_id = auth.uid() or public.is_admin());
grant select on public.market_bans to authenticated;

-- 글 내용 검사: 문제가 있으면 예외
create or replace function public.market_check(p_title text, p_cat text, p_price int, p_cond text, p_method text, p_region text, p_body text, p_images text[]) returns void
language plpgsql stable security definer set search_path = public as $$
declare t text := btrim(coalesce(p_title, '')); b text := btrim(coalesce(p_body, '')); u text;
begin
  if char_length(t) < 2 or char_length(t) > 60 then raise exception '제목은 2~60자로 써 주세요.'; end if;
  if char_length(b) < 5 or char_length(b) > 2000 then raise exception '설명은 5~2000자로 써 주세요.'; end if;
  if p_cat not in ('goods', 'model', 'book', 'ticket', 'card', 'photo', 'clothes', 'device', 'etc') then raise exception '종류를 골라 주세요.'; end if;
  if p_price is null or p_price < 0 or p_price > 99999999 then raise exception '가격을 확인해 주세요.'; end if;
  if p_cond not in ('new', 'like', 'used', 'worn') then raise exception '상품 상태를 골라 주세요.'; end if;
  if p_method not in ('direct', 'post', 'both') then raise exception '거래 방법을 골라 주세요.'; end if;
  if char_length(coalesce(p_region, '')) > 20 then raise exception '지역은 20자까지 쓸 수 있어요.'; end if;
  if coalesce(array_length(p_images, 1), 0) > 4 then raise exception '사진은 4장까지 올릴 수 있어요.'; end if;
  foreach u in array coalesce(p_images, '{}') loop
    if u !~ '^https://' or char_length(u) > 500 then raise exception '사진 주소가 올바르지 않아요.'; end if;
  end loop;
  if (t || ' ' || b) ~ '01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}' or (t || ' ' || b) ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
     or (t || ' ' || b) ~ '\d{3,6}-\d{2,6}-\d{4,8}' then
    raise exception '전화번호·계좌번호·이메일은 쓸 수 없어요. 연락은 쪽지로 받아 주세요.';
  end if;
  if public.has_bad_word(t || ' ' || b) then raise exception '쓸 수 없는 표현이 들어 있어요.'; end if;
end $$;

create or replace function public.market_post(p_title text, p_cat text, p_price int, p_cond text, p_method text, p_region text, p_body text, p_images text[], p_agree boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); bu timestamptz; lim int; nid uuid;
begin
  perform public.need_act();
  if not coalesce(p_agree, false) then raise exception '금지 품목·안전 수칙을 확인해 주세요.'; end if;
  select until into bu from public.market_bans where user_id = uid and until > now();
  if bu is not null then raise exception '신고가 쌓여 % 까지 새 판매글을 쓸 수 없어요.', to_char(bu at time zone 'Asia/Seoul', 'YYYY-MM-DD'); end if;
  perform public.market_check(p_title, p_cat, p_price, p_cond, p_method, p_region, p_body, p_images);
  if not public.is_admin() then
    if (select count(*) from public.market_items where seller_id = uid and created_at > now() - interval '1 day') >= 5 then
      raise exception '판매글은 하루에 5개까지 올릴 수 있어요.';
    end if;
    lim := case when coalesce((select exp from public.profiles where id = uid), 0) >= 100 then 10 else 3 end;
    if (select count(*) from public.market_items where seller_id = uid and status in ('selling', 'reserved')) >= lim then
      raise exception '판매중·예약중인 글은 %개까지예요. 다 판 글은 판매완료로 바꿔 주세요.', lim;
    end if;
  end if;
  insert into public.market_items (seller_id, seller_nick, title, category, price, cond, method, region, body, images)
  values (uid, (select nick from public.profiles where id = uid), btrim(p_title), p_cat, p_price, p_cond, p_method, btrim(coalesce(p_region, '')), btrim(p_body), coalesce(p_images, '{}'))
  returning id into nid;
  return nid;
end $$;
grant execute on function public.market_post(text, text, int, text, text, text, text, text[], boolean) to authenticated;

create or replace function public.market_edit(p_id uuid, p_title text, p_cat text, p_price int, p_cond text, p_method text, p_region text, p_body text, p_images text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  if not exists (select 1 from public.market_items where id = p_id and seller_id = auth.uid() and status not in ('hidden', 'removed')) then
    raise exception '고칠 수 없는 글이에요.';
  end if;
  perform public.market_check(p_title, p_cat, p_price, p_cond, p_method, p_region, p_body, p_images);
  update public.market_items set title = btrim(p_title), category = p_cat, price = p_price, cond = p_cond, method = p_method,
    region = btrim(coalesce(p_region, '')), body = btrim(p_body), images = coalesce(p_images, '{}'), updated_at = now() where id = p_id;
end $$;
grant execute on function public.market_edit(uuid, text, text, int, text, text, text, text, text[]) to authenticated;

create or replace function public.market_set_status(p_id uuid, p_status text, p_buyer text) returns void
language plpgsql security definer set search_path = public as $$
declare it public.market_items; bid uuid; bn text := '';
begin
  perform public.need_act();
  select * into it from public.market_items where id = p_id and seller_id = auth.uid();
  if it.id is null or it.status in ('hidden', 'removed') then raise exception '바꿀 수 없는 글이에요.'; end if;
  if p_status not in ('selling', 'reserved', 'sold') then raise exception '잘못된 상태예요.'; end if;
  if p_status = 'sold' and coalesce(btrim(p_buyer), '') <> '' then
    select id, nick into bid, bn from public.profiles where lower(nick) = lower(btrim(p_buyer));
    if bid is null then raise exception '그런 닉네임의 회원이 없어요. 모르면 비워 두세요.'; end if;
    if bid = auth.uid() then raise exception '나에게 판 것으로 할 수는 없어요.'; end if;
  end if;
  update public.market_items set status = p_status,
    buyer_id = case when p_status = 'sold' then bid else null end, buyer_nick = case when p_status = 'sold' then coalesce(bn, '') else '' end
  where id = p_id;
  if bid is not null then
    perform public.notify(bid, 'market', it.seller_nick, '「' || left(it.title, 30) || '」 거래가 끝났어요. 판매자 후기를 남겨 주세요!', '#/market/' || p_id);
  end if;
end $$;
grant execute on function public.market_set_status(uuid, text, text) to authenticated;

create or replace function public.market_bump(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b timestamptz;
begin
  perform public.need_act();
  select bumped_at into b from public.market_items where id = p_id and seller_id = auth.uid() and status in ('selling', 'reserved');
  if b is null then raise exception '끌어올릴 수 없는 글이에요.'; end if;
  if b > now() - interval '1 day' then raise exception '끌어올리기는 하루에 한 번만 할 수 있어요.'; end if;
  update public.market_items set bumped_at = now() where id = p_id;
end $$;
grant execute on function public.market_bump(uuid) to authenticated;

create or replace function public.market_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.market_items set status = 'removed' where id = p_id and (seller_id = auth.uid() or public.is_admin());
  if not found then raise exception '지울 수 없는 글이에요.'; end if;
end $$;
grant execute on function public.market_delete(uuid) to authenticated;

create or replace function public.market_view(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.market_items set views = views + 1 where id = p_id and status in ('selling', 'reserved', 'sold');
$$;
grant execute on function public.market_view(uuid) to anon, authenticated;

create or replace function public.market_report(p_id uuid, p_reason text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare it public.market_items; n int; hid int;
begin
  perform public.need_act();
  select * into it from public.market_items where id = p_id and status in ('selling', 'reserved', 'sold');
  if it.id is null then raise exception '신고할 수 없는 글이에요.'; end if;
  if it.seller_id = auth.uid() then raise exception '내 글은 신고할 수 없어요.'; end if;
  if p_reason not in ('scam', 'banned', 'fake', 'info', 'etc') then raise exception '사유를 골라 주세요.'; end if;
  insert into public.market_reports (item_id, reporter_id, reason, note) values (p_id, auth.uid(), p_reason, left(coalesce(p_note, ''), 200))
  on conflict (item_id, reporter_id) do nothing;
  if not found then raise exception '이미 신고했어요. 운영진이 확인할 거예요.'; end if;
  select count(*) into n from public.market_reports where item_id = p_id and not dismissed;
  if n >= 3 then
    update public.market_items set status = 'hidden', hidden_why = '신고 누적' where id = p_id;
    perform public.notify(it.seller_id, 'market', '운영진', '「' || left(it.title, 30) || '」 글이 신고 누적으로 숨겨졌어요. 운영진이 확인할게요.', '#/market/' || p_id);
    select count(*) into hid from public.market_items where seller_id = it.seller_id and status = 'hidden';
    if hid >= 2 then
      insert into public.market_bans (user_id, until, reason) values (it.seller_id, now() + interval '7 days', '숨겨진 판매글 ' || hid || '개')
      on conflict (user_id) do update set until = excluded.until, reason = excluded.reason;
    end if;
  end if;
  return jsonb_build_object('count', n, 'hidden', n >= 3);
end $$;
grant execute on function public.market_report(uuid, text, text) to authenticated;

create or replace function public.market_review(p_id uuid, p_rating int, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare it public.market_items;
begin
  perform public.need_act();
  select * into it from public.market_items where id = p_id;
  if it.id is null or it.status <> 'sold' or it.buyer_id is distinct from auth.uid() then raise exception '이 거래의 구매자만 후기를 남길 수 있어요.'; end if;
  if p_rating not between 1 and 3 then raise exception '평가를 골라 주세요.'; end if;
  insert into public.market_reviews (item_id, seller_id, reviewer_id, reviewer_nick, rating, body)
  values (p_id, it.seller_id, auth.uid(), (select nick from public.profiles where id = auth.uid()), p_rating, left(btrim(coalesce(p_body, '')), 100))
  on conflict (item_id, reviewer_id) do nothing;
  if not found then raise exception '이미 후기를 남겼어요.'; end if;
  perform public.notify(it.seller_id, 'market', (select nick from public.profiles where id = auth.uid()), '「' || left(it.title, 30) || '」 거래 후기가 달렸어요.', '#/market/' || p_id);
end $$;
grant execute on function public.market_review(uuid, int, text) to authenticated;

create or replace function public.market_seller_stats(p_nick text) returns jsonb
language sql stable security definer set search_path = public as $$
  with u as (select id from public.profiles where lower(nick) = lower(btrim(p_nick)) limit 1)
  select jsonb_build_object(
    'sold', (select count(*) from public.market_items where seller_id = (select id from u) and status = 'sold'),
    'good', (select count(*) from public.market_reviews where seller_id = (select id from u) and rating = 3),
    'ok',   (select count(*) from public.market_reviews where seller_id = (select id from u) and rating = 2),
    'bad',  (select count(*) from public.market_reviews where seller_id = (select id from u) and rating = 1));
$$;
grant execute on function public.market_seller_stats(text) to anon, authenticated;

create or replace function public.market_staff(p_id uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare it public.market_items;
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  select * into it from public.market_items where id = p_id;
  if it.id is null then raise exception '글이 없어요.'; end if;
  if p_action = 'restore' then
    update public.market_items set status = 'selling', hidden_why = '' where id = p_id;
    update public.market_reports set dismissed = true where item_id = p_id;
  elsif p_action = 'remove' then
    update public.market_items set status = 'removed', hidden_why = left(coalesce(p_note, ''), 60) where id = p_id;
    perform public.notify(it.seller_id, 'market', '운영진', '「' || left(it.title, 30) || '」 글이 정책 위반으로 삭제됐어요. ' || coalesce(p_note, ''), '#/market/my');
  else raise exception '잘못된 요청이에요.'; end if;
end $$;
grant execute on function public.market_staff(uuid, text, text) to authenticated;

create or replace function public.market_unban(p_uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '운영진만 할 수 있어요.'; end if;
  delete from public.market_bans where user_id = p_uid;
end $$;
grant execute on function public.market_unban(uuid) to authenticated;

-- 2) 나의 노선도 ------------------------------------------------------------------
create table if not exists public.route_marks (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('line', 'station', 'train', 'bus')),
  key text not null check (char_length(key) between 1 and 40),
  label text not null check (char_length(label) between 1 and 40),
  status text not null default 'ridden' check (status in ('ridden', 'done')),
  note text not null default '' check (char_length(note) <= 60),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
alter table public.route_marks enable row level security;
drop policy if exists route_marks_own on public.route_marks;
create policy route_marks_own on public.route_marks for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());
grant select, insert, update, delete on public.route_marks to authenticated;

create table if not exists public.route_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_date date not null,
  legs jsonb not null check (jsonb_typeof(legs) = 'array' and jsonb_array_length(legs) between 1 and 8),
  note text not null default '' check (char_length(note) <= 60),
  created_at timestamptz not null default now()
);
create index if not exists route_trips_user on public.route_trips (user_id, trip_date desc);
alter table public.route_trips enable row level security;
drop policy if exists route_trips_own on public.route_trips;
create policy route_trips_own on public.route_trips for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());
grant select, insert, delete on public.route_trips to authenticated;

create or replace function public.route_limits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'route_marks' and (select count(*) from public.route_marks where user_id = new.user_id) >= 500 then
    raise exception '노선도 기록은 500개까지예요.';
  end if;
  if tg_table_name = 'route_trips' and (select count(*) from public.route_trips where user_id = new.user_id) >= 300 then
    raise exception '이동 기록은 300개까지예요. 오래된 기록을 지워 주세요.';
  end if;
  return new;
end $$;
drop trigger if exists route_marks_limit on public.route_marks;
create trigger route_marks_limit before insert on public.route_marks for each row execute function public.route_limits();
drop trigger if exists route_trips_limit on public.route_trips;
create trigger route_trips_limit before insert on public.route_trips for each row execute function public.route_limits();
