-- 덕질역 v37: 질문 게시판(qna) 채택 · 현상금 · 답변왕
--   · 질문(게시판 id 'qna')을 쓴 사람이 현상금(0~100P)을 걸 수 있어요. 포인트는 add_points(reason 'shop')로 빼서 누적(exp)은 안 줄어요.
--     현상금은 올릴 수만 있고, 채택하지 않아도 돌려주지 않아요.
--   · 질문쓴이가 다른 회원의 댓글 하나를 채택하면: 답변자 +10P + 현상금, 질문자 +3P (reason 'qna', 누적에도 더해요). 답변자에게 알림 'qna'.
--   · 채택은 한 번만, 되돌릴 수 없어요. 답변왕 순위는 qna_ranking(days) (0 = 전체).
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create table if not exists public.qna (
  post_id uuid primary key references public.posts(id) on delete cascade,
  asker_id uuid not null references auth.users(id) on delete cascade,
  bounty int not null default 0 check (bounty between 0 and 100),
  accepted_comment uuid references public.comments(id) on delete set null,
  answerer_id uuid references auth.users(id) on delete set null,
  answerer_nick text,
  reward int not null default 0,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists qna_answerer on public.qna (answerer_id, accepted_at);
alter table public.qna enable row level security;
drop policy if exists qna_read on public.qna;
create policy qna_read on public.qna for select using (true);
grant select on public.qna to anon, authenticated;

-- 현상금 걸기 / 올리기
create or replace function public.qna_open(p_post uuid, p_bounty int)
returns public.qna language plpgsql security definer set search_path = public as $$
declare q public.qna; p public.posts; b int := coalesce(p_bounty, 0); diff int; pts int;
begin
  perform public.need_act();
  select * into p from public.posts where id = p_post;
  if p.id is null or p.board <> 'qna' then raise exception '질문 게시판 글이 아니에요.'; end if;
  if p.author_id is distinct from auth.uid() then raise exception '질문을 쓴 사람만 현상금을 걸 수 있어요.'; end if;
  if b < 0 or b > 100 then raise exception '현상금은 0~100P 사이로 걸어 주세요.'; end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  select * into q from public.qna where post_id = p_post for update;
  if q.post_id is not null then
    if q.accepted_at is not null then raise exception '이미 채택이 끝난 질문이에요.'; end if;
    if b < q.bounty then raise exception '현상금은 올릴 수만 있어요. (지금 %P)', q.bounty; end if;
  end if;
  diff := b - coalesce(q.bounty, 0);
  select points into pts from public.profiles where id = auth.uid();
  if coalesce(pts, 0) < diff then raise exception '포인트가 모자라요. (필요 %P, 가진 포인트 %P)', diff, coalesce(pts, 0); end if;
  insert into public.qna (post_id, asker_id, bounty) values (p_post, auth.uid(), b)
    on conflict (post_id) do update set bounty = excluded.bounty returning * into q;
  if diff > 0 then perform public.add_points(auth.uid(), -diff, 'shop', 'qna:' || p_post); end if;
  return q;
end $$;

-- 채택
create or replace function public.qna_accept(p_post uuid, p_comment uuid)
returns public.qna language plpgsql security definer set search_path = public as $$
declare q public.qna; p public.posts; c public.comments; give int;
begin
  perform public.need_act();
  select * into p from public.posts where id = p_post;
  if p.id is null or p.board <> 'qna' then raise exception '질문 게시판 글이 아니에요.'; end if;
  if p.author_id is distinct from auth.uid() then raise exception '질문을 쓴 사람만 채택할 수 있어요.'; end if;
  insert into public.qna (post_id, asker_id) values (p_post, auth.uid()) on conflict (post_id) do nothing;
  select * into q from public.qna where post_id = p_post for update;
  if q.accepted_at is not null then raise exception '이미 채택한 질문이에요.'; end if;
  select * into c from public.comments where id = p_comment and target = p_post::text;
  if c.id is null or c.status <> 'ok' then raise exception '채택할 답변을 찾을 수 없어요.'; end if;
  if c.user_id is null then raise exception '회원 답변만 채택할 수 있어요.'; end if;
  if c.user_id = auth.uid() then raise exception '내 댓글은 채택할 수 없어요.'; end if;
  give := 10 + q.bounty;
  update public.qna set accepted_comment = c.id, answerer_id = c.user_id, answerer_nick = c.nick, reward = give, accepted_at = now()
    where post_id = p_post returning * into q;
  perform public.add_points(c.user_id, give, 'qna', 'qna:' || p_post);
  perform public.add_points(auth.uid(), 3, 'qna', 'qna-ask:' || p_post);
  perform public.notify(c.user_id, 'qna', p.author_nick, '「' || left(p.title, 40) || '」 질문에서 내 답변이 채택됐어요! +' || give || 'P', '#/post/' || p_post);
  return q;
end $$;

-- 답변왕 순위 (p_days 0 = 전체)
create or replace function public.qna_ranking(p_days int default 0)
returns table (user_id uuid, nick text, accepted int, points int)
language sql stable security definer set search_path = public as $$
  select q.answerer_id, coalesce(pr.nick, max(q.answerer_nick)), count(*)::int, sum(q.reward)::int
  from public.qna q left join public.profiles pr on pr.id = q.answerer_id
  where q.answerer_id is not null and (coalesce(p_days, 0) <= 0 or q.accepted_at > now() - make_interval(days => p_days))
  group by q.answerer_id, pr.nick order by 3 desc, 4 desc limit 30;
$$;

revoke all on function public.qna_open(uuid, int) from public, anon;
revoke all on function public.qna_accept(uuid, uuid) from public, anon;
grant execute on function public.qna_open(uuid, int) to authenticated;
grant execute on function public.qna_accept(uuid, uuid) to authenticated;
grant execute on function public.qna_ranking(int) to anon, authenticated;
