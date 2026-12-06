/* ==========================================================
   metromap.js — 덕질역 수도권 전철 노선도 (#/metro/map, #/metro/map/역이름)
   노선·역 순서는 data/metro-lines.json, 역 위치는 js/stations.js(실제 좌표)로 그때그때 그려요.
   · 실제 좌표를 가운데(서울 도심)는 그대로, 바깥은 점점 줄여(로그 축소) 한 화면에 들어오게 해요.
   · 같은 역 이름은 한 역(환승역)으로 묶어요. 단, 1.5km 넘게 떨어진 같은 이름(예: 5호선 양평 · 경의중앙선 양평)은 다른 역.
   · 같은 구간을 여러 노선이 지나면 나란히 비켜 그려요.
   · 끌어서 이동, 휠·두 손가락으로 확대. 역을 누르면 지나는 노선과 실시간 보기 링크.
   ========================================================== */
(function () {
  'use strict';
  const { esc } = window.Common;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, MODEL = null;
  const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/역$/, '').replace(/\s+/g, '');
  /* 이름이 바뀐 역 (노선 자료 이름 → 좌표 자료 이름) */
  const RENAMED = { '신길온천': '능길', '뚝섬유원지': '자양' };
  const LAT0 = 37.553, LON0 = 126.985, KX = 88.25, KY = 110.95, R = 13, PX = 46;   // km → 지도 단위
  const W = 5;   // 노선 굵기

  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('역 위치 자료를 불러오지 못했어요.')); document.head.appendChild(s); });
  function project(lat, lon) {
    const x = (lon - LON0) * KX, y = -(lat - LAT0) * KY, r = Math.hypot(x, y);
    if (!r) return [0, 0];
    const f = R * Math.log(1 + r / R) / r;
    return [x * f * PX, y * f * PX];
  }
  const km = (a, b) => Math.hypot((a[1] - b[1]) * KX, (a[0] - b[0]) * KY);

  async function build() {
    if (MODEL) return MODEL;
    const [lines] = await Promise.all([
      fetch('data/metro-lines.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('노선 자료를 불러오지 못했어요.'); return r.json(); }).then(d => d.lines),
      window.STATION_DATA ? null : loadScript('js/stations.js'),
    ]);
    const S = window.STATION_DATA, cand = new Map();
    const add = r => { const k = norm(r[0]); (cand.get(k) || cand.set(k, []).get(k)).push([r[1], r[2]]); };
    Object.values(S.urban).forEach(g => g.forEach(add)); (S.rail || []).forEach(add);
    const cands = name => cand.get(norm(RENAMED[name] || name)) || [];

    /* 1) 갈래마다 역 좌표 고르기: 후보가 하나면 그것, 여럿이면 이미 정한 이웃에 가장 가까운 것, 없으면 이웃 사이 */
    const segs = [];
    lines.forEach(L => L.segments.forEach((sg, si) => {
      const st = sg.stations, ll = st.map(n => { const c = cands(n); return c.length === 1 ? c[0] : null; });
      for (let pass = 0; pass < 3; pass++) st.forEach((n, i) => {
        if (ll[i]) return;
        const c = cands(n); if (!c.length) return;
        let ref = null; for (let d = 1; d < st.length && !ref; d++) ref = ll[i - d] || ll[i + d] || null;
        if (!ref && pass < 2) return;
        ll[i] = ref ? c.reduce((a, b) => km(a, ref) <= km(b, ref) ? a : b) : c[0];
      });
      // 이웃 역 둘 다와 25km 넘게 떨어지면 다른 지역 같은 이름 → 버리고 이웃 사이로
      const bad = st.map((n, i) => { const p = ll[i], a = ll[i - 1], b = ll[i + 1]; return !!p && (a || b) && (!a || km(p, a) > 25) && (!b || km(p, b) > 25); });
      bad.forEach((x, i) => { if (x) ll[i] = null; });
      st.forEach((n, i) => { if (ll[i]) return; let a = i - 1, b = i + 1; while (a >= 0 && !ll[a]) a--; while (b < st.length && !ll[b]) b++;
        const A = ll[a] || ll[b], B = ll[b] || ll[a]; if (A) { const t = a >= 0 && b < st.length ? (i - a) / (b - a) : .5; ll[i] = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; } });
      const loop = (si === 0 && L.circle) || /순환/.test(sg.name || '');
      segs.push({ line: L, st, ll, loop });
    }));

    /* 2) 역(노드) 묶기 */
    const nodes = [], byName = new Map();
    const nodeFor = (name, p) => {
      const l = byName.get(name) || byName.set(name, []).get(name);
      let nd = l.find(x => km(x.ll, p) < 1.5);
      if (!nd) { nd = { id: nodes.length, name, ll: p, lines: [], edges: [] }; nodes.push(nd); l.push(nd); }
      return nd;
    };
    const edges = new Map(); // "a|b" → { a, b, lines: [] }
    segs.forEach(sg => {
      sg.ids = sg.st.map((n, i) => sg.ll[i] ? nodeFor(n, sg.ll[i]) : null);
      sg.ids.forEach(nd => { if (nd && !nd.lines.includes(sg.line.name)) nd.lines.push(sg.line.name); });
      const pairs = []; for (let i = 0; i + 1 < sg.ids.length; i++) pairs.push([sg.ids[i], sg.ids[i + 1]]);
      if (sg.loop && sg.ids.length > 2) pairs.push([sg.ids[sg.ids.length - 1], sg.ids[0]]);
      sg.pairs = pairs.filter(([a, b]) => a && b && a !== b);
      sg.pairs.forEach(([a, b]) => {
        const k = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        const e = edges.get(k) || edges.set(k, { a: a.id < b.id ? a : b, b: a.id < b.id ? b : a, lines: [] }).get(k);
        if (!e.lines.includes(sg.line.name)) e.lines.push(sg.line.name);
        if (!a.edges.includes(e)) a.edges.push(e); if (!b.edges.includes(e)) b.edges.push(e);
      });
    });
    nodes.forEach(nd => { nd.xy = project(nd.ll[0], nd.ll[1]); });
    const dup = new Set([...byName].filter(([, l]) => l.length > 1).map(([n]) => n));
    nodes.forEach(nd => { nd.label = nd.name; if (dup.has(nd.name)) nd.label = nd.name + ' (' + nd.lines[0] + ')'; nd.key = dup.has(nd.name) ? nd.name + '@' + nd.lines[0] : nd.name; });
    MODEL = { lines, segs, nodes, edges, byKey: new Map(nodes.map(n => [n.key, n])) };
    return MODEL;
  }

  /* 같은 구간을 지나는 노선끼리 비켜 그릴 거리 (구간의 a→b 방향 기준 왼쪽 법선) */
  function edgeOffset(e, line) {
    const n = e.lines.length, i = e.lines.indexOf(line);
    if (n < 2 || i < 0) return [0, 0];
    const dx = e.b.xy[0] - e.a.xy[0], dy = e.b.xy[1] - e.a.xy[1], d = Math.hypot(dx, dy) || 1, o = (i - (n - 1) / 2) * W;
    return [-dy / d * o, dx / d * o];
  }
  function draw(M) {
    const f = v => Math.round(v * 10) / 10;
    let paths = '';
    M.segs.forEach(sg => {
      if (!sg.pairs.length) return;
      const L = sg.line.name;
      // 이어진 조각마다 하나의 선으로
      const runs = []; let cur = null;
      sg.pairs.forEach(([a, b]) => { if (cur && cur[cur.length - 1] === a) cur.push(b); else { cur = [a, b]; runs.push(cur); } });
      runs.forEach(run => {
        const pts = run.map((nd, i) => {
          const es = [];
          if (i > 0) es.push(M.edges.get(Math.min(run[i - 1].id, nd.id) + '|' + Math.max(run[i - 1].id, nd.id)));
          if (i < run.length - 1) es.push(M.edges.get(Math.min(nd.id, run[i + 1].id) + '|' + Math.max(nd.id, run[i + 1].id)));
          const o = es.reduce((s, e) => { const v = edgeOffset(e, L); return [s[0] + v[0], s[1] + v[1]]; }, [0, 0]);
          return [nd.xy[0] + o[0] / es.length, nd.xy[1] + o[1] / es.length];
        });
        paths += `<path class="mm-ln" data-line="${esc(L)}" stroke="${esc(sg.line.color)}" d="M${pts.map(p => f(p[0]) + ' ' + f(p[1])).join('L')}"/>`;
      });
    });
    let dots = '', labels = '';
    M.nodes.forEach(nd => {
      const ix = nd.lines.length > 1, end = nd.edges.length === 1;
      const col = (M.lines.find(l => l.name === nd.lines[0]) || {}).color || '#888';
      dots += ix ? `<circle class="mm-st ix" data-st="${esc(nd.key)}" cx="${f(nd.xy[0])}" cy="${f(nd.xy[1])}" r="${Math.min(4.5 + nd.lines.length * 1.3, 9)}"/>`
        : `<circle class="mm-st" data-st="${esc(nd.key)}" cx="${f(nd.xy[0])}" cy="${f(nd.xy[1])}" r="3.4" stroke="${esc(col)}"/>`;
      // 이름은 선이 지나는 방향의 옆쪽에
      let dx = 0, dy = 0; nd.edges.forEach(e => { const o = e.a === nd ? e.b : e.a; const vx = o.xy[0] - nd.xy[0], vy = o.xy[1] - nd.xy[1], d = Math.hypot(vx, vy) || 1; dx += vx / d; dy += vy / d; });
      let nx, ny;
      if (Math.hypot(dx, dy) < .3 && nd.edges.length) { const e = nd.edges[0], o = e.a === nd ? e.b : e.a; const vx = o.xy[0] - nd.xy[0], vy = o.xy[1] - nd.xy[1], d = Math.hypot(vx, vy) || 1; nx = -vy / d; ny = vx / d; }
      else { const d = Math.hypot(dx, dy) || 1; nx = -dx / d; ny = -dy / d; }
      if (nx < 0) { nx = -nx; ny = -ny; }   // 되도록 오른쪽
      const gap = ix ? 10 : 7, tx = nd.xy[0] + nx * gap, ty = nd.xy[1] + ny * gap + 3.5;
      const anchor = Math.abs(nx) < .35 ? 'middle' : 'start';
      labels += `<text class="mm-lb${ix ? ' ix' : ''}${nd.lines.length > 2 ? ' ix3' : ''}${end ? ' end' : ''}" data-st="${esc(nd.key)}" x="${f(tx)}" y="${f(ty + (Math.abs(nx) < .35 ? (ny > 0 ? 6 : -2) : 0))}" text-anchor="${anchor}">${esc(nd.name)}</text>`;
    });
    return `<g class="mm-lines">${paths}</g><g class="mm-dots">${dots}</g><g class="mm-labels">${labels}</g><g class="mm-sel"></g>`;
  }

  async function view(focus) {
    X.setAddr('', '지하철 노선도');
    X.content.innerHTML = '<div class="loading">⏳ 노선도 그리는 중…</div>';
    let M; try { M = await build(); } catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const xs = M.nodes.map(n => n.xy[0]), ys = M.nodes.map(n => n.xy[1]);
    const box = { x0: Math.min(...xs) - 60, y0: Math.min(...ys) - 40, x1: Math.max(...xs) + 120, y1: Math.max(...ys) + 40 };
    const names = [...new Set(M.nodes.map(n => n.name))].sort((a, b) => a.localeCompare(b, 'ko'));
    X.content.innerHTML = `<h2 class="page-title">🗺 덕질역 지하철 노선도 <small class="gb-sub">수도권 전철 ${M.lines.length}개 노선 · ${M.nodes.length}개 역</small></h2>
      <p><a class="btn sm" href="#/metro">🚇 실시간 열차 위치</a></p>
      <form class="row mm-find" id="mmFind"><input class="input" name="q" list="mmList" placeholder="역 이름 (예: 신도림, 판교)" maxlength="20"><datalist id="mmList">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist><button class="btn primary" type="submit">찾기</button></form>
      <div class="mm-legend">${M.lines.map(l => `<button type="button" class="mt-chip" style="--lc:${esc(l.color)}" data-hl="${esc(l.name)}">${esc(l.name)}</button>`).join('')}</div>
      <div class="mm-wrap" id="mmWrap">
        <svg class="mm-svg" id="mmSvg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="수도권 전철 노선도"><g id="mmG">${draw(M)}</g></svg>
        <div class="mm-zoom"><button type="button" class="btn sm" data-z="1.5" aria-label="확대">＋</button><button type="button" class="btn sm" data-z="0.667" aria-label="축소">－</button><button type="button" class="btn sm" data-z="core" title="서울 도심">◎</button><button type="button" class="btn sm" data-z="all" title="전체 보기">⤢</button></div>
        <div class="mm-info panel raised" id="mmInfo" hidden></div>
      </div>
      <div class="hint">끌어서 옮기고, 휠이나 두 손가락으로 확대해요. 역을 누르면 지나는 노선과 실시간 보기가 나와요. 역 위치는 실제 좌표를 바탕으로 서울 바깥쪽을 줄여 그렸어요.</div>`;
    const svg = $('#mmSvg'), g = $('#mmG'), wrap = $('#mmWrap');
    const T = { k: 1, x: 0, y: 0 };
    const apply = () => {
      g.setAttribute('transform', `translate(${T.x.toFixed(1)} ${T.y.toFixed(1)}) scale(${T.k.toFixed(4)})`);
      svg.style.setProperty('--fs', (T.k < 1 ? 10.5 / T.k : 11 / Math.min(T.k, 1.6) * 1.6 / Math.max(T.k, 1)).toFixed(2) + 'px');
      svg.classList.toggle('far', T.k < .35); svg.classList.toggle('mid', T.k >= .35 && T.k < .8);
    };
    const size = () => [svg.clientWidth || 360, svg.clientHeight || 500];
    const fit = (x0, y0, x1, y1) => { const [w, h] = size(); T.k = Math.min(w / (x1 - x0), h / (y1 - y0)); T.x = w / 2 - (x0 + x1) / 2 * T.k; T.y = h / 2 - (y0 + y1) / 2 * T.k; apply(); };
    const core = () => fit(-14 * PX * .75, -10 * PX * .75, 14 * PX * .75, 10 * PX * .75);
    const zoomAt = (f, cx, cy) => { const k = Math.min(6, Math.max(.12, T.k * f)); f = k / T.k; T.x = cx - (cx - T.x) * f; T.y = cy - (cy - T.y) * f; T.k = k; apply(); };
    const center = (nd, k) => { const [w, h] = size(); T.k = k || Math.max(T.k, 1.6); T.x = w / 2 - nd.xy[0] * T.k; T.y = h * .42 - nd.xy[1] * T.k; apply(); };

    /* 끌기 · 두 손가락 · 휠 */
    const pts = new Map(); let moved = 0, pinch = null, downAt = null;
    svg.addEventListener('pointerdown', e => { svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; downAt = e.target; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; } });
    svg.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return;
      const r = svg.getBoundingClientRect();
      if (pts.size === 2 && pinch) {
        pts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoomAt(d / pinch.d, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); pinch.d = d; moved += 10; return;
      }
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy);
      T.x += dx; T.y += dy; pts.set(e.pointerId, [e.clientX, e.clientY]); apply();
    });
    const up = e => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (!pts.size && moved < 6 && downAt) { const k = downAt.closest && downAt.closest('[data-st]'); if (k) select(M.byKey.get(k.getAttribute('data-st'))); else hideInfo(); }
      if (!pts.size) downAt = null;
    };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    wrap.querySelectorAll('[data-z]').forEach(b => b.onclick = () => {
      const z = b.dataset.z, [w, h] = size();
      if (z === 'all') fit(box.x0, box.y0, box.x1, box.y1); else if (z === 'core') core(); else zoomAt(+z, w / 2, h / 2);
    });

    /* 노선 강조 */
    let hl = '';
    X.content.querySelectorAll('[data-hl]').forEach(b => b.onclick = () => {
      hl = hl === b.dataset.hl ? '' : b.dataset.hl;
      X.content.querySelectorAll('[data-hl]').forEach(x => x.classList.toggle('on', x.dataset.hl === hl));
      svg.classList.toggle('hl', !!hl);
      g.querySelectorAll('.mm-ln').forEach(p => p.classList.toggle('on', p.dataset.line === hl));
      g.querySelectorAll('[data-st]').forEach(el => { const nd = M.byKey.get(el.getAttribute('data-st')); el.classList.toggle('on', !!nd && nd.lines.includes(hl)); });
      if (hl) { const ns = M.nodes.filter(n => n.lines.includes(hl)); fit(Math.min(...ns.map(n => n.xy[0])) - 40, Math.min(...ns.map(n => n.xy[1])) - 30, Math.max(...ns.map(n => n.xy[0])) + 90, Math.max(...ns.map(n => n.xy[1])) + 30); }
    });

    /* 역 고르기 */
    const info = $('#mmInfo');
    function hideInfo() { info.hidden = true; $('.mm-sel', g).innerHTML = ''; }
    function select(nd) {
      if (!nd) return;
      $('.mm-sel', g).innerHTML = `<circle cx="${nd.xy[0]}" cy="${nd.xy[1]}" r="13" class="mm-ring"/>`;
      const near = nd.edges.map(e => e.a === nd ? e.b : e.a);
      info.innerHTML = `<button type="button" class="mm-x" aria-label="닫기">✕</button><b class="mm-name">${esc(nd.name)}</b>${nd.lines.length > 1 ? ' <small class="gb-tag">환승역</small>' : ''}
        <div class="mm-ls">${nd.lines.map(l => { const L = M.lines.find(x => x.name === l); return `<a class="mt-chip" style="--lc:${esc(L.color)}" href="#/metro/${encodeURIComponent(l)}" data-go="${esc(l)}">${esc(l)} 실시간 ›</a>`; }).join('')}</div>
        <small class="hint">이웃 역: ${near.map(n => `<a href="#/metro/map/${encodeURIComponent(n.key)}" data-near="${esc(n.key)}">${esc(n.name)}</a>`).join(' · ') || '-'}</small>`;
      info.hidden = false;
      info.querySelector('.mm-x').onclick = hideInfo;
      info.querySelectorAll('[data-go]').forEach(a => a.onclick = () => { try { const m = JSON.parse(localStorage.getItem('deokjil_metro_stations') || '{}'); m[a.dataset.go] = nd.name; localStorage.setItem('deokjil_metro_stations', JSON.stringify(m)); } catch (e) {} });
      info.querySelectorAll('[data-near]').forEach(a => a.onclick = ev => { ev.preventDefault(); const n = M.byKey.get(a.dataset.near); center(n); select(n); });
    }
    $('#mmFind').onsubmit = e => {
      e.preventDefault(); const q = norm(e.target.q.value); if (!q) return;
      const nd = M.nodes.find(n => norm(n.name) === q) || M.nodes.find(n => norm(n.name).startsWith(q)) || M.nodes.find(n => norm(n.name).includes(q));
      if (!nd) { X.toast ? X.toast('찾는 역이 없어요.') : alert('찾는 역이 없어요.'); return; }
      center(nd, Math.max(T.k, 1.8)); select(nd);
    };

    requestAnimationFrame(() => {
      const f = focus && (M.byKey.get(focus) || M.nodes.find(n => n.name === focus));
      if (f) { center(f, 1.8); select(f); } else core();
    });
  }

  window.MetroMap = { init: ctx => { X = ctx; }, view, build };
})();
