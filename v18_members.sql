-- 덕질역 v18: 회원제
--   · 이메일 가입(인증번호 메일) + Google·GitHub 로그인(처음 한 번은 그 이메일로 인증번호 확인)
--   · 댓글·미니게임 랭킹 닉네임: 회원은 가입한 닉네임, 비회원은 '익명 ' + 접속 해시 앞 4자리
--   · 출사 사진 갤러리: 회원도 올릴 수 있고, 운영진이 승인해야 다른 사람에게 보여요
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v15·v16·v17 다음에 실행)
-- 대시보드 설정(SMTP·메일 양식·Google·GitHub)은 v18_members_setup.md 를 보세요.

-- 1) 프로필 ------------------------------------------------------------
-- 구글·깃허브로 처음 들어오면 닉네임이 비어 있다가, 가입 양식을 마치면 채워져요.
alter table public.profiles alter column nick drop not null;
-- verified: 이메일 인증을 마친 회원. 이 SQL을 처음 실행할 때 이미 있던 계정(운영진 등)은 인증된 것으로 쳐요.
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'verified') then
    alter table public.profiles add column verified boolean not null default false;
    update public.profiles set verified = true;
  end if;
end $$;

-- 닉네임 검사: 문제가 있으면 이유를, 쓸 수 있으면 null 을 돌려줘요.
create or replace function public.nick_problem(p text) returns text
language plpgsql stable security definer set search_path = public as $$
declare n text;
begin
  if p is null or p !~ '^[가-힣a-zA-Z0-9_]{2,10}$' then return '닉네임은 한글·영문·숫자·_ 로 2~10글자예요.'; end if;
  if p like '익명%' or lower(p) in ('admin', 'administrator', '관리자', '운영자', '운영진', '덕질역') then
    return '쓸 수 없는 닉네임이에요.';
  end if;
  n := regexp_replace(lower(p), '[\s[:punct:][:digit:]]+', '', 'g');
  if exists (select 1 from public.banned_words w
             where length(regexp_replace(lower(w.word), '[\s[:punct:][:digit:]]+', '', 'g')) > 0
               and n like '%' || regexp_replace(lower(w.word), '[\s[:punct:][:digit:]]+', '', 'g') || '%') then
    return '쓸 수 없는 닉네임이에요.';
  end if;
  if exists (select 1 from public.profiles where lower(nick) = lower(p) and id is distinct from auth.uid()) then
    return '이미 사용 중인 닉네임이에요.';
  end if;
  return null;
end $$;

-- 가입 화면의 [중복확인] 버튼
create or replace function public.check_nick(p_nick text) returns text
language sql stable security definer set search_path = public as $$ select public.nick_problem(p_nick); $$;
grant execute on function public.check_nick(text) to anon, authenticated;

-- 회원 판별: 닉네임이 있고 이메일 인증을 마쳤거나 운영진
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and nick is not null
                 and (verified or role in ('admin', 'author')));
$$;
grant execute on function public.is_member() to anon, authenticated;

-- 가입 시 프로필 자동 생성. 권한은 항상 일반 회원('user')으로 시작해요.
-- (운영진 권한이 필요하면 Table Editor → profiles 에서 role 을 admin 으로 바꿔요)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare want text := nullif(btrim(coalesce(new.raw_user_meta_data->>'nick', '')), ''); prob text;
begin
  if want is not null then
    prob := public.nick_problem(want);
    if prob is not null then
      if coalesce(new.raw_app_meta_data->>'provider', 'email') = 'email' then raise exception '%', prob; end if;
      want := null;
    end if;
  end if;
  insert into public.profiles (id, nick, role, verified) values (new.id, want, 'user', false)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 이메일 가입자가 인증번호를 확인하면 회원으로 표시
create or replace function public.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null
     and coalesce(new.raw_app_meta_data->>'provider', 'email') = 'email' then
    perform set_config('deokjil.sys', '1', true);
    update public.profiles set verified = true where id = new.id and nick is not null;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- 프로필 보호: 닉네임·인증 여부는 아래 함수로만 바뀌고, 운영진·내 권한은 못 바꿔요
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('deokjil.sys', true), '') = '1' then return new; end if;
  new.id := old.id; new.nick := old.nick; new.created_at := old.created_at; new.verified := old.verified;
  if old.id = auth.uid() or old.role = 'admin' then new.role := old.role; end if;
  return new;
end $$;
drop trigger if exists profiles_guard_trg on public.profiles;
create trigger profiles_guard_trg before update on public.profiles
  for each row execute function public.profiles_guard();

