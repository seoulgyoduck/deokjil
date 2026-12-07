/* ==========================================================
   chulbti.js — 🧬 철BTI (#/bti, 결과 공유 #/bti/TNPI)
   버스·철도 덕후 성향 검사. 네 가지 축 = 24유형(첫 축은 버스·철도가 비슷하면 X 버철 겸업). 5지선다(+2 +1 0 -1 -2).
     T 철도파 / B 버스파 · N 신형파 / O 구형파 · P 계획파 / F 즉흥파 · I 혼덕 / E 같이덕
   문제 은행(축마다 10문항, 모두 40문항)에서 축마다 똑같이 무작위로 뽑고(빠른 3개·정밀 5개),
   문제 순서와 위아래 보기 순서도 섞어요. 동점이면 마지막으로 기운 쪽으로 정해요.
   서버 저장 없음: 마지막 결과만 이 브라우저(localStorage 'deokjil_bti')에 기억해요.
   ========================================================== */
(function () {
  'use strict';
  const K = window.Common;
  const { esc, alertBox } = K;
  const KEY = 'deokjil_bti';
  let X = null;

  const AXES = [
    { a: 'T', b: 'B', an: '철도파', bn: '버스파', ai: '🚆', bi: '🚌', mid: 'X', mn: '버철 겸업', mi: '🔀' },   // 둘 다 좋아하면 X
    { a: 'N', b: 'O', an: '신형파', bn: '구형파', ai: '✨', bi: '📻' },
    { a: 'P', b: 'F', an: '계획파', bn: '즉흥파', ai: '🗓', bi: '🎲' },
    { a: 'I', b: 'E', an: '혼덕', bn: '같이덕', ai: '🎧', bi: '🎉' }
  ];

  /* 문제 은행: [질문, 앞 성향 보기, 뒤 성향 보기] — 축(AXES 순서)마다 10개 */
  const BANK = [
    [
      ['주말에 갑자기 하루가 통째로 비었다!', '기차표부터 끊고 어디든 떠난다', '처음 보는 시내버스를 종점까지 타 본다'],
      ['더 설레는 소리는?', '"이번 역은 ○○, ○○역입니다" 안내 방송', '"띵동" 하차벨과 "다음 정류장은…"'],
      ['휴대폰 즐겨찾기 1순위는?', '지하철 노선도·열차 시각표', '버스 도착 정보·노선 검색'],
      ['가장 갖고 싶은 굿즈는?', '진짜 역명판이나 열차 방향막', '진짜 버스 노선번호판이나 하차벨'],
      ['여행 갈 때 이동 수단을 고른다면?', '열차 시간표에 맞춰 일정을 짠다', '고속·시외버스 터미널로 간다'],
      ['창가 자리에 앉으면 주로 보는 것은?', '옆 선로와 분기기, 지나가는 열차', '차로와 정류장, 마주 오는 버스'],
      ['친구가 "넌 뭐 덕후야?"라고 묻는다면?', '"철도! 지하철 포함!"', '"버스! 번호만 들어도 노선 나와"'],
      ['한번쯤 해 보고 싶은 일은?', '기관사석에 앉아 보기', '버스 운전석에 앉아 보기'],
      ['어떤 개통 뉴스가 더 반가운가?', '새 전철 노선·연장 개통', '새 광역버스·심야버스 노선 개통'],
      ['게임을 한다면?', '지하철·열차 운전 시뮬레이터', '버스 운전 시뮬레이터']
    ],
    [
      ['지금 당장 타 볼 수 있다면?', '막 나온 최신형 고속열차', '얼마 안 남은 구형 무궁화호'],
      ['사진으로 꼭 남기고 싶은 차량은?', '이번 주에 처음 투입된 신차', '곧 은퇴하는 마지막 구형차'],
      ['더 좋은 객실 분위기는?', 'LED 조명, USB 충전, 조용한 실내', '덜컹거리는 소리와 레트로한 좌석'],
      ['"신형 전동차 투입!" 기사를 보면?', '첫 운행 시간부터 찾아본다', '밀려날 구형차 마지막 운행일부터 찾는다'],
      ['좋아하는 행선 표시는?', '화려한 LCD·LED 안내 화면', '돌돌 말린 필름 방향막(롤사인)'],
      ['속도에 대한 생각은?', '빠를수록 최고, 기록 갱신이 좋다', '느려야 풍경도 보고 소리도 듣는다'],
      ['더 가 보고 싶은 역은?', '유리 지붕의 새로 지은 큰 역사', '나무 대합실이 남은 오래된 간이역'],
      ['버스는 어떤 게 좋아?', '조용한 전기·수소 저상버스', '엔진 소리 우렁찬 옛 디젤 버스'],
      ['상상 여행을 간다면?', '미래의 GTX·초고속 자기부상열차', '옛날 비둘기호·통일호 시절'],
      ['모으고 싶은 승차권은?', '휴대폰 속 모바일 승차권 캡처', '두꺼운 종이 에드몬슨 승차권']
    ],
    [
      ['출사 가기 전에 하는 일은?', '시각표·편성·날씨까지 확인한다', '일단 나가고 본다, 운이 좋으면 만난다'],
      ['처음 가는 역에서 환승할 때?', '빠른환승 칸을 미리 알아 둔다', '내려서 안내판 보고 따라간다'],
      ['열차가 20분 지연됐다!', '바로 대체 경로를 계산한다', '오히려 좋아, 지연 열차 구경한다'],
      ['여행 일정표 스타일은?', '분 단위로 촘촘하게', '도시 이름 몇 개만 적어 둔다'],
      ['처음 보는 번호의 버스가 섰다!', '노선부터 검색하고 탈지 정한다', '일단 탄다, 어디든 가겠지'],
      ['막차에 대해서는?', '막차 시간 알람을 미리 맞춘다', '놓치면 그때 생각한다'],
      ['열차 좌석은?', '미리 예매해서 명당을 고른다', '자유석·입석도 괜찮다'],
      ['노선도는?', '머릿속에 거의 다 들어 있다', '필요할 때 앱을 열면 된다'],
      ['탑승 기록은?', '날짜·편성·구간까지 표로 정리', '사진첩과 기억 속에 남겨 둔다'],
      ['쉬는 날 아침의 나는?', '어제 짜 둔 동선대로 움직인다', '날씨 보고 끌리는 쪽으로 간다']
    ],
    [
      ['출사는 누구랑?', '혼자 조용히 내 속도로', '친구·덕메랑 같이 떠들면서'],
      ['덕후 정모 공지가 떴다!', '사진 후기만 챙겨 본다', '바로 참석 댓글을 단다'],
      ['덕질역에서 나는 주로?', '조용히 읽고 기록하는 편', '댓글·답글로 대화하는 편'],
      ['막차를 놓쳤다!', '혼자 밤 산책하며 걸어간다', '단톡방에 실시간 중계한다'],
      ['인생샷을 건졌다!', '내 폴더에 고이 모셔 둔다', '바로 올려서 자랑한다'],
      ['열차 안에서 나는?', '이어폰 끼고 창밖 감상', '옆자리 덕메랑 수다'],
      ['새 노선 개통 첫날!', '혼자 첫차 타고 조용히 기록', '다 같이 첫차 원정대 출발'],
      ['새로 알게 된 철도·버스 지식은?', '혼자 더 깊이 파고든다', '누군가에게 설명해 주고 싶다'],
      ['덕질 여행은?', '혼자 떠나는 게 편하다', '여럿이 가야 더 재밌다'],
      ['덕질역에 글을 쓴다면?', '나만의 탑승 기록장', '같이 이야기 나눌 토론 글']
    ]
  ];

  /* 16유형 */
  const TYPES = {
    TNPI: ['🚄', '시각표 위의 고속 기록가', '최신 열차 운행 정보를 꿰고 혼자 정확하게 타는 정밀파. 신차 첫 운행은 놓치지 않고, 기록은 표로 깔끔하게 남겨요.', ['신차 첫 운행 시간은 이미 알람 설정', '탑승 기록 엑셀은 열이 30개', '환승은 언제나 최단 경로'], ['#/metro', '🛰 실시간 열차 위치'], 'TOFE'],
    TNPE: ['🎫', '신차 원정대 대장', '새 노선·신형 열차 소식이 뜨면 일정표부터 짜서 덕메들을 모으는 리더. 원정 계획서는 언제나 완벽해요.', ['개통 첫날 원정대 모집글 작성자', '단체 좌석 예매 담당', '열차 안에서 노선 해설'], ['#/train', '🚄 덕질호 승차권'], 'TOFI'],
    TNFI: ['🛰', '자유로운 신차 사냥꾼', '계획은 없지만 신형 열차는 귀신같이 만나는 행운형 혼덕. 끌리는 대로 타다 보면 꼭 새 편성을 마주쳐요.', ['"어? 신차 왔다" 확률 최상', '즉석 하차 후 출사', '사진은 많지만 정리는 나중에'], ['#/metro/map', '🗺 전철 노선도'], 'TOPE'],
    TNFE: ['🎉', '개통식 분위기 메이커', '새 노선 개통 소식에 친구들을 이끌고 일단 가는 에너지 덩어리. 계획 없이도 늘 재밌는 원정을 만들어요.', ['개통 현장 인증샷 담당', '단톡방 실시간 중계', '지연돼도 즐거움'], ['#/showcase', '📸 사진 갤러리'], 'TOPI'],
    TOPI: ['📻', '간이역 기록 보관자', '사라져 가는 구형 열차와 오래된 역을 조용히, 꼼꼼하게 기록하는 아카이브형 덕후. 마지막 운행일 목록을 갖고 있어요.', ['은퇴 예정 편성 목록 보유', '종이 승차권 수집', '간이역 순례 계획표'], ['#/exam', '🎓 덕력 검정 1급 도전'], 'TNFE'],
    TOPE: ['🚂', '추억 열차 해설사', '옛 열차 이야기를 들려주는 걸 좋아하는 계획형 이야기꾼. 같이 가면 그 열차의 역사까지 다 알게 돼요.', ['비둘기호·통일호 이야기 장인', '레트로 열차 단체 탐방', '역사 해설 글 작성'], ['#/board/rail', '🚆 철도 탑승기'], 'TNFI'],
    TOFI: ['🌾', '완행열차 방랑자', '느린 열차를 타고 아무 역에나 내려 걷는 감성 여행자. 창밖 풍경과 덜컹 소리가 최고의 음악이에요.', ['무궁화호 창가석 단골', '이름이 예뻐서 내린 역 다수', '혼자만의 여행 기록'], ['#/board/photo', '📷 출사기'], 'TNPE'],
    TOFE: ['🎒', '레트로 열차 동아리장', '구형 열차가 좋아서 친구들과 즉흥 여행을 떠나는 분위기파. 계획보다 추억을 더 많이 남겨요.', ['"이 차 곧 없어진대, 지금 가자!"', '단체 사진 필수', '여행기에 웃긴 일화 가득'], ['#/board/daily', '📓 일상글'], 'TNPI'],
    BNPI: ['🔋', '전기버스 노선 분석가', '새 노선·전기·수소 버스를 노선도와 배차표까지 분석하는 정밀파. 버스 번호만 들어도 기점·종점이 나와요.', ['신규 노선 공지 1등 확인', '배차 간격 계산', '차고지 위치 다 앎'], ['#/bus', '🚌 수도권 버스'], 'BOFE'],
    BNPE: ['🗺', '광역버스 원정대장', '새 광역버스·M버스 노선이 생기면 일정 짜서 덕메들과 타러 가는 리더형. 환승 동선까지 완벽해요.', ['노선 개통일 단체 탑승', '환승 할인 계산 담당', '원정 후기 글 작성'], ['#/bus', '🚌 수도권 버스'], 'BOFI'],
    BNFI: ['🎧', '종점 탐험가', '처음 보는 버스를 일단 타고 종점까지 가 보는 자유 탐험가. 신형 저상버스를 만나면 하루가 행복해요.', ['종점 인증샷 컬렉션', '"이 버스 어디 가지?" → 탑승', '조용히 창가석'], ['#/bus', '🚌 수도권 버스'], 'BOPE'],
    BNFE: ['📣', '버스 정류장 인싸', '덕메들과 즉흥으로 버스 투어를 떠나는 분위기 메이커. 신차 출고 소식은 단톡방에 제일 먼저 올려요.', ['신차 사진 단톡방 공유 1등', '즉흥 버스 투어', '정모 단골'], ['#/board/bus', '🚌 버스 탑사기'], 'BOPI'],
    BOPI: ['🛠', '단종 차량 아카이버', '곧 사라질 구형 버스와 옛 노선을 꼼꼼히 기록하는 수집가. 차량 번호와 연식 기록이 남다르게 정확해요.', ['단종 차량 목록 보유', '옛 노선도 수집', '차량 번호 기록장'], ['#/exam', '🎓 덕력 검정'], 'BNFE'],
    BOPE: ['🚍', '옛 노선 이야기꾼', '버스 노선이 어떻게 바뀌어 왔는지 들려주는 역사 해설가. 함께 타면 노선의 과거까지 알게 돼요.', ['"이 노선 예전 번호는…"', '노선 변천사 글 작성', '덕메 질문 답변왕'], ['#/board/qna', '❓ 질문 게시판'], 'BNFI'],
    BOFI: ['🍂', '골목 마을버스 산책자', '구형 버스와 골목 노선을 따라 혼자 천천히 다니는 감성파. 작은 마을버스의 매력을 누구보다 잘 알아요.', ['마을버스 순례', '정류장 이름 수집', '버스 창밖 사진'], ['#/board/photo', '📷 출사기'], 'BNPE'],
    XNPI: ['🔀', '환승 동선 설계자', '지하철과 버스를 가리지 않고 엮어서 가장 빠른 길을 혼자 설계하는 올라운더. 신형 열차·버스 소식도 둘 다 챙겨요.', ['전철+버스 최단 환승 경로 마스터', '빠른환승 칸·정류장 위치 다 앎', '교통 앱 즐겨찾기가 꽉 참'], ['#/metro/map', '🗺 전철 노선도 길찾기'], 'XOFE'],
    XNPE: ['🧭', '통합 원정 기획자', '신규 전철 개통과 새 광역버스 노선을 한 번에 묶어 원정 코스를 짜는 리더. 덕메들은 그냥 따라오기만 하면 돼요.', ['"오전엔 GTX, 오후엔 M버스!"', '환승 할인까지 계산한 일정표', '원정 후기 글 작성 담당'], ['#/train', '🚄 덕질호 승차권'], 'XOFI'],
    XNFI: ['🛤', '올라운더 탐험가', '오는 대로 타는 자유로운 겸업 덕후. 처음 보는 신형 버스든 새 전동차든 끌리면 일단 타고 혼자 기록해요.', ['버스 종점에서 전철로 갈아타 귀가', '신차는 장르 불문 일단 탑승', '혼자 하는 즉흥 교통 여행'], ['#/bus', '🚌 수도권 버스'], 'XOPE'],
    XNFE: ['🎪', '버철 축제 반장', '버스든 철도든 새 소식이 뜨면 친구들을 불러 모으는 분위기 메이커. 개통식 현장엔 늘 이 사람이 있어요.', ['개통식·출고식 단골', '단톡방 실시간 중계', '버스·열차 인증샷 둘 다 필수'], ['#/showcase', '📸 사진 갤러리'], 'XOPI'],
    XOPI: ['🗃', '교통 박물관 큐레이터', '사라져 가는 구형 열차와 버스를 가리지 않고 꼼꼼히 기록하는 아카이브형 겸업 덕후. 옛 노선도·승차권 수집가예요.', ['은퇴 차량 목록이 철도·버스 둘 다', '옛 노선도·승차권 보관함', '혼자 조용히 마지막 운행 기록'], ['#/exam', '🎓 덕력 검정 1급 도전'], 'XNFE'],
    XOPE: ['📚', '교통사 이야기꾼', '철도와 버스의 옛날이야기를 모두 들려주는 해설가. 함께 다니면 노선 하나하나의 역사까지 알게 돼요.', ['"이 노선은 원래 전차 길이었어"', '교통 역사 글 연재', '질문 게시판 답변왕 후보'], ['#/board/qna', '❓ 질문 게시판'], 'XNFI'],
    XOFI: ['🚏', '환승역 산책자', '오래된 역과 정류장 사이를 혼자 천천히 걷고 타는 감성파. 간이역 앞 마을버스 같은 풍경을 제일 좋아해요.', ['역 앞 버스정류장 사진 수집', '완행열차 + 마을버스 여행', '조용한 혼자 여행 기록'], ['#/board/photo', '📷 출사기'], 'XNPE'],
    XOFE: ['🎠', '레트로 교통 소풍단', '구형 열차든 옛 버스든 "곧 없어진대!" 한마디에 친구들과 떠나는 즉흥 소풍파. 추억 사진이 제일 많아요.', ['마지막 운행 소풍 단골', '열차·버스 갈아타는 즉흥 코스', '단체 사진과 웃긴 후기'], ['#/board/daily', '📓 일상글'], 'XNPI'],
    BOFE: ['🎺', '디젤버스 응원단', '엔진 소리 우렁찬 옛 버스가 좋아서 친구들과 불쑥 떠나는 즉흥파. 은퇴 전 마지막 운행에는 꼭 함께해요.', ['구형차 마지막 운행 응원', '즉흥 버스 소풍', '시끌벅적 후기'], ['#/guestbook', '📖 방명록'], 'BNPI']
  };
  const typeOf = code => { const t = TYPES[code]; return t && { code, icon: t[0], name: t[1], desc: t[2], traits: t[3], go: t[4], match: t[5] }; };

  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  const store = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} };
  const shareUrl = code => location.origin + location.pathname + '#/bti/' + code;

  /* ---------- 화면 ---------- */
  function view(code) {
    code = String(code || '').toUpperCase();
    if (code && TYPES[code]) return result(code, null, false);
    X.setAddr('', '철BTI');
    const last = load(), lt = last && typeOf(last.code);
    X.content.innerHTML = `
      <div class="cbti-hero raised">
        <div class="cbti-logo">🧬</div>
        <h2>철BTI 검사</h2>
        <p>나는 어떤 버스·철도 덕후일까? 네 가지 성향으로 알아보는 <b>${Object.keys(TYPES).length}가지 덕후 유형</b>! 버스·철도 둘 다 좋아하면 🔀 <b>버철 겸업</b>으로 나와요.</p>
        <div class="cbti-axes">${AXES.map(x => `<span>${x.ai} ${x.an} <i>vs</i> ${x.bi} ${x.bn}${x.mid ? ` <i>또는</i> ${x.mi} ${x.mn}` : ''}</span>`).join('')}</div>
        <div class="cbti-start">
          <button type="button" class="btn primary" data-n="3">⚡ 빠른 검사 <small>12문항</small></button>
          <button type="button" class="btn" data-n="5">🔬 정밀 검사 <small>20문항</small></button>
        </div>
        <p class="hint">문항마다 5개 중에서 골라요. 둘 다 좋으면 가운데 "둘 다 / 반반"을 고르면 돼요.<br>문제 은행 ${BANK.reduce((a, x) => a + x.length, 0)}문항에서 매번 무작위로 나와요. 다시 할 때마다 문제가 달라져요.</p>
        ${lt ? `<div class="cbti-last">내 마지막 결과 <a href="#/bti/${lt.code}"><b>${lt.icon} ${lt.code}</b> ${esc(lt.name)}</a></div>` : ''}
      </div>
      <div class="sub-title"><span>🧩 ${Object.keys(TYPES).length}가지 유형</span></div>
      <div class="cbti-grid">${Object.keys(TYPES).map(c => { const t = typeOf(c); return `<a class="cbti-mini raised" href="#/bti/${c}"><span>${t.icon}</span><b>${c}</b><small>${esc(t.name)}</small></a>`; }).join('')}</div>`;
    X.content.querySelectorAll('[data-n]').forEach(b => b.onclick = () => quiz(+b.dataset.n));
  }

  /* 5지선다: 앞 성향 쪽 점수 +2(완전) +1(가까움) 0(둘 다/반반) -1 -2 */
  function quiz(per) {
    const qs = shuffle(BANK.flatMap((list, ax) => shuffle(list).slice(0, per).map(q => ({ ax, q: q[0], a: q[1], b: q[2], flip: Math.random() < 0.5 }))));
    const pick = new Array(qs.length).fill(null);
    let i = 0;
    X.setAddr('', '철BTI 검사 중');
    const draw = () => {
      const q = qs[i];
      const top = q.flip ? q.b : q.a, bot = q.flip ? q.a : q.b, sg = q.flip ? -1 : 1;   // 위에 보이는 문장 쪽이 +
      const opts = [
        [2 * sg, '완전 나', top, 'strong'], [1 * sg, '', '1번 쪽에 조금 더 가까워요', ''],
        [0, '', AXES[q.ax].mid ? '둘 다 좋아요 / 반반이에요' : '반반이에요 / 잘 모르겠어요', 'mid'],
        [-1 * sg, '', '5번 쪽에 조금 더 가까워요', ''], [-2 * sg, '완전 나', bot, 'strong']
      ];
      X.content.innerHTML = `
        <div class="cbti-quiz raised">
          <div class="cbti-top"><button type="button" class="btn sm" data-back${i ? '' : ' disabled'}>← 이전</button><span>${i + 1} / ${qs.length}</span><button type="button" class="btn sm" data-quit>그만하기</button></div>
          <div class="cbti-bar"><i style="width:${Math.round(i / qs.length * 100)}%"></i></div>
          <p class="cbti-q">Q${i + 1}. ${esc(q.q)}</p>
          <div class="cbti-opts">${opts.map(([v, tag, t, cls], k) => `<button type="button" class="cbti-opt ${cls}${pick[i] === v ? ' on' : ''}" data-v="${v}"><span>${k + 1}</span><em>${esc(t)}</em>${tag ? `<small>${tag}</small>` : ''}</button>`).join('')}</div>
        </div>`;
      X.content.querySelectorAll('[data-v]').forEach(b => b.onclick = () => {
        pick[i] = +b.dataset.v; X.content.querySelectorAll('.cbti-opt.on').forEach(o => o.classList.remove('on')); b.classList.add('on');
        setTimeout(() => { if (i < qs.length - 1) { i++; draw(); } else finish(); }, 180);
      });
      X.content.querySelector('[data-back]').onclick = () => { if (i) { i--; draw(); } };
      X.content.querySelector('[data-quit]').onclick = () => view();
      const first = X.content.querySelector('.cbti-opt'); if (first) first.focus({ preventScroll: true });
    };
    const finish = () => {
      const sum = AXES.map(() => 0), n = AXES.map(() => 0), last = AXES.map(() => 0);
      qs.forEach((q, k) => { sum[q.ax] += pick[k]; n[q.ax]++; if (pick[k]) last[q.ax] = pick[k]; });
      const code = AXES.map((x, k) => {
        if (x.mid && Math.abs(sum[k]) / (2 * n[k]) < 0.25) return x.mid;      // 버스·철도 비슷하면 겸업
        if (sum[k]) return sum[k] > 0 ? x.a : x.b;
        return last[k] < 0 ? x.b : x.a;                                       // 동점이면 마지막으로 기운 쪽
      }).join('');
      const pct = sum.map((v, k) => Math.round((v + 2 * n[k]) / (4 * n[k]) * 100));
      store({ code, pct, at: new Date().toISOString() });
      result(code, pct, true);
    };
    draw();
  }

  function result(code, pct, mine) {
    const t = typeOf(code), m = typeOf(t.match);
    if (!pct) { const last = load(); pct = last && last.code === code ? last.pct : null; if (last && last.code === code) mine = true; }
    X.setAddr('', '철BTI ' + code);
    X.content.innerHTML = `
      <div class="cbti-res raised">
        <p class="cbti-sub">${mine ? '나의 철BTI는' : '철BTI 유형'}</p>
        <div class="cbti-icon">${t.icon}</div>
        <h2><span class="cbti-code">${code}</span> ${esc(t.name)}</h2>
        <p class="cbti-desc">${esc(t.desc)}</p>
        <div class="cbti-meter">${AXES.map((x, k) => {
          const mid = x.mid && code[k] === x.mid, own = code[k] === x.a, v = pct ? pct[k] : (mid ? 50 : own ? 100 : 0);
          const bar = mid ? `<i class="mid" style="width:100%"></i>` : `<i style="width:${own ? v : 100 - v}%${own ? '' : ';margin-left:auto'}"></i>`;
          return `<div class="cbti-row${mid ? ' both' : ''}"><span class="${own || mid ? 'on' : ''}">${x.ai} ${x.an}</span><div class="cbti-track">${bar}</div><span class="${own ? '' : 'on'}">${x.bn} ${x.bi}</span>${mid ? `<small>${x.mi} 겸업</small>` : pct ? `<small>${own ? v : 100 - v}%</small>` : ''}</div>`; }).join('')}</div>
        <ul class="cbti-traits">${t.traits.map(s => `<li>✔ ${esc(s)}</li>`).join('')}</ul>
        <div class="cbti-match"><span>💞 찰떡 궁합</span><a href="#/bti/${m.code}">${m.icon} <b>${m.code}</b> ${esc(m.name)}</a></div>
        <div class="cbti-go"><a class="btn" href="${t.go[0]}">${t.go[1]} 추천</a></div>
        <div class="cbti-btns">
          <button type="button" class="btn primary" data-again>🔄 ${mine ? '다시 검사' : '나도 검사하기'}</button>
          <button type="button" class="btn" data-share>🔗 결과 공유</button>
          ${mine ? '<button type="button" class="btn" data-post>✏ 글로 자랑하기</button>' : ''}
          <button type="button" class="btn" data-all>🧩 모든 유형</button>
        </div>
      </div>`;
    const c = X.content;
    c.querySelector('[data-again]').onclick = () => (mine ? quiz(3) : view());
    c.querySelector('[data-all]').onclick = () => { if (location.hash === '#/bti') view(); else location.hash = '#/bti'; };
    c.querySelector('[data-share]').onclick = async () => {
      const url = shareUrl(code), text = `나의 철BTI는 ${code} ${t.icon} ${t.name}! 덕질역에서 검사해 보세요`;
      try { if (navigator.share) { await navigator.share({ title: '철BTI ' + code, text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(text + '\n' + url); alertBox('결과 주소를 복사했어요!', '공유', '✅'); } catch (e) { alertBox(url, '결과 주소', '🔗'); }
    };
    const post = c.querySelector('[data-post]');
    if (post) post.onclick = () => {
      const body = `철BTI 검사 결과 **${code} ${t.icon} ${t.name}** 나왔어요!\n\n> ${t.desc}\n\n${AXES.map((x, k) => `- ${code[k] === x.mid ? x.mi + ' ' + x.mn + ' (' + x.an + '·' + x.bn + ' 둘 다)' : (code[k] === x.a ? x.ai + ' ' + x.an : x.bi + ' ' + x.bn) + (pct ? ` (${code[k] === x.a ? pct[k] : 100 - pct[k]}%)` : '')}`).join('\n')}\n\n찰떡 궁합은 ${m.code} ${m.name} 이래요. 여러분은 뭐 나왔어요?\n\n${shareUrl(code)}`;
      try { localStorage.setItem('deokjil_mdraft_new', JSON.stringify({ board: 'daily', title: `나의 철BTI는 ${code} ${t.name}!`, body })); } catch (e) {}
      location.hash = '#/write/daily';
    };
  }

  window.ChulBTI = { init(x) { X = x; }, view, types: TYPES, bank: BANK, axes: AXES };
})();
