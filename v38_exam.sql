-- 덕질역 v38: 덕력 검정 시험 (3급 → 2급 → 1급)
--   · 급마다 10문제, 10분. 합격선 3급 7개 · 2급 8개 · 1급 9개. 2급은 3급, 1급은 2급을 딴 뒤에 볼 수 있어요.
--   · 급마다 하루(한국 시간) 3번까지. 처음 합격하면 3급 +20P · 2급 +40P · 1급 +80P (reason 'exam', 누적에도 더해요).
--   · 정답은 서버에만 있어요. exam_start 는 문제만 주고, exam_submit 이 채점해서 해설과 함께 돌려줘요.
--   · 문제는 운영진만 볼 수 있어요(운영진 센터 #/exam 에서 관리). 자격(exam_certs)은 누구나 볼 수 있어서 닉네임 옆 배지로 써요.
-- Supabase → SQL Editor 에서 한 번 실행. 여러 번 실행해도 괜찮아요.

create table if not exists public.exam_questions (
  id bigserial primary key,
  lv int not null check (lv between 1 and 3),
  q text not null check (length(q) between 2 and 300),
  opts text[] not null check (array_length(opts, 1) between 2 and 5),
  ans int not null check (ans >= 0 and ans < 5),
  explain text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.exam_questions enable row level security;
drop policy if exists exam_q_admin on public.exam_questions;
create policy exam_q_admin on public.exam_questions for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.exam_questions to authenticated;
grant usage, select on sequence public.exam_questions_id_seq to authenticated;

create table if not exists public.exam_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lv int not null,
  qids bigint[] not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int, total int, passed boolean
);
create index if not exists exam_attempts_user on public.exam_attempts (user_id, started_at desc);
alter table public.exam_attempts enable row level security;
drop policy if exists exam_att_read on public.exam_attempts;
create policy exam_att_read on public.exam_attempts for select using (user_id = auth.uid() or public.is_admin());
grant select on public.exam_attempts to authenticated;

create table if not exists public.exam_certs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lv int not null check (lv between 1 and 3),
  l3_at timestamptz, l2_at timestamptz, l1_at timestamptz
);
alter table public.exam_certs enable row level security;
drop policy if exists exam_certs_read on public.exam_certs;
create policy exam_certs_read on public.exam_certs for select using (true);
grant select on public.exam_certs to anon, authenticated;

-- 시험 시작: 문제(정답 없이)를 돌려줘요
create or replace function public.exam_start(p_lv int)
returns json language plpgsql security definer set search_path = public as $$
declare c public.exam_certs; n int; ids bigint[]; aid uuid;
begin
  perform public.need_act();
  if p_lv not in (1, 2, 3) then raise exception '급을 골라 주세요.'; end if;
  select * into c from public.exam_certs where user_id = auth.uid();
  if p_lv < 3 and (c.lv is null or c.lv > p_lv + 1) then raise exception '%급에 먼저 합격해야 볼 수 있어요.', p_lv + 1; end if;
  select count(*) into n from public.exam_attempts where user_id = auth.uid() and lv = p_lv
    and (started_at at time zone 'Asia/Seoul')::date = (now() at time zone 'Asia/Seoul')::date;
  if n >= 3 then raise exception '%급 시험은 하루 3번까지 볼 수 있어요. 내일 다시 도전해 주세요!', p_lv; end if;
  select array_agg(id) into ids from (select id from public.exam_questions where lv = p_lv and active order by random() limit 10) t;
  if coalesce(array_length(ids, 1), 0) < 10 then raise exception '아직 %급 문제가 모자라요. 운영진이 문제를 더 넣으면 열려요.', p_lv; end if;
  insert into public.exam_attempts (user_id, lv, qids) values (auth.uid(), p_lv, ids) returning id into aid;
  return json_build_object('id', aid, 'lv', p_lv, 'limit', 600, 'left', 2 - n,
    'questions', (select json_agg(json_build_object('id', q.id, 'q', q.q, 'opts', q.opts) order by k.o)
                  from unnest(ids) with ordinality k(id, o) join public.exam_questions q on q.id = k.id));
end $$;

