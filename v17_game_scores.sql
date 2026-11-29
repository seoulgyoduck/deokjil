-- 덕질역 미니게임 랭킹 (지하철 운전 시뮬레이터)
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.
-- 닉네임은 댓글과 똑같이: 운영진(서울교덕·지철덕)은 프로필 닉네임, 그 외에는 '익명 xxxx'(접속 정보로 자동 생성).

create table if not exists public.game_scores (
  id uuid primary key default gen_random_uuid(),
  game text not null default 'subway',
  course text not null,
  train text not null,
  score int not null check (score between 0 and 1500),
  grade text not null default '',
  nick text not null,
  user_id uuid references auth.users(id) on delete set null,
  ip_hash text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists game_scores_idx on public.game_scores (game, course, train, score desc);
alter table public.game_scores enable row level security;

drop policy if exists game_scores_read on public.game_scores;
create policy game_scores_read on public.game_scores for select using (true);
drop policy if exists game_scores_del on public.game_scores;
create policy game_scores_del on public.game_scores for delete to authenticated using (public.is_admin());
revoke all on public.game_scores from anon, authenticated;
grant select (id, game, course, train, score, grade, nick, created_at) on public.game_scores to anon, authenticated;
grant delete on public.game_scores to authenticated;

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
  if public.is_admin() then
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
