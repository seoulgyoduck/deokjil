-- 덕질역 v24: 게시판마다 "운영진만 글쓰기" 설정
--   · 관리자 센터 > 게시판에서 [운영진] 을 단 게시판(공지사항은 항상)에는 운영진만 새 글을 쓸 수 있어요.
--   · 설정은 site_settings 의 게시판 목록(staff: true)을 그대로 읽어요. 따로 고칠 표는 없어요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v22 다음에 실행)

create or replace function public.board_staff_only(p_board text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_board = 'notice' or exists (
    select 1 from public.site_settings s, jsonb_array_elements(coalesce(s.data->'boards', '[]'::jsonb)) b
    where s.id = 1 and b->>'id' = p_board and coalesce((b->>'staff')::boolean, false));
$$;
grant execute on function public.board_staff_only(text) to anon, authenticated;

-- 호출한 사람 권한으로 돌아요(security invoker): current_user 로 사이트에서 온 요청인지 가려요
create or replace function public.posts_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
declare staff boolean := public.is_writer();
begin
  -- SQL Editor·서버 함수(조회수 등)에서 바꾸는 건 그대로 둬요
  if coalesce(current_setting('deokjil.sys', true), '') = '1' or current_user not in ('authenticated', 'anon') then return new; end if;
  new.title := btrim(coalesce(new.title, '')); new.body := btrim(coalesce(new.body, ''));
  if new.title = '' or new.body = '' then raise exception '제목과 내용을 입력해 주세요.'; end if;
  if char_length(new.title) > 100 then raise exception '제목은 100자까지 쓸 수 있어요.'; end if;
  if char_length(new.body) > 50000 then raise exception '내용이 너무 길어요. (50000자까지)'; end if;
  if coalesce(array_length(new.tags, 1), 0) > 8 then raise exception '태그는 8개까지 달 수 있어요.'; end if;
  if tg_op = 'INSERT' then
    perform public.need_act();
    new.author_id := auth.uid();
    new.author_nick := coalesce((select nick from public.profiles where id = auth.uid()), '');
    new.views := 0; new.created_at := now();
    if not staff then
      if (select count(*) from public.posts where author_id = auth.uid() and created_at > now() - interval '1 minute') >= 1 then
        raise exception '글은 1분에 한 개까지 쓸 수 있어요.';
      end if;
      if (select count(*) from public.posts where author_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
        raise exception '글은 하루에 20개까지 쓸 수 있어요.';
      end if;
    end if;
  else
    if not public.is_admin() then perform public.need_act(); end if;
    new.id := old.id; new.author_id := old.author_id; new.author_nick := old.author_nick;
    new.created_at := old.created_at; new.views := old.views;
  end if;
  if not staff then
    -- 운영진 전용 게시판: 새 글이거나 그 게시판으로 옮길 때 막아요 (예전에 쓴 글 고치기는 돼요)
    if public.board_staff_only(new.board) and (tg_op = 'INSERT' or new.board is distinct from old.board) then
      raise exception '운영진만 글을 쓸 수 있는 게시판이에요.';
    end if;
    new.pinned := coalesce(case when tg_op = 'UPDATE' then old.pinned end, false);
    new.publish_at := null;
    if public.has_bad_word(new.title || ' ' || new.body) then raise exception '쓸 수 없는 표현이 들어 있어요. 고쳐서 다시 올려 주세요.'; end if;
  end if;
  return new;
end $$;