-- 제출·채점
create or replace function public.exam_submit(p_id uuid, p_answers int[])
returns json language plpgsql security definer set search_path = public as $$
declare a public.exam_attempts; c public.exam_certs; sc int; tot int; need int; late boolean; ok boolean; give int := 0; first boolean := false; rv json;
begin
  perform public.need_act();
  select * into a from public.exam_attempts where id = p_id and user_id = auth.uid() for update;
  if a.id is null then raise exception '시험을 찾을 수 없어요.'; end if;
  if a.finished_at is not null then raise exception '이미 제출한 시험이에요.'; end if;
  tot := array_length(a.qids, 1);
  select count(*) into sc from unnest(a.qids) with ordinality k(id, o) join public.exam_questions q on q.id = k.id
    where p_answers[k.o] is not null and p_answers[k.o] = q.ans;
  need := case a.lv when 3 then 7 when 2 then 8 else 9 end;
  late := now() > a.started_at + interval '660 seconds';
  ok := sc >= need and not late;
  update public.exam_attempts set finished_at = now(), score = sc, total = tot, passed = ok where id = a.id;
  if ok then
    select * into c from public.exam_certs where user_id = auth.uid() for update;
    first := case a.lv when 3 then c.l3_at is null when 2 then c.l2_at is null else c.l1_at is null end;
    insert into public.exam_certs (user_id, lv, l3_at, l2_at, l1_at)
      values (auth.uid(), a.lv, case when a.lv = 3 then now() end, case when a.lv = 2 then now() end, case when a.lv = 1 then now() end)
      on conflict (user_id) do update set lv = least(public.exam_certs.lv, excluded.lv),
        l3_at = coalesce(public.exam_certs.l3_at, excluded.l3_at), l2_at = coalesce(public.exam_certs.l2_at, excluded.l2_at), l1_at = coalesce(public.exam_certs.l1_at, excluded.l1_at);
    if first then
      give := case a.lv when 3 then 20 when 2 then 40 else 80 end;
      perform public.add_points(auth.uid(), give, 'exam', 'exam:' || a.lv);
    end if;
  end if;
  select json_agg(json_build_object('id', q.id, 'q', q.q, 'opts', q.opts, 'ans', q.ans, 'pick', p_answers[k.o], 'explain', q.explain) order by k.o) into rv
    from unnest(a.qids) with ordinality k(id, o) join public.exam_questions q on q.id = k.id;
  return json_build_object('score', sc, 'total', tot, 'need', need, 'passed', ok, 'late', late, 'reward', give, 'first', first, 'review', rv);
end $$;

-- 내 기록: 자격 + 오늘 급별 응시 횟수 + 최근 기록
create or replace function public.exam_my()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'cert', (select row_to_json(c) from public.exam_certs c where c.user_id = auth.uid()),
    'today', (select coalesce(json_object_agg(lv, n), '{}'::json) from (select lv, count(*) n from public.exam_attempts
               where user_id = auth.uid() and (started_at at time zone 'Asia/Seoul')::date = (now() at time zone 'Asia/Seoul')::date group by lv) t),
    'recent', (select coalesce(json_agg(r), '[]'::json) from (select lv, score, total, passed, started_at from public.exam_attempts
               where user_id = auth.uid() and finished_at is not null order by started_at desc limit 10) r),
    'counts', (select coalesce(json_object_agg(lv, n), '{}'::json) from (select lv, count(*) n from public.exam_questions where active group by lv) t));
$$;

