# 덕질역 (https://deokjil.xyz)

버스·철도 덕후 커뮤니티 (운영진 서울교덕 · 지철덕). 회원 누구나 글쓰기, 활동은 로그인한 회원만. 빌드 도구 없는 바닐라 JS SPA + Supabase, GitHub Pages(`main` 브랜치, 루트 배포)로 호스팅.

## 작업 규칙
- 항상 **한국어**로 답하고, 나이를 언급하거나 가정하지 않는다.
- 작업 보고에 "확인해 주세요" 류의 주의·점검 목록을 붙이지 않는다.
- 파일을 전달할 땐 전체 zip이 아니라 바뀐 파일만 개별로.
- 사용자가 직접 파일도 고치므로 push 전에 `git pull --rebase origin main`.
- 작업이 끝나면 묻지 말고 항상 `main`에 push한다 (작업 브랜치에도 같이 push).
- 커밋 메시지 끝: `Co-Authored-By: Claude <noreply@anthropic.com>`

## 구조
- `index.html` 첫 화면(랜딩) · `main.html` 실제 사이트(SPA, 해시 라우팅 `#/...`) · `admin.html` 운영진 센터
- `js/app.js` 라우터·화면 · `js/api.js` 데이터 계층(로컬 데모 `localStorage` / Supabase 두 구현, `window.API`) · `js/admin.js` 운영진 센터
- `js/member.js` 회원 가입·로그인 창, 가입 마무리(구글·깃허브), 내 정보(`#/me`)
- `js/api_community.js` 커뮤니티 데이터(프로필·포인트·출석·상점·알림·쪽지·스크랩·차단·신고·문의·정지), `js/api_more.js` 장터·노선도 데이터 — 둘 다 `API._x`(api.js 내부 도구)로 로컬/Supabase 양쪽 구현
- `js/community.js` 글쓰기(`#/write`,`#/edit`)·프로필(`#/user/닉`)·알림·쪽지·스크랩·출석·상점·등급·방명록·문의·운영정책 화면, 닉네임 꾸미기 `Community.nickHtml`
- `js/market.js` 중고거래(`#/market`) · `js/mymap.js` 나의 노선도(`#/mymap`, 지도 자료 `js/stations.js`·`korea-geo.js`·`rails.js`·`railroute.js`는 '내 지도'에서만 불러옴, Leaflet은 cdnjs) · `js/mymap_config.js` 노선·열차·장터 설정 · `js/tools.js` 덕후 도구(퀴즈·탑승 통계·역 페이지) · `js/extras.js` 단축키·최근 본 글 · `js/admin_community.js` 관리자 센터 신고·문의·장터·회원 관리 · `css/community.css`
- `js/showcase.js` 사진 갤러리(`#/showcase`, 갤러리 하나만. 예전 `#/showcase/posts`·`#/photos`는 여기로 넘김) · `js/photos.js` 홈 최근 사진 줄(글 속 사진) · `js/post_extras.js` 글쓰기의 저작권(CCL) 고르기·"갤러리에도 올리기" 체크·글 보기의 저작권 안내(사이트·관리자 센터 공용, `config.licenses`) · `js/admin_games.js` 지하철 운전 시뮬레이터 · `js/game3d.js` 시뮬레이터용 WebGL2 렌더러(외부 라이브러리 없음)
- `css/theme.css` 전체 스타일 · `about/ansh/` 포트폴리오 · `sw.js`/`manifest.webmanifest`/`offline.html` PWA
- `v15~v29_*.sql`, `restore_backup_posts.sql`: Supabase SQL Editor에서 사람이 직접 실행하는 마이그레이션 (v15 갤러리, v16 사진 보관함 권한, v17 게임 랭킹, v18 회원제, v19 운영진용 회원 이메일 조회 `member_emails()`, v20 로그인 주소 찾기 `login_email()`, v21 예전 닉네임 계정의 로그인 주소를 연동 이메일로 `adopt_linked_email()`+트리거, v22 커뮤니티(회원 전용 활동·글쓰기 권한·포인트·알림·쪽지 등), v23 장터·노선도, v24 게시판별 운영진 전용 `board_staff_only()`, v25 글 저작권 `posts.license`·글 사진을 갤러리에도 `showcase_from_post()`, v26 경기버스 도착 예정 기록 `bus_arrival_history`, v27 실시간 지하철 공용 저장·하루 호출 수 `metro_cache`·`metro_quota`, v28 인증키별(위치 pos·도착 arr) 호출 수, v29 하루 고르게 나눠 쓰기 `metro_take_call(limit, kind, force)`, v30 편성제보 `formation_reports`·`report_formation()`, v31 레일포털 시각표 `rail_timetable`·`rail_cache`·`rail_quota`/`rail_take_calls()`, v32 수도권 버스 `bus_cache`·`bus_quota`/`bus_take_call(kind, limit)`)
- `js/bus.js` 수도권 버스(`#/bus`, 서울·경기·인천 통합 검색 — 세 지역을 함께 불러 지역 칩으로 거름. ID는 경기 그대로·서울 `s:`·인천 `i:`. 서울·인천 정류장 페이지는 정류장 도착정보도) — 서울·인천 서버는 `supabase/functions/capital-bus`(`/s/…`·`/i/…`, gg-bus와 같은 응답 모양, 키는 운영진 공공데이터포털 키 `BUS_DATA_KEY`만(경기 `GBIS_SERVICE_KEY`는 협력 사이트 개발자 키라 섞지 않음), 공공데이터포털 개발계정 API마다 하루 1,000회라 `bus_cache`에 검색 6시간·차량/도착 20초 저장하고 종류별 하루 950회(`BUS_DAILY_LIMIT`), 넘으면 예전 저장값. 서울 ws.bus.go.kr JSON(도착 arrmsg 글자 풀기, 시간표는 오늘 첫차·막차만), 인천 XML·좌표 Bessel TM127→WGS84, 인천은 노선 모양 API가 없어 정류장 좌표로 선을 그림). 경기: 협력 경기버스 한눈에 https://ggbusweb.rest/ — 서버는 `supabase/functions/gg-bus`(협력 사이트 Express `server/bus.ts`를 Deno로 옮김, GBIS 인증키는 함수 비밀값 `GBIS_SERVICE_KEY` 등), 차량 모델표 `data/gg-vehicle-models.json`(함수가 사이트에서 받아 씀), 지도는 Leaflet+OSM
- `js/metro.js` 수도권 전철 실시간(`#/metro/노선이름`, 1~9호선·경의중앙·공항철도·경춘·수인분당·신분당·우이신설·서해·경강) — 노선·역 순서는 `data/metro-lines.json`(갈래는 segments, 서버 함수도 역 이름 확인에 씀). 서버는 `supabase/functions/metro`, 인증키 둘: `SEOUL_POSITION_KEY`(열차 위치, 예전 이름 `SEOUL_SUBWAY_KEY`도 됨)·`SEOUL_ARRIVAL_KEY`(도착, 고른 역만). 키마다 하루 1,000회라 DB 공용 저장(위치 90초·도착 60초), 하루 950회, 남은 시간÷남은 횟수로 간격을 벌려 고르게 씀(처음 보는 노선·역은 바로), 새벽 1~5시 안 부름. 도착을 못 받으면 화면이 위치로 "몇 정거장 전" 계산(같은 갈래 안, 순환선 본선 제외). 노선 추가는 함수 `LINE_IDS`와 `data/metro-lines.json`(v30 `report_formation`의 노선 목록도). 노선도 열차는 "(그림) K/S 열차번호 행선" 아래 줄에 막차(빨간 글자)·편성(검은 바탕=막차), 그림은 편성 제보가 있으면 그 편성 그림·없으면 덕질역 아이콘(`images/logo.png`, 노선도·도착정보·제보 목록·열차 창 모두). 열차번호를 누르면 편성제보 창(회원만, +3P 하루 10번, 같은 열차 30분에 한 번, 틀린 제보는 신고 kind 'formation'), 차종 그림은 `img/trains/`(Train Front View curoka 아이콘: 비영리 무료·이용 신고 마침(2026-12)·그림 직접 링크 금지라 직접 올려 둠·아이콘 모음으로 재공개 금지)과 `data/train-images.json`(기본값, 편성표는 IT위키 2026-12 기준, `library`=고를 수 있는 아이콘 목록). 운영진 센터 `#/trains`(🖼️ 편성 그림, `js/admin_trains.js`)에서 노선별로 "범위 → 그림"을 고치면 `site_settings.data.trainImages.lines[노선]`에 저장되어 파일보다 먼저 씀(그림은 아이콘 고르기·사진 올리기·주소). 규칙 `{type, image, ranges "D450~D470, 214, 341B01~341B30", default, approx, op}`(op 'K'코레일/'S'서울교통공사, 1·3·4호선만 — 실시간 API엔 운영사 칸이 없어 편성 제보로만 앎. op 없으면 코레일 계열 번호·차종 이름 "코레일"이면 K, 나머지 맞은 규칙은 S), 읽기·고르기는 공용 `js/train_images.js`(`TrainImages.parseFm/parseRanges/imageFor`): 제보한 차종 → 코레일 계열+번호 → 제작사 글자+번호 → 번호만(위쪽 줄 먼저) → default
- `js/metromap.js` 덕질역 전철 노선도(`#/metro/map[/역]`, 메뉴 '전철 노선도'): `data/metro-lines.json` 순서 + `js/stations.js` 실제 좌표(필요할 때만 불러옴)로 그때그때 SVG를 그림. 도심은 그대로·바깥은 로그 축소(`R`·`PX`), 같은 이름=환승역(1.5km 넘게 떨어지면 다른 역, 예 양평), 같은 이름 후보가 여럿이면 이웃 역에 가까운 것·이웃과 25km 넘으면 버리고 이웃 사이로, 이름 바뀐 역은 `RENAMED`, 2호선 본선·'순환' 갈래는 고리로 이음, 같은 구간 여러 노선은 나란히 비켜 그림. 끌기·휠·두 손가락 확대, 확대 정도에 따라 이름 숨김(멀리=3개 노선 환승역·종점, 중간=환승역·종점), 노선 칩=강조, 역 누르면 노선별 실시간 링크·이웃 역. 길찾기는 이 그래프(`MetroMap.build()`의 nodes·edges)로 만들 예정
- `js/railtime.js` 열차 시각표(레일포털 = 국가철도공단 철도산업정보센터 Open API, rail.blue 같은 기능): 서버 함수 `supabase/functions/rail`(비밀값 `KRIC_SERVICE_KEY`, 선택 `KRIC_DAILY_LIMIT` 기본 9000)이 노선×요일(7 토·8 평일·9 휴일)마다 역별 시각표(`subwayTimetableExp`, 안 되면 `subwayTimetable`)를 받아 열차별로 묶어 `rail_timetable`에 저장(없거나 14일 지나면 누가 열 때 뒤에서 새로, 10분 잠금·실패 1시간 쉼). 역 코드는 `subwayRouteInfo`(수도권 01)를 선코드 묶음별로 사이트 노선과 역 이름 겹침으로 짝지음(`rail_cache` 'routes' 30일). 혼잡도 `stationCongestion`(서울교통공사 S1 역만, 역마다 30일). 자료 `{st:[역], tr:{번호:{x:급행, s:[역번호,도착초,출발초…]}}}`, 초는 운행일 기준(새벽 0~3시 +24h). 화면(`#/metro/노선`): 🛰 실시간 / 🕘 시각표 예상(점선 열차) / 📈 다이어그램(SVG, 갈래별), 열차번호 찾기, 열차 창의 운행시각표, 도착정보 칸의 "시각표상 다음 열차", 역 시간표 창(첫차·막차·혼잡도). 지연 = 실시간 위치(역+도착/출발+recptnDt)와 같은 번호(숫자로 맞춤) 시각표 비교(`RailTime.delayOf/delays`), 노선 평균·3분 이상 지연 목록·열차 표시(+N분)·예상 시각(→). 공휴일 목록은 railtime.js `HOLIDAYS`(해마다 추가).
- `privacy.html` 개인정보처리방침 (Google OAuth 동의 화면에 등록한 주소)

