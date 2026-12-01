/* ==========================================================
   mymap.js — 나의 노선도 (#/mymap): 노선 체크 · 이동 기록(환승) · 내 지도
   지도 자료(js/stations.js, js/korea-geo.js, js/rails.js, js/railroute.js)와 Leaflet 은 '내 지도'를 열 때만 불러와요.
   선로 자료: © OpenStreetMap 기여자 (ODbL)
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, A = window.API, K = window.Common;
  const { esc, alertBox, confirmBox } = K;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, content = null, me = null;
  const buildTree = () => {}, setAddr = (a, t) => X.setAddr(a, t);
  const errBox = e => X.errBox(e);
  const toast = t => { const el = document.createElement('div'); el.className = 'cm-toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2200); };
  const needLogin = () => window.Member.open('login');

  /* ---------- 내 노선도 (#/mymap): 노선 기록 · 이동 기록(환승) · 내 지도 ---------- */
  const MM_TITLES = [[0, '뚜벅이 승객'], [1, '새내기 승객'], [5, '출퇴근러'], [10, '노선 수집가'], [20, '전국 노선 마스터']];
  const mmHash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const mmNorm = n => { n = String(n || '').trim().replace(/\s+/g, ''); return n.length > 1 ? n.replace(/역$/, '') : n; };
  let mmTab = 'lines', mmTrainSel = '', mmMapMode = 'real', mmIdx = null, mmLeaflet = null, mmLoadP = null;
  const LEAFLET = { css: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', js: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js' };
  const mmAddScript = src => new Promise((ok, no) => { const el = document.createElement('script'); el.src = src; el.async = true; el.onload = ok; el.onerror = () => no(new Error('불러오지 못했어요: ' + src)); document.head.appendChild(el); });
  const mmAddCss = href => new Promise((ok, no) => { const el = document.createElement('link'); el.rel = 'stylesheet'; el.href = href; el.onload = ok; el.onerror = () => no(new Error('불러오지 못했어요: ' + href)); document.head.appendChild(el); });
  /* 역 좌표(js/stations.js) 와 지도 라이브러리(Leaflet)는 '내 지도'를 열 때만 불러와요 */
  const mmLoadGeo = () => mmLoadP || (mmLoadP = Promise.all([
    window.STATION_DATA ? 0 : mmAddScript('js/stations.js'),
    window.KOREA_GEO ? 0 : mmAddScript('js/korea-geo.js'),
    window.RAIL_DATA ? 0 : mmAddScript('js/rails.js'),
    window.RailRoute ? 0 : mmAddScript('js/railroute.js'),
    window.L ? 0 : mmAddCss(LEAFLET.css).then(() => mmAddScript(LEAFLET.js))
  ]).then(() => { if (!window.L || !window.STATION_DATA || !window.KOREA_GEO || !window.RAIL_DATA || !window.RailRoute) throw new Error('지도 자료를 읽지 못했어요.'); }).catch(e => { mmLoadP = null; throw e; }));
  async function viewMyMap() {
    buildTree('mymap'); setAddr('내 노선도', '내 노선도');
    if (!me) { content.innerHTML = '<h2 class="page-title">🗺️ 내 노선도</h2><div class="msg info">🔒 로그인하면 내가 타 본 노선과 이동 기록을 남기고, 나만의 노선도 지도로 볼 수 있어요.</div><button class="btn primary" id="mmLogin" type="button">로그인 / 가입</button>'; $('#mmLogin').onclick = () => needLogin(); return; }
    let marks, trips;
    try { [marks, trips] = await Promise.all([A.routeMarks(), A.trips().catch(e => { if (/준비 중/.test(e.message)) return null; throw e; })]); }
    catch (e) { content.innerHTML = '<h2 class="page-title">🗺️ 내 노선도</h2>' + errBox(e); return; }
    const groups = C.routeGroups || [], types = C.trainTypes || [];
    const LINES = {}; groups.forEach(g => g.lines.forEach(l => { LINES[l[0]] = { id: l[0], short: l[1], name: l[3] || l[1], color: l[2], group: g.name }; }));
    const TYPES = {}; types.forEach(t => { TYPES[t.id] = t; });
    const get = (k, key) => marks.find(m => m.kind === k && m.key === key);
    /* 열차 종류마다 노선 묶음(sections)을 하나로 맞춰요: 노선은 { r: 이름, span: 구간, color, key, label } */
    const secsOf = t => {
      const raw = t.sections === 'KTX' ? (C.ktxSections || []) : Array.isArray(t.sections) ? t.sections : [{ name: '', tag: '', routes: (t.routes || []).map(r => [r, '']) }];
      return raw.map(sec => ({ name: sec.name, routes: sec.routes.map(([r, span, col]) => ({ r, span: span || '', color: col || t.color, key: t.id + ':' + (sec.tag ? sec.tag + ':' : '') + r, label: t.name + ' ' + r + (raw.length > 1 && sec.tag ? ' (' + sec.tag + ')' : '') })) }));
    };
    const legColor = l => l.mode === 'line' ? ((LINES[l.ref] || {}).color || '#777') : l.mode === 'train' ? ((TYPES[String(l.ref).replace(/^train:/, '')] || {}).color || '#555') : '#2e8b3d';
    const modeIcon = l => l.mode === 'bus' ? '🚌' : l.mode === 'train' ? '🚆' : '🚇';
    const legPill = l => `<span class="mm-pill" style="--lc:${esc(legColor(l))}">${modeIcon(l)} ${esc(l.label)}</span>`;
    const tripHtml = t => `<li class="mm-trip"><div class="mm-trip-h"><b>${esc(t.date)}</b>${t.note ? ` <small>${esc(t.note)}</small>` : ''}<button type="button" class="mm-x" data-tdel="${esc(t.id)}" aria-label="이 이동 기록 지우기">✕</button></div>
      <div class="mm-legs">${t.legs.map((l, i) => `${i ? '<span class="mm-xfer" title="환승">⇄ 환승</span>' : ''}<span class="mm-leg-v">${legPill(l)} <span>${esc(l.from)}</span> → <span>${esc(l.to)}</span></span>`).join('')}</div></li>`;

    const draw = () => {
      if (mmLeaflet) { try { mmLeaflet.remove(); } catch (e) {} mmLeaflet = null; }
      const lineIds = Object.keys(LINES);
      const riddenLines = marks.filter(m => m.kind === 'line' && lineIds.includes(m.key)), doneLines = riddenLines.filter(m => m.status === 'done');
      const trainMarks = marks.filter(m => m.kind === 'train'), stops = marks.filter(m => m.kind === 'station'), buses = marks.filter(m => m.kind === 'bus');
      const total = riddenLines.length + trainMarks.length;
      const title = MM_TITLES.filter(t => total >= t[0]).pop()[1];
      content.innerHTML = `<h2 class="page-title">🗺️ 내 노선도</h2>
        <div class="panel raised mm-sum"><div class="mm-title">🎫 ${esc(title)}</div>
          <div class="mm-stats"><span><b>${total}</b> 타 본 노선</span><span><b>${doneLines.length}</b> 완주</span><span><b>${stops.length}</b> 가 본 역</span><span><b>${buses.length}</b> 타 본 버스</span>${trips ? `<span><b>${trips.length}</b> 이동 기록</span>` : ''}</div></div>
        <div class="mm-tabs" role="tablist">${[['lines', '🚇 노선 체크'], ['trips', '🧭 이동 기록'], ['map', '🗺 내 지도']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${mmTab === k}" class="mm-tab${mmTab === k ? ' on' : ''}" data-tab="${k}">${t}</button>`).join('')}</div>
        <div id="mmBody"></div>`;
      content.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { mmTab = b.dataset.tab; draw(); });
      const body = $('#mmBody');
      if (mmTab === 'lines') drawLines(body, stops, buses);
      else if (mmTab === 'trips') drawTrips(body);
      else drawMap(body).catch(e => { body.innerHTML = errBox(e); });
    };

    /* --- 탭 1: 노선 체크 --- */
    const drawLines = (body, stops, buses) => {
      if (!mmTrainSel || !TYPES[mmTrainSel]) mmTrainSel = (types[0] || {}).id || '';
      const tt = TYPES[mmTrainSel];
      body.innerHTML = `<div class="msg info">노선을 누를 때마다 <b>안 탔어요 → 타 봤어요 → ★완주</b>(모든 역 방문) → 안 탔어요 순서로 바뀌어요. 나만 볼 수 있어요.</div>
        ${groups.map(g => { const n = g.lines.filter(l => get('line', l[0])).length;
          return `<div class="sub-title"><span>${esc(g.name)}</span><small>${n}/${g.lines.length}</small></div><div class="mm-lines">${g.lines.map(([id, nm, col]) => {
            const m = get('line', id), st = !m ? 0 : m.status === 'done' ? 2 : 1;
            return `<button type="button" class="mm-line s${st}" data-line="${esc(id)}" style="--lc:${esc(col)}" aria-label="${esc(g.name)} ${esc(nm)} — ${['안 탔어요', '타 봤어요', '완주'][st]}"><i aria-hidden="true">${st === 2 ? '★' : st === 1 ? '●' : '○'}</i>${esc(nm)}</button>`; }).join('')}</div>`; }).join('')}
        <div class="sub-title"><span>🚆 철도 열차</span><small>열차 종류를 누르면 노선이 나와요</small></div>
        <div class="mm-lines" role="group" aria-label="열차 종류">${types.map(t => { const n = marks.filter(m => m.kind === 'train' && m.key.startsWith(t.id + ':')).length;
          return `<button type="button" class="mm-line mm-type s${t.id === mmTrainSel ? 2 : n ? 1 : 0}" data-type="${esc(t.id)}" style="--lc:${esc(t.color)}" aria-pressed="${t.id === mmTrainSel}">${esc(t.name)}${n ? ` <small>${n}</small>` : ''}</button>`; }).join('')}</div>
        ${tt ? `<div class="panel sunken mm-routes"><div class="mm-routes-h"><b style="color:${esc(tt.color)}">${esc(tt.name)}</b>${tt.note ? ` <small>(${esc(tt.note)})</small>` : ''} — 타 본 노선을 눌러 표시해요</div>${secsOf(tt).map(sec => `${sec.name ? `<div class="mm-sec">${esc(sec.name)}</div>` : ''}<div class="mm-lines">${sec.routes.map(rt => {
          const m = get('train', rt.key);
          return `<button type="button" class="mm-line s${m ? 1 : 0}" data-train="${esc(rt.key)}" data-label="${esc(rt.label)}" style="--lc:${esc(rt.color)}" aria-pressed="${!!m}"><i aria-hidden="true">${m ? '●' : '○'}</i><span>${esc(rt.r)}${rt.span ? `<small class="mm-span">${esc(rt.span)}</small>` : ''}</span></button>`; }).join('')}</div>`).join('')}</div>` : ''}
        <div class="sub-title"><span>📍 내 역·버스 기록</span><small>${stops.length + buses.length}</small></div>
        <form class="panel sunken mm-add" id="mmForm" autocomplete="off">
          <select class="input" name="kind" aria-label="종류" style="width:auto"><option value="station">🚉 역</option><option value="bus">🚌 버스</option></select>
          <input class="input" name="name" maxlength="20" placeholder="역 이름 또는 버스 번호 (예: 대모산입구, 146)" aria-label="이름" required>
          <input class="input" name="note" maxlength="60" placeholder="메모 (선택)" aria-label="메모">
          <button class="btn primary" type="submit">추가</button></form>
        <div class="mm-chips">${[...stops, ...buses].map(m => `<span class="mm-chip ${m.kind}" title="${esc(m.note || '')}"><b>${m.kind === 'bus' ? '🚌' : '🚉'}</b> ${esc(m.label)}${m.note ? ` <small>${esc(m.note)}</small>` : ''}<button type="button" data-del="${esc(m.kind)}:${esc(m.key)}" aria-label="${esc(m.label)} 지우기">✕</button></span>`).join('') || '<div class="empty">아직 기록이 없어요. 가 본 역이나 타 본 버스를 추가해 보세요! (이동 기록을 남기면 역이 자동으로 들어와요)</div>'}</div>`;
      body.querySelectorAll('[data-line]').forEach(b => b.onclick = async () => {
        const id = b.dataset.line, nm = LINES[id].name, m = get('line', id);
        try {
          if (!m) { await A.routeMarkSet('line', id, nm, 'ridden', ''); marks.push({ kind: 'line', key: id, label: nm, status: 'ridden', note: '' }); }
          else if (m.status === 'ridden') { await A.routeMarkSet('line', id, nm, 'done', ''); m.status = 'done'; }
          else { await A.routeMarkDel('line', id); marks = marks.filter(x => x !== m); }
          draw();
        } catch (e) { alertBox(e.message, '오류', '⚠️'); }
      });
      body.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { mmTrainSel = b.dataset.type; draw(); });
      body.querySelectorAll('[data-train]').forEach(b => b.onclick = async () => {
        const key = b.dataset.train, m = get('train', key);
        try {
          if (m) { await A.routeMarkDel('train', key); marks = marks.filter(x => x !== m); }
          else { await A.routeMarkSet('train', key, b.dataset.label, 'ridden', ''); marks.push({ kind: 'train', key, label: b.dataset.label, status: 'ridden', note: '' }); }
          draw();
        } catch (e) { alertBox(e.message, '오류', '⚠️'); }
      });
      body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
        const [k, key] = b.dataset.del.split(':');
        try { await A.routeMarkDel(k, key); marks = marks.filter(x => !(x.kind === k && x.key === key)); draw(); } catch (e) { alertBox(e.message, '오류', '⚠️'); }
      });
      $('#mmForm').onsubmit = async e => {
        e.preventDefault(); const f = e.target, name = f.name.value.trim(), kind = f.kind.value;
        if (!name) return;
        try {
          const label = kind === 'bus' && /^[0-9A-Za-z-]+$/.test(name) ? name + '번' : name;
          await A.routeMarkSet(kind, name.toLowerCase(), label, 'ridden', f.note.value);
          marks = await A.routeMarks(); draw(); toast('기록했어요 🗺️');
        } catch (x) { alertBox(x.message, '오류', '⚠️'); }
      };
    };

    /* --- 탭 2: 이동 기록 (출발역 → 도착역, 타고 간 노선, 환승) --- */
    const drawTrips = body => {
      if (!trips) { body.innerHTML = '<div class="msg err">이동 기록은 아직 준비 중이에요. (Supabase에서 v4_staff.sql 을 다시 실행해 주세요)</div>'; return; }
      const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
      const stNames = [...new Set([...marks.filter(m => m.kind === 'station').map(m => m.label), ...trips.flatMap(t => t.legs.flatMap(l => [l.from, l.to]))])].sort();
      const modeOpts = `<option value="">노선 고르기</option>${groups.map(g => `<optgroup label="${esc(g.name)}">${g.lines.map(l => `<option value="line:${esc(l[0])}">${esc(l[3] || l[1])}</option>`).join('')}</optgroup>`).join('')}<optgroup label="철도 열차">${types.map(t => `<option value="train:${esc(t.id)}">${esc(t.name)}</option>`).join('')}</optgroup><optgroup label="버스"><option value="bus">🚌 버스</option></optgroup>`;
      body.innerHTML = `<div class="msg info">어디서 어디까지 <b>어느 노선</b>을 타고 갔는지 적어요. 갈아탔다면 <b>＋ 환승 추가</b>로 이어서 적어요. 적은 기록은 <b>🗺 내 지도</b>에서 노선도처럼 볼 수 있어요. 나만 볼 수 있어요.</div>
        <form class="panel sunken mm-trip-form" id="mmTrip" autocomplete="off">
          <div class="mm-trip-top"><label>날짜 <input class="input" type="date" name="date" value="${today}" max="${today}" required></label>
            <label class="grow">메모 <input class="input" name="note" maxlength="60" placeholder="예: 학원 가는 길 (선택)"></label></div>
          <div id="mmLegs"></div>
          <datalist id="mmSt">${stNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          <div class="mm-trip-btns"><button type="button" class="btn" id="mmAddLeg">＋ 환승 추가</button><button class="btn primary" type="submit">기록하기</button></div>
          <div class="err-line" id="mmErr" role="alert"></div></form>
        <div class="sub-title"><span>🧭 내 이동 기록</span><small>${trips.length}/300</small></div>
        ${trips.length ? `<ul class="mm-trips">${trips.map(tripHtml).join('')}</ul>` : '<div class="empty">아직 이동 기록이 없어요. 위에 첫 이동을 적어 보세요!</div>'}`;
      const box = $('#mmLegs');
      const addLeg = (from = '') => {
        const n = box.children.length; if (n >= 8) return;
        const row = document.createElement('div'); row.className = 'mm-leg-row';
        row.innerHTML = `${n ? '<div class="mm-xfer-line">⇄ 환승</div>' : ''}<div class="mm-leg-in"><select class="input" name="mode" aria-label="${n + 1}번째 구간 노선">${modeOpts}</select>
          <input class="input bus" name="bus" maxlength="12" placeholder="버스 번호" aria-label="버스 번호" hidden>
          <input class="input" name="from" list="mmSt" maxlength="20" placeholder="출발 (역·정류장)" aria-label="${n + 1}번째 구간 출발" value="${esc(from)}" required>
          <span aria-hidden="true">→</span>
          <input class="input" name="to" list="mmSt" maxlength="20" placeholder="도착" aria-label="${n + 1}번째 구간 도착" required>
          ${n ? '<button type="button" class="mm-x" aria-label="이 구간 지우기">✕</button>' : ''}</div>`;
        row.querySelector('select').onchange = e => { const bus = row.querySelector('.bus'); bus.hidden = e.target.value !== 'bus'; bus.required = e.target.value === 'bus'; };
        const x = row.querySelector('.mm-x'); if (x) x.onclick = () => { row.remove(); $('#mmAddLeg').disabled = false; };
        box.appendChild(row);
      };
      addLeg();
      $('#mmAddLeg').onclick = () => { const last = box.lastElementChild; addLeg(last ? last.querySelector('[name=to]').value : ''); if (box.children.length >= 8) $('#mmAddLeg').disabled = true; const t = box.lastElementChild.querySelector('select'); t.focus(); };
      $('#mmTrip').onsubmit = async e => {
        e.preventDefault(); const f = e.target, err = $('#mmErr'); err.textContent = '';
        const legs = [...box.children].map(r => {
          const v = r.querySelector('select').value, bus = r.querySelector('.bus').value.trim();
          let mode = '', ref = '', label = '';
          if (v.startsWith('line:')) { mode = 'line'; ref = v.slice(5); label = (LINES[ref] || {}).name || ref; }
          else if (v.startsWith('train:')) { mode = 'train'; ref = v; label = (TYPES[v.slice(6)] || {}).name || v; }
          else if (v === 'bus' && bus) { mode = 'bus'; ref = bus.toLowerCase(); label = /^[0-9A-Za-z-]+$/.test(bus) ? bus + '번' : bus; }
          return { mode, ref, label, from: r.querySelector('[name=from]').value, to: r.querySelector('[name=to]').value };
        });
        const btn = f.querySelector('[type=submit]'); btn.disabled = true;
        try {
          await A.tripAdd({ date: f.date.value, legs, note: f.note.value });
          /* 탄 노선·지나간 역은 노선 체크와 역 기록에도 알아서 넣어 줘요 (실패해도 이동 기록은 이미 저장됐어요) */
          try {
            for (const l of legs) {
              if (l.mode === 'line' && !get('line', l.ref)) await A.routeMarkSet('line', l.ref, l.label, 'ridden', '');
              for (const nm of [l.from, l.to]) if (l.mode !== 'bus' && !get('station', nm.toLowerCase()) && !marks.some(m => m.kind === 'station' && mmNorm(m.label) === mmNorm(nm))) await A.routeMarkSet('station', nm.toLowerCase(), nm, 'ridden', '');
              if (l.mode === 'bus' && !get('bus', l.ref)) await A.routeMarkSet('bus', l.ref, l.label, 'ridden', '');
            }
          } catch (x) { /* 무시 */ }
          marks = await A.routeMarks(); trips = await A.trips(); toast('이동을 기록했어요 🧭'); draw();
        } catch (x) { err.textContent = '⚠ ' + x.message; btn.disabled = false; }
      };
      body.querySelectorAll('[data-tdel]').forEach(b => b.onclick = async () => {
        if (!(await confirmBox('이 이동 기록을 지울까요?', '이동 기록 삭제', '삭제', '취소'))) return;
        try { await A.tripDel(b.dataset.tdel); trips = trips.filter(t => t.id !== b.dataset.tdel); draw(); } catch (x) { alertBox(x.message, '오류', '⚠️'); }
      });
    };

    /* --- 탭 3: 내 지도 (기록한 역을 점, 탄 구간을 노선 색 선으로 이은 나만의 노선도) --- */
    const buildGraph = () => {
      const nodes = new Map(), edges = new Map(); let transfers = 0;
      const node = nm => { const k = mmNorm(nm); if (!nodes.has(k)) nodes.set(k, { key: k, label: nm.replace(/역$/, '') || nm, xfer: 0, n: 0 }); const v = nodes.get(k); v.n++; return v; };
      const edge = (a, b, color, label, dashed) => {
        if (a === b) return; const [lo, hi] = a.key < b.key ? [a, b] : [b, a], id = lo.key + '|' + hi.key + '|' + label;
        if (!edges.has(id)) edges.set(id, { id, a: lo, b: hi, color, label, dashed: !!dashed, n: 0 }); edges.get(id).n++;
      };
      trips.slice().reverse().forEach(t => t.legs.forEach((l, i) => {
        const a = node(l.from), b = node(l.to), col = legColor(l);
        edge(a, b, col, l.label);
        const nx = t.legs[i + 1];
        if (nx) { if (mmNorm(nx.from) === b.key) { b.xfer++; transfers++; } else edge(b, node(nx.from), '#888', '도보·기타 이동', true); }
      }));
      return { nodes: [...nodes.values()], edges: [...edges.values()], transfers };
    };
    const forceLayout = (nodes, edges, W, H) => {
      const n = nodes.length; if (!n) return;
      nodes.forEach((v, i) => { const a = (i / n) * Math.PI * 2 + (mmHash(v.key) % 100) / 300, r = 100 + (mmHash(v.key + 'r') % 80); v.x = W / 2 + Math.cos(a) * r; v.y = H / 2 + Math.sin(a) * r; });
      const L = 120, K2 = L * L * 2.2;
      for (let it = 0; it < 400; it++) {
        const cool = 1 - it / 400; nodes.forEach(v => { v.dx = 0; v.dy = 0; });
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const a = nodes[i], b = nodes[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy; if (d2 < 0.01) { dx = 0.1; dy = 0.1; d2 = 0.02; }
          const d = Math.sqrt(d2), f = K2 / d2; a.dx += dx / d * f * d; a.dy += dy / d * f * d; b.dx -= dx / d * f * d; b.dy -= dy / d * f * d;
        }
        edges.forEach(e => { const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 0.1, f = (d - L) * 0.12; e.a.dx += dx / d * f; e.a.dy += dy / d * f; e.b.dx -= dx / d * f; e.b.dy -= dy / d * f; });
        nodes.forEach(v => { v.dx += (W / 2 - v.x) * 0.012; v.dy += (H / 2 - v.y) * 0.012; const m = Math.sqrt(v.dx * v.dx + v.dy * v.dy) || 1, lim = 14 * cool + 0.4; v.x += v.dx / m * Math.min(m, lim); v.y += v.dy / m * Math.min(m, lim); });
      }
      const xs = nodes.map(v => v.x), ys = nodes.map(v => v.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const pad = 70, sx = (W - pad * 2) / Math.max(1, x1 - x0), sy = (H - pad * 2) / Math.max(1, y1 - y0), s = Math.min(sx, sy, 2.2);
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; nodes.forEach(v => { v.x = W / 2 + (v.x - cx) * s; v.y = H / 2 + (v.y - cy) * s; });
    };
    /* --- 실제 지도: 기록한 역을 실제 좌표(OpenStreetMap)에 찍고 노선 색 선으로 이어요 --- */
    const geoIdx = () => {
      const D = window.STATION_DATA;
      if (!mmIdx) {
        const mk = arr => { const m = new Map(); arr.forEach(([n, la, lo]) => { [mmNorm(n), mmNorm(String(n).replace(/\(.*?\)/g, ''))].forEach(k => { if (k && !m.has(k)) m.set(k, [la, lo]); }); }); return m; };
        mmIdx = { line: {}, all: new Map(), rail: mk(D.rail), alias: D.alias || {} };
        Object.keys(D.urban).forEach(id => { const m = mk(D.urban[id]); mmIdx.line[id] = m; m.forEach((pt, k) => { const a = mmIdx.all.get(k) || []; a.push(pt); mmIdx.all.set(k, a); }); });
      }
      return mmIdx;
    };
    const kmBetween = (a, b) => { const dx = (a[1] - b[1]) * Math.cos((a[0] + b[0]) * Math.PI / 360), dy = a[0] - b[0]; return Math.sqrt(dx * dx + dy * dy) * 111; };
    const nameKeys = (ix, nm) => {
      const raw = String(nm || '').trim(), out = [], add = x => { x = mmNorm(x); if (x && !out.includes(x)) out.push(x); };
      add(raw); if (ix.alias[raw]) add(ix.alias[raw]); if (ix.alias[mmNorm(raw)]) add(ix.alias[mmNorm(raw)]); add(raw.replace(/\(.*?\)/g, '')); return out;
    };
    const uniqPts = list => { const o = []; list.forEach(pt => { if (!o.some(q => kmBetween(q, pt) < 0.8)) o.push(pt); }); return o; };
    const geoCands = (ix, leg, nm) => {
      if (leg.mode === 'bus') return [];
      const ks = nameKeys(ix, nm), first = fn => { for (const k of ks) { const r = fn(k); if (r.length) return r; } return []; };
      const rail = k => ix.rail.has(k) ? [ix.rail.get(k)] : [], urban = k => ix.all.get(k) || [];
      if (leg.mode === 'line') { const own = ix.line[leg.ref], a = own ? first(k => own.has(k) ? [own.get(k)] : []) : []; if (a.length) return a; const b = first(urban); return uniqPts(b.length ? b : first(rail)); }
      return uniqPts(first(rail).length ? first(rail) : first(urban));
    };
    const geoLeg = (ix, l) => {
      const A = geoCands(ix, l, l.from), B = geoCands(ix, l, l.to);
      if (A.length && B.length) { let best = null; A.forEach(a => B.forEach(b => { const d = kmBetween(a, b); if (!best || d < best[0]) best = [d, a, b]; })); return [best[1], best[2]]; }
      return [A[0] || null, B[0] || null];
    };
    const buildGeo = () => {
      const ix = geoIdx(), nodes = [], edges = new Map(), miss = new Set(); let transfers = 0, drawn = 0;
      const node = (nm, pt) => { const k = nameKeys(ix, nm)[0]; let v = nodes.find(n => n.key === k && kmBetween(n.p, pt) < 1.5); if (!v) { v = { i: nodes.length, key: k, label: String(nm).trim().replace(/역$/, '') || nm, p: pt, xfer: 0 }; nodes.push(v); } return v; };
      const edge = (a, b, color, label, dashed, path) => {
        if (a === b) return; const lo = a.i < b.i ? a : b, hi = a.i < b.i ? b : a, id = lo.i + '|' + hi.i + '|' + label;
        if (!edges.has(id)) edges.set(id, { id, a: lo, b: hi, color, label, dashed: !!dashed, path, n: 0 }); edges.get(id).n++;
      };
      /* 탄 노선·열차 종류에 맞춰 선로 위의 실제 경로를 찾아요 */
      const legSpec = l => { if (l.mode !== 'train') return { names: (C.routeOsm || {})[l.ref] || [] }; const id = String(l.ref).replace(/^train:/, ''); return { hs: ['ktx', 'ktxs', 'ktxc'].includes(id) ? true : id === 'ktxe' ? null : false }; };
      const pathCache = new Map(); let nopath = 0; const noTrack = new Set(); const NO_TRACK = { dg3: '대구 3호선(모노레일)' };
      const pathOf = (l, a, b) => { const k = l.mode + '|' + l.ref + '|' + a.i + '|' + b.i; if (!pathCache.has(k)) { let r = null; try { r = window.RailRoute.route(a.p, b.p, legSpec(l)); } catch (e) {} pathCache.set(k, r && r.pts.length > 1 ? r.pts : null); } return pathCache.get(k); };
      trips.slice().reverse().forEach(t => {
        const N = t.legs.map(l => {
          const [pa, pb] = geoLeg(ix, l);
          if (l.mode !== 'bus') { if (!pa) miss.add(String(l.from).trim()); if (!pb) miss.add(String(l.to).trim()); }
          return [pa && node(l.from, pa), pb && node(l.to, pb)];
        });
        t.legs.forEach((l, i) => {
          const [a, b] = N[i]; if (a && b && a !== b) { const pts = pathOf(l, a, b); if (pts) { edge(a, b, legColor(l), l.label, false, pts); drawn++; } else if (NO_TRACK[l.ref]) noTrack.add(NO_TRACK[l.ref]); else nopath++; }
          const nx = N[i + 1]; if (b && nx && nx[0]) { if (nx[0] === b) { b.xfer++; transfers++; } else if (kmBetween(b.p, nx[0].p) < 3) edge(b, nx[0], '#888', '도보·기타 이동', true, [b.p, nx[0].p]); }
        });
      });
      return { nodes, edges: [...edges.values()], miss: [...miss], transfers, drawn, nopath, noTrack: [...noTrack] };
    };
    const modeBar = cur => `<div class="mm-mode" role="group" aria-label="지도 종류"><button type="button" class="btn sm${cur === 'real' ? ' primary' : ''}" data-mode="real" aria-pressed="${cur === 'real'}">🌏 실제 지도</button><button type="button" class="btn sm${cur === 'schem' ? ' primary' : ''}" data-mode="schem" aria-pressed="${cur === 'schem'}">🧩 노선도</button></div>`;
    const bindMode = () => content.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mmMapMode = b.dataset.mode; draw(); });
    const drawReal = body => {
      const g = buildGeo();
      if (!g.nodes.length) return drawSchem(body, `<div class="msg info">기록한 역의 위치를 좌표 데이터에서 찾지 못해서 노선도로 보여 줘요.${g.miss.length ? ' (못 찾은 역: ' + g.miss.slice(0, 8).map(esc).join(', ') + ')' : ''}</div>`);
      const used = new Map(); g.edges.forEach(e => { if (!e.dashed) { const u = used.get(e.label) || { color: e.color, n: 0 }; u.n += e.n; used.set(e.label, u); } });
      const hidden = new Set();
      body.innerHTML = `${modeBar('real')}<div class="mm-map-bar"><small>지명 없는 백지도 위에 탄 노선을 실제 선로 모양대로 그렸어요 · 범례를 누르면 그 노선을 숨겨요</small></div>
        <div class="panel sunken mm-lmap-wrap"><div id="mmLeaf" class="mm-lmap" role="application" aria-label="내 이동 기록 지도"></div></div>
        <div class="mm-legend" id="mmLegend">${[...used].map(([lb, u]) => `<button type="button" class="mm-pill" data-lg="${esc(lb)}" style="--lc:${esc(u.color)}" aria-pressed="true">${esc(lb)} <small>×${u.n}</small></button>`).join('')}</div>
        <div class="mm-stats mm-map-stats"><span><b>${g.nodes.length}</b> 역</span><span><b>${g.drawn}</b> 구간</span><span><b>${g.transfers}</b> 환승</span></div>
        ${g.noTrack.length ? `<div class="msg info"><b>${g.noTrack.map(esc).join(', ')}</b>은(는) 선로 지도 자료에 없어서 역만 점으로 표시했어요. (선은 긋지 않았어요)</div>` : ''}
        ${g.nopath ? `<div class="msg info">선로에서 경로를 못 찾은 구간이 <b>${g.nopath}</b>개 있어서 선을 긋지 않았어요. (역은 점으로 찍었어요. 선로 데이터에 없는 노선일 수 있어요.)</div>` : ''}
        ${g.miss.length ? `<div class="msg info">지도에 못 찍은 역 <b>${g.miss.length}</b>곳: ${g.miss.slice(0, 12).map(esc).join(', ')}${g.miss.length > 12 ? ' …' : ''}<br><small>좌표 데이터에 없는 이름이에요. 역 이름의 오타나 새로 생긴 역인지 확인해 주세요. 🧩 노선도에서는 볼 수 있어요.</small></div>` : ''}
        <p class="mm-note">※ 선로 모양 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자(ODbL) · 시도 경계 통계청 2018 · 역 위치는 공공데이터포털(전국도시철도역사정보, 한국철도공사 철도역 위치) 기준이에요. 경로는 선로를 따라 자동으로 찾은 거라 실제 운행 경로와 조금 다를 수 있어요. 정류장(버스)은 찍지 않아요.</p>`;
      bindMode();
      const L = window.L, el = $('#mmLeaf');
      const map = mmLeaflet = L.map(el, { zoomSnap: 0.5, minZoom: 6, maxZoom: 15, maxBounds: [[32.5, 124], [39.5, 132.5]], maxBoundsViscosity: 0.7 }).setView([36.4, 127.8], 7);
      map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
      map.attributionControl.addAttribution('선로 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자 · 경계 통계청');
      /* 백지도: 시도 경계(해안선 포함)만 그려요. 지명·도로·강은 없어요 */
      const land = L.layerGroup().addTo(map);
      window.KOREA_GEO.forEach(([nm, rings]) => rings.forEach(r => L.polygon(r.map(([x, y]) => [y, x]), { color: '#9aa7b4', weight: 1, fillColor: '#fff', fillOpacity: 1, interactive: false, smoothFactor: 1 }).addTo(land)));
      const layer = L.layerGroup().addTo(map);
      const paint = () => {
        layer.clearLayers();
        const byPair = {}; g.edges.forEach(e => { if (hidden.has(e.label)) return; const k = e.a.i + '|' + e.b.i; (byPair[k] = byPair[k] || []).push(e); });
        Object.values(byPair).forEach(list => list.forEach((e, i) => {
          const pl = L.polyline(e.path, { color: e.color, weight: e.dashed ? 3 : 4 + (list.length - 1 - i) * 4, opacity: e.dashed ? .8 : .92, dashArray: e.dashed ? '2 8' : null, lineCap: 'round', lineJoin: 'round' });
          pl.bindTooltip(esc(e.label), { sticky: true }); pl.addTo(layer);
        }));
        const live = new Set(); g.edges.forEach(e => { if (!hidden.has(e.label)) { live.add(e.a.i); live.add(e.b.i); } });
        g.nodes.forEach(v => {
          if (g.edges.length && !live.has(v.i)) return;
          L.circleMarker(v.p, { radius: v.xfer ? 9 : 6, color: '#222', weight: v.xfer ? 4 : 3, fillColor: '#fff', fillOpacity: 1 })
            .bindTooltip(esc(v.label), { permanent: true, direction: 'right', offset: [8, 0], className: 'mm-tip' }).addTo(layer);
        });
      };
      paint();
      const allPts = g.nodes.map(v => v.p).concat(...g.edges.map(e => e.path));
      const lab = () => el.classList.toggle('mm-nolbl', g.nodes.length > 8 && map.getZoom() < 9);
      const fit = () => { map.invalidateSize(); if (g.nodes.length === 1) map.setView(g.nodes[0].p, 12); else map.fitBounds(L.latLngBounds(allPts), { padding: [36, 36], maxZoom: 13 }); lab(); };
      map.on('zoomend', lab); fit(); setTimeout(fit, 120);
      content.querySelectorAll('[data-lg]').forEach(b => b.onclick = () => { const lb = b.dataset.lg, off = !hidden.has(lb); off ? hidden.add(lb) : hidden.delete(lb); b.setAttribute('aria-pressed', String(!off)); b.classList.toggle('off', off); paint(); });
    };
    const drawMap = async body => {
      if (!trips) { body.innerHTML = '<div class="msg err">이동 기록이 아직 준비 중이에요. (Supabase에서 v4_staff.sql 을 다시 실행해 주세요)</div>'; return; }
      if (!trips.length) { body.innerHTML = '<div class="empty">지도를 그릴 이동 기록이 없어요. <b>🧭 이동 기록</b> 탭에서 출발·도착역과 노선을 적으면 여기에 내 지도가 그려져요!</div>'; return; }
      if (mmMapMode !== 'real') return drawSchem(body, '');
      body.innerHTML = '<div class="msg info">🌏 지도를 불러오는 중…</div>';
      try { await mmLoadGeo(); }
      catch (e) { if (mmTab === 'map' && body.isConnected) drawSchem(body, '<div class="msg err">실제 지도를 불러오지 못해서 노선도로 보여 줘요. 인터넷 연결이나 광고 차단 프로그램을 확인해 주세요.</div>'); return; }
      if (mmTab !== 'map' || !body.isConnected) return;
      drawReal(body);
    };
    const drawSchem = (body, note) => {
      const W = 900, H = 560, g = buildGraph(); forceLayout(g.nodes, g.edges, W, H);
      const used = new Map(); g.edges.forEach(e => { if (!e.dashed) { const u = used.get(e.label) || { color: e.color, n: 0 }; u.n += e.n; used.set(e.label, u); } });
      const hidden = new Set();
      body.innerHTML = `${modeBar('schem')}${note || ''}<div class="mm-map-bar"><button class="btn sm" id="mmRe" type="button">🔀 다시 배치</button><button class="btn sm" id="mmPng" type="button">🖼 이미지로 저장</button><small>점을 끌어서 옮길 수 있어요 · 범례를 누르면 그 노선을 숨겨요</small></div>
        <div class="panel sunken mm-map"><svg id="mmSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="내 이동 기록 노선도"></svg></div>
        <div class="mm-legend" id="mmLegend">${[...used].map(([lb, u]) => `<button type="button" class="mm-pill" data-lg="${esc(lb)}" style="--lc:${esc(u.color)}" aria-pressed="true">${esc(lb)} <small>×${u.n}</small></button>`).join('')}</div>
        <div class="mm-stats mm-map-stats"><span><b>${g.nodes.length}</b> 역·정류장</span><span><b>${trips.reduce((a, t) => a + t.legs.length, 0)}</b> 구간</span><span><b>${g.transfers}</b> 환승</span></div>
        <p class="mm-note">※ 이 화면은 실제 위치가 아니라, 기록한 역을 이어서 자동으로 배치한 <b>나만의 노선도</b>예요. 실제 위치는 <b>🌏 실제 지도</b>에서 볼 수 있어요.</p>`;
      bindMode();
      const svg = $('#mmSvg'), cs = getComputedStyle(content), ink = cs.color;
      const paint = () => {
        const byPair = {}; g.edges.forEach(e => { if (hidden.has(e.label)) return; const k = e.a.key + '|' + e.b.key; (byPair[k] = byPair[k] || []).push(e); });
        let out = '';
        Object.values(byPair).forEach(list => list.forEach((e, i) => {
          const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1, off = (i - (list.length - 1) / 2) * 8, ox = -dy / d * off, oy = dx / d * off;
          out += `<line x1="${(e.a.x + ox).toFixed(1)}" y1="${(e.a.y + oy).toFixed(1)}" x2="${(e.b.x + ox).toFixed(1)}" y2="${(e.b.y + oy).toFixed(1)}" stroke="${esc(e.color)}" stroke-width="${e.dashed ? 3 : Math.min(9, 5 + e.n)}" stroke-linecap="round"${e.dashed ? ' stroke-dasharray="2 7"' : ''} opacity="${e.dashed ? .7 : .95}"><title>${esc(e.label)} ×${e.n}</title></line>`;
        }));
        g.nodes.forEach(v => {
          const x = v.x.toFixed(1), y = v.y.toFixed(1), big = v.xfer > 0;
          out += `<g data-n="${esc(v.key)}" style="cursor:grab"><circle cx="${x}" cy="${y}" r="${big ? 13 : 9}" fill="#fff" stroke="${esc(ink)}" stroke-width="${big ? 4 : 3}"/>${big ? `<circle cx="${x}" cy="${y}" r="5" fill="${esc(ink)}"/>` : ''}<text x="${(v.x + 16).toFixed(1)}" y="${(v.y - 12).toFixed(1)}" font-size="15" font-weight="700" fill="${esc(ink)}" stroke="#fff" stroke-width="4" paint-order="stroke" stroke-linejoin="round">${esc(v.label)}</text></g>`;
        });
        svg.innerHTML = out;
      };
      paint();
      let drag = null;
      const pt = e => { const m = svg.getScreenCTM().inverse(), p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(m); };
      svg.onpointerdown = e => { const n = e.target.closest('[data-n]'); if (!n) return; drag = g.nodes.find(v => v.key === n.dataset.n); try { svg.setPointerCapture(e.pointerId); } catch (x) {} };
      svg.onpointermove = e => { if (!drag) return; const p = pt(e); drag.x = Math.max(10, Math.min(W - 10, p.x)); drag.y = Math.max(10, Math.min(H - 10, p.y)); paint(); };
      svg.onpointerup = svg.onpointercancel = () => { drag = null; };
      $('#mmRe').onclick = () => { g.nodes.forEach((v, i) => { v.key0 = v.key; }); const salt = Math.random().toString(36).slice(2); g.nodes.forEach(v => { v.key = v.key0 + salt.slice(0, 2); }); forceLayout(g.nodes, g.edges, W, H); g.nodes.forEach(v => { v.key = v.key0; }); paint(); };
      content.querySelectorAll('[data-lg]').forEach(b => b.onclick = () => { const lb = b.dataset.lg, off = !hidden.has(lb); off ? hidden.add(lb) : hidden.delete(lb); b.setAttribute('aria-pressed', String(!off)); b.classList.toggle('off', off); paint(); });
      $('#mmPng').onclick = () => {
        const bg = getComputedStyle(document.body).backgroundColor || '#fff', clone = svg.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('width', W * 2); clone.setAttribute('height', H * 2);
        clone.insertAdjacentHTML('afterbegin', `<rect width="${W}" height="${H}" fill="#fff"/>`);
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' })), img = new Image();
        img.onload = () => { const cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2; cv.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(url);
          cv.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'my-route-map.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }); };
        img.onerror = () => { URL.revokeObjectURL(url); alertBox('이미지를 만들지 못했어요. 화면을 캡처해 주세요.', '저장 실패', '⚠️'); };
        img.src = url;
      };
    };
    draw();
  }

  /* ---------- 내 스크랩 ---------- */

  window.MyMap = {
    init: ctx => { X = ctx; content = ctx.content; },
    route: async () => { me = A.isMember && A.isMember() ? A.me() : null; await viewMyMap(); }
  };
})();