-- 구글·깃허브로 들어온 사람이 가입 양식에서 닉네임을 정할 때
create or replace function public.set_my_nick(p_nick text) returns void
language plpgsql security definer set search_path = public as $$
declare cur text; prob text;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  insert into public.profiles (id, nick, role, verified) values (auth.uid(), null, 'user', false) on conflict (id) do nothing;
  select nick into cur from public.profiles where id = auth.uid();
  if cur is not null then
    if cur = p_nick then return; end if;
    raise exception '닉네임은 이미 정해져 있어요.';
  end if;
  prob := public.nick_problem(p_nick);
  if prob is not null then raise exception '%', prob; end if;
  perform set_config('deokjil.sys', '1', true);
  update public.profiles set nick = p_nick where id = auth.uid();
end $$;
grant execute on function public.set_my_nick(text) to authenticated;

-- 구글·깃허브 가입자가 이메일 인증번호로 로그인한 직후 부르면 회원으로 표시
-- (인증번호로 만든 세션에만 'otp' 표시가 붙어서, 메일을 받은 사람만 통과해요)
create or replace function public.confirm_email() returns boolean
language plpgsql security definer set search_path = public as $$
declare amr jsonb := coalesce(auth.jwt()->'amr', '[]'::jsonb);
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  if jsonb_typeof(amr) <> 'array' or not exists (
    select 1 from jsonb_array_elements(amr) e
    where e->>'method' in ('otp', 'magiclink', 'email/signup', 'email_signup', 'signup')) then
    raise exception '이메일 인증을 먼저 마쳐 주세요.';
  end if;
  perform set_config('deokjil.sys', '1', true);
  update public.profiles set verified = true where id = auth.uid() and nick is not null;
  return found;
end $$;
grant execute on function public.confirm_email() to authenticated;

-- 회원 탈퇴 (운영진 계정은 막아요). 내 댓글도 함께 지워져요.
create or replace function public.delete_me() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요해요.'; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'author')) then
    raise exception '운영진 계정은 탈퇴할 수 없어요.';
  end if;
  delete from public.comments where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;
grant execute on function public.delete_me() to authenticated;