## 규칙·주의
- 활동(글·댓글·공감·사진 공감·랭킹·쪽지·장터)은 `need_act()`: 회원(`is_member()`)이고 정지(`profiles.suspended_until`) 중이 아님. 익명 방식은 v22에서 없앰(예전 익명 댓글 데이터는 남아 있음).
- 게시판 설정은 `site_settings.data.boards`(관리자 센터 > 게시판, 트리 텍스트로 한 번에 편집 가능). `staff: true`(텍스트에선 `[운영진]`)면 운영진만 새 글, 공지사항(notice)은 항상 staff.
- 글 권한: `posts_guard`(security invoker, `current_user`로 사이트 요청인지 구분) — 운영진 전용 게시판(v24 `board_staff_only`)은 운영진만, 회원은 고정·예약 발행 불가, 글쓴이·조회수는 서버가 정함. v22가 posts의 예전 정책·트리거를 모두 걷어 내고 새로 만듦.
- 포인트: `add_points()`만 바꿈(`profiles_guard`가 막음). `points`=쓸 수 있는 포인트, `exp`=누적(상점에서 써도 안 줄어듦, 등급 기준 `config.grades`). 글 +10(하루 5), 댓글 +2(하루 20), 출석 5~.
- 알림은 서버 트리거·RPC가 `notify()`로 넣음(댓글·답글·쪽지·문의 답변·장터·정지). `toggle_like`는 v22가 기존 함수를 `toggle_like_base`로 이름 바꾸고 회원 확인 래퍼를 씌움.
- 회원제(v18): 이메일 가입은 Supabase 인증번호 메일(네이버 SMTP), 구글·깃허브는 처음에 가입 양식 + 그 이메일 인증번호(`confirm_email()`이 JWT amr의 otp로 확인). 인증은 링크가 아니라 6자리 코드(해시 라우팅과 충돌 피함), OAuth는 pkce(`?code=`). 로그인 칸은 가입 이메일·연동 이메일·닉네임 모두 받음: `login_email(id, pw)`가 비밀번호 맞을 때만 실제 auth 이메일을 돌려줌(예전 닉네임 계정은 `…@deokjil.site` 가짜 주소였고, v21이 연동한 Google·GitHub 이메일로 바꿈. 비밀번호 로그인은 모두 `loginAddr()`를 거침). 내 정보의 이메일 바꾸기는 `updateUser({email})` + `verifyOtp(type:'email_change')`. 대시보드 설정은 `v18_members_setup.md`.
- 사진 갤러리: 회원도 올림, 글에서 올린 갤러리 글은 `showcase_posts.post_id`로 글과 이어짐(글 하나에 하나, 글 지우면 같이 지움), `status` pending → 관리자 센터 `#/gallery`에서 승인. 회원 사진 파일은 `post-images/m/<uid>/`.
- 데이터 쓰기는 RLS + SECURITY DEFINER RPC로 보호. 새 테이블은 SQL 파일로 추가하고 api.js에 로컬/Supabase 양쪽 구현.
- 게임 키: 원핸들 Q/A/Z, 투핸들 A/Z(P)·,/.(B), ↑↓ 전후진, Space DSD, Backspace EB, O 문, P 일시정지, T 자동운전, 1~6 시점, ←→ 시선, F 전체화면, M 음소거. 자동운전을 쓴 기록은 랭킹에 안 올림.
- 테스트: `python3 -m http.server 8124` 후 Playwright로 확인. WebGL은 `--use-angle=swiftshader --enable-unsafe-swiftshader`. 외부 CDN(Supabase JS)이 막히면 로컬 데모 모드로 동작.
- 아직 미확인: 자동운전의 정위치 정차 정확도, Supabase에 v15·v16·v17 SQL 실행 여부.
