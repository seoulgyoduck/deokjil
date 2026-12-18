-- 덕질역 v53: 편성정보 (tabriz 방식) — 지난 날짜로도 편성 제보
--   · 편성정보 화면(#/formation)의 ✍️ 제보에서 오늘~7일 전 날짜를 골라 "그날 ○○번 열차 = ○○편성"을 적어요.
--   · 같은 운용(한 편성이 하루 동안 이어 타는 열차들)은 화면이 시각표로 계산해서 함께 채워요(서버 저장 없음).
--   · v30 report_formation(6개 인자)은 그대로 두고, 날짜를 받는 7개 인자 함수를 더해요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v30 다음에 실행)

create index if not exists formation_reports_train on public.formation_reports (train_no, day desc);
create index if not exists formation_reports_created on public.formation_reports (created_at desc);

create or replace function public.report_formation(p_line text, p_train_no text, p_formation text, p_car_type text, p_station text, p_note text, p_day date)
returns public.formation_reports language plpgsql security definer set search_path = public as $$
declare r public.formation_reports; nk text; today date := (now() at time zone 'Asia/Seoul')::date; d date := coalesce(p_day, (now() at time zone 'Asia/Seoul')::date);
begin
  perform public.need_act();
  if p_line not in ('1호선', '2호선', '3호선', '4호선', '5호선', '6호선', '7호선', '8호선', '9호선', '경의중앙선', '공항철도', '경춘선', '수인분당선', '신분당선', '우이신설선', '서해선', '경강선') then
    raise exception '지원하지 않는 노선이에요.';
  end if;
  if d > today or d < today - 7 then raise exception '제보할 수 있는 날짜는 오늘부터 7일 전까지예요.'; end if;
  if coalesce(p_train_no, '') !~ '^[0-9A-Za-z]{2,8}$' then raise exception '열차번호를 확인해 주세요.'; end if;
  if coalesce(btrim(p_formation), '') !~ '^[0-9A-Za-z가-힣 _-]{1,16}$' then raise exception '편성 번호는 16자 이내로 적어 주세요. (예: 451, 341B35)'; end if;
  if char_length(coalesce(p_car_type, '')) > 20 or char_length(coalesce(p_station, '')) > 20 then raise exception '차종·역 이름은 20자까지 쓸 수 있어요.'; end if;
  if char_length(coalesce(p_note, '')) > 100 then raise exception '메모는 100자까지 쓸 수 있어요.'; end if;
  if public.has_bad_word(coalesce(p_formation, '') || ' ' || coalesce(p_car_type, '') || ' ' || coalesce(p_note, '')) then raise exception '쓸 수 없는 표현이 들어 있어요.'; end if;
  if (select count(*) from public.formation_reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 30 then
    raise exception '편성제보는 하루에 30번까지 할 수 있어요.';
  end if;
  if exists (select 1 from public.formation_reports where reporter_id = auth.uid() and line = p_line and train_no = p_train_no and day = d
             and created_at > now() - interval '30 minutes') then
    raise exception '이 열차는 조금 전에 제보했어요. 30분 뒤에 다시 할 수 있어요.';
  end if;
  select nick into nk from public.profiles where id = auth.uid();
  insert into public.formation_reports (line, train_no, formation, car_type, station, note, reporter_id, reporter_nick, day)
  values (p_line, p_train_no, btrim(p_formation), btrim(coalesce(p_car_type, '')), btrim(coalesce(p_station, '')), btrim(coalesce(p_note, '')), auth.uid(), coalesce(nk, ''), d)
  returning * into r;
  if public.points_today(auth.uid(), 'formation') < 10 then perform public.add_points(auth.uid(), 3, 'formation', r.id::text); end if;
  return r;
end $$;
revoke all on function public.report_formation(text, text, text, text, text, text, date) from public, anon;
grant execute on function public.report_formation(text, text, text, text, text, text, date) to authenticated;
