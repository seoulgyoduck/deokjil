/* ==========================================================
   metro.js — 수도권 전철 실시간 (#/metro, #/metro/노선이름)
   노선을 고르면 노선도 위에 지금 열차 위치(상행 왼쪽 · 하행 오른쪽)를 보여 주고, 역을 누르면 도착정보가 나와요.
   · "몇 분 후": 고른 역만 도착정보 키로 받아요. 못 받으면(키 없음·한도) 열차 위치로 계산한 "몇 정거장 전"을 보여 줘요.
   · 노선·역 순서: data/metro-lines.json (서버 함수도 같이 써요). 갈래는 segments 로 나뉘어 있어요.
   데이터: Supabase Edge Function metro (supabase/functions/metro) → 서울 열린데이터광장 실시간 지하철. 인증키는 서버에만 있어요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, { esc } = window.Common;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, timer = null, LINES = null;
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const LINE_KEY = 'deokjil_metro_line', ST_KEY = 'deokjil_metro_stations';
  // 열차번호 보여 줄 때 앞의 0 빼기: "K060" → "K60", "0302" → "302"
  const nd = no => String(no ?? '').replace(/^([A-Za-z]*)0+(?=\d)/, '$1');
  const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/역$/, '').replace(/\s+/g, '');
  const BASE = () => (C.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/metro';
  async function api(path) {
    if (!C.supabaseUrl) throw new Error('실시간 정보는 Supabase 서버를 연결해야 볼 수 있어요.');
    let r; try { r = await fetch(BASE() + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('실시간 서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d) throw new Error(r.status === 404 ? '실시간 서버가 아직 준비되지 않았어요.' : '실시간 정보를 불러오지 못했어요.');
    if (!d.ok) throw new Error(d.message || '실시간 정보를 불러오지 못했어요.');
    return d;
  }
  async function loadLines() {
    if (LINES) return LINES;
    const r = await fetch('data/metro-lines.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('노선 자료를 불러오지 못했어요.');
    LINES = (await r.json()).lines;
    return LINES;
  }
  /* 열차 그림은 js/train_images.js (운영진 센터에서 바꾼 값 먼저, 없으면 data/train-images.json) */
  const TI = () => window.TrainImages;
  const loadImages = () => TI() ? TI().load() : Promise.resolve({});
  const imageFor = (line, carType, formation) => TI() ? TI().imageFor(line, carType, formation) : null;
  const typesOf = line => TI() ? TI().typesOf(line) : [];
  const credit = () => (TI() ? TI().credit() : {}) || {};
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  /* 같은 선로를 같이 쓰는 다른 노선 열차(수인분당 한대앞~오이도의 4호선 4xxx 등): 번호로 알아보고 그 노선 정보(시각표·편성·그림)로 보여 줘요 */
  const GUEST = { '수인분당선': [[/^[A-Z]?4\d{3}[A-Z]?$/i, '4호선']], '4호선': [[/^[A-Z]?6\d{3}$/i, '수인분당선']] };
  const shortName = n => /^\d+호선$/.test(n) ? n.replace('호선', '') : n.replace(/선$/, '').slice(0, 2);
  const mmss = sec => sec >= 60 ? `${Math.floor(sec / 60)}분${sec % 60 ? ' ' + (sec % 60) + '초' : ''} 후` : `${sec}초 후`;

  async function view(lineName) {
    let lines;
    try { [lines] = await Promise.all([loadLines(), loadImages()]); } catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const L = lines.find(l => l.name === lineName) || lines.find(l => l.name === store.get(LINE_KEY, '')) || lines.find(l => l.name === '수인분당선') || lines[0];
    store.set(LINE_KEY, L.name);
    const all = [...new Set(L.segments.flatMap(sg => sg.stations))];
    const saved = store.get(ST_KEY, {}), legacy = store.get('deokjil_metro_station', null);
    let cur = all.includes(saved[L.name]) ? saved[L.name] : (L.name === '수인분당선' && all.includes(legacy) ? legacy : all[Math.floor(all.length / 2)]);
    const [UP, DOWN] = L.dirs || ['상행', '하행'];
    X.setAddr('', L.name + ' 실시간');
    X.content.innerHTML = `<h2 class="page-title">🚇 수도권 전철 실시간 <a class="btn sm" href="#/metro/map" style="vertical-align:middle">🗺 전체 노선도</a></h2>
      <div class="mt-lines" role="tablist">${lines.map(l => `<a class="mt-chip${l.name === L.name ? ' on' : ''}" style="--lc:${esc(l.color)}" href="#/metro/${encodeURIComponent(l.name)}" role="tab" aria-selected="${l.name === L.name}">${esc(l.name)}</a>`).join('')}</div>
      <div id="mtStatus"></div>
      <form class="row mt-find" id="mtFind"><input class="input" name="q" list="mtList" placeholder="${esc(L.name)} 역 이름" maxlength="20"><datalist id="mtList">${all.map(s => `<option value="${esc(s)}">`).join('')}</datalist><button class="btn primary" type="submit">역 보기</button></form>
      <div id="mtArr" class="mt-arr panel raised"></div>
      <div class="sub-title"><span><span class="mt-badge" style="--lc:${esc(L.color)}">${esc(L.name)}</span> <span id="mtModeTitle">지금 열차 위치</span></span><small id="mtUpd"></small></div>
      <div class="mt-modes"><span class="mt-modebtns" role="tablist"><button type="button" class="btn sm on" data-mode="live">🛰 실시간</button><button type="button" class="btn sm" data-mode="tt">🕘 시각표 예상</button><button type="button" class="btn sm" data-mode="dia">📈 다이어그램</button></span>
        <form id="mtTrFind" class="row"><input class="input" name="no" maxlength="10" placeholder="열차번호" inputmode="text"><button class="btn sm" type="submit">열차 찾기</button></form></div>
      <div id="mtTtNote"></div>
      <div id="mtDia" hidden></div>
      <div id="mtMap"><div class="mt-legend"><span>◀ ${esc(UP)}</span><span>${esc(DOWN)} ▶</span></div>
      ${L.segments.map((sg, si) => `${sg.name ? `<div class="mt-seg">${esc(sg.name)}</div>` : ''}<ol class="mt-line" data-seg="${si}" style="--lc:${esc(L.color)}">${sg.stations.map(s => `<li data-st="${esc(s)}"><span class="mt-l"></span><button type="button" class="mt-name" data-go="${esc(s)}">${esc(s)}</button><span class="mt-r"></span></li>`).join('')}</ol>`).join('')}</div>
      <div class="sub-title"><span>📋 오늘의 편성제보</span><small>열차를 누르면 제보할 수 있어요 · 제보 +3P</small></div>
      <div id="mtFm"></div>
      <div class="gb-credit">데이터 출처: <a href="https://data.seoul.go.kr/" target="_blank" rel="noopener">서울특별시 열린데이터광장</a> (서울시 지하철 실시간 열차 위치정보·도착정보) · 열차 위치는 역 기준이에요. 실제 운행과 조금 다를 수 있어요. · 편성은 회원 제보예요. · 시각표: 서울 열린데이터광장(서울시 역코드로 지하철역별 열차 시간표) (시각표 예상 위치는 계산한 값이에요)${credit().name ? ` · 열차 그림: <a href="${esc(credit().url || '#')}" target="_blank" rel="noopener">${esc(credit().name)}</a>` : ''}</div>`;
    $('#mtFind').onsubmit = e => { e.preventDefault(); const q = norm(e.target.q.value); const s = all.find(x => x === q) || all.find(x => x.includes(q)); if (s) pick(s, true); else alert(L.name + '에 없는 역이에요.'); };
    X.content.querySelectorAll('[data-go]').forEach(b => b.onclick = () => pick(b.dataset.go, false));
    api('/status').then(s => { if (!s.configured) $('#mtStatus').innerHTML = '<div class="msg info">🔧 실시간 지하철 서버의 인증키를 준비하고 있어요. 곧 이용할 수 있어요.</div>'; })
      .catch(e => { $('#mtStatus').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; });

    let first = true, last = null, mins = null, fms = [];
    /* 시각표(열린데이터광장) — js/railtime.js */
    const RT = () => window.RailTime;
    let mode = 'live', TT = null, ttRetry = null, diaFrom = null, diaSpan = 3 * 3600;
    const guests = [...new Set((GUEST[L.name] || []).map(g => g[1]))].filter(n => lines.some(l => l.name === n));
    const lineOf = no => { const n = nd(no); for (const [re, ln] of GUEST[L.name] || []) if (guests.includes(ln) && re.test(n)) return ln; return L.name; };
    const colorOf = n => (lines.find(l => l.name === n) || L).color;
    const TTg = {};     // 같이 다니는 노선 시각표
    const ttOf = ln => ln === L.name ? TT : TTg[ln];
    const ttMsg = () => !RT() ? '시각표 기능을 불러오지 못했어요.' : !TT ? '⏳ 시각표 불러오는 중…' : TT.T ? '' : TT.building ? '⏳ 이 노선 시각표를 받는 중이에요. (처음 한 번, 1분쯤 걸려요)' : TT.configured === false ? '🔧 시각표 서버의 인증키를 준비하고 있어요.' : '⚠ ' + (TT.error || '시각표가 아직 없어요.');
    async function loadTT() {
      if (!RT()) return;
      clearTimeout(ttRetry);
      const day = RT().serviceNow().day;
      TT = await RT().load(L.name, day);
      await Promise.all(guests.map(async g => { try { TTg[g] = await RT().load(g, day); } catch (e) {} }));
      if (!$('.mt-line')) return;
      if (!TT.T && TT.building) ttRetry = setTimeout(() => { if ($('.mt-line')) { RT().load && loadTT(); } }, 30000);
      drawMode(); drawArr();
    }
    /* 지연: 실시간 위치 ↔ 시각표. dmap = 시각표 열차번호 → 지연 분, lmap = 실시간 열차번호 → 지연 분 */
    let dl = null;
    function calcDelays() {
      dl = null;
      if (!TT || !TT.T || !last || !last.trains.length) return;
      const sec = RT().serviceNow(Date.parse(last.fetchedAt)).sec;
      const r = RT().delays(TT.T, last.trains.filter(t => lineOf(t.trainNo) === L.name), sec);
      guests.forEach(g => { const T = TTg[g] && TTg[g].T; if (!T) return; const x = RT().delays(T, last.trains.filter(t => lineOf(t.trainNo) === g), sec); r.list.push(...x.list); r.late.push(...x.late); });
      r.late.sort((a, b) => b.d.min - a.d.min);
      r.avg = r.list.length ? r.list.reduce((a, x) => a + Math.max(0, x.d.min), 0) / r.list.length : 0;
      r.lmap = new Map(r.list.map(x => [x.live.trainNo, x.d.min])); r.dmap = new Map(r.list.map(x => [x.d.tr.no, x.d.min])); r.tmap = new Map(r.list.map(x => [x.live.trainNo, x.d.tr]));
      dl = r;
    }
    const dMin = no => dl && dl.lmap.has(String(no)) ? dl.lmap.get(String(no)) : null;
    const dHtml = no => { const m = dMin(no); return m == null ? '' : RT().delayHtml(m); };
    const ttTrains = () => TT && TT.T ? RT().positions(TT.T, L, RT().serviceNow().sec) : [];
    function drawMode() {
      X.content.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
      const t = $('#mtModeTitle'); if (t) t.textContent = mode === 'live' ? '지금 열차 위치' : mode === 'tt' ? '시각표로 계산한 지금 위치 (예상)' : '운행 다이어그램';
      $('#mtMap').hidden = mode === 'dia'; $('#mtDia').hidden = mode !== 'dia';
      const note = $('#mtTtNote'), m = ttMsg(), dn = TT && TT.T ? `${RT().DAY_NAME[RT().serviceNow().day]} 시각표` : '';
      calcDelays();
      if (mode === 'live') note.innerHTML = last && !last.trains.length && TT && TT.T && ttTrains().length ? `<div class="msg info">실시간 위치가 비어 있어요. <a href="javascript:void 0" data-mode-go="tt">🕘 시각표 예상으로 보기</a></div>`
        : dl && dl.list.length ? `<div class="rt-dsum">⏱ <b>지연</b> 평균 ${dl.avg.toFixed(1)}분 · 시각표와 맞춘 열차 ${dl.list.length}대 · 3분 이상 늦은 열차 ${dl.late.length}대${dl.late.length ? ': ' + dl.late.slice(0, 5).map(x => `<button type="button" class="rt-dep" data-train="${esc(x.live.trainNo)}">${esc(ndo(x.live.trainNo))} ${esc(x.live.terminal)}행 ${RT().delayHtml(x.d.min)}</button>`).join(' ') : ''}</div>` : '';
      else note.innerHTML = m ? `<div class="msg info">${esc(m)}</div>` : `<div class="hint">${esc(dn)} 기준 · 지연·임시 열차는 반영되지 않아요.</div>`;
      note.querySelectorAll('.rt-dep[data-train]').forEach(b => b.onclick = () => openTrain(b.dataset.train));
      note.querySelectorAll('[data-mode-go]').forEach(a => a.onclick = () => setMode(a.dataset.modeGo));
      if (mode === 'dia') drawDia(); else renderMarks();
      const u = $('#mtUpd'); if (u && mode !== 'live') u.textContent = TT && TT.T ? `시각표 운행 ${ttTrains().length}대` : '';
      else if (u && last) u.textContent = `운행 ${last.trains.length}대 · ${new Date(last.fetchedAt).toLocaleTimeString('ko-KR')} 기준`;
    }
    function setMode(m) { mode = m; drawMode(); }
    function drawDia() {
      const box = $('#mtDia'); if (!box) return;
      if (!TT || !TT.T) { box.innerHTML = `<div class="empty">${esc(ttMsg())}</div>`; return; }
      const now = RT().serviceNow().sec;
      if (diaFrom == null) diaFrom = Math.floor((now - 1800) / 600) * 600;
      box.innerHTML = `<div class="row rt-diabar"><button class="btn sm" type="button" data-d="-3600">◀ 1시간</button><button class="btn sm" type="button" data-d="0">지금</button><button class="btn sm" type="button" data-d="3600">1시간 ▶</button>
        <select class="input" id="mtDiaSpan" style="width:auto">${[[2, '2시간'], [3, '3시간'], [6, '6시간'], [12, '12시간']].map(([h, t]) => `<option value="${h * 3600}"${diaSpan === h * 3600 ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <small>${RT().hm(diaFrom)} ~ ${RT().hm(diaFrom + diaSpan)} · 빨간 줄 급행 · 세로 빨간 선 지금</small></div>${RT().diagramHtml(TT.T, L, diaFrom, diaFrom + diaSpan)}`;
      box.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const d = +b.dataset.d; diaFrom = d ? diaFrom + d : Math.floor((RT().serviceNow().sec - 1800) / 600) * 600; drawDia(); });
      box.querySelector('#mtDiaSpan').onchange = e => { diaSpan = +e.target.value; drawDia(); };
      box.querySelectorAll('g[data-train]').forEach(g => g.onclick = () => openTrain(g.dataset.train));
    }
    function openStation(st) {
      const dirs = [UP, DOWN];
      const w = window.Common.openWin({ title: `🕘 ${st}역 시간표 · ${L.name}`, width: 640, html: `<div class="rt-stwin">
        ${TT && TT.T ? `<div class="hint">${esc(RT().DAY_NAME[RT().serviceNow().day])} 시각표</div>${RT().stationHtml(TT.T, L, st, dirs)}` : `<div class="empty">${esc(ttMsg())}</div>`}
        <div class="sub-title"><span>👥 혼잡도</span></div><div id="rtCong"><div class="loading">⏳</div></div></div>` });
      w.el.querySelectorAll('[data-train]').forEach(b => b.onclick = () => openTrain(b.dataset.train));
      const nx = w.el.querySelector('.rt-min.next'); if (nx) nx.scrollIntoView({ block: 'center' });
      // 혼잡도: 서울 열린데이터광장(station-info, 서울교통공사 1~8호선 역)
      if (RT()) RT().congestion(L.name, st).then(d => { const c = w.el.querySelector('#rtCong'); if (c) c.innerHTML = RT().congestionHtml(d.rows); })
        .catch(e => { const c = w.el.querySelector('#rtCong'); if (c) c.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; });
    }
    /* 열차번호 → 오늘 가장 많이 제보된 편성 */
    const fmsG = {};
    const fmsOf = no => { const ln = lineOf(no); return ln === L.name ? fms : (fmsG[ln] || []); };
    // 지난 4주 제보(같은 요일 종류만 씀) — 제보 없는 날에도 "아마 이 편성"을 보여 주려고
    const past = {}, pastOf = no => past[lineOf(no)] || [];
    async function loadPast(ln) {
      if (past[ln]) return; past[ln] = [];
      const d = new Date(Date.now() + 9 * 36e5), day = n => new Date(d - n * 864e5).toISOString().slice(0, 10);
      try { past[ln] = await window.API.formationSearch({ line: ln, from: day(28), to: day(1) }); } catch (e) {}
    }
    // 오늘 제보 → 같은 운용 추정 → 지난 같은 요일 기록 → 운용 번호·차종(제보가 하나도 없어도) — js/formation.js
    function fmBest(no) {
      const l = fmsOf(no).filter(f => f.trainNo === String(no));
      if (!l.length) {
        const ln = lineOf(no), T0 = ttOf(ln), F = window.Formation;
        const v = F && T0 && T0.T ? F.estimate(ln, T0.T, fmsOf(no), pastOf(no)).get(no) : null;
        if (!v) return null;
        return v.formation ? { formation: v.formation, count: v.count, carType: v.carType, est: true, via: v.via, old: v.old || '' }
          : { formation: '', duty: v.duty, duties: v.duties, at: v.at, len: v.len, carType: v.type || '', sample: v.sample || '', est: true };
      }
      const cnt = {}; l.forEach(f => { cnt[f.formation] = (cnt[f.formation] || 0) + 1; });
      const formation = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || 0)[0];
      return { formation, count: cnt[formation], carType: (l.find(f => f.formation === formation && f.carType) || {}).carType || '' };
    }
    const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '';
    // 편성 표시 글자: 451편성 ×2 / ≈451편성(같은 운용) / ≈451편성?(지난 기록) / 운용 12(제보 없음)
    const fmText = b => !b ? '' : b.formation ? `${b.est ? '≈' : ''}${b.formation}편성${b.old ? '?' : ''}${b.count > 1 && !b.est ? ' ×' + b.count : ''}` : `운용 ${b.duty}${b.carType ? ' · ' + b.carType : ''}`;
    const fmTitle = b => !b ? '' : !b.est ? '편성 제보' : b.old ? `${md(b.old)} 같은 요일 기록으로 추정 (편성은 날마다 바뀔 수 있어요)` : b.formation ? '같은 운용의 제보로 추정' : `제보 없음 — 시각표로 이은 ${b.duties}개 운용 중 ${b.duty}번째 (${b.len}개 열차 중 ${b.at}번째)`;
    /* 열차 그림: 편성 제보가 있으면 그 편성 그림, 없으면 덕질역 아이콘 */
    const LOGO = { src: 'images/logo.png', type: '덕질역', logo: true };
    const trainImg = no => { const b = fmBest(no); return (b && (b.formation || b.carType) && imageFor(lineOf(no), b.carType, b.formation || b.sample)) || LOGO; };
    const icoHtml = no => { const im = trainImg(no); return `<img class="mt-ico${im.logo ? ' mt-dj' : ''}" src="${esc(im.src)}" alt="" title="${esc(im.logo ? '편성 정보 없음' : im.type)}">`; };
    // K/S: 편성 제보로 고른 그림의 운영사 → 없으면 시각표 열차번호(열린데이터광장 "K4302"·"S902"·"3002K")
    const opSrc = no => { const ln = lineOf(no), T0 = ttOf(ln), b = fmBest(no), im = b && b.formation && imageFor(ln, b.carType, b.formation); if (im && im.op) return [im.op, '편성 제보']; const mt = dl && dl.tmap && dl.tmap.get(String(no)), t = !RT() ? '' : mt ? RT().opOfTr(ln, mt) : T0 && T0.T ? RT().opOf(T0.T, ln, no) : ''; return t ? [t, '시각표'] : ['', '']; };
    // 다른 노선 열차면 번호 앞에 그 노선 동그라미
    const glHtml = no => { const ln = lineOf(no); return ln === L.name ? '' : `<i class="mt-gl" style="--lc:${esc(colorOf(ln))}" title="${esc(ln)} 열차">${esc(shortName(ln))}</i>`; };
    const opOf = no => opSrc(no)[0];
    // 색 네모 대신 번호 앞에 글자로: (K)188 → K188, 번호에 이미 글자가 있으면(K188·3002K) 그대로
    const opHtml = () => '';
    const ndo = no => { const n = nd(no), o = /[A-Za-z]/.test(n) ? '' : opOf(no); return o + n; };
    const fmTag = no => { const b = fmBest(no); return b ? ` <span class="mt-fm${b.est ? ' mt-fmest' : ''}${b.formation ? '' : ' mt-fmduty'}" title="${esc(fmTitle(b))}">${esc(fmText(b))}</span>` : ''; };
    async function loadFm() { await Promise.all([L.name, ...guests].map(loadPast)); try { fms = await window.API.formationToday(L.name); } catch (e) { fms = []; } await Promise.all(guests.map(async g => { try { fmsG[g] = await window.API.formationToday(g); } catch (e) { fmsG[g] = []; } })); drawFm(); }
    function drawFm() {
      const box = $('#mtFm'); if (!box) return;
      const nos = [...new Set(fms.map(f => f.trainNo))];
      box.innerHTML = nos.length ? `<div class="mt-fmlist">${nos.map(no => { const b = fmBest(no), lf = fms.find(f => f.trainNo === no);
        return `<button type="button" class="mt-fmrow" data-train="${esc(no)}">${icoHtml(no)}<b>${esc(nd(no))}</b> <span class="mt-fm">${esc(b.formation)}편성</span>${b.carType ? ` <small>${esc(b.carType)}</small>` : ''}<small> · ${esc(lf.reporter)} ${new Date(lf.created).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}${b.count > 1 ? ` · ${b.count}명 같은 제보` : ''}</small></button>`; }).join('')}</div>`
        : '<div class="empty">오늘 제보된 편성이 없어요. 노선도나 도착정보의 열차를 눌러 첫 제보를 남겨 보세요!</div>';
      box.querySelectorAll('[data-train]').forEach(b => b.onclick = () => openTrain(b.dataset.train));
    }
    /* 열차 창: 오늘 이 열차의 편성 제보 · 그림 · 제보하기 */
    function openTrain(no) {
      const tr = (last && last.trains.find(t => t.trainNo === String(no))) || (mins && mins.arrivals.find(a => a.trainNo === String(no))) || ttTrains().find(t => t.trainNo === String(no)) || {};
      const TL = lineOf(no), list = fmsOf(no).filter(f => f.trainNo === String(no)), best = fmBest(no), img = trainImg(no);
      const me = window.API.me && window.API.me(), member = window.API.isMember && window.API.isMember();
      const types = typesOf(TL);
      const w = window.Common.openWin({ title: `🚇 ${TL} ${esc(ndo(no))}번 열차${TL !== L.name ? ` (${L.name} 선로)` : ''}`, width: 420, html: `<div class="mt-trwin">
        ${img ? `<figure class="mt-img${img.logo ? ' mt-dj' : ''}"><img src="${esc(img.src)}" alt="${esc(img.type)}" loading="lazy"><figcaption><b>${esc(img.type)}</b>${best && img.op ? ` <i class="mt-op ${img.op === 'K' ? 'k' : 's'}">${img.op}차</i>` : ''} <small class="mt-imgnote">${best && best.formation ? (img.approx ? '(비슷한 그림)' : '') : best && best.carType ? '(이 노선·운영사 차종)' : '아직 편성 제보가 없어요'}</small>${credit().name && /img\/trains\//.test(img.src) ? `<br><small>그림 <a href="${esc(credit().url || '#')}" target="_blank" rel="noopener">${esc(credit().name)}</a></small>` : ''}</figcaption></figure>` : ''}
        <p>${tr.terminal ? `<b>${esc(tr.terminal)}행</b>` : ''}${tr.station ? ` · 지금 ${esc(tr.station)} ${esc(tr.state || '')}` : tr.at ? ` · 지금 ${esc(tr.at)}` : ''}${tr.express ? ' · <span class="mt-exp">급행</span>' : ''}${tr.lastTrain ? ' · <span class="mt-last">막차</span>' : ''}</p>
        ${(() => { const m = !tr.est && TT && TT.T && last && last.trains.includes(tr) ? RT().delayOf(TT.T, tr, RT().serviceNow(Date.parse(last.fetchedAt)).sec) : null;
          return m ? `<p class="rt-dline">⏱ <b>${esc(RT().delayText(m.min))}</b> — ${esc(m.stop.name)} 시각표 ${RT().hm(tr.state === '출발' ? m.stop.d : m.stop.a)} ${RT().delayHtml(m.min)}</p>` : ''; })()}
        <details class="rt-trtt"${mode !== 'live' || !tr.station || dMin(no) ? ' open' : ''}><summary>🕘 운행시각표${TT && TT.T ? ` <small>${esc(RT().DAY_NAME[RT().serviceNow().day])}</small>` : ''}</summary>${TT && TT.T ? RT().trainHtml(TT.T, no, tr.est ? 0 : dMin(no)) : `<div class="empty">${esc(ttMsg())}</div>`}</details>
        ${(() => { const u = `#/formation/search/${encodeURIComponent(new URLSearchParams({ no, line: TL, when: 'day', day: RT() ? RT().serviceNow().date : '' }).toString())}`;
          if (!best || !best.est) return `<p class="hint"><a href="${u}">🚃 이 열차의 운용(하루 동안 이어 타는 열차) 보기 ›</a></p>`;
          if (best.old) return `<p class="mt-fmestp">≈ <b>${esc(best.formation)}</b>편성? — 오늘 제보가 없어 <b>${md(best.old)}</b>(같은 요일 종류) 같은 운용의 <b>${esc(nd(best.via))}</b>번 열차 기록으로 추정했어요. 편성은 날마다 바뀔 수 있으니 보이면 제보해 주세요. <a href="${u}">운용 보기 ›</a></p>`;
          if (best.formation) return `<p class="mt-fmestp">≈ <b>${esc(best.formation)}</b>편성 — 같은 운용의 <b>${esc(nd(best.via))}</b>번 열차 제보로 추정했어요. <a href="${u}">운용 보기 ›</a></p>`;
          return `<p class="mt-fmestp">🚃 <b>운용 ${best.duty}</b> <small>(오늘 ${best.duties}개 운용 중 · 이 운용의 ${best.len}개 열차 중 ${best.at}번째)</small>${best.carType ? ` · 차종 <b>${esc(best.carType)}</b>` : ''}<br>아직 이 운용엔 편성 기록이 없어요. 한 번 제보하면 운용 전체가 채워져요. <a href="${u}">운용 보기 ›</a></p>`; })()}
        <div class="sub-title"><span>오늘 제보 ${list.length}</span></div>
        ${list.length ? list.map(f => `<div class="mt-fmitem"><b>${esc(f.formation)}편성</b>${f.carType ? ` <small>${esc(f.carType)}</small>` : ''}${f.station ? ` <small>@${esc(f.station)}</small>` : ''}${f.note ? `<div>${esc(f.note)}</div>` : ''}
          <small>${esc(f.reporter)} · ${new Date(f.created).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</small>
          ${me && (f.reporterId === me.id || me.role === 'admin') ? ` <a href="javascript:void 0" data-del="${esc(f.id)}">지우기</a>` : member ? ` <a href="javascript:void 0" data-rep="${esc(f.id)}">신고</a>` : ''}
          <a href="javascript:void 0" data-hist="${esc(f.formation)}">이 편성 기록</a></div>`).join('') : '<div class="empty">아직 제보가 없어요.</div>'}
        <div id="mtHist"></div>
        ${member ? `<form class="mb-form mt-fmform"><div class="sub-title"><span>✍ 편성 제보하기</span></div>
          <div class="row"><input class="input" name="formation" maxlength="16" placeholder="편성 번호 (예: D451, 341B35)" required>
          <input class="input" name="carType" maxlength="20" list="mtTypes" placeholder="차종 (선택)"><datalist id="mtTypes">${types.map(t => `<option value="${esc(t)}">`).join('')}</datalist></div>
          <input class="input" name="note" maxlength="100" placeholder="메모 (선택, 예: 랩핑 열차)">
          <div class="err-line" role="alert"></div><div class="dlg-btns"><button class="btn primary" type="submit">제보하기 (+3P)</button></div></form>`
          : '<p class="hint">🔒 로그인하면 편성을 제보할 수 있어요.</p>'}</div>` });
      const el = w.el;
      const tt = el.querySelector('.rt-trtt'); if (tt) tt.ontoggle = () => { const c = tt.querySelector('.rt-stops .cur'); if (tt.open && c) c.scrollIntoView({ block: 'nearest' }); };
      el.querySelectorAll('[data-del]').forEach(a => a.onclick = async () => { try { await window.API.formationDelete(isNaN(+a.dataset.del) ? a.dataset.del : +a.dataset.del); w.close(); await loadFm(); openTrain(no); } catch (e) { alert(e.message); } });
      el.querySelectorAll('[data-rep]').forEach(a => a.onclick = () => window.Community && window.Community.reportDialog('formation', a.dataset.rep, `${no}번 열차 편성 제보를 신고해요.`));
      el.querySelectorAll('[data-hist]').forEach(a => a.onclick = async () => {
        const h = el.querySelector('#mtHist'); h.innerHTML = '<div class="loading">⏳</div>';
        try { const l = await window.API.formationHistory(TL, a.dataset.hist);
          h.innerHTML = `<div class="sub-title"><span>${esc(a.dataset.hist)}편성 최근 기록</span></div>` + l.map(f => `<div class="mt-fmitem"><small>${new Date(f.created).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small> <b>${esc(nd(f.trainNo))}</b>번 열차 <small>${esc(f.reporter)}</small></div>`).join('');
        } catch (e) { h.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
      });
      const f = el.querySelector('.mt-fmform');
      if (f) { const fig = el.querySelector('.mt-img'), prev = () => {
          if (!fig) return;
          const typed = f.formation.value.trim() || f.carType.value.trim(), p = typed ? (imageFor(TL, f.carType.value, f.formation.value) || LOGO) : img;
          const im = fig.querySelector('img'); im.src = p.src; im.alt = p.type; fig.classList.toggle('mt-dj', !!p.logo);
          fig.querySelector('figcaption b').textContent = p.type;
          const nt = fig.querySelector('.mt-imgnote'); if (nt) nt.textContent = typed ? (p.approx ? '(비슷한 그림)' : '') : best ? (img.approx ? '(비슷한 그림)' : '') : '아직 편성 제보가 없어요';
        };
        f.formation.oninput = prev; f.carType.oninput = prev; }
      if (f) f.onsubmit = async e => { e.preventDefault(); const btn = f.querySelector('[type=submit]'); btn.disabled = true;
        try { await window.API.formationReport({ line: TL, trainNo: no, formation: f.formation.value, carType: f.carType.value, station: tr.station || tr.at || '', note: f.note.value });
          w.close(); await loadFm(); if (window.API.refresh) window.API.refresh().catch(() => {}); renderMarks(); drawArr(); window.Common.alertBox(`${no}번 열차를 ${f.formation.value.trim()}편성으로 제보했어요. +3P`, '편성제보', '🚇'); }
        catch (x) { f.querySelector('.err-line').textContent = '⚠ ' + x.message; btn.disabled = false; } };
    }
    function pick(s, scroll) {
      cur = s; const sv = store.get(ST_KEY, {}); sv[L.name] = s; store.set(ST_KEY, sv);
      X.content.querySelectorAll('.mt-line li').forEach(li => li.classList.toggle('on', li.dataset.st === s));
      if (scroll) { const li = X.content.querySelector(`.mt-line li[data-st="${CSS.escape(s)}"]`); if (li) li.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      mins = null; drawArr(); loadMin();
      if (!first) $('#mtArr').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      first = false;
    }
    /* "몇 정거장 전": 같은 갈래(segment) 안에서만 계산해요. 진행 방향은 종착역이 같은 갈래에 있으면 그쪽, 없으면 상행=앞쪽(0번) */
    function arrivalsAt(dirLabel) {
      if (!last) return [];
      const out = [];
      L.segments.forEach((sg, si) => {
        if (L.circle && si === 0) return;                         // 순환선 본선은 "몇 분 후" 도착정보로만 보여 줘요
        const i = sg.stations.indexOf(cur); if (i < 0) return;
        last.trains.forEach(tr => {
          const ti = sg.stations.indexOf(norm(tr.station)); if (ti < 0) return;
          const te = sg.stations.indexOf(norm(tr.terminal));
          const towardLow = te >= 0 && te !== ti ? te < ti : tr.direction === '상행';
          if (towardLow !== (dirLabel === UP)) return;
          const d = towardLow ? ti - i : i - ti;
          if (d < 0 || (te >= 0 && (towardLow ? te > i : te < i))) return;   // 이미 지나갔거나 이 역 전에 끝나는 열차
          if (d === 0 && tr.state === '출발') return;
          out.push({ tr, d });
        });
      });
      return out.sort((a, b) => a.d - b.d).slice(0, 3);
    }
    const msgOf = ({ tr, d }) => d === 0 ? (tr.state === '진입' ? '진입 중' : tr.state || '도착') : d === 1 ? `전역 ${tr.state || ''} (${tr.station})` : `${d}정거장 전 (${tr.station})`;
    /* ⭐ 즐겨찾기 · 🌙 막차 (js/metro_live.js) */
    const ML = () => window.MetroLive;
    const favBtn = st => ML() ? `<button type="button" class="btn sm" data-mfav title="홈 즐겨찾기 알림판에 담기">${ML().isFav({ t: 'st', line: L.name, st }) ? '⭐' : '☆'}</button>` : '';
    function bindFav(box, st) {
      const b = box.querySelector('[data-mfav]'); if (!b) return;
      b.onclick = () => { const on = ML().toggleFav({ t: 'st', line: L.name, st }); b.textContent = on ? '⭐' : '☆'; ML().toast(on ? `⭐ ${esc(st)}역 ${esc(L.name)}을(를) 홈 즐겨찾기 알림판에 담았어요.` : '☆ 즐겨찾기에서 뺐어요.'); };
    }
    const lastMemo = new Map();
    async function drawLast(st) {
      const el = $('#mtLast'); if (!el || !ML()) return;
      const k = L.name + '|' + st;
      if (!lastMemo.has(k)) lastMemo.set(k, (async () => {
        const nb = [...(ML().graphOf(L).get(st) || [])];
        return Promise.all(nb.map(async n => ({ n, lt: await ML().lastTrain(L.name, st, n, n).catch(() => null) })));
      })());
      const l = (await lastMemo.get(k)).filter(x => x.lt);
      if (cur !== st || !document.body.contains(el)) return;
      el.innerHTML = l.length ? `<b>🌙 막차</b> ${l.map(x => { const a = { label: `${st} ${L.name} ${x.n} 방면`, legs: [{ line: L.name, from: st, next: x.n, alight: x.n, off: 0 }] }; return `<div class="ml-dir"><small>${esc(x.n)} 방면 · ${esc(x.lt.to || '')}${x.lt.to ? '행' : ''}</small> ${ML().lastTxt(x.lt)} ${ML().bellHtml(a)}</div>`; }).join('')}` : '';
      ML().bindBells(el);
    }
    async function loadMin() {
      const s = cur;
      try { const d = await api('/arrivals?line=' + encodeURIComponent(L.name) + '&station=' + encodeURIComponent(s)); if (cur === s) { mins = d; drawArr(); } }
      catch (e) { if (cur === s) { mins = null; drawArr(); } }   // 키가 없거나 한도를 다 쓰면 "몇 정거장 전"으로
    }
    function drawArr() {
      const box = $('#mtArr'); if (!box) return;
      const s = cur;
      const useMin = !!mins && mins.station === s && Date.now() - new Date(mins.fetchedAt) < 5 * 60e3;
      const ttBox = `<div class="rt-box"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>🕘 시각표상 다음 열차</b><span><button type="button" class="btn sm" id="mtStTt">역 시간표 · 첫차 · 막차</button>${ML() ? ' <button type="button" class="btn sm" id="mtStInfo">🚻 역 정보</button>' : ''}</span></div>${TT && TT.T ? RT().nextHtml(TT.T, L, s, [UP, DOWN], 3, dl && dl.dmap) : `<small>${esc(ttMsg())}</small>`}</div>`;
      const bindTt = () => { const b = box.querySelector('#mtStTt'); if (b) b.onclick = () => openStation(s); const bi = box.querySelector('#mtStInfo'); if (bi) bi.onclick = () => ML().openStationInfo([L.name], s); box.querySelectorAll('.rt-dep').forEach(r => r.onclick = () => openTrain(r.dataset.train)); };
      if (!last && !useMin) { box.innerHTML = `<h3 style="margin:0">🚉 ${esc(s)}역</h3><div class="loading">⏳ ${esc(s)}역 도착정보 확인 중…</div>${RT() ? ttBox : ''}`; bindTt(); return; }
      let dirs, body;
      if (useMin) {
        const ds = [...new Set(mins.arrivals.map(a => a.direction).filter(Boolean))];
        dirs = !ds.length || ds.includes(UP) || ds.includes(DOWN) ? [UP, DOWN] : ds;
        body = dir => { const l = mins.arrivals.filter(a => a.direction === dir).sort((a, b) => (a.seconds ?? 1e9) - (b.seconds ?? 1e9)).slice(0, 3);
          return l.length ? l.map(a => `<div class="mt-a"${a.trainNo ? ` data-train="${esc(a.trainNo)}" role="button" tabindex="0"` : ''}><div><span class="mt-term">${esc(a.terminal || String(a.towards).split('행')[0])}행</span>${a.trainNo ? ` ${icoHtml(a.trainNo)}${opHtml(a.trainNo)}${glHtml(a.trainNo)}<small class="mt-no">${esc(ndo(a.trainNo))}</small>${fmTag(a.trainNo)}${dHtml(a.trainNo)}` : ''}${a.express ? ' <span class="mt-exp">급행</span>' : ''}${a.lastTrain ? ' <span class="mt-last">막차</span>' : ''}</div>
            <div class="mt-msg">${a.seconds ? esc(mmss(a.seconds)) : esc(a.message || a.state)}</div>${a.seconds && a.message ? `<small>${esc(a.message)}</small>` : a.at ? `<small>지금: ${esc(a.at)}</small>` : ''}</div>`).join('') : '<div class="empty">도착 예정 열차가 없어요.</div>'; };
      } else {
        dirs = [UP, DOWN];
        body = dir => { const l = arrivalsAt(dir);
          return l.length ? l.map(a => `<div class="mt-a" data-train="${esc(a.tr.trainNo)}" role="button" tabindex="0"><div><span class="mt-term">${esc(a.tr.terminal)}행</span> ${icoHtml(a.tr.trainNo)}${opHtml(a.tr.trainNo)}${glHtml(a.tr.trainNo)}<small class="mt-no">${esc(ndo(a.tr.trainNo))}</small>${fmTag(a.tr.trainNo)}${dHtml(a.tr.trainNo)}${a.tr.express ? ' <span class="mt-exp">급행</span>' : ''}${a.tr.lastTrain ? ' <span class="mt-last">막차</span>' : ''}</div><div class="mt-msg">${esc(msgOf(a))}</div></div>`).join('')
            : `<div class="empty">${L.circle ? '순환선은 노선도에서 열차 위치를 봐 주세요.' : '다가오는 열차가 없어요.'}</div>`; };
      }
      const when = useMin ? mins.fetchedAt : last.fetchedAt;
      box.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:wrap"><h3 style="margin:0">🚉 ${esc(s)}역 <small class="mt-badge" style="--lc:${esc(L.color)}">${esc(L.name)}</small> ${favBtn(s)}</h3><small>${new Date(when).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} ${useMin ? '도착정보' : '위치'} 기준</small></div>
        ${!useMin && last && last.notice ? `<div class="hint">${esc(last.notice)}</div>` : ''}
        <div class="mt-dirs">${dirs.map((dir, i) => `<div class="mt-dir"><b>${i === 0 ? '◀ ' + esc(dir) : esc(dir) + ' ▶'}</b>${body(dir)}</div>`).join('')}</div>
        ${useMin ? '' : '<div class="hint">열차 위치로 계산한 "몇 정거장 전"이에요. 급행은 일부 역을 지나쳐요.</div>'}<div id="mtLast" class="ml-lastbox"></div>${RT() ? ttBox : ''}`;
      bindTt(); bindFav(box, s); drawLast(s);
      box.querySelectorAll('.mt-a[data-train]').forEach(r => { r.onclick = () => openTrain(r.dataset.train); r.onkeydown = e => { if (e.key === 'Enter') openTrain(r.dataset.train); }; });
    }
    function renderMarks() {
      const src = mode === 'tt' ? ttTrains() : last ? last.trains : null;
      if (!src) return;
      const at = new Map(); src.forEach(tr => { const k = norm(tr.station); (at.get(k) || at.set(k, []).get(k)).push(tr); });
      X.content.querySelectorAll('.mt-line li').forEach(li => {
        const list = at.get(li.dataset.st) || [];
        const mark = tr => { const b = fmBest(tr.trainNo);
          return `<button type="button" class="mt-train${tr.express ? ' exp' : ''}${tr.lastTrain ? ' last' : ''}${tr.est ? ' est' : ''}" data-train="${esc(tr.trainNo)}" title="${esc(ndo(tr.trainNo))}번 열차 · ${esc(tr.terminal)}행${tr.lastTrain ? ' 막차' : ''} · ${esc(tr.state)}${b ? ' · ' + esc(fmText(b)) : ''}"><span class="mt-tr1">${icoHtml(tr.trainNo)}${opHtml(tr.trainNo)}${glHtml(tr.trainNo)}${tr.express ? '<i class="mt-expm">급</i>' : ''}<b>${esc(ndo(tr.trainNo))}</b> <small>${esc(tr.terminal)}</small></span>${(() => { const dh = tr.est ? '' : dHtml(tr.trainNo); return b || tr.lastTrain || dh ? `<span class="mt-tr2">${tr.lastTrain ? '<i class="mt-lastm">막차</i>' : ''}${dh}${b ? `<span${b.est ? ` class="mt-fmest${b.formation ? '' : ' mt-fmduty'}"` : ''} title="${esc(fmTitle(b))}">${esc(fmText(b))}</span>` : ''}</span>` : ''; })()}</button>`; };
        li.querySelector('.mt-l').innerHTML = list.filter(x => x.direction === '상행').map(mark).join('');
        li.querySelector('.mt-r').innerHTML = list.filter(x => x.direction === '하행').map(mark).join('');
      });
      X.content.querySelectorAll('.mt-line .mt-train').forEach(b => b.onclick = () => openTrain(b.dataset.train));
    }
    async function loadPos() {
      try {
        const d = await api('/positions?line=' + encodeURIComponent(L.name));
        // 같은 열차가 두 번 오는 경우(1호선 등) 하나만: 번호·역·상태·방향이 같으면 같은 열차
        if (d && Array.isArray(d.trains)) { const seen = new Set(); d.trains = d.trains.filter(x => { const k = [x.trainNo, norm(x.station)].join('|');     /* 상태(도착·출발)만 다른 같은 열차도 하나로 */ return !seen.has(k) && seen.add(k); }); }
        last = d;
        drawMode();
        drawArr();
      } catch (e) { const u = $('#mtUpd'); if (u && mode === 'live') u.textContent = '⚠ ' + e.message; const box = $('#mtArr'); if (box && !last && !mins) box.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    }
    X.content.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    $('#mtTrFind').onsubmit = e => { e.preventDefault(); const q = e.target.no.value.trim(); if (!q) return;
      const t = TT && TT.T && RT().find(TT.T, q); openTrain(t ? t.no : q.toUpperCase()); };
    pick(cur, false); loadFm().then(loadPos); loadTT();
    let tick = 0;
    timer = setInterval(() => { if (document.hidden || !$('.mt-line')) return; tick++;
      if (mode === 'tt') renderMarks();
      loadMin();                                   // 도착정보 키는 횟수 제한이 풀려 15초마다
      loadPos(); if (tick % 4 === 0) loadFm();     // 열차 위치도 15초마다(키 제한 풀림), 편성 제보는 1분마다
      if (tick % 120 === 0) loadTT();
    }, 15000);
  }
  window.addEventListener('hashchange', () => { if (!/^#\/metro/.test(location.hash)) stop(); });
  window.Metro = { init: ctx => { X = ctx; }, stop: () => stop(), route: async a => { stop(); await view(a ? decodeURIComponent(a) : ''); } };
})();
