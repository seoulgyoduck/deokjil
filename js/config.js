/* ==========================================================
   덕질역 설정 파일 — 사이트를 바꾸고 싶으면 여기부터 고치세요.
   ========================================================== */
window.SITE_CONFIG = {
  name: '덕질역',
  subtitle: '버스·철도 덕질 기록소',
  since: '2026.10',

  /* ▼ Supabase 연결 (README 참고)
     - 둘 다 비워 두면 "로컬 데모 모드": 이 브라우저에만 저장돼요. (혼자 써 보기용)
     - 채우면 "진짜 서버 모드": 다른 사람도 가입·댓글을 쓸 수 있어요. */
  supabaseUrl: 'https://hwkcgmressjfwlxbrkpk.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh3a2NnbXJlc3NqZndseGJya3BrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEwMjQwMjksImV4cCI6MjEwNjYwMDAyOX0.7x_NSweQISPI_tqVLufPSbdLO7Jy5FdK3Myew2jC-U0',

  /* 게시판 목록 (회원 누구나 글을 쓸 수 있어요. staff: true 인 게시판은 운영진만 — 공지사항(notice)은 항상 운영진만)
     실제 목록은 관리자 센터 > 게시판에서 바꾸고, 이건 처음 기본값이에요. */
  boards: [
    { id: 'notice', name: '공지사항',   icon: '📢', desc: '덕질역 운영 소식', staff: true },
    { id: 'daily',  name: '일상글',     icon: '📓', desc: '오늘 있었던 일, 잡담' },
    { id: 'bus',    name: '버스 탑사기', icon: '🚌', desc: '노선버스를 타 본 이야기' },
    { id: 'rail',   name: '철도 탑승기', icon: '🚆', desc: '열차·지하철 탑승 후기' },
    { id: 'photo',  name: '출사기',     icon: '📷', desc: '사진 찍으러 다닌 기록' },
    { id: 'talk',   name: '교통 잡담',  icon: '💬', desc: '소식, 떡밥, 생각' },
    { id: 'qna',    name: '질문 게시판', icon: '❓', desc: '궁금한 걸 묻고, 좋은 답변은 채택해요' }
  ],

  /* 금칙어 기본값 (관리자 센터 > 설정에서 언제든 수정 가능)
     댓글에 포함되면 "보류" 처리되어 관리자가 승인/삭제할 때까지 다른 사람에게 보이지 않아요. */
  badWords: [
    '시발', '씨발', '씨빨', '시팔', '씨팔', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ',
    '좆', '좇같', '지랄', 'ㅈㄹ', '개새끼', '씹새끼', '썅', '쌍놈', '쌍년',
    '미친놈', '미친년', '느금', '니애미', '애미뒤', '엿먹어', '한남충', '김치녀',
    '맘충', '틀딱', 'fuck', 'shit', 'bitch'
  ],

  /* 등급: 포인트가 min 이상이면 그 등급 (글 +10, 댓글 +2, 출석 +5~) */
  grades: [
    { lv: 1, icon: '🎫', name: '새내기 승객', min: 0 },
    { lv: 2, icon: '🚌', name: '단골 승객',   min: 100 },
    { lv: 3, icon: '🚇', name: '정기권 승객', min: 300 },
    { lv: 4, icon: '🚆', name: '열혈 덕후',   min: 800 },
    { lv: 5, icon: '🛤', name: '노선 마스터', min: 2000 },
    { lv: 6, icon: '🎖', name: '명예 기관사', min: 5000 }
  ],

  /* 상점 물건 (Supabase 모드는 shop_items 표가 기준, 이 목록은 데모 모드용) */
  shopItems: [
    { id: 't_rookie',   kind: 'title', name: '🎫 첫차 승객',     desc: '덕질역에 막 들어온 새내기', value: '첫차 승객', price: 50 },
    { id: 't_bus',      kind: 'title', name: '🚌 버스 덕후',     desc: '노선버스라면 다 타 봤다',   value: '버스 덕후', price: 200 },
    { id: 't_rail',     kind: 'title', name: '🚆 철도 덕후',     desc: '열차 소리만 들어도 안다',   value: '철도 덕후', price: 200 },
    { id: 't_photo',    kind: 'title', name: '📷 출사 장인',     desc: '새벽 첫차 출사 단골',       value: '출사 장인', price: 300 },
    { id: 't_transfer', kind: 'title', name: '🔁 환승의 달인',   desc: '환승 경로는 내게 물어봐',   value: '환승의 달인', price: 500 },
    { id: 't_terminal', kind: 'title', name: '🏁 종점 탐험가',   desc: '종점까지 가 본 사람',       value: '종점 탐험가', price: 800 },
    { id: 't_driver',   kind: 'title', name: '🎖 명예 기관사',   desc: '덕질역 최고의 명예',         value: '명예 기관사', price: 2000 },
    { id: 'c_line2',    kind: 'color', name: '🟢 2호선 초록',    desc: '닉네임을 초록색으로',        value: '#00a84d', price: 300 },
    { id: 'c_line1',    kind: 'color', name: '🔵 1호선 남색',    desc: '닉네임을 남색으로',          value: '#0052a4', price: 300 },
    { id: 'c_line3',    kind: 'color', name: '🟠 3호선 주황',    desc: '닉네임을 주황색으로',        value: '#ef7c1c', price: 300 },
    { id: 'c_line4',    kind: 'color', name: '🔷 4호선 하늘',    desc: '닉네임을 하늘색으로',        value: '#00a5de', price: 300 },
    { id: 'c_line5',    kind: 'color', name: '🟣 5호선 보라',    desc: '닉네임을 보라색으로',        value: '#996cac', price: 300 },
    { id: 'c_bus',      kind: 'color', name: '🔴 광역버스 빨강', desc: '닉네임을 빨간색으로',        value: '#e60012', price: 500 }
  ],

  /* 글 저작권: 글쓴이가 글마다 골라요 (기본 by-nc) */
  licenses: [
    { id: 'by-nc',    name: 'CC BY-NC',    desc: '출처를 밝히면 비영리로 퍼 가고 고쳐 쓸 수 있어요.' },
    { id: 'by-nc-nd', name: 'CC BY-NC-ND', desc: '출처를 밝히면 비영리로 퍼 갈 수 있어요. 고쳐 쓰는 건 안 돼요.' },
    { id: 'by-nc-sa', name: 'CC BY-NC-SA', desc: '출처를 밝히고 같은 조건으로 나누면 비영리로 고쳐 쓸 수 있어요.' },
    { id: 'by',       name: 'CC BY',       desc: '출처만 밝히면 상업적으로도 자유롭게 쓸 수 있어요.' },
    { id: 'by-sa',    name: 'CC BY-SA',    desc: '출처를 밝히고 같은 조건으로 나누면 상업적으로도 쓸 수 있어요.' },
    { id: 'by-nd',    name: 'CC BY-ND',    desc: '출처를 밝히면 상업적으로도 퍼 갈 수 있어요. 고쳐 쓰는 건 안 돼요.' },
    { id: 'cc0',      name: 'CC0 (조건 없음)', desc: '저작권을 내려놓아요. 누구나 조건 없이 쓸 수 있어요.' },
    { id: 'all',      name: '모든 권리 보유', desc: '글쓴이 허락 없이 퍼 가거나 쓸 수 없어요.' }
  ],

  reportReasons: ['스팸·광고', '욕설·비하', '음란·불쾌한 내용', '개인정보 노출', '도배', '거래 사기 의심', '기타'],
  inquiryCategories: ['문의', '건의', '오류 신고', '기타'],

  /* 덕질역 공식 디스코드 (지철덕과 서울교덕의 공식 팬서버) — 왼쪽 메뉴 바로가기에 나와요 */
  discord: 'https://discord.gg/ytvAyQxkQa',

  commentMax: 500,
  pageSize: 10
};