-- 합격자 명단 (배지·명예의 전당)
create or replace function public.exam_holders()
returns table (user_id uuid, nick text, lv int, l3_at timestamptz, l2_at timestamptz, l1_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.user_id, p.nick, c.lv, c.l3_at, c.l2_at, c.l1_at from public.exam_certs c join public.profiles p on p.id = c.user_id
  order by c.lv, coalesce(c.l1_at, c.l2_at, c.l3_at) limit 500;
$$;

revoke all on function public.exam_start(int) from public, anon;
revoke all on function public.exam_submit(uuid, int[]) from public, anon;
revoke all on function public.exam_my() from public, anon;
grant execute on function public.exam_start(int) to authenticated;
grant execute on function public.exam_submit(uuid, int[]) to authenticated;
grant execute on function public.exam_my() to authenticated;
grant execute on function public.exam_holders() to anon, authenticated;

-- 기본 문제 (문제가 하나도 없을 때만 넣어요. data/exam-questions.json 과 같아요)
insert into public.exam_questions (lv, q, opts, ans, explain)
select * from (values
  (3, '서울 지하철 1호선이 처음 개통한 해는?', array['1969년', '1974년', '1980년', '1985년']::text[], 1, '1974년 8월 15일 서울역~청량리 구간이 개통했어요.'),
  (3, '서울 지하철 2호선의 노선 색은?', array['주황', '파랑', '초록', '보라']::text[], 2, '2호선은 초록색이에요.'),
  (3, '수도권 전철 3호선의 노선 색은?', array['주황', '빨강', '노랑', '갈색']::text[], 0, '3호선은 주황색이에요.'),
  (3, '수도권 전철 4호선의 노선 색은?', array['초록', '하늘색', '보라', '회색']::text[], 1, '4호선은 하늘색(파랑 계열)이에요.'),
  (3, '서울 시내버스에서 파란 버스는 어떤 버스일까?', array['지선버스', '간선버스', '광역버스', '순환버스']::text[], 1, '파랑=간선, 초록=지선, 빨강=광역, 노랑=순환이에요.'),
  (3, '서울 시내버스에서 초록 버스는 어떤 버스일까?', array['지선버스', '간선버스', '광역버스', '심야버스']::text[], 0, '초록 버스는 지하철역·동네를 잇는 지선버스예요.'),
  (3, '서울 시내버스에서 빨간 버스는 어떤 버스일까?', array['순환버스', '마을버스', '광역버스', '공항버스']::text[], 2, '빨간 버스는 수도권과 서울 도심을 잇는 광역버스예요.'),
  (3, '서울 시내버스에서 노란 버스는 어떤 버스일까?', array['순환버스', '간선버스', '지선버스', '광역버스']::text[], 0, '노란 버스는 도심을 도는 순환버스예요.'),
  (3, 'KTX가 처음 영업 운행을 시작한 해는?', array['1999년', '2002년', '2004년', '2010년']::text[], 2, '2004년 4월 1일 경부·호남 고속철도로 운행을 시작했어요.'),
  (3, '서울 지하철 2호선 본선은 어떤 모양의 노선일까?', array['일직선', '순환선', 'Y자 모양', 'U자 모양']::text[], 1, '2호선 본선은 시청·잠실·신도림 등을 한 바퀴 도는 순환선이에요.'),
  (3, '서울역과 인천국제공항을 잇는 철도 노선은?', array['경의중앙선', '공항철도', '서해선', '인천 1호선']::text[], 1, '공항철도(AREX)가 서울역~인천공항2터미널을 이어요.'),
  (3, '지하철 승강장의 ''스크린도어''를 부르는 우리말 공식 이름은?', array['승강장안전문', '선로차단문', '열차안전벽', '승강장가림막']::text[], 0, '역 안내에서는 ''승강장안전문''이라고 불러요.'),
  (3, '수인분당선의 노선 색은?', array['노랑', '보라', '연두', '주황']::text[], 0, '수인분당선은 노란색이에요.'),
  (3, '경의중앙선의 노선 색에 가장 가까운 것은?', array['분홍', '청록(옥색)', '남색', '갈색']::text[], 1, '경의중앙선은 청록(옥색) 계열이에요.'),
  (3, '신분당선 열차의 운전 방식으로 알려진 것은?', array['기관사 2명 운전', '무인 운전', '증기 기관차 견인', '디젤 동차']::text[], 1, '신분당선은 기관사 없이 달리는 무인 운전 노선이에요.'),
  (2, '우리나라에서 처음 개통한 철도 노선은?', array['경부선', '경인선', '경의선', '호남선']::text[], 1, '1899년 노량진~제물포 사이 경인선이 처음이에요.'),
  (2, '경인선(노량진~제물포)이 개통한 해는?', array['1876년', '1899년', '1905년', '1910년']::text[], 1, '1899년 9월 18일 개통했어요. 그래서 9월 18일이 철도의 날이에요.'),
  (2, 'KTX의 영업 최고 속도는?', array['250km/h', '300km/h', '350km/h', '400km/h']::text[], 1, '고속선에서 영업 최고 속도 300km/h로 달려요.'),
  (2, '서울 간선버스 번호(세 자리)의 첫째 숫자가 뜻하는 것은?', array['버스 회사 번호', '출발 권역', '운행 연도', '정류장 수']::text[], 1, '간선버스는 출발 권역 - 도착 권역 - 일련번호 순서예요.'),
  (2, '서울 지선버스 번호는 보통 몇 자리일까?', array['두 자리', '세 자리', '네 자리', '다섯 자리']::text[], 2, '지선버스는 네 자리 번호예요 (예: 7016).'),
  (2, '서울 시내버스가 파랑·초록·빨강·노랑 색 체계로 크게 바뀐 해는?', array['1998년', '2002년', '2004년', '2010년']::text[], 2, '2004년 7월 1일 버스 대개편과 함께 바뀌었어요.'),
  (2, '코레일의 정식 이름은?', array['한국철도공사', '한국철도공단', '국가철도공단', '대한철도주식회사']::text[], 0, '코레일=한국철도공사, 선로를 짓고 관리하는 곳은 국가철도공단이에요.'),
  (2, 'SRT의 서울 쪽 출발역은?', array['서울역', '용산역', '수서역', '청량리역']::text[], 2, 'SRT는 수서역에서 출발해요.'),
  (2, '전기 방식이 바뀌는 곳에서 전기가 잠깐 끊기는 구간을 무엇이라 할까?', array['사구간(데드 섹션)', '폐색 구간', '건널목', '분기기']::text[], 0, '직류·교류가 바뀌는 곳에 전기가 없는 절연 구간(데드 섹션)이 있어요.'),
  (2, 'GTX-A가 처음 개통했을 때의 구간은?', array['운정~서울역', '수서~동탄', '삼성~동탄', '킨텍스~수서']::text[], 1, '2024년 3월 수서~동탄 구간이 먼저 개통했어요.'),
  (2, '청량리·용산에서 춘천까지 달리는 준고속 열차는?', array['ITX-새마을', 'ITX-청춘', 'KTX-이음', '누리로']::text[], 1, '경춘선을 달리는 ITX-청춘이에요.'),
  (2, '우이신설선은 어떤 방식의 철도일까?', array['광역철도', '경전철', '고속철도', '모노레일']::text[], 1, '우이신설선은 작은 차량으로 달리는 경전철이에요.'),
  (2, '열차 앞뒤에 동력차를 달아 밀고 당기는 방식을 뜻하는 말은?', array['푸시풀(Push-Pull)', '동력분산', '틸팅', '자기부상']::text[], 0, '새마을호 PP동차의 PP가 Push-Pull이에요.'),
  (1, '서울 지하철 2호선 순환선이 모두 이어져 완성된 해는?', array['1980년', '1984년', '1988년', '1990년']::text[], 1, '1984년 5월 22일 순환선 전체가 개통했어요.'),
  (1, '서울 지하철 9호선 1단계(개화~신논현)가 개통한 해는?', array['2005년', '2009년', '2012년', '2015년']::text[], 1, '2009년 7월 24일 개통했어요.'),
  (1, '신분당선 강남~정자 구간이 처음 개통한 해는?', array['2009년', '2011년', '2014년', '2016년']::text[], 1, '2011년 10월 28일 개통했어요.'),
  (1, '인천 도시철도 1호선이 개통한 해는?', array['1995년', '1999년', '2003년', '2009년']::text[], 1, '1999년 10월 6일 개통했어요.'),
  (1, '공항철도 1단계(인천공항~김포공항)가 개통한 해는?', array['2001년', '2004년', '2007년', '2010년']::text[], 2, '2007년 3월 23일 개통했고, 2010년에 서울역까지 이어졌어요.'),
  (1, '경강선 판교~여주 구간이 개통한 해는?', array['2012년', '2014년', '2016년', '2019년']::text[], 2, '2016년 9월 24일 개통했어요.'),
  (1, '우이신설선이 개통한 해는?', array['2015년', '2017년', '2019년', '2021년']::text[], 1, '2017년 9월 2일 개통했어요.'),
  (1, '우리나라 철도의 표준 궤간(레일 사이 너비)은?', array['1,067mm', '1,372mm', '1,435mm', '1,520mm']::text[], 2, '국제 표준궤인 1,435mm를 써요.'),
  (1, '우리나라 고속철도의 전차선 전기 방식은?', array['직류 750V', '직류 1,500V', '교류 25kV', '교류 15kV']::text[], 2, '고속선과 코레일 간선은 교류 25kV(60Hz)예요.'),
  (1, 'KTX 첫 차량(KTX-I)은 어느 나라 고속철도 기술을 들여왔을까?', array['일본 신칸센', '독일 ICE', '프랑스 TGV', '스페인 탈고']::text[], 2, '프랑스 알스톰의 TGV 기술로 만들었어요.'),
  (1, 'KTX-이음(EMU-260)의 동력 방식은?', array['동력집중식', '동력분산식', '디젤 기관차 견인', '자기부상']::text[], 1, '여러 객차 밑에 모터를 나눠 단 동력분산식이에요.'),
  (1, '국산 고속열차 시험차 HEMU-430X가 2013년에 세운 최고 시험 속도는?', array['352.4km/h', '381.2km/h', '421.4km/h', '450.0km/h']::text[], 2, '2013년 3월 421.4km/h를 기록했어요.'),
  (1, '경부선 서울~부산의 영업 거리에 가장 가까운 것은?', array['약 330km', '약 390km', '약 442km', '약 510km']::text[], 2, '경부선 서울~부산은 약 441.7km예요.'),
  (1, '서해선 대곡~소사 구간이 개통한 해는?', array['2018년', '2021년', '2023년', '2025년']::text[], 2, '2023년 7월 1일 개통했어요.'),
  (1, '서울 시내버스 준공영제가 시작된 해는?', array['2000년', '2004년', '2008년', '2012년']::text[], 1, '2004년 7월 버스 개편과 함께 시작했어요.'),
  (1, '1974년 서울 지하철 1호선 개통 때 들여온 첫 전동차를 만든 나라는?', array['미국', '독일', '일본', '영국']::text[], 2, '일본 히타치 등에서 만든 초저항 전동차를 들여왔어요.')
) v(lv, q, opts, ans, explain)
where not exists (select 1 from public.exam_questions);
