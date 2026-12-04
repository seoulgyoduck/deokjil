-- 덕질역 v25: 글 저작권(CCL) · 글 사진을 사진 갤러리에도 올리기
--   · posts.license: 글쓴이가 고른 라이선스 (기본 by-nc: 출처 표시 · 비영리)
--   · showcase_posts.post_id: 글에서 올린 갤러리 사진이면 그 글 id. 글 하나에 갤러리 하나.
--   · showcase_from_post(): 글쓰기·수정 때 "갤러리에도 올리기"를 켜면 만들거나 고치고, 끄면 지워요.
--     회원 사진은 지금처럼 운영진 승인 뒤에 공개돼요(사진이 바뀌면 다시 승인 대기).
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v22 다음에 실행)

-- 1) 라이선스 ----------------------------------------------------------------
alter table public.posts add column if not exists license text not null default 'by-nc';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'posts_license_chk') then
    alter table public.posts add constraint posts_license_chk
      check (license in ('by', 'by-sa', 'by-nd', 'by-nc', 'by-nc-sa', 'by-nc-nd', 'cc0', 'all'));
  end if;
end $$;

-- 2) 글 ↔ 갤러리 ------------------------------------------------------------------
alter table public.showcase_posts add column if not exists post_id text;
create unique index if not exists showcase_posts_post_id on public.showcase_posts (post_id) where post_id is not null;

create or replace function public.showcase_from_post(p_post text, p_images text[], p_caption text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pa uuid; cur public.showcase_posts; imgs text[]; u text; writer boolean := public.is_writer();
begin
  perform public.need_act();
  select author_id into pa from public.posts where id::text = p_post;
  if pa is null then raise exception '글을 찾을 수 없어요.'; end if;
  if pa <> auth.uid() and not public.is_admin() then raise exception '내 글의 사진만 갤러리에 올릴 수 있어요.'; end if;
  select * into cur from public.showcase_posts where post_id = p_post;

  imgs := coalesce(p_images, '{}');
  if coalesce(array_length(imgs, 1), 0) = 0 then            -- 끄기(또는 사진 없음): 갤러리에서 빼요
    delete from public.showcase_posts where post_id = p_post;
    return jsonb_build_object('removed', cur.id is not null);
  end if;
  if array_length(imgs, 1) > 10 then imgs := imgs[1:10]; end if;
  foreach u in array imgs loop
    if not (u ~ '^https://' or u ~ '^images/') or char_length(u) > 500 then raise exception '사진 주소가 올바르지 않아요.'; end if;
  end loop;

  if cur.id is null then
    insert into public.showcase_posts (caption, images, post_id) values (left(coalesce(p_caption, ''), 500), imgs, p_post) returning * into cur;
  else
    update public.showcase_posts set caption = left(coalesce(p_caption, ''), 500), images = imgs,
      status = case when writer or cur.images = imgs then cur.status else 'pending' end
    where id = cur.id returning * into cur;
  end if;
  return jsonb_build_object('id', cur.id, 'status', cur.status);
end $$;
revoke all on function public.showcase_from_post(text, text[], text) from public, anon;
grant execute on function public.showcase_from_post(text, text[], text) to authenticated;

-- 글을 지우면 그 글에서 올린 갤러리 사진도 지워요
create or replace function public.posts_drop_showcase() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.showcase_posts where post_id = old.id::text;
  return old;
end $$;
drop trigger if exists posts_drop_showcase_trg on public.posts;
create trigger posts_drop_showcase_trg after delete on public.posts for each row execute function public.posts_drop_showcase();
