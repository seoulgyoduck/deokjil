/* 덕질역 모바일 앱 화면 (window.AppShell)
   - 휴대폰(760px 이하)이나 설치한 앱(안드로이드 앱 ?app=android, 홈 화면에 추가한 PWA)에서 html.mui
   - 설치한 앱이면 html.app 도 (당겨서 새로고침·앱 업데이트 안내)
   - 하단 플로팅바: TABS만 고치면 됨 (아이콘은 ICON의 SVG 경로)
   화면 내용은 웹사이트와 같아서, 사이트를 고치면 앱도 바로 바뀌어요(스토어 재심사 없음).
   앱 껍데기(android/) 자체를 바꿔야 할 때만 data/app.json 의 android.code 를 올려 "앱 업데이트" 안내를 띄움. */
(function () {
  'use strict';
  const html = document.documentElement;
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- 어디서 열었나 ---------- */
  const qs = new URLSearchParams(location.search);
  if (qs.get('app')) { store.set('deokjil_app', { os: qs.get('app'), v: +qs.get('v') || 1 }); }
  const APP = store.get('deokjil_app', null);
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const isApp = !!APP || standalone();
  const narrow = () => window.matchMedia('(max-width: 760px)').matches;
  const setMode = () => { html.classList.toggle('mui', isApp || narrow()); };
  html.classList.toggle('app', isApp);
  if (APP) html.classList.add('app-' + APP.os);
  setMode();
  if (window.matchMedia) matchMedia('(max-width: 760px)').addEventListener('change', setMode);

  /* ---------- 하단 플로팅바 ---------- */
  const ICON = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    write: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    trip: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  };
  const TABS = [
    { id: 'home', label: '홈', href: '#/', on: p => !p || p === 'home' },
    { id: 'write', label: '글쓰기', href: '#/write', on: p => p === 'write' || p === 'edit' },
    { id: 'search', label: '검색', sheet: true, on: p => p === 'search' || p === 'tag' },
    { id: 'trip', label: '길찾기', href: '#/trip', on: p => p === 'trip' },
  ];
  const svg = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg>`;
  const routeName = () => location.hash.replace(/^#\/?/, '').split('/')[0];
  const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch (e) {} };

  let bar;
  function buildBar() {
    bar = document.createElement('nav');
    bar.className = 'mbar'; bar.id = 'mBar'; bar.setAttribute('aria-label', '빠른 메뉴'); bar.setAttribute('data-nosnippet', '');
    bar.innerHTML = TABS.map(t => t.sheet
      ? `<button type="button" class="mb-i" data-t="${t.id}">${svg(t.id)}<span>${t.label}</span></button>`
      : `<a class="mb-i" data-t="${t.id}" href="${t.href}">${svg(t.id)}<span>${t.label}</span></a>`).join('');
    document.body.appendChild(bar);
    bar.addEventListener('click', e => {
      const b = e.target.closest('.mb-i'); if (!b) return;
      buzz();
      const t = TABS.find(x => x.id === b.dataset.t);
      if (t.sheet) { e.preventDefault(); openSearch(); return; }
      // 지금 화면의 탭을 다시 누르면 맨 위로
      if (t.on(routeName())) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    });
    mark();
  }
  function mark() {
    if (!bar) return;
    const p = routeName();
    bar.querySelectorAll('.mb-i').forEach(b => { const on = TABS.find(x => x.id === b.dataset.t).on(p); b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    // 화면을 다 쓰는 곳(운전 시뮬레이터)에서는 숨김
    html.classList.toggle('mbar-off', /^games$/.test(p) && /subway/.test(location.hash));
  }

  /* 내려 읽을 땐 숨기고, 올리면 다시 */
  let lastY = 0, hidden = false;
  function onScroll() {
    const y = window.scrollY, d = y - lastY;
    if (Math.abs(d) < 6) return;
    const h = d > 0 && y > 120;
    if (h !== hidden) { hidden = h; html.classList.toggle('mbar-hide', h); }
    lastY = y;
  }
  // 글자를 입력하는 동안(키보드가 올라오면) 숨김
  document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [contenteditable="true"], select')) html.classList.add('mbar-kb'); });
  document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!a || !a.matches || !a.matches('input, textarea, [contenteditable="true"], select')) html.classList.remove('mbar-kb'); }, 60));

  /* ---------- 검색 시트 ---------- */
  const REC = 'deokjil_search_recent';
  const QUICK = [
    ['🚌', '버스 노선·정류장', '#/bus'], ['🗺', '전철 노선도', '#/metro/map'], ['🚇', '지하철 실시간', '#/metro'], ['📸', '사진 갤러리', '#/showcase'], ['✈️', '항공·비행기', '#/air'],
  ];
  let sheet;
  function openSearch() {
    if (sheet) { closeSearch(); return; }
    sheet = document.createElement('div');
    sheet.className = 'msheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', '검색');
    const rec = store.get(REC, []);
    sheet.innerHTML = `<div class="ms-scrim"></div><div class="ms-box">
      <div class="ms-grip" aria-hidden="true"></div>
      <form class="ms-form" role="search">${svg('search')}<input type="search" name="q" placeholder="글·태그 검색 (#태그)" maxlength="40" enterkeyhint="search" autocomplete="off"><button type="button" class="ms-x" aria-label="닫기">취소</button></form>
      ${rec.length ? `<div class="ms-sec"><b>최근 검색</b><button type="button" class="ms-clr">지우기</button></div><div class="ms-chips">${rec.map(q => `<button type="button" class="ms-chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : ''}
      <div class="ms-sec"><b>바로 찾기</b></div>
      <div class="ms-quick">${QUICK.map(([i, n, h]) => `<a href="${h}"><span>${i}</span>${n}</a>`).join('')}</div>
    </div>`;
    document.body.appendChild(sheet);
    html.classList.add('msheet-open');
    const inp = sheet.querySelector('input');
    requestAnimationFrame(() => { sheet.classList.add('on'); inp.focus(); });
    const go = q => {
      q = String(q || '').trim(); if (!q) return;
      store.set(REC, [q, ...store.get(REC, []).filter(x => x !== q)].slice(0, 10));
      closeSearch();
      location.hash = q[0] === '#' && q.length > 1 ? '#/tag/' + encodeURIComponent(q.slice(1)) : '#/search/' + encodeURIComponent(q);
    };
    sheet.querySelector('form').onsubmit = e => { e.preventDefault(); go(inp.value); };
    sheet.querySelector('.ms-x').onclick = closeSearch;
    sheet.querySelector('.ms-scrim').onclick = closeSearch;
    sheet.querySelectorAll('.ms-chip').forEach(b => b.onclick = () => go(b.dataset.q));
    const clr = sheet.querySelector('.ms-clr'); if (clr) clr.onclick = () => { store.set(REC, []); closeSearch(); openSearch(); };
    sheet.querySelectorAll('.ms-quick a').forEach(a => a.addEventListener('click', closeSearch));
    // 아래로 끌어서 닫기
    const box = sheet.querySelector('.ms-box'); let y0 = null;
    box.addEventListener('touchstart', e => { if (e.target.closest('input')) return; y0 = e.touches[0].clientY; }, { passive: true });
    box.addEventListener('touchmove', e => { if (y0 == null) return; const d = Math.max(0, e.touches[0].clientY - y0); box.style.transform = `translateY(${d}px)`; }, { passive: true });
    box.addEventListener('touchend', e => { if (y0 == null) return; const d = e.changedTouches[0].clientY - y0; y0 = null; box.style.transform = ''; if (d > 90) closeSearch(); });
  }
  function closeSearch() {
    if (!sheet) return;
    const s = sheet; sheet = null;
    s.classList.remove('on'); html.classList.remove('msheet-open');
    setTimeout(() => s.remove(), 220);
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) closeSearch(); });
  window.addEventListener('hashchange', closeSearch);

  /* ---------- 당겨서 새로고침 (설치한 앱) ---------- */
  function bindPull() {
    const ind = document.createElement('div');
    ind.className = 'mpull'; ind.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>';
    document.body.appendChild(ind);
    let y0 = null, d = 0;
    const blocked = t => t.closest && t.closest('.leaflet-container, .mm-map, .mm-wrap, svg, canvas, .msheet, input, textarea, [contenteditable="true"], .dlg, #tree');
    document.addEventListener('touchstart', e => { if (window.scrollY > 0 || e.touches.length > 1 || blocked(e.target) || document.body.classList.contains('menu-open')) { y0 = null; return; } y0 = e.touches[0].clientY; d = 0; }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (y0 == null) return;
      d = e.touches[0].clientY - y0;
      if (d <= 0 || window.scrollY > 0) { ind.style.transform = ''; ind.classList.remove('vis'); return; }
      const k = Math.min(d, 140);
      ind.classList.add('vis'); ind.classList.toggle('ready', k > 80);
      ind.style.transform = `translate(-50%, ${k * 0.6}px) rotate(${k * 2.4}deg)`;
    }, { passive: true });
    document.addEventListener('touchend', () => {
      if (y0 == null) return;
      y0 = null;
      if (d > 80 && window.scrollY <= 0) {
        buzz(); ind.classList.add('spin');
        window.dispatchEvent(new HashChangeEvent('hashchange'));   // app.js의 route()를 다시 불러 화면을 새로
        setTimeout(() => { ind.classList.remove('vis', 'ready', 'spin'); ind.style.transform = ''; }, 700);
      } else { ind.classList.remove('vis', 'ready'); ind.style.transform = ''; }
    });
  }

  /* ---------- 화면 바뀔 때 부드럽게 ---------- */
  function pageIn() {
    const c = document.getElementById('content'); if (!c) return;
    c.classList.remove('pg-in'); void c.offsetWidth; c.classList.add('pg-in');
  }

  /* ---------- 업데이트 ---------- */
  // 사이트(웹) 업데이트: 새 서비스 워커가 자리 잡으면 알려 줌
  function bindSw() {
    if (!('serviceWorker' in navigator)) return;
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had) { had = true; return; }
      toast('✨ 새 버전이 준비됐어요', '새로고침', () => location.reload());
    });
    // 앱을 오래 뒤에 두었다가 다시 열면 새 버전 확인
    let away = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { away = Date.now(); return; }
      if (away && Date.now() - away > 10 * 60000) navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
    });
  }
  // 앱 껍데기 업데이트: data/app.json 의 버전보다 낮으면 안내 (하루 한 번)
  async function checkShell() {
    if (!APP || APP.os !== 'android') return;
    try {
      const j = await (await fetch('data/app.json', { cache: 'no-store' })).json();
      const a = j.android || {}; if (!a.code || APP.v >= a.code) return;
      const k = 'deokjil_app_nag', today = new Date().toDateString();
      if (store.get(k, '') === today && !a.force) return;
      store.set(k, today);
      toast(`📲 덕질역 앱 ${esc(a.version)} 업데이트가 있어요`, '받기', () => { location.href = a.play || a.apk || '#/app'; }, !!a.force);
    } catch (e) {}
  }
  function toast(msg, act, fn, stay) {
    const t = document.createElement('div');
    t.className = 'mtoast'; t.innerHTML = `<span>${msg}</span>${act ? `<button type="button">${esc(act)}</button>` : ''}`;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('on'));
    const close = () => { t.classList.remove('on'); setTimeout(() => t.remove(), 250); };
    if (act) t.querySelector('button').onclick = () => { close(); fn && fn(); };
    if (!stay) setTimeout(close, 8000);
  }

  /* ---------- 앱 설치 화면 (#/app) ---------- */
  let promptEv = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEv = e; const b = document.getElementById('apPwa'); if (b) b.hidden = false; });
  async function view(content) {
    let j = {}; try { j = await (await fetch('data/app.json', { cache: 'no-store' })).json(); } catch (e) {}
    const a = j.android || {};
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const android = /Android/.test(navigator.userAgent);
    content.innerHTML = `<div class="ap">
      <div class="ap-hero"><img src="images/icon-192.png" alt=""><div><h2>덕질역 앱</h2><p>버스·철도 덕질을 주머니 속에. ${isApp ? '<span class="ap-on">지금 앱으로 보고 있어요</span>' : ''}</p></div></div>
      <div class="ap-feat">
        <div><b>🧭 하단 바로가기</b>홈·글쓰기·검색·길찾기를 엄지로</div>
        <div><b>🔔 알림</b>댓글·쪽지·막차·발차 알람</div>
        <div><b>⚡ 늘 최신</b>앱을 다시 받지 않아도 새 기능이 바로</div>
        <div><b>📍 내 위치</b>길찾기·스탬프 랠리</div>
      </div>
      <div class="ap-cards">
        <div class="ap-card"><h3>🤖 안드로이드</h3>
          ${a.play ? `<p>구글 플레이에서 받으세요.</p><a class="btn primary" href="${esc(a.play)}" target="_blank" rel="noopener">Google Play에서 받기</a>` : `<p>설치 파일(APK)을 받아 열면 설치돼요. 처음이면 '출처를 알 수 없는 앱 설치'를 허용해 주세요.</p>`}
          ${a.apk ? `<a class="btn ${a.play ? '' : 'primary'}" href="${esc(a.apk)}" download style="margin-top:8px">⬇ APK 받기 · v${esc(a.version || '')}${a.size ? ' · ' + esc(a.size) : ''}</a>` : ''}
          <p style="margin:10px 0 0;font-size:12px">안드로이드 5.0 이상 · 크롬 필요</p>
        </div>
        <div class="ap-card"><h3>🍎 아이폰·아이패드</h3>
          <ol><li>사파리로 <b>deokjil.xyz</b>를 열고</li><li>아래 <b>공유 버튼</b>(□↑)을 누른 뒤</li><li><b>홈 화면에 추가</b>를 누르면 끝!</li></ol>
          ${ios ? '<p style="margin:0;font-size:12px">홈 화면에서 열면 주소창 없이 앱처럼 열려요.</p>' : ''}
        </div>
        <div class="ap-card"><h3>💻 컴퓨터·기타</h3><p>크롬·엣지에서 바로 설치할 수 있어요.</p>
          <button type="button" class="btn ${android || ios ? '' : 'primary'}" id="apPwa" ${promptEv ? '' : 'hidden'}>📲 이 브라우저에 설치</button>
          ${promptEv ? '' : '<p style="margin:0;font-size:12px">주소창 오른쪽의 설치(⊕) 버튼을 눌러도 돼요.</p>'}
        </div>
      </div>
    </div>`;
    const b = document.getElementById('apPwa');
    if (b) b.onclick = async () => { if (!promptEv) return; promptEv.prompt(); try { await promptEv.userChoice; } catch (e) {} promptEv = null; b.hidden = true; };
  }

  /* ---------- 시작 ---------- */
  function start() {
    buildBar();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('hashchange', () => { mark(); hidden = false; html.classList.remove('mbar-hide'); if (html.classList.contains('mui')) pageIn(); });
    if (isApp) bindPull();
    bindSw();
    checkShell();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.AppShell = { isApp, openSearch, toast, TABS, view };
})();