-- 2) 댓글: 회원은 가입 닉네임, 비회원은 익명 ------------------------------
alter table public.comments alter column user_id drop not null;
do $$ begin   -- 예전에 만든 ip_hash 칸이 있으면 기본값을 줘서 새 함수가 막히지 않게
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'comments' and column_name = 'ip_hash') then
    execute 'alter table public.comments alter column ip_hash set default ''''';
  end if;
end $$;
-- 글 도배 방지 기록 (접속 해시만, 하루 지나면 지워요). 아무도 직접 못 읽어요.
create table if not exists public.comment_log (ip_hash text not null, created_at timestamptz not null default now());
create index if not exists comment_log_idx on public.comment_log (ip_hash, created_at desc);
alter table public.comment_log enable row level security;
revoke all on public.comment_log from anon, authenticated;

-- 댓글은 add_comment 함수로만 써요 (닉네임·검토 여부를 서버에서 정해요)
drop trigger if exists comments_guard_trg on public.comments;
drop policy if exists "comments: 로그인 시 작성" on public.comments;
revoke insert, update on public.comments from anon;
revoke insert on public.comments from authenticated;

drop function if exists public.add_comment(text, uuid, text);
create function public.add_comment(p_target text, p_parent uuid, p_body text) returns public.comments
language plpgsql security definer set search_path = public as $$
declare
  hsh text := public.client_hash(); uid uuid := auth.uid(); nk text; st text := 'ok';
  par uuid := p_parent; b text := btrim(coalesce(p_body, '')); n text; r public.comments;
begin
  if b = '' then raise exception '내용을 입력해 주세요.'; end if;
  if char_length(b) > 500 then raise exception '댓글은 500자까지 쓸 수 있어요.'; end if;
  if coalesce(p_target, '') = '' or char_length(p_target) > 64 then raise exception '잘못된 요청이에요.'; end if;
  if par is not null then   -- 대댓글은 1단계만
    select coalesce(c.parent_id, c.id) into par from public.comments c where c.id = p_parent and c.target = p_target;
    if par is null then raise exception '답글을 달 댓글이 없어요.'; end if;
  end if;
  if public.is_member() then
    select p.nick into nk from public.profiles p where p.id = uid;
  else
    uid := null; nk := '익명 ' || substr(hsh, 1, 4);
  end if;
  if not public.is_admin() then
    if exists (select 1 from public.comment_log where ip_hash = hsh and created_at > now() - interval '10 seconds') then
      raise exception '너무 빨리 쓰고 있어요. 잠시 뒤에 다시 해 주세요.';
    end if;
    if (select count(*) from public.comment_log where ip_hash = hsh and created_at > now() - interval '1 hour') >= 30 then
      raise exception '댓글을 너무 많이 썼어요. 잠시 뒤에 다시 해 주세요.';
    end if;
    n := regexp_replace(lower(b), '[\s[:punct:][:digit:]]+', '', 'g');
    if exists (select 1 from public.banned_words w
               where length(regexp_replace(lower(w.word), '[\s[:punct:][:digit:]]+', '', 'g')) > 0
                 and n like '%' || regexp_replace(lower(w.word), '[\s[:punct:][:digit:]]+', '', 'g') || '%') then
      st := 'pending';
    end if;
  end if;
  delete from public.comment_log where created_at < now() - interval '1 day';
  insert into public.comment_log (ip_hash) values (hsh);
  insert into public.comments (target, parent_id, user_id, nick, body, status)
  values (p_target, par, uid, nk, b, st) returning * into r;
  return r;
end $$;
grant execute on function public.add_comment(text, uuid, text) to anon, authenticated;

-- 3) 미니게임 랭킹: 회원은 가입 닉네임 ------------------------------------
create or replace function public.submit_score(p_game text, p_course text, p_train text, p_score int, p_grade text)
returns public.game_scores
language plpgsql security definer set search_path = public as $$
declare hsh text := public.client_hash(); nick text; uid uuid := auth.uid(); r public.game_scores;
begin
  if p_game <> 'subway' or p_course not in ('practice', 'full') or p_train not in ('one', 'two') then
    raise exception '잘못된 요청이에요.';
  end if;
  if p_score is null or p_score < 0 or p_score > (case p_course when 'full' then 1000 else 450 end) then
    raise exception '점수가 올바르지 않아요.';
  end if;
  if public.is_member() then
    select p.nick into nick from public.profiles p where p.id = uid;
  else
    uid := null; nick := '익명 ' || substr(hsh, 1, 4);
  end if;
  if (select count(*) from public.game_scores where ip_hash = hsh and created_at > now() - interval '1 hour') >= 20 then
    raise exception '너무 많이 올렸어요. 잠시 뒤에 다시 해 주세요.';
  end if;
  insert into public.game_scores (game, course, train, score, grade, nick, user_id, ip_hash)
  values (p_game, p_course, p_train, p_score, left(coalesce(p_grade, ''), 4), nick, uid, hsh) returning * into r;
  r.ip_hash := '';
  return r;
end $$;
grant execute on function public.submit_score(text, text, text, int, text) to anon, authenticated;

-- 4) 출사 사진 갤러리: 회원도 올리고, 운영진이 승인 ------------------------
alter table public.showcase_posts add column if not exists status text not null default 'ok';  -- 이미 있던 사진은 공개
alter table public.showcase_posts alter column status set default 'pending';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'showcase_status_chk') then
    alter table public.showcase_posts add constraint showcase_status_chk check (status in ('pending', 'ok'));
  end if;
end $$;

drop policy if exists showcase_read on public.showcase_posts;
create policy showcase_read on public.showcase_posts for select
  using (status = 'ok' or author_id = auth.uid() or public.is_admin());
drop policy if exists showcase_insert on public.showcase_posts;
create policy showcase_insert on public.showcase_posts for insert to authenticated
  with check (public.is_member() and author_id = auth.uid());
drop policy if exists showcase_delete on public.showcase_posts;
create policy showcase_delete on public.showcase_posts for delete to authenticated
  using (public.is_writer() or author_id = auth.uid());
drop policy if exists showcase_approve on public.showcase_posts;
create policy showcase_approve on public.showcase_posts for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant update (status) on public.showcase_posts to authenticated;

create or replace function public.showcase_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.author_id := auth.uid();
  new.author_nick := coalesce((select nick from public.profiles where id = auth.uid()), '');
  new.likes := 0;
  new.created_at := now();
  if public.is_writer() then
    new.status := 'ok';
  else
    new.status := 'pending';
    if (select count(*) from public.showcase_posts where author_id = auth.uid() and status = 'pending') >= 5 then
      raise exception '승인을 기다리는 사진이 5개예요. 운영진이 확인한 뒤에 더 올려 주세요.';
    end if;
  end if;
  return new;
end $$;

create or replace function public.showcase_like(pid uuid, up boolean) returns void
language sql security definer set search_path = public as $$
  update public.showcase_posts set likes = greatest(0, likes + case when up then 1 else -1 end)
  where id = pid and status = 'ok';
$$;
grant execute on function public.showcase_like(uuid, boolean) to anon, authenticated;

-- 사진 파일: 회원은 자기 폴더(m/내 아이디/)에만 올리고 지울 수 있어요
drop policy if exists "post_images_insert" on storage.objects;
create policy "post_images_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'post-images' and (public.is_writer() or (public.is_member()
    and (storage.foldername(name))[1] = 'm' and (storage.foldername(name))[2] = auth.uid()::text)));
drop policy if exists "post_images_delete" on storage.objects;
create policy "post_images_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and (public.is_writer()
    or ((storage.foldername(name))[1] = 'm' and (storage.foldername(name))[2] = auth.uid()::text)));
