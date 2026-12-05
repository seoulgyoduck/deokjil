-- 덕질역 v30: 편성제보 — "지금 ○○번 열차는 ○○편성이에요"를 회원이 알려 주는 기능
--   · 실시간 지하철 화면에서 열차를 누르고 편성 번호(차종·메모는 선택)를 적어요. 회원만, 하루 30번까지.
--   · 제보하면 +3P (하루 10번까지). 오늘(한국 날짜) 같은 열차번호에 같은 편성을 적은 사람 수를 함께 보여 줘요.
--   · 내 제보는 지울 수 있고, 운영진은 모두 지울 수 있어요. 틀린 제보는 🚨 신고(content_reports, kind 'formation')로.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요. (v22 다음에 실행)

create table if not exists public.formation_reports (
  id bigserial primary key,
  line text not null,
  train_no text not null,
  formation text not null,
  car_type text not null default '',
  station text not null default '',
  note text not null default '',
  reporter_id uuid references auth.users(id) on delete set null,
  reporter_nick text not null default '',
  day date not null default ((now() at time zone 'Asia/Seoul')::date),
  created_at timestamptz not null default now()
);
create index if not exists formation_reports_day on public.formation_reports (day desc, line, train_no);
create index if not exists formation_reports_formation on public.formation_reports (line, formation, created_at desc);
alter table public.formation_reports enable row level security;
drop policy if exists formation_read on public.formation_reports;
create policy formation_read on public.formation_reports for select using (true);
drop policy if exists formation_delete on public.formation_reports;
create policy formation_delete on public.formation_reports for delete to authenticated using (reporter_id = auth.uid() or public.is_admin());
grant select on public.formation_reports to anon, authenticated;
grant delete on public.formation_reports to authenticated;

create or replace function public.report_formation(p_line text, p_train_no text, p_formation text, p_car_type text, p_station text, p_note text)
returns public.formation_reports language plpgsql security definer set search_path = public as $$
declare r public.formation_reports; nk text;
begin
  perform public.need_act();
  if p_line not in ('1호선', '2호선', '3호선', '4호선', '5호선', '6호선', '7호선', '8호선', '9호선', '경의중앙선', '공항철도', '경춘선', '수인분당선', '신분당선', '우이신설선', '서해선', '경강선') then
    raise exception '지원하지 않는 노선이에요.';
  end if;
  if coalesce(p_train_no, '') !~ '^[0-9A-Za-z]{2,8}$' then raise exception '열차번호를 확인해 주세요.'; end if;
  if coalesce(btrim(p_formation), '') !~ '^[0-9A-Za-z가-힣 _-]{1,16}$' then raise exception '편성 번호는 16자 이내로 적어 주세요. (예: 451, 3x48)'; end if;
  if char_length(coalesce(p_car_type, '')) > 20 or char_length(coalesce(p_station, '')) > 20 then raise exception '차종·역 이름은 20자까지 쓸 수 있어요.'; end if;
  if char_length(coalesce(p_note, '')) > 100 then raise exception '메모는 100자까지 쓸 수 있어요.'; end if;
  if public.has_bad_word(coalesce(p_formation, '') || ' ' || coalesce(p_car_type, '') || ' ' || coalesce(p_note, '')) then raise exception '쓸 수 없는 표현이 들어 있어요.'; end if;
  if (select count(*) from public.formation_reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 30 then
    raise exception '편성제보는 하루에 30번까지 할 수 있어요.';
  end if;
  if exists (select 1 from public.formation_reports where reporter_id = auth.uid() and line = p_line and train_no = p_train_no
             and created_at > now() - interval '30 minutes') then
    raise exception '이 열차는 조금 전에 제보했어요. 30분 뒤에 다시 할 수 있어요.';
  end if;
  select nick into nk from public.profiles where id = auth.uid();
  insert into public.formation_reports (line, train_no, formation, car_type, station, note, reporter_id, reporter_nick)
  values (p_line, p_train_no, btrim(p_formation), btrim(coalesce(p_car_type, '')), btrim(coalesce(p_station, '')), btrim(coalesce(p_note, '')), auth.uid(), coalesce(nk, ''))
  returning * into r;
  if public.points_today(auth.uid(), 'formation') < 10 then perform public.add_points(auth.uid(), 3, 'formation', r.id::text); end if;
  return r;
end $$;
revoke all on function public.report_formation(text, text, text, text, text, text) from public, anon;
grant execute on function public.report_formation(text, text, text, text, text, text) to authenticated;

-- 신고 종류에 편성제보를 더해요
alter table public.content_reports drop constraint if exists content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check (kind in ('post', 'comment', 'user', 'market', 'formation'));
create or replace function public.content_report(p_kind text, p_id text, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.need_act();
  if p_kind not in ('post', 'comment', 'user', 'market', 'formation') then raise exception '잘못된 요청이에요.'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception '신고 이유를 골라 주세요.'; end if;
  if (select count(*) from public.content_reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception '오늘은 신고를 너무 많이 했어요.';
  end if;
  insert into public.content_reports (kind, target_id, reporter_id, reporter_nick, reason, note)
  values (p_kind, p_id, auth.uid(), (select nick from public.profiles where id = auth.uid()), left(p_reason, 40), left(coalesce(p_note, ''), 500))
  on conflict (kind, target_id, reporter_id) do nothing;
  if not found then raise exception '이미 신고했어요. 운영진이 확인할 거예요.'; end if;
end $$;
grant execute on function public.content_report(text, text, text, text) to authenticated;
