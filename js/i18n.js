/* ==========================================================
   i18n.js — 🌐 덕질역 다국어 (한국어 · English · 日本語 · 中文)
   · 언어 정하기: 주소 ?lang=ko|en|ja|zh → 직접 고른 언어(localStorage deokjil_lang)
     → 접속 지역(기기 시간대: 한국 ko · 일본 ja · 중국·대만·홍콩·마카오 zh · 그 밖 en, 브라우저 언어가 한국어면 ko)
   · 정한 언어는 주소에 늘 ?lang=… 로 붙여 둠(공유하면 같은 언어로 열림).
   · 메뉴·머리줄·하단 탭·바닥글 같은 뼈대는 아래 사전 D로 직접 번역(번역한 칸은 translate="no").
   · 나머지(글·각 화면)는 구글 웹사이트 번역(translate.google.com element.js)이 한국어 → 고른 언어로 자동 번역.
     닉네임·덕질역 이름처럼 번역하면 안 되는 곳은 translate="no".
   · <head>에서 바로 불러야 함(다른 스크립트보다 먼저).
   ========================================================== */
(function () {
  'use strict';
  const LANGS = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文' };
  const GT = { en: 'en', ja: 'ja', zh: 'zh-CN' };   // 구글 번역 언어 코드
  const KEY = 'deokjil_lang';

  function detect() {
    let q = null;
    try { q = (new URLSearchParams(location.search).get('lang') || '').toLowerCase().slice(0, 2); } catch (e) {}
    if (q && LANGS[q]) { try { localStorage.setItem(KEY, q); } catch (e) {} return q; }
    try { const s = localStorage.getItem(KEY); if (s && LANGS[s]) return s; } catch (e) {}
    const nav = ((navigator.languages && navigator.languages[0]) || navigator.language || '').toLowerCase();
    if (nav.startsWith('ko')) return 'ko';
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (/^Asia\/(Seoul|Pyongyang)$/.test(tz)) return 'ko';
    if (/^Asia\/Tokyo$/.test(tz)) return 'ja';
    if (/^Asia\/(Shanghai|Chongqing|Chungking|Harbin|Urumqi|Kashgar|Hong_Kong|Macau|Taipei)$|^PRC$|^ROC$/.test(tz)) return 'zh';
    if (nav.startsWith('ja')) return 'ja';
    if (nav.startsWith('zh')) return 'zh';
    return 'en';
  }
  const lang = detect();
  const html = document.documentElement;
  html.lang = lang === 'zh' ? 'zh-CN' : lang;
  html.classList.add('lang-' + lang);

  // 주소에 ?lang= 붙이기 (다른 ?app=… 같은 값과 #해시는 그대로)
  function withLang(l, href) {
    const u = new URL(href || location.href);
    u.searchParams.set('lang', l);
    return u.pathname + u.search + u.hash;
  }
  try { if (new URLSearchParams(location.search).get('lang') !== lang) history.replaceState(history.state, '', withLang(lang)); } catch (e) {}

  /* ---------- 뼈대 사전: 한국어 → [en, ja, zh] ---------- */
  const D = {
    '덕질역': ['Deokjil Station', 'トクチル駅', '德吉站'],
    '버스·철도 덕질 기록소': ['A home for bus & rail fans', 'バス・鉄道オタクの記録所', '公交·铁路爱好者记录站'],
    '홈': ['Home', 'ホーム', '首页'], '글쓰기': ['Write', '投稿', '发帖'], '검색': ['Search', '検索', '搜索'], '길찾기': ['Directions', '経路検索', '路线查询'],
    '장터': ['Market', 'マーケット', '二手市场'], '출석': ['Check-in', '出席', '签到'], '덕질역 소개': ['About Deokjil', 'トクチル駅について', '关于德吉站'], '랜덤 글': ['Random post', 'ランダム投稿', '随机帖子'],
    '바로가기': ['Shortcuts', 'ショートカット', '快捷方式'], '알림': ['Notifications', '通知', '通知'], '쪽지': ['Messages', 'メッセージ', '私信'],
    '일본 전철': ['Japan Rail', '日本の鉄道', '日本铁路'], '항공': ['Aviation', '航空', '航空'], '교통카드 잔액': ['Transit card balance', '交通カード残高', '交通卡余额'], '앱 설치': ['Install app', 'アプリ', '安装应用'],
    '수도권 버스': ['Seoul-area buses', '首都圏バス', '首都圈公交'], '지하철 실시간': ['Live subway', '地下鉄リアルタイム', '地铁实时'], '전철 노선도': ['Subway map', '路線図', '地铁线路图'],
    '편성정보': ['Train sets', '編成情報', '编组信息'], '덕질호 승차권': ['Deokjil Express tickets', 'トクチル号乗車券', '德吉号车票'], '덕질전송': ['Deokjil Send', 'トクチル転送', '德吉传送'],
    '할 일': ['To-do', 'やること', '待办'], '발차 알람': ['Departure alarm', '発車アラーム', '发车闹钟'], '디스코드 관리': ['Discord panel', 'Discord管理', 'Discord管理'], '덕톡': ['DeokTalk', 'ドクトーク', '德聊'],
    '스탬프 랠리': ['Stamp rally', 'スタンプラリー', '集章活动'], '덕력 검정': ['Fan exam', 'オタク検定', '爱好者考试'], '철BTI': ['Rail-BTI', '鉄BTI', '铁BTI'], '방명록': ['Guestbook', 'ゲストブック', '留言簿'],
    '상점': ['Shop', 'ショップ', '商店'], '등급': ['Ranks', 'ランク', '等级'], '노선도': ['My route map', 'マイ路線図', '我的线路图'], '덕후 도구': ['Fan tools', 'オタクツール', '爱好者工具'],
    '사진 갤러리': ['Photo gallery', '写真ギャラリー', '照片库'], '게임': ['Games', 'ゲーム', '游戏'], '링크': ['Links', 'リンク', '链接'], '소개': ['About', '紹介', '介绍'], '문의': ['Contact', 'お問い合わせ', '咨询'],
    '운영정책': ['Policy', '運営ポリシー', '运营政策'], '디스코드': ['Discord', 'Discord', 'Discord'],
    '로그인': ['Log in', 'ログイン', '登录'], '회원가입': ['Sign up', '会員登録', '注册'], '로그아웃': ['Log out', 'ログアウト', '退出'], '내 정보': ['My account', 'マイページ', '我的信息'],
    '글 검색 ( / )': ['Search posts ( / )', '投稿を検索 ( / )', '搜索帖子 ( / )'], '글 검색': ['Search posts', '投稿を検索', '搜索帖子'], '서버': ['Server', 'サーバー', '服务器'],
    '서버 시각 (한국 시간)': ['Server time (Korea)', 'サーバー時刻（韓国時間）', '服务器时间（韩国时间）'],
    '메뉴 열기': ['Open menu', 'メニューを開く', '打开菜单'], '덕질역 메뉴': ['Deokjil menu', 'メニュー', '菜单'], '메뉴': ['Menu', 'メニュー', '菜单'], '게시판': ['Boards', '掲示板', '版块'],
    '어두운 모드': ['Dark mode', 'ダークモード', '深色模式'], '덕질역 홈': ['Deokjil home', 'ホーム', '首页'],
    '덕질역 첫 화면': ['Deokjil start page', 'トップページ', '首页'], '글 모음': ['All posts', '投稿一覧', '帖子合集'], '서울교덕 포트폴리오': ['Seoulgyoduck portfolio', 'ソウルギョドク ポートフォリオ', '首尔教德 作品集'],
    'RSS 구독': ['RSS feed', 'RSS購読', 'RSS订阅'], '개인정보처리방침': ['Privacy policy', 'プライバシーポリシー', '隐私政策'], '운영진 서울교덕 · 지철덕': ['Run by Seoulgyoduck · Jicheoldeok', '運営 ソウルギョドク・ジチョルドク', '运营 首尔教德·地铁德'],
    '불러오는 중…': ['Loading…', '読み込み中…', '加载中…'], '교통 · 덕질 방면 열차 타는곳': ['Trains for Transit · Fandom', '交通・オタク方面 のりば', '交通·爱好 方向 乘车处'], '덕질 방면 열차 타는곳': ['Trains for Fandom', 'オタク方面 のりば', '爱好方向 乘车处'],
    '언어': ['Language', '言語', '语言'],
    // 첫 화면(index.html) — 낱말마다 쪼개 움직이는 글이라 구글 번역 대신 직접
    '버스와 철도를 좋아하는 사람들의 기록소': ['A home for people who love buses and trains', 'バスと鉄道が好きな人たちの記録所', '热爱公交与铁路的人们的记录站'],
    '덕질역은 {교통을 좋아하는 사람들}이 모여 {탑승기와 사진, 이야기}를 남기는 곳이에요. 누구나 읽을 수 있고, 회원이 되면 글·댓글·공감·쪽지·장터까지 함께해요.': [
      'Deokjil Station is where {transit lovers} gather to share {ride reports, photos and stories.} Anyone can read; members can post, comment, like, message and trade.',
      'トクチル駅は{交通好き}が集まって{乗車記や写真、話}を残す場所です。誰でも読めて、会員になると投稿・コメント・いいね・メッセージ・マーケットまで楽しめます。',
      '德吉站是{交通爱好者}聚在一起分享{乘车记、照片和故事}的地方。任何人都可以阅读，成为会员后还能发帖、评论、点赞、私信和交易。'],
    '← 뒤로가기': ['← Back', '← 戻る', '← 返回'], '이렇게 써요': ['How it works', '使い方', '使用方法'], '기능': ['Features', '機能', '功能'], '운영진': ['Team', '運営', '运营团队'], '시작하기': ['Get started', 'はじめる', '开始使用'],
  };
  const idx = { en: 0, ja: 1, zh: 2 }[lang];
  function t(s) { if (lang === 'ko' || s == null) return s; const v = D[String(s).trim()]; return v ? v[idx] : s; }

  // 글자 한 덩어리 번역: 통째로 → 앞의 이모지·기호를 떼고
  const PRE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N})]*)$/su;
  function tr(text) {
    const s = text.trim(); if (!s) return null;
    if (D[s]) return text.replace(s, D[s][idx]);
    const m = s.match(PRE); if (m && m[2] && D[m[2]]) return text.replace(m[2], D[m[2]][idx]);
    return null;
  }
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function apply(root) {
    if (lang === 'ko' || !root) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const todo = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) { const v = tr(n.nodeValue); if (v != null && v !== n.nodeValue) todo.push([n, v]); }
    todo.forEach(([n, v]) => { n.nodeValue = v; const p = n.parentElement; if (p) p.setAttribute('translate', 'no'); });
    const els = root.querySelectorAll ? [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')] : [];
    els.forEach(el => ATTRS.forEach(a => { const v = el.getAttribute && el.getAttribute(a); if (v) { const x = tr(v); if (x != null && x !== v) el.setAttribute(a, x); } }));
  }
  const ZONES = ['.site-head', '#drawer', '.mbar', '.site-foot', '.sign-wrap', '.loading', 'header.nav'];
  let busy = false;
  function applyAll() { if (busy) return; busy = true; try { ZONES.forEach(z => document.querySelectorAll(z).forEach(apply)); } finally { busy = false; } }

  /* ---------- 구글 웹사이트 번역 (본문) ---------- */
  function setCookie(v) {
    const exp = v ? '' : ';expires=Thu, 01 Jan 1970 00:00:00 GMT';
    const host = location.hostname, parts = host.split('.');
    const doms = ['', host, parts.length > 1 ? '.' + parts.slice(-2).join('.') : ''];
    doms.forEach(d => { document.cookie = 'googtrans=' + (v || '') + ';path=/' + (d ? ';domain=' + d : '') + exp; });
  }
  function startGoogle() {
    if (lang === 'ko') { if (/googtrans=/.test(document.cookie)) setCookie(''); return; }
    setCookie('/ko/' + GT[lang]);
    const box = document.createElement('div'); box.id = 'gtEl'; box.style.display = 'none'; document.body.appendChild(box);
    window.__deokjilGT = function () {
      try { new google.translate.TranslateElement({ pageLanguage: 'ko', includedLanguages: 'en,ja,zh-CN', autoDisplay: false }, 'gtEl'); } catch (e) {}
    };
    const s = document.createElement('script');
    s.src = 'https://translate.google.com/translate_a/element.js?cb=__deokjilGT'; s.async = true;
    s.onerror = () => html.classList.add('gt-fail');
    document.head.appendChild(s);
  }
  // 구글 번역 띠·말풍선 숨김
  const st = document.createElement('style');
  st.textContent = 'iframe.skiptranslate,.goog-te-banner-frame,#goog-gt-tt,.goog-te-balloon-frame,.goog-tooltip,.VIpgJd-ZVi9od-ORHb-OEVmcd,.VIpgJd-ZVi9od-aZ2wEe-wOHMyf,.VIpgJd-yAWNEb-L7lbkb{display:none!important}body{top:0!important;position:static!important}.goog-text-highlight,font[style]{background:none!important;box-shadow:none!important}'
    + '.site-top .lang-pick{order:7;flex:none}.lang-pick{position:relative;display:inline-flex}.lang-pick select{appearance:none;-webkit-appearance:none;border:1px solid var(--line,#d1d6db);background:transparent;color:inherit;border-radius:999px;padding:4px 8px 4px 26px;font:inherit;font-size:13px;cursor:pointer;max-width:110px}.lang-pick::before{content:"🌐";position:absolute;left:8px;top:50%;transform:translateY(-50%);font-size:13px;pointer-events:none}'
    + '@media (max-width:760px){.site-top .lang-pick select{width:34px;padding:4px;color:transparent}.site-top .lang-pick select option{color:#111}.site-top .lang-pick::before{left:9px}}';
  document.head.appendChild(st);

  /* ---------- 언어 고르기 ---------- */
  function picker(cls) {
    const w = document.createElement('label'); w.className = 'lang-pick ' + (cls || ''); w.setAttribute('translate', 'no'); w.title = t('언어') + ' / Language';
    w.innerHTML = `<select aria-label="Language">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === lang ? ' selected' : ''}>${v}</option>`).join('')}</select>`;
    w.querySelector('select').addEventListener('change', e => set(e.target.value));
    return w;
  }
  function set(l) {
    if (!LANGS[l]) return;
    try { localStorage.setItem(KEY, l); } catch (e) {}
    setCookie(l === 'ko' ? '' : '/ko/' + GT[l]);
    location.replace(withLang(l));
  }

  function boot() {
    // 번역하면 안 되는 곳
    document.querySelectorAll('.st-name, .site-title, .dr-head b, #srvClock .srv-t').forEach(e => e.setAttribute('translate', 'no'));
    const top = document.querySelector('.site-top'), theme = document.getElementById('themeBtn');
    if (top && !top.querySelector('.lang-pick')) top.insertBefore(picker('lp-top'), theme || null);
    const nl = document.querySelector('header.nav .nav-links');   // 첫 화면
    if (nl && !nl.querySelector('.lang-pick')) nl.insertBefore(picker('lp-top'), nl.lastElementChild);
    const foot = document.querySelector('.site-foot');
    if (foot && !foot.querySelector('.lang-pick')) { const d = document.createElement('div'); d.appendChild(picker('lp-foot')); foot.appendChild(d); }
    applyAll();
    if (lang !== 'ko') {
      const mo = new MutationObserver(() => { if (!busy) requestAnimationFrame(applyAll); });
      ZONES.forEach(z => document.querySelectorAll(z).forEach(el => mo.observe(el, { childList: true, subtree: true })));
      // .mbar 처럼 나중에 생기는 칸
      new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && ZONES.some(z => n.matches && n.matches(z))))) { applyAll(); ZONES.forEach(z => document.querySelectorAll(z).forEach(el => mo.observe(el, { childList: true, subtree: true }))); } })
        .observe(document.body, { childList: true });
    }
    startGoogle();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.I18n = { lang, LANGS, t, apply, set, withLang, picker };
})();
