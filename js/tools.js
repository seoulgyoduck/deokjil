/* ==========================================================
   tools.js — 덕후 도구 (#/tools): 역 이름 퀴즈 · 탑승 통계 · 역 페이지(#/station/역이름) · 홈의 '이달의 글'
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, A = window.API, K = window.Common;
  const esc = K.esc;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null;
  const main = () => X.content;
  const DAY = 864e5;
  const ROUTES = ['tools', 'quiz', 'stats', 'station'];
  const handles = p => ROUTES.includes(p);
  const meNow = () => (A.isMember && A.isMember() ? A.me() : null);
  const setTitle = t => X.setAddr('', t);
  const head = (t, sub) => `<h2 class="page-title">${esc(t)}</h2>${sub ? `<div style="margin:-4px 0 10px;color:var(--ink2)">${sub}</div>` : ''}`;
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  /* ---------- 홈: 이달의 글 ---------- */
  function afterHome(posts) {
    const col = main() && main().querySelector('.cols > div:last-child');
    if (!col) return;
    const since = Date.now() - 30 * DAY;
    const list = (posts || []).filter(p => new Date(p.created).getTime() >= since)
      .map(p => ({ p, score: (p.likes || 0) * 2 + (p.views || 0) }))
      .sort((a, b) => b.score - a.score).slice(0, 5);
    if (!list.length) return;
    col.insertAdjacentHTML('beforeend', `<div class="sub-title"><span>이달의 글 (최근 30일)</span></div>
      <div class="panel sunken" style="padding:6px 8px">${list.map((x, i) => `<div>${i + 1}. <a href="#/post/${esc(x.p.id)}">${esc(x.p.title)}</a> <small>(공감 ${x.p.likes || 0} · 조회 ${x.p.views || 0})</small></div>`).join('')}</div>`);
  }

  /* ---------- 덕후 도구 ---------- */
  function viewTools() {
    setTitle('덕후 도구');
    main().innerHTML = `${head('덕후 도구', '덕질할 때 쓰는 작은 도구들이에요.')}
      <div class="tool-grid">
        <a href="#/showcase"><b>📸 사진 갤러리</b><br><small>올린 사진과 글 속 사진을 한곳에서 봐요.</small></a>
        <a href="#/quiz"><b>🚉 역 이름 퀴즈</b><br><small>초성 힌트로 역 이름 맞히기 (10문제)</small></a>
        <a href="#/stats"><b>📊 탑승 통계</b><br><small>내 노선도 기록으로 보는 탑승 현황</small></a>
      </div>
      <div class="sub-title"><span>역 찾기</span></div>
      <form id="stFind" class="feat-row"><input class="input" name="q" placeholder="역 이름 (예: 신사)" maxlength="30" style="flex:1;min-width:160px" aria-label="역 이름"><button class="btn primary" type="submit">찾기</button></form>`;
    $('#stFind').onsubmit = e => { e.preventDefault(); const v = e.target.q.value.trim(); if (v) location.hash = '#/station/' + encodeURIComponent(v); };
  }

  /* 역 이름 퀴즈: 초성 + 글자 수 힌트 */
  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const choseong = s => [...String(s)].map(ch => { const c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c <= 11171 ? CHO[Math.floor(c / 588)] : ch; }).join('');
  let quiz = null;
  async function ensureStations() {
    if (window.STATION_DATA) return;
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'js/stations.js';
      s.onload = res;
      s.onerror = () => rej(new Error('역 데이터를 불러오지 못했어요.'));
      document.head.appendChild(s);
    });
  }
  function stationNames() {
    const D = window.STATION_DATA || {};
    const rows = Object.values(D.urban || {});
    return [...new Set(rows.flat().map(x => x && String(x[0]).replace(/역$/, '')))].filter(n => /^[가-힣]{2,6}$/.test(n));
  }
  function startQuiz() {
    const pool = stationNames();
    const list = [];
    for (let i = 0; i < 10 && pool.length >= 4; i++) {
      const ans = pool[Math.floor(Math.random() * pool.length)];
      const hint = choseong(ans);
      const opts = new Set([ans]);
      let guard = 0;
      while (opts.size < 4 && guard++ < 800) {
        const d = pool[Math.floor(Math.random() * pool.length)];
        if (choseong(d) !== hint && (guard < 400 ? d.length === ans.length : true)) opts.add(d);
      }
      list.push({ ans, hint, len: ans.length, opts: shuffle([...opts]) });
    }
    quiz = { list, i: 0, score: 0, locked: false };
    renderQ();
  }
  function renderQ() {
    const q = quiz.list[quiz.i];
    main().innerHTML = `${head('역 이름 퀴즈', `${quiz.i + 1} / ${quiz.list.length} 문제 · 맞힌 개수 ${quiz.score}`)}
      <div class="quiz-box">
        <div>초성과 글자 수에 맞는 역 이름을 고르세요.</div>
        <div class="quiz-hint" aria-label="초성 ${esc(q.hint)}">${esc(q.hint)} <small style="font-size:14px;letter-spacing:0;color:var(--txt2)">(${q.len}글자)</small></div>
        <div class="quiz-opts">${q.opts.map(o => `<button class="btn" type="button" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>
        <div id="qFb" style="margin-top:10px;min-height:1.6em"></div>
      </div>`;
    main().querySelectorAll('[data-v]').forEach(b => {
      b.onclick = () => {
        if (quiz.locked) return;
        quiz.locked = true;
        const ok = b.dataset.v === q.ans;
        if (ok) quiz.score++;
        main().querySelectorAll('[data-v]').forEach(x => { x.disabled = true; if (x.dataset.v === q.ans) x.classList.add('right'); });
        if (!ok) b.classList.add('wrong');
        const last = quiz.i + 1 >= quiz.list.length;
        $('#qFb').innerHTML = `${ok ? '<b>맞았어요!</b>' : `<b>아쉬워요.</b> 정답은 ${esc(q.ans)}역이에요.`} <button class="btn sm primary" type="button" id="qNext">${last ? '결과 보기' : '다음 문제'}</button>`;
        $('#qNext').onclick = () => { quiz.i++; quiz.locked = false; if (quiz.i < quiz.list.length) renderQ(); else renderResult(); };
      };
    });
  }
  function renderResult() {
    const n = quiz.list.length, s = quiz.score;
    main().innerHTML = `${head('역 이름 퀴즈 결과')}
      <div class="quiz-box"><div style="font-size:18px;font-weight:700">${n}문제 중 ${s}개 맞혔어요.</div>
      <p>${s === n ? '완벽해요! 노선도 전문가 인증.' : s >= n / 2 ? '꽤 잘 아시네요. 한 번 더 도전해 보세요.' : '역 이름은 노선도를 보면서 외우면 더 잘 기억나요.'}</p>
      <div class="feat-row"><button class="btn primary" type="button" id="qAgain">다시 풀기</button> <a class="btn" href="#/tools">도구 목록</a></div></div>`;
    $('#qAgain').onclick = () => viewQuiz();
  }
  async function viewQuiz() {
    setTitle('역 이름 퀴즈');
    main().innerHTML = '<div class="loading">문제 만드는 중…</div>';
    try { await ensureStations(); } catch (e) { main().innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
    startQuiz();
  }

  /* 탑승 통계: 내 노선도 기록 기준 */
  async function viewStats() {
    setTitle('탑승 통계');
    const me = meNow();
    if (!me) { main().innerHTML = `${head('탑승 통계')}<div class="msg info">로그인하면 내 노선도 기록으로 탑승 통계를 볼 수 있어요.</div><button class="btn primary" type="button" onclick="Member.open('login')">🔑 로그인</button>`; return; }
    let trips = [];
    try { trips = await A.trips(); } catch (e) { main().innerHTML = `${head('탑승 통계')}<div class="msg err">${esc(e.message)}</div>`; return; }
    const year = String(new Date().getFullYear());
    const legs = trips.flatMap(t => (t.legs || []).map(l => Object.assign({}, l, { date: t.date })));
    const yearTrips = trips.filter(t => String(t.date || '').startsWith(year)).length;
    const yearLegs = legs.filter(l => String(l.date || '').startsWith(year)).length;
    const st = {};
    legs.forEach(l => [l.from, l.to].forEach(n => { if (n) st[n] = (st[n] || 0) + 1; }));
    const top = Object.entries(st).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const modes = { bus: 0, train: 0, line: 0 };
    legs.forEach(l => { if (l.mode in modes) modes[l.mode]++; });
    main().innerHTML = `${head('탑승 통계', `${esc(me.nick)}님의 노선도 기록 기준이에요.`)}
      <div class="feat-tiles">
        <div class="feat-tile"><b>${trips.length}</b><small>전체 여정</small></div>
        <div class="feat-tile"><b>${yearTrips}</b><small>${year}년 여정</small></div>
        <div class="feat-tile"><b>${legs.length}</b><small>전체 구간 (환승 포함)</small></div>
        <div class="feat-tile"><b>${Object.keys(st).length}</b><small>다녀온 역·정류장</small></div>
        <div class="feat-tile"><b>${yearLegs}</b><small>${year}년 구간</small></div>
      </div>
      ${!trips.length ? '<div class="empty">아직 기록이 없어요. <a href="#/mymap">나의 노선도</a>에서 여정을 기록해 보세요.</div>' : `
      <div class="sub-title"><span>자주 간 역·정류장 TOP 10</span></div>
      <table class="tbl"><thead><tr><th style="width:60px">순위</th><th>이름</th><th style="width:80px">횟수</th></tr></thead><tbody>${top.map(([n, c], i) => `<tr><td class="c">${i + 1}</td><td><a href="#/station/${encodeURIComponent(n)}">${esc(n)}</a></td><td class="c">${c}</td></tr>`).join('')}</tbody></table>
      <div class="sub-title"><span>이동 수단별 구간</span></div>
      <table class="tbl"><tbody><tr><td>버스</td><td class="c" style="width:90px">${modes.bus}</td></tr><tr><td>열차</td><td class="c">${modes.train}</td></tr><tr><td>지하철·노선</td><td class="c">${modes.line}</td></tr></tbody></table>`}`;
  }

  /* 역 페이지: 이 역이 나온 글 + 내 이동 기록 */
  const postRows = list => `<table class="tbl"><thead><tr><th>제목</th><th style="width:100px">작성자</th><th style="width:70px">조회</th></tr></thead><tbody>${list.map(p => `<tr><td><a href="#/post/${esc(p.id)}">${esc(p.title)}</a></td><td class="c">${esc(p.author || '')}</td><td class="c">${p.views || 0}</td></tr>`).join('')}</tbody></table>`;
  async function viewStation(name) {
    name = String(name || '').trim();
    const key = name.length > 1 ? name.replace(/역$/, '') : name;
    setTitle(name ? name + '역' : '역 찾기');
    if (!name) { main().innerHTML = `${head('역 찾기')}<div class="msg info">역 이름을 넣어 주세요. <a href="#/tools">덕후 도구</a></div>`; return; }
    const posts = (await A.listPosts()).filter(p => `${p.title} ${p.body || ''}`.includes(key)).slice(0, 40);
    const me = meNow();
    let trips = [];
    if (me) { try { trips = await A.trips(); } catch (e) {} }
    const mine = trips.filter(t => (t.legs || []).some(l => l.from === key || l.to === key || l.from === name || l.to === name));
    main().innerHTML = `${head(key + '역', '이 역이 나온 글과 내 이동 기록을 모아 봤어요.')}
      <form id="stAgain" class="feat-row" style="margin-bottom:8px"><input class="input" name="q" value="${esc(name)}" maxlength="30" aria-label="다른 역 찾기" style="min-width:160px"><button class="btn" type="submit">다른 역 찾기</button></form>
      <div class="sub-title"><span>이 역이 나온 글 (${posts.length})</span></div>
      ${posts.length ? postRows(posts) : '<div class="empty">아직 이 역을 언급한 글이 없어요.</div>'}
      <div class="sub-title"><span>내 이동 기록 (${mine.length})</span></div>
      ${!me ? '<div class="msg info"><a href="#/me">로그인</a>하면 내 이동 기록이 보여요.</div>'
        : mine.length ? `<table class="tbl"><thead><tr><th style="width:110px">날짜</th><th>구간</th></tr></thead><tbody>${mine.map(t => `<tr><td class="c">${esc(t.date || '')}</td><td>${(t.legs || []).map(l => `${esc(l.from)} → ${esc(l.to)}`).join(' · ')}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">이 역을 지나간 기록이 아직 없어요.</div>'}`;
    $('#stAgain').onsubmit = e => { e.preventDefault(); const v = e.target.q.value.trim(); if (v) location.hash = '#/station/' + encodeURIComponent(v); };
  }

  async function route(p, a, b) {
    if (p === 'tools') return viewTools();
    if (p === 'quiz') return viewQuiz();
    if (p === 'stats') return viewStats();
    if (p === 'station') return viewStation(a || b || '');
  }

  window.Tools = { init: ctx => { X = ctx; }, handles, route, afterHome };
})();
