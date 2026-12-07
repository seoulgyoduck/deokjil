-- 덕질역 v40: 미니게임 랭킹 넓히기 — 🎵 지하철 게임 · 🔤 역 끝말잇기 (js/metrogame.js)
--   game_scores / submit_score(v17)를 그대로 쓰고, game 'metrogame' 을 받도록 해요.
--     · 지하철 게임: course = 노선 이름(예 '2호선', 20자 이내), train = 'line', 점수 = 맞힌 역 수(0~300)
--     · 역 끝말잇기: course = 'easy' | 'hard', train = 'chain', 점수 = 이어 간 횟수(0~300)
--   지하철 운전 시뮬레이터('subway') 규칙은 그대로예요. 한 시간에 20번까지 올릴 수 있는 것도 같아요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create or replace function public.submit_score(p_game text, p_course text, p_train text, p_score int, p_grade text)
returns public.game_scores language plpgsql security definer set search_path = public as $$
declare nick text; uid uuid := auth.uid(); r public.game_scores;
begin
  perform public.need_act();
  if p_game = 'subway' then
    if p_course not in ('practice', 'full') or p_train not in ('one', 'two') then raise exception '잘못된 요청이에요.'; end if;
    if p_score is null or p_score < 0 or p_score > (case p_course when 'full' then 1000 else 450 end) then raise exception '점수가 올바르지 않아요.'; end if;
  elsif p_game = 'metrogame' then
    if p_train = 'line' then
      if p_course is null or length(p_course) not between 1 and 20 then raise exception '잘못된 요청이에요.'; end if;
    elsif p_train = 'chain' then
      if p_course not in ('easy', 'hard') then raise exception '잘못된 요청이에요.'; end if;
    else raise exception '잘못된 요청이에요.'; end if;
    if p_score is null or p_score < 1 or p_score > 300 then raise exception '점수가 올바르지 않아요.'; end if;
  else
    raise exception '잘못된 요청이에요.';
  end if;
  select p.nick into nick from public.profiles p where p.id = uid;
  if (select count(*) from public.game_scores where user_id = uid and created_at > now() - interval '1 hour') >= 20 then
    raise exception '너무 많이 올렸어요. 잠시 뒤에 다시 해 주세요.';
  end if;
  insert into public.game_scores (game, course, train, score, grade, nick, user_id, ip_hash)
  values (p_game, p_course, p_train, p_score, left(coalesce(p_grade, ''), 4), nick, uid, '') returning * into r;
  return r;
end $$;
grant execute on function public.submit_score(text, text, text, int, text) to anon, authenticated;
create index if not exists game_scores_board on public.game_scores (game, course, train, score desc);
