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
    nodes.forEach(nd => { nd.geo = project(nd.ll[0], nd.ll[1]); nd.xy = nd.geo; });
    const dup = new Set([...byName].filter(([, l]) => l.length > 1).map(([n]) => n));
    nodes.forEach(nd => { nd.label = nd.name; if (dup.has(nd.name)) nd.label = nd.name + ' (' + nd.lines[0] + ')'; nd.key = dup.has(nd.name) ? nd.name + '@' + nd.lines[0] : nd.name; });
    MODEL = { lines, segs, nodes, edges, byKey: new Map(nodes.map(n => [n.key, n])), mode: 'geo', schem: null };
    // 간결한 그림 배치 (tools/metro_schematic.js 가 만든 data/metro-schematic.json). 없는 역은 실제 위치 그림만.
    try { const r = await fetch('data/metro-schematic.json', { cache: 'no-cache' }); if (r.ok) { const d = await r.json(); if (nodes.every(n => d.stations[n.key])) MODEL.schem = d; } } catch (e) {}
    // 기본 그림: 신세이키 오픈소스 수도권 지하철 노선도(MIT) — 역 자리는 tools/sinseiki_map.js 가 만든 data/metro-sinseiki.json
    try { const r = await fetch('data/metro-sinseiki.json', { cache: 'no-cache' }); if (r.ok) { const d = await r.json(); if (nodes.every(n => d.stations[n.key])) { d.stations = Object.fromEntries(Object.entries(d.stations).map(([k, p]) => [k, [p[0] * SIN, p[1] * SIN]])); d.paths = Object.fromEntries(Object.entries(d.paths || {}).map(([k, ps]) => [k, ps.map(p => [p[0] * SIN, p[1] * SIN])])); MODEL.sin = d; } } } catch (e) {}
    setMode(MODEL, MODEL.sin ? 'sin' : MODEL.schem ? 'schem' : 'geo');
    return MODEL;
  }

  /* 구간 모양: 간결한 그림이면 꺾는 점이 있을 수 있어요. e.a → e.b 순서의 점들 */
  const ekey = e => e.a.key < e.b.key ? e.a.key + '|' + e.b.key : e.b.key + '|' + e.a.key;
  function edgePts(M, e, line) {
    if (M.mode === 'sin') return sinPts(M, e.a, e.b, line || e.lines[0], e.lines);
    const b = M.mode === 'schem' && M.schem && M.schem.bends[ekey(e)]; return b ? [e.a.xy, b.p, e.b.xy] : [e.a.xy, e.b.xy];
  }
  /* 신세이키 그림: 역 사이를 그림 속 노선 조각을 따라 (tools/sinseiki_map.js가 만든 paths, 작은 key 역 → 큰 key 역 순서) */
  function sinPts(M, a, b, line, alt) {
    const P = (M.sin && M.sin.paths) || {}, [x, y] = a.key < b.key ? [a, b] : [b, a];
    let ps = null; for (const L of [line, ...(alt || [])]) { ps = P[L + '|' + x.key + '|' + y.key]; if (ps) break; }
    if (!ps) return [a.xy, b.xy];
    const pts = [x.xy, ...ps, y.xy]; return x === a ? pts : pts.reverse();
  }
  function edgeO(e, line) { const n = e.lines.length, i = e.lines.indexOf(line); return n < 2 || i < 0 ? 0 : (i - (n - 1) / 2) * W; }
  const nrm = (p, q, o) => { const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1; return [-dy / d * o, dx / d * o]; };
  /* 꺾이는 곳을 둥글게 (네이버 지도 노선도처럼) */
  function roundPath(pts, f, R = 7) {
    if (pts.length < 3) return 'M' + pts.map(p => f(p[0]) + ' ' + f(p[1])).join('L');
    let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
      const cross = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (l1 * l2);
      if (cross < .05) { d += 'L' + f(b[0]) + ' ' + f(b[1]); continue; }
      const r = Math.min(R, l1 / 2, l2 / 2);
      const p1 = [b[0] - (b[0] - a[0]) / l1 * r, b[1] - (b[1] - a[1]) / l1 * r], p2 = [b[0] + (c[0] - b[0]) / l2 * r, b[1] + (c[1] - b[1]) / l2 * r];
      d += 'L' + f(p1[0]) + ' ' + f(p1[1]) + 'Q' + f(b[0]) + ' ' + f(b[1]) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
    }
    const z = pts[pts.length - 1]; return d + 'L' + f(z[0]) + ' ' + f(z[1]);
  }
  const SIN = 3;   // 신세이키 그림 좌표 × 3 (역 사이가 덕질역 그림과 비슷해지게)
  function draw(M) {
    const f = v => Math.round(v * 10) / 10;
    if (M.mode === 'sin') {
      // 바탕은 그림 그대로, 위에 노선 강조용(평소엔 안 보임) 선과 누르기용 투명 동그라미만
      const [, , vw, vh] = M.sin.viewBox;
      let ln = '';
      M.segs.forEach(sg => sg.pairs.forEach(([a, b]) => { ln += `<path class="mm-ln sin" data-line="${esc(sg.line.name)}" stroke="${esc(sg.line.color)}" d="${roundPath(sinPts(M, a, b, sg.line.name), f, 4)}"/>`; }));
      const hit = M.nodes.map(nd => `<circle class="mm-st sin" data-st="${esc(nd.key)}" cx="${f(nd.xy[0])}" cy="${f(nd.xy[1])}" r="9"/>`).join('');
      return `<image class="mm-base" href="${esc(M.sin.src)}" x="0" y="0" width="${f(vw * SIN)}" height="${f(vh * SIN)}"/><rect class="mm-dim" x="-2000" y="-2000" width="${f(vw * SIN + 4000)}" height="${f(vh * SIN + 4000)}"/><g class="mm-lines">${ln}</g><g class="mm-dots">${hit}</g><g class="mm-labels"></g><g class="mm-sel"></g>`;
    }
    let paths = '';
    M.segs.forEach(sg => {
      if (!sg.pairs.length) return;
      const L = sg.line.name;
      const runs = []; let cur = null;
      sg.pairs.forEach(([a, b]) => { if (cur && cur[cur.length - 1] === a) cur.push(b); else { cur = [a, b]; runs.push(cur); } });
      runs.forEach(run => {
        // 점과, 각 작은 구간의 비켜 그릴 벡터
        const pts = [run[0].xy], offs = [];
        for (let i = 0; i + 1 < run.length; i++) {
          const e = M.edges.get(Math.min(run[i].id, run[i + 1].id) + '|' + Math.max(run[i].id, run[i + 1].id));
          const cp = edgePts(M, e), o = edgeO(e, L), sub = [];
          for (let j = 0; j + 1 < cp.length; j++) sub.push(nrm(cp[j], cp[j + 1], o));
          const fwd = e.a === run[i];
          const ps = fwd ? cp : cp.slice().reverse(), ss = fwd ? sub : sub.slice().reverse();
          ps.slice(1).forEach(p => pts.push(p)); ss.forEach(v => offs.push(v));
        }
        const out = pts.map((p, i) => {
          const u = offs[i - 1], v = offs[i];
          let m;
          if (u && v) { const uu = u[0] * u[0] + u[1] * u[1], vv = v[0] * v[0] + v[1] * v[1], uv = u[0] * v[0] + u[1] * v[1];
            m = uu > .01 && Math.abs(uu - vv) < .01 && uu + uv > .01 ? [(u[0] + v[0]) * uu / (uu + uv), (u[1] + v[1]) * uu / (uu + uv)] : [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; }
          else m = u || v || [0, 0];
          return [p[0] + m[0], p[1] + m[1]];
        });
        paths += `<path class="mm-ln" data-line="${esc(L)}" stroke="${esc(sg.line.color)}" d="${roundPath(out, f)}"/>`;
      });
    });
    let dots = '', labels = '';
    M.nodes.forEach(nd => {
      const ix = nd.lines.length > 1, end = nd.edges.length === 1;
      const col = (M.lines.find(l => l.name === nd.lines[0]) || {}).color || '#888';
      dots += ix ? `<circle class="mm-st ix" data-st="${esc(nd.key)}" cx="${f(nd.xy[0])}" cy="${f(nd.xy[1])}" r="${nd.lines.length > 2 ? 5.6 : 4.8}"/>`
        : `<circle class="mm-st" data-st="${esc(nd.key)}" cx="${f(nd.xy[0])}" cy="${f(nd.xy[1])}" r="3" stroke="${esc(col)}"/>`;
      // 이름은 선이 지나는 방향의 옆쪽에 (위치는 확대할 때마다 화면 크기에 맞춰 다시 정함 — declutter)
      const nb = e => { const cp = edgePts(M, e); return e.a === nd ? cp[1] : cp[cp.length - 2]; };
      let dx = 0, dy = 0; nd.edges.forEach(e => { const o = nb(e); const vx = o[0] - nd.xy[0], vy = o[1] - nd.xy[1], d = Math.hypot(vx, vy) || 1; dx += vx / d; dy += vy / d; });
      let nx, ny;
      if (Math.hypot(dx, dy) < .3 && nd.edges.length) { const o = nb(nd.edges[0]); const vx = o[0] - nd.xy[0], vy = o[1] - nd.xy[1], d = Math.hypot(vx, vy) || 1; nx = -vy / d; ny = vx / d; }
      else { const d = Math.hypot(dx, dy) || 1; nx = -dx / d; ny = -dy / d; }
      if (nx < 0) { nx = -nx; ny = -ny; }   // 되도록 오른쪽
      const pri = nd.lines.length > 2 ? 4 : ix ? 3 : end ? 2 : 1;
      labels += `<text class="mm-lb${ix ? ' ix' : ''}${nd.lines.length > 2 ? ' ix3' : ''}${end ? ' end' : ''}" data-st="${esc(nd.key)}" data-p="${pri}" data-x="${f(nd.xy[0])}" data-y="${f(nd.xy[1])}" data-nx="${nx.toFixed(2)}" data-ny="${ny.toFixed(2)}" data-r="${ix ? (nd.lines.length > 2 ? 5.6 : 4.8) : 3}" x="${f(nd.xy[0] + nx * 8)}" y="${f(nd.xy[1] + ny * 8 + 3.5)}">${esc(nd.name)}</text>`;
    });
    return `<g class="mm-lines">${paths}</g><g class="mm-dots">${dots}</g><g class="mm-labels">${labels}</g><g class="mm-sel"></g>`;
  }

  /* 길찾기: (역, 노선, 갈래) 상태로 다익스트라. 시간 = 역 사이 거리로 어림(0.6분 + 2km까지 1.4분/km, 그 뒤 0.85분/km), 환승 5분(최소 환승은 30분으로 보고 고름).
     한 노선 안 다른 갈래끼리(예: 1호선 경인선 ↔ 경부선)는 환승, 본선(첫 갈래)과 다른 갈래 사이는 직결로 봐요. '한 방향' 갈래는 한쪽으로만. */
  function graph(M) {
    if (M.adj) return M.adj;
    const adj = new Map();
    M.segs.forEach((sg, si) => {
      const one = /한 방향/.test(sg.name || ''), seg0 = M.segs.findIndex(x => x.line === sg.line);
      sg.pairs.forEach(([a, b]) => {
        const d = km(a.ll, b.ll), t = .6 + Math.min(d, 2) * 1.4 + Math.max(0, d - 2) * .85;
        const add = (x, y) => { (adj.get(x) || adj.set(x, []).get(x)).push({ to: y, line: sg.line, seg: si, main: si === seg0, t }); };
        add(a, b); if (!one) add(b, a);
      });
    });
    M.adj = adj; return adj;
  }
  function findRoute(M, A, B, pref) {
    const adj = graph(M), XF = pref === 'xfer' ? 30 : 5;
    const dist = new Map(), prev = new Map(), K = (n, s) => n.id + ':' + s, heap = [];
    const pushH = (c, n, s) => { heap.push([c, n, s]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const popH = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    dist.set(K(A, -1), 0); pushH(0, A, -1);
    let best = null;
    while (heap.length) {
      const [c, n, s] = popH(); if (c > (dist.get(K(n, s)) ?? 1e9)) continue;
      if (n === B) { best = K(n, s); break; }
      (adj.get(n) || []).forEach(e => {
        let add = e.t;
        if (s >= 0 && s !== e.seg) { const cs = M.segs[s]; const sameLine = cs.line === e.line; const through = sameLine && (cs === M.segs.find(x => x.line === e.line) || e.main); add += sameLine && through ? .5 : XF; }
        const k = K(e.to, e.seg), nc = c + add;
        if (nc < (dist.get(k) ?? 1e9)) { dist.set(k, nc); prev.set(k, [K(n, s), n, e]); pushH(nc, e.to, e.seg); }
      });
    }
    if (!best) return null;
    const steps = []; let k = best;
    while (prev.has(k)) { const [pk, from, e] = prev.get(k); steps.unshift({ from, e }); k = pk; }
    // 같은 노선(직결 포함)끼리 묶어 구간 만들기
    const legs = []; let time = 0;
    steps.forEach((st, i) => {
      const cur = legs[legs.length - 1];
      if (cur && cur.line === st.e.line.name && (cur.seg === st.e.seg || M.segs[cur.seg].line === st.e.line)) {
        const sameLine = cur.seg === st.e.seg || M.segs[cur.seg] === M.segs.find(x => x.line === st.e.line) || st.e.main;
        if (sameLine) { cur.nodes.push(st.e.to); cur.time += st.e.t; cur.seg = st.e.seg; cur.lastE = st.e; time += st.e.t; return; }
      }
      if (cur) time += 5;
      legs.push({ line: st.e.line.name, color: st.e.line.color, seg: st.e.seg, nodes: [st.from, st.e.to], time: st.e.t, lastE: st.e }); time += st.e.t;
    });
    // 방면: 그 갈래에서 가는 쪽 끝 역
    legs.forEach(l => {
      const sg = M.segs[l.seg], ids = sg.ids, a = ids.indexOf(l.nodes[l.nodes.length - 2]), b = ids.indexOf(l.nodes[l.nodes.length - 1]);
      if (sg.loop || /순환/.test(sg.name || '')) { l.toward = l.line === '2호선' ? (b === (a + 1) % ids.length ? '내선순환' : '외선순환') : ''; }
      else if (a >= 0 && b >= 0) l.toward = (b > a ? ids[ids.length - 1] : ids[0]).name;
    });
    return { legs, time, stops: steps.length };
  }
  function setMode(M, mode) { M.mode = mode === 'sin' && M.sin ? 'sin' : mode === 'schem' && M.schem ? 'schem' : 'geo'; M.nodes.forEach(n => { n.xy = M.mode === 'geo' ? n.geo : M[M.mode].stations[n.key]; }); }
  let liveTok = 0;
  /* ---------- 🕒 지금 출발하면 (노선도 길찾기·종합 길찾기(trip.js) 둘 다 씀): 실시간 다음 열차 → 환승 이동 시간 → 그 뒤 가장 빠른 열차 (window.MetroLive) ---------- */
  async function liveGuide(r, pref, box) {
    const ML = window.MetroLive; if (!ML || !box) return;
    const tok = ++liveTok, alive = () => tok === liveTok && document.body.contains(box);
    const nb = (nd, not, line) => nd.edges.filter(e => e.lines.includes(line)).map(e => e.a === nd ? e.b : e.a).filter(x => x !== not);
    let off = 0;
    const legs = r.legs.map((l, i) => {
      const n = l.nodes, last = n[n.length - 1];
      // 내린 역에서 열차가 계속 가는 다음 역(빠른하차 문 방향 맞추기): 같은 노선 이웃 중 들어온 역이 아닌 것
      const after = nb(last, n[n.length - 2], l.line);
      const g = { line: l.line, color: l.color, from: n[0].name, next: n[1].name, alight: last.name, after: after.length === 1 ? after[0].name : '', ride: Math.round(l.time * 60), stops: n.length - 1, toward: l.toward, off };
      off += g.ride + (i < r.legs.length - 1 ? 300 : 0);
      return g;
    });
    const head = `<div class="ml-lh"><b>지금 출발하면</b><span><button type="button" class="btn sm" id="mlRe" title="새로 고침">↻</button> <button type="button" class="btn sm" id="mlFav"></button></span></div>`;
    box.innerHTML = `<div class="ml-live">${head}<div class="loading">실시간 열차·환승 정보 확인 중…</div></div>`;
    const favItem = { t: 'rt', from: legs[0].from, to: legs[legs.length - 1].alight, fromKey: r.legs[0].nodes[0].key, toKey: r.legs[r.legs.length - 1].nodes.slice(-1)[0].key, legs: legs.map(g => ({ line: g.line, from: g.from, next: g.next, alight: g.alight, off: g.off })) };
    const bindHead = () => {
      const re = $('#mlRe', box); if (re) re.onclick = () => liveGuide(r, pref, box);
      const fb = $('#mlFav', box); if (!fb) return;
      const paintFav = () => { fb.textContent = ML.isFav(favItem) ? '★ 즐겨찾기됨' : '☆ 즐겨찾기'; fb.classList.toggle('on', ML.isFav(favItem)); };
      paintFav(); fb.onclick = () => { const on = ML.toggleFav(favItem); paintFav(); ML.toast(on ? '⭐ 홈 화면 즐겨찾기 알림판에 담았어요.' : '☆ 즐겨찾기에서 뺐어요.'); };
    };
    bindHead();
    const t0 = Date.now();
    // 서울교통공사 최단경로(환승 이동 시간)·빠른하차는 되면 쓰고, 안 되면 어림
    const plusP = ML.plusPath(legs[0].from, legs[legs.length - 1].alight, ML.atStr(), pref === 'xfer' ? 'transfer' : 'duration').catch(e => ({ err: e }));
    const exitP = new Map(); const exitsOf = st => exitP.get(st) || exitP.set(st, ML.exits(st).catch(e => ({ err: e }))).get(st);
    legs.forEach(g => exitsOf(g.alight)); exitsOf(legs[0].from);
    // 역 정보(환승 거리·계단/엘리베이터 문): 서울 열린데이터광장(station-info)
    const railP = new Map(); const railOf = (line, st) => { const k = line + '|' + st; return railP.get(k) || railP.set(k, ML.railStation(line, st).catch(() => null)).get(k); };
    legs.forEach(g => railOf(g.line, g.alight));
    const P = await plusP;
    const xfSec = st => { const t = P && !P.err && (P.transfers || []).find(x => ML.norm(x.station) === ML.norm(st) && x.sec); return t ? t.sec : null; };
    const apiLeg = g => P && !P.err && (P.legs || []).find(x => ML.norm(x.from) === ML.norm(g.from) && ML.norm(x.to) === ML.norm(g.alight));
    let ready = 0, approx = false; const rows = [];
    for (let i = 0; i < legs.length; i++) {
      const g = legs[i], nx = legs[i + 1];
      const [nt, lt] = await Promise.all([ML.nextTrains(g.line, g.from, g.next, g.alight).catch(() => ({ list: [] })), ML.lastTrain(g.line, g.from, g.next, g.alight).catch(() => null)]);
      if (!alive()) return;
      const lag = (Date.now() - t0) / 1000, list = nt.list.map(x => Object.assign({}, x, { sec: x.sec + lag }));
      let pick = list.find(x => x.sec >= ready - 15), how = 'live';
      const al = apiLeg(g);
      if (!pick && al && al.dep) { const ms = ML.todayAt(al.dep); if (ms && (ms - t0) / 1000 >= ready - 15) { pick = { sec: (ms - t0) / 1000, terminal: al.terminal, trainNo: al.trainNo, express: al.express }; how = 'tt'; } }
      if (!pick) { pick = { sec: ready + 180 }; how = 'guess'; approx = true; }
      const ride = al && al.sec ? al.sec : g.ride;
      const dep = pick.sec, arr = dep + ride;
      const rs = await railOf(g.line, g.alight), rt = nx && xfSec(g.alight) == null ? ML.railTransfer(rs, nx.line) : null;
      const walk = nx ? (xfSec(g.alight) ?? (rt ? rt.sec : 240)) : 0, walkKnown = nx && (xfSec(g.alight) != null || !!rt);
      const later = how === 'live' ? list.filter(x => x !== pick && x.sec > pick.sec).slice(0, 2) : [];
      const ex = await exitsOf(g.alight), exArr = Array.isArray(ex) ? ex : [];
      let doors = nx ? ML.doorsFor(exArr, g.line, g.after, 'xf', nx.line) : ML.doorsFor(exArr, g.line, g.after, 'out'), doorSrc = '';
      if (!doors.length && rs && nx && ML.xferDoors) doors = ML.xferDoors(rs, nx.line, pick.terminal || g.toward);
      if (!doors.length && rs) { doors = ML.railDoors(rs, g.after).slice(0, 4); doorSrc = doors.length ? 'rail' : ''; }
      const lastBad = lt && lt.ms < t0 + dep * 1000 - 60e3;
      rows.push({ nodes: r.legs[i].nodes, g, nx, pick, how, later, dep, arr, ride, walk, walkKnown, rt, doors, doorSrc, exErr: !Array.isArray(ex) && !doorSrc && !rt, lt, lastBad, wait: i ? Math.max(0, dep - ready) : dep });
      ready = arr + walk;
    }
    if (!alive()) return;
    const T = sec => ML.clock(t0 + sec * 1000), M = sec => Math.max(0, Math.round(sec / 60));
    const end = rows[rows.length - 1].arr, dead = rows.find(x => x.lastBad);
    const exErr = rows.every(x => x.exErr), pErr = P && P.err;
    const src = x => x.how === 'tt' ? '시간표' : x.how === 'guess' ? '어림' : x.pick.src === 'pos' ? '위치로 어림' : '';
    const short = l => /^\d+호선$/.test(l) ? l.replace('호선', '') : l.replace(/선$/, '').slice(0, 2);
    const CARS = { '1호선': 10, '2호선': 10, '3호선': 10, '4호선': 10, '5호선': 8, '6호선': 8, '7호선': 8, '8호선': 6, '9호선': 6, '신분당선': 6, '수인분당선': 6, '공항철도': 6, '우이신설선': 2, '서해선': 4, '경강선': 4, '경춘선': 8, '경의중앙선': 8 };
    // 내릴 때: 첫 문을 크게(몇 호차·문 번호 + 칸 막대), 나머지는 작게
    const doorBox = (x, label) => {
      if (!x.doors.length) return '';
      const d0 = x.doors[0], m = String(d0.door).match(/(\d+)\D+(\d+)/) || String(d0.door).match(/(\d+)/);
      const car = m ? +m[1] : 0, n = Math.max(CARS[x.g.line] || 10, car);
      const what = (d0.pos || d0.fac || '').replace(/^[^\p{L}\d]+/u, '');
      return `<div class="jr-door"><div class="jr-cap">${label}</div>
        <div class="jr-big">${car ? `${car}호차 · 문 ${esc(d0.door)}` : `문 ${esc(d0.door)}`}</div>
        ${car ? `<div class="jr-cars" aria-hidden="true">${Array.from({ length: n }, (_, k) => `<i${k + 1 === car ? ' class="on"' : ''}></i>`).join('')}</div>` : ''}
        ${what ? `<div class="jr-note">${esc(what)}${x.doorSrc ? ' 가까운 칸' : ''}</div>` : ''}
        ${x.doors.length > 1 ? `<div class="jr-more">${x.doors.slice(1).map(o => `<span>문 <b>${esc(o.door)}</b>${o.pos || o.fac ? ' ' + esc((o.pos || o.fac).replace(/^[^\p{L}\d]+/u, '')) : ''}</span>`).join('')}</div>` : ''}</div>`;
    };
    const step = (x, i) => {
      const trains = [x.pick, ...x.later];
      return `<li class="jr-step" style="--lc:${esc(x.g.color)}">
        <div class="jr-rail"><span class="jr-node">${i ? esc(short(x.g.line)) : '출'}</span></div>
        <div class="jr-card${i === 0 ? ' now' : ''}">
          <div class="jr-top"><span class="jr-clock">${T(x.dep)}</span><b class="jr-st">${esc(x.g.from)}</b> <span class="mt-badge" style="--lc:${esc(x.g.color)}">${esc(x.g.line)}</span></div>
          <div class="jr-plat"><div class="jr-cap">승강장에는 이렇게 보여요</div>
            <div class="jr-dir">${esc(x.g.toward || x.g.next)} 방면</div>
            <div class="jr-nx">다음 역 <span class="jr-sta">${esc(x.g.next)}</span></div>
            <button type="button" class="jr-info" data-sinfo="${esc(x.g.line)}|${esc(x.g.from)}" title="${esc(x.g.from)}역 정보">ⓘ</button></div>
          <div class="jr-sec"><div class="jr-cap">지금 오는 열차 (${ML.clock(t0)} 기준)${src(x) ? ` · ${src(x)}` : ''}</div>
            ${trains.map((t, k) => `<div class="jr-train${k ? '' : ' first'}"><b>${x.how === 'guess' && !k ? '약 ' : ''}${M(t.sec)}분 후</b><span>${t.terminal ? esc(t.terminal) + '행' : (k ? '' : '다음 열차')}</span>${t.express ? '<em class="mt-exp">급행</em>' : ''}${t.last ? '<em class="mt-last">막차</em>' : ''}${!k && i && x.wait ? `<small>${M(x.wait)}분 기다림</small>` : ''}</div>`).join('')}</div>
          <details class="jr-ride"><summary><b>${x.g.stops}개 역 · ${M(x.ride)}분 승차</b><span>${esc(x.g.alight)} ${T(x.arr)} 도착</span></summary>
            <ol class="jr-stops">${x.nodes.map((n, k) => `<li${k === 0 || k === x.nodes.length - 1 ? ' class="ed"' : ''}>${esc(n.name)}</li>`).join('')}</ol></details>
          ${x.lt ? `<div class="jr-last">🌙 ${ML.lastTxt(x.lt)}</div>` : ''}
          ${doorBox(x, x.nx ? '갈아탈 때' : '내릴 때')}
        </div></li>
        ${x.nx ? `<li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(x.g.alight)}</b>에서 ${esc(x.nx.line)}(으)로 환승 · 걸어서 ${x.walkKnown ? '' : '약 '}${M(x.walk)}분${x.rt ? ` <small>${x.rt.dist}m</small>` : ''}</div></li>` : ''}`;
    };
    const lastRow = rows[rows.length - 1];
    box.innerHTML = `<div class="ml-live jr">${head}
      <div class="jr-sum"><div><small>도착 예정</small><b>${T(end)}</b></div><div><small>걸리는 시간</small><b>${M(end)}<i>분</i></b></div><div><small>환승</small><b>${rows.length - 1}<i>번</i></b></div></div>
      ${approx ? '<div class="jr-hint">실시간 범위를 벗어난 열차는 배차 간격으로 어림했어요.</div>' : ''}
      ${dead ? `<div class="msg err">🌙 ${esc(dead.g.from)} ${esc(dead.g.line)} ${esc(dead.g.next)} 방면 막차(${ML.clock(dead.lt.ms)})가 이미 끊겼거나 갈아타기 전에 떠나요.</div>` : ''}
      <ol class="jr-tl">${rows.map(step).join('')}
        <li class="jr-step end" style="--lc:${esc(lastRow.g.color)}"><div class="jr-rail"><span class="jr-node">도</span></div>
          <div class="jr-card"><div class="jr-top"><span class="jr-clock">${T(end)}</span><b class="jr-st">${esc(lastRow.g.alight)}</b> 도착</div>
          <button type="button" class="jr-link" data-sinfo="${esc(lastRow.g.line)}|${esc(lastRow.g.alight)}">${esc(lastRow.g.alight)}역 화장실·엘리베이터 ›</button></div></li></ol>
      <div class="ml-foot">${ML.bellHtml({ label: favItem.from + ' → ' + favItem.to, legs: favItem.legs })}
        <small class="hint">열차는 서울시 실시간 도착정보, 환승 시간·문 번호는 서울교통공사 정보예요.${pErr && exErr ? ' 환승 정보를 못 받아 환승 이동은 4분으로 어림했어요.' : ''}</small></div></div>`;
    bindHead(); ML.bindBells(box);
    box.querySelectorAll('[data-sinfo]').forEach(b => b.onclick = () => { const [l, s] = b.dataset.sinfo.split('|'); ML.openStationInfo([l], s); });
  }
  async function view(focus) {
    X.setAddr('', '지하철 노선도');
    X.content.innerHTML = '<div class="loading">⏳ 노선도 그리는 중…</div>';
    let M; try { M = await build(); } catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const bbox = ns => ({ x0: Math.min(...ns.map(n => n.xy[0])) - 50, y0: Math.min(...ns.map(n => n.xy[1])) - 30, x1: Math.max(...ns.map(n => n.xy[0])) + 100, y1: Math.max(...ns.map(n => n.xy[1])) + 30 });
    const names = [...new Set(M.nodes.map(n => n.name))].sort((a, b) => a.localeCompare(b, 'ko'));
    X.content.innerHTML = `<div class="mm-top"><h2 class="page-title">전철 노선도 <small class="gb-sub">수도권 ${M.lines.length}개 노선 · ${M.nodes.length}개 역</small></h2><a class="btn sm" href="#/metro">실시간 열차 위치 ›</a></div>
      <form class="mm-route" id="mmRoute">
        <div class="mm-od">
          <label class="mm-in a"><span>출발</span><input class="input" name="from" list="mmList" placeholder="출발역" maxlength="20" autocomplete="off"></label>
          <label class="mm-in b"><span>도착</span><input class="input" name="to" list="mmList" placeholder="도착역" maxlength="20" autocomplete="off"></label>
          <button type="button" class="mm-swap" id="mmSwap" aria-label="출발·도착 바꾸기" title="출발·도착 바꾸기">⇅</button>
        </div>
        <div class="mm-rrow"><span class="mm-opt" role="radiogroup" aria-label="길찾기 기준"><label><input type="radio" name="pref" value="time" checked><span>최단 시간</span></label><label><input type="radio" name="pref" value="xfer"><span>최소 환승</span></label></span><button class="btn" type="button" id="mmClear" hidden>지우기</button><a class="btn" href="#/trip" id="mmTrip" title="버스·도보까지 함께 찾기">🧭 버스 포함</a><button class="btn primary" type="submit">길찾기</button></div>
        <datalist id="mmList">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <div id="mmResult"></div>
        <div id="mmLive"></div>
      </form>
      <form class="row mm-find" id="mmFind"><input class="input" name="q" list="mmList" placeholder="노선도에서 역 찾기 (예: 신도림, 판교)" maxlength="20"><button class="btn" type="submit">찾기</button></form>
      <div class="mm-legend">${M.lines.map(l => `<button type="button" class="mt-chip" style="--lc:${esc(l.color)}" data-hl="${esc(l.name)}">${esc(l.name)}</button>`).join('')}</div>
      <div class="mm-wrap" id="mmWrap">
        <svg class="mm-svg" id="mmSvg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="수도권 전철 노선도"><g id="mmG"></g></svg>
        <div class="mm-zoom"><button type="button" class="btn sm" data-z="1.5" aria-label="확대">＋</button><button type="button" class="btn sm" data-z="0.667" aria-label="축소">－</button><button type="button" class="btn sm" data-z="core" title="서울 도심">◎</button><button type="button" class="btn sm" data-z="all" title="전체 보기">⤢</button>${M.sin || M.schem ? '<button type="button" class="btn sm" data-z="mode" title="노선도 / 실제 위치">🌐</button>' : ''}</div>
        <div class="mm-info panel raised" id="mmInfo" hidden></div>
      </div>
      <div class="hint">끌어서 옮기고, 휠이나 두 손가락으로 확대해요. 역을 누르면 지나는 노선과 실시간 보기가 나와요. 🌐 버튼으로 노선도와 실제 위치 그림을 바꿔 볼 수 있어요. 노선도 그림: <a href="https://github.com/sinseiki/opensource-seoul-subway-map" target="_blank" rel="noopener">신세이키 오픈소스 수도권 지하철 노선도</a> (MIT, © 2020 Sinseiki, 덕질역이 고쳐 씀). 길찾기 시간은 역 사이 거리로 어림한 값이에요(환승 5분 포함, 급행·배차 대기는 빼고).</div>`;
    const svg = $('#mmSvg'), g = $('#mmG'), wrap = $('#mmWrap');
    const T = { k: 1, x: 0, y: 0 }; let route = null;
    const apply = () => {
      g.setAttribute('transform', `translate(${T.x.toFixed(1)} ${T.y.toFixed(1)}) scale(${T.k.toFixed(4)})`);
      svg.style.setProperty('--fs', (FS / T.k).toFixed(2) + 'px');
      if (!dcl) dcl = requestAnimationFrame(declutter);
    };
    /* 이름 겹치면 숨기기: 화면 크기 기준으로 이름 상자를 놓고, 중요한 역(환승 많은 역 → 환승 → 종점 → 나머지)부터 자리 차지 */
    const FS = 11.5; let dcl = 0, LB = null;
    function declutter() {
      dcl = 0;
      if (!LB) LB = [...g.querySelectorAll('.mm-lb')].map(t => ({ t, p: +t.dataset.p, x: +t.dataset.x, y: +t.dataset.y, nx: +t.dataset.nx, ny: +t.dataset.ny, r: +t.dataset.r, n: t.textContent.length }))
        .sort((a, b) => b.p - a.p);
      const k = T.k, [w, h] = size(), cell = 60, grid = new Map(), boxes = [];
      const hit = b => { for (let gx = Math.floor(b[0] / cell); gx <= Math.floor(b[2] / cell); gx++) for (let gy = Math.floor(b[1] / cell); gy <= Math.floor(b[3] / cell); gy++) for (const o of grid.get(gx + ',' + gy) || []) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return true; return false; };
      const put = b => { for (let gx = Math.floor(b[0] / cell); gx <= Math.floor(b[2] / cell); gx++) for (let gy = Math.floor(b[1] / cell); gy <= Math.floor(b[3] / cell); gy++) (grid.get(gx + ',' + gy) || grid.set(gx + ',' + gy, []).get(gx + ',' + gy)).push(b); };
      const rt = svg.classList.contains('rt');
      const order = rt ? [...LB.filter(L => L.t.classList.contains('onrt')), ...LB.filter(L => !L.t.classList.contains('onrt'))] : LB;
      order.forEach(L => {
        const sx = L.x * k + T.x, sy = L.y * k + T.y;
        const minP = k < .35 ? 4 : k < .9 ? 3 : k < 1.3 ? 2 : 1;
        if (sx < -150 || sy < -40 || sx > w + 150 || sy > h + 40 || (L.p < minP && !(rt && L.t.classList.contains('onrt')))) { L.t.classList.add('hid'); return; }
        const fs = (L.p >= 3 ? FS + .5 : FS), tw = L.n * fs * .98, th = fs * 1.25, gap = L.r * k + 4;
        // 오른쪽·왼쪽·위·아래 중 빈 곳 (먼저 선 옆쪽)
        const tries = [[L.nx, L.ny], [-L.nx, -L.ny], [1, 0], [-1, 0], [0, -1], [0, 1]];
        let ok = null;
        for (const [ux, uy] of tries) {
          const side = Math.abs(ux) < .35 ? 0 : ux > 0 ? 1 : -1;
          const ax = sx + ux * gap, ay = sy + uy * gap;
          const x0 = side === 0 ? ax - tw / 2 : side > 0 ? ax : ax - tw;
          const y0 = Math.abs(ux) < .35 ? (uy > 0 ? ay : ay - th) : ay - th / 2;
          const b = [x0 - 2, y0 - 1, x0 + tw + 2, y0 + th + 1];
          if (!hit(b)) { ok = { b, x0, y0 }; break; }
        }
        const must = rt && L.t.classList.contains('onrt');
        if (!ok && !must) { L.t.classList.add('hid'); return; }
        if (!ok) { const x0 = sx + gap; ok = { b: [x0, sy - th / 2, x0 + tw, sy + th / 2], x0, y0: sy - th / 2 }; }
        put(ok.b); L.t.classList.remove('hid');
        L.t.setAttribute('text-anchor', 'start');
        L.t.setAttribute('x', ((ok.x0 - T.x) / k).toFixed(1)); L.t.setAttribute('y', ((ok.y0 + th * .8 - T.y) / k).toFixed(1));
      });
    }
    const size = () => [svg.clientWidth || 360, svg.clientHeight || 500];
    const fit = (x0, y0, x1, y1) => { const [w, h] = size(); T.k = Math.min(w / (x1 - x0), h / (y1 - y0)); T.x = w / 2 - (x0 + x1) / 2 * T.k; T.y = h / 2 - (y0 + y1) / 2 * T.k; apply(); };
    const core = () => { const b = bbox(M.nodes.filter(n => Math.hypot(n.geo[0], n.geo[1]) < 9 * PX)); fit(b.x0 + 30, b.y0 + 10, b.x1 - 60, b.y1 - 10); };
    const paint = () => { g.innerHTML = draw(M); LB = null; if (route) showRoute(route, false); apply(); };
    svg.classList.toggle('sin', M.mode === 'sin');
    paint();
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
      if (z === 'all') { const b = bbox(M.nodes); fit(b.x0, b.y0, b.x1, b.y1); } else if (z === 'core') core();
      else if (z === 'mode') { setMode(M, M.mode !== 'geo' ? 'geo' : M.sin ? 'sin' : 'schem'); svg.classList.toggle('sin', M.mode === 'sin'); paint(); hideInfo(); if (route) showRoute(route, true); else core(); }
      else zoomAt(+z, w / 2, h / 2);
    });

    /* 노선 강조 */
    let hl = '';
    X.content.querySelectorAll('[data-hl]').forEach(b => b.onclick = () => {
      hl = hl === b.dataset.hl ? '' : b.dataset.hl;
      X.content.querySelectorAll('[data-hl]').forEach(x => x.classList.toggle('on', x.dataset.hl === hl));
      svg.classList.toggle('hl', !!hl);
      g.querySelectorAll('.mm-ln').forEach(p => p.classList.toggle('on', p.dataset.line === hl));
      g.querySelectorAll('[data-st]').forEach(el => { const nd = M.byKey.get(el.getAttribute('data-st')); el.classList.toggle('on', !!nd && nd.lines.includes(hl)); });
      if (hl) { const b = bbox(M.nodes.filter(n => n.lines.includes(hl))); fit(b.x0, b.y0, b.x1, b.y1); }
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
        <div class="mm-ls"><button type="button" class="btn sm" data-set="from">🟢 여기서 출발</button><button type="button" class="btn sm" data-set="to">🔴 여기로 도착</button>${window.MetroLive ? '<button type="button" class="btn sm" data-sinfo>🚻 역 정보</button>' : ''}</div>
        ${window.MetroLive ? `<div class="mm-ls">${nd.lines.map(l => `<button type="button" class="btn sm ml-favbtn" data-fav="${esc(l)}">${window.MetroLive.isFav({ t: 'st', line: l, st: nd.name }) ? '⭐' : '☆'} ${esc(l)}</button>`).join('')}</div>` : ''}
        <small class="hint">이웃 역: ${near.map(n => `<a href="#/metro/map/${encodeURIComponent(n.key)}" data-near="${esc(n.key)}">${esc(n.name)}</a>`).join(' · ') || '-'}</small>`;
      info.hidden = false;
      info.querySelector('.mm-x').onclick = hideInfo;
      info.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const f = $('#mmRoute'); f[b.dataset.set].value = nd.name; picked[b.dataset.set] = nd; hideInfo(); if (f.from.value && f.to.value) f.requestSubmit(); });
      info.querySelectorAll('[data-go]').forEach(a => a.onclick = () => { try { const m = JSON.parse(localStorage.getItem('deokjil_metro_stations') || '{}'); m[a.dataset.go] = nd.name; localStorage.setItem('deokjil_metro_stations', JSON.stringify(m)); } catch (e) {} });
      const si = info.querySelector('[data-sinfo]'); if (si) si.onclick = () => window.MetroLive.openStationInfo(nd.lines, nd.name);
      info.querySelectorAll('[data-fav]').forEach(b => b.onclick = () => { const ML = window.MetroLive, f = { t: 'st', line: b.dataset.fav, st: nd.name }, on = ML.toggleFav(f); b.textContent = (on ? '⭐ ' : '☆ ') + f.line; ML.toast(on ? `⭐ ${esc(nd.name)} ${esc(f.line)}을(를) 홈 즐겨찾기 알림판에 담았어요.` : '☆ 즐겨찾기에서 뺐어요.'); });
      info.querySelectorAll('[data-near]').forEach(a => a.onclick = ev => { ev.preventDefault(); const n = M.byKey.get(a.dataset.near); center(n); select(n); });
    }
    $('#mmFind').onsubmit = e => {
      e.preventDefault(); const q = norm(e.target.q.value); if (!q) return;
      const nd = M.nodes.find(n => norm(n.name) === q) || M.nodes.find(n => norm(n.name).startsWith(q)) || M.nodes.find(n => norm(n.name).includes(q));
      if (!nd) { X.toast ? X.toast('찾는 역이 없어요.') : alert('찾는 역이 없어요.'); return; }
      center(nd, Math.max(T.k, 1.8)); select(nd);
    };

    /* 길찾기 */
    const rf = $('#mmRoute'), picked = {};
    const findNode = (v, kind) => { const q = norm(v); if (!q) return null; if (picked[kind] && norm(picked[kind].name) === q) return picked[kind];
      return M.nodes.find(n => norm(n.name) === q) || M.nodes.find(n => norm(n.name).startsWith(q)) || null; };
    // 🧭 버스 포함: 같은 출발·도착을 종합 길찾기(#/trip)로
    $('#mmTrip').onclick = () => {
      const a = findNode(rf.from.value, 'from'), b = findNode(rf.to.value, 'to'), P = n => n && { n: n.name + '역', lat: n.ll[0], lng: n.ll[1], st: n.key };
      if (a || b) try { localStorage.setItem('deokjil_trip', JSON.stringify({ from: P(a), to: P(b) })); } catch (e) {}
    };
    $('#mmSwap').onclick = () => { [rf.from.value, rf.to.value] = [rf.to.value, rf.from.value]; [picked.from, picked.to] = [picked.to, picked.from]; };
    $('#mmClear').onclick = () => { route = null; liveTok++; $('#mmResult').innerHTML = ''; $('#mmLive').innerHTML = ''; $('#mmClear').hidden = true; svg.classList.remove('rt'); $('.mm-route-g', g) && $('.mm-route-g', g).remove(); g.querySelectorAll('.onrt').forEach(t => t.classList.remove('onrt')); apply(); };
    rf.onsubmit = e => {
      e.preventDefault();
      const a = findNode(rf.from.value, 'from'), b = findNode(rf.to.value, 'to'), box = $('#mmResult');
      if (!a || !b) { box.innerHTML = `<div class="msg err">⚠ ${!a ? '출발역' : '도착역'}을 찾지 못했어요.</div>`; return; }
      if (a === b) { box.innerHTML = '<div class="msg info">출발역과 도착역이 같아요.</div>'; return; }
      rf.from.value = a.name; rf.to.value = b.name;
      const r = findRoute(M, a, b, rf.pref.value);
      if (!r) { box.innerHTML = '<div class="msg err">⚠ 이어지는 길을 찾지 못했어요.</div>'; return; }
      try { localStorage.setItem('deokjil_metro_route', JSON.stringify({ from: a.key, to: b.key })); } catch (err) {}
      route = r; showRoute(r, true); hideInfo(); liveGuide(r, rf.pref.value, $('#mmLive'));
    };
    function showRoute(r, move) {
      const old = $('.mm-route-g', g); if (old) old.remove();
      const f = v => Math.round(v * 10) / 10;
      let svgp = '';
      r.legs.forEach(l => {
        const pts = [l.nodes[0].xy];
        for (let i = 0; i + 1 < l.nodes.length; i++) { const x = l.nodes[i], y = l.nodes[i + 1], e = M.edges.get(Math.min(x.id, y.id) + '|' + Math.max(x.id, y.id)); const cp = edgePts(M, e, l.line); (e.a === x ? cp : cp.slice().reverse()).slice(1).forEach(p => pts.push(p)); }
        svgp += `<path class="mm-rt" stroke="${esc(l.color)}" d="${M.mode === 'sin' ? roundPath(pts, f, 4) : 'M' + pts.map(p => f(p[0]) + ' ' + f(p[1])).join('L')}"/>`;
      });
      const all = r.legs.flatMap(l => l.nodes);
      svgp += all.map(n => `<circle class="mm-rtst" cx="${f(n.xy[0])}" cy="${f(n.xy[1])}" r="4"/>`).join('');
      svgp += r.legs.slice(1).map(l => `<circle class="mm-rtx" cx="${f(l.nodes[0].xy[0])}" cy="${f(l.nodes[0].xy[1])}" r="8"/>`).join('');
      const A = all[0], B = all[all.length - 1];
      svgp += `<circle class="mm-rta" cx="${f(A.xy[0])}" cy="${f(A.xy[1])}" r="10"/><circle class="mm-rtb" cx="${f(B.xy[0])}" cy="${f(B.xy[1])}" r="10"/>`;
      const lb = new Set(all.map(n => n.key));
      g.querySelector('.mm-labels').insertAdjacentHTML('beforebegin', `<g class="mm-route-g">${svgp}</g>`);
      g.querySelectorAll('.mm-lb').forEach(t => t.classList.toggle('onrt', lb.has(t.getAttribute('data-st'))));
      svg.classList.add('rt'); apply();
      if (move) { const b = bbox(all); fit(b.x0 - 20, b.y0 - 20, b.x1 + 20, b.y1 + 20); if (T.k > 1.4) { const [w, h] = size(); zoomAt(1.4 / T.k, w / 2, h / 2); } }
      $('#mmClear').hidden = false;
      const tot = r.legs.reduce((t, l) => t + l.time, 0) || 1;
      $('#mmResult').innerHTML = `<div class="mr">
        <div class="mr-head"><span class="mr-time">${Math.round(r.time)}<small>분</small></span><span class="mr-meta">환승 ${r.legs.length - 1}번 · ${r.stops}개 역 <small>· 거리로 어림</small></span></div>
        <div class="mr-bar">${r.legs.map(l => `<span style="--lc:${esc(l.color)};flex-grow:${(l.time / tot).toFixed(3)}"><b>${esc(l.line)}</b>${Math.round(l.time)}분</span>`).join('')}</div>
        <div class="mr-ends">${[r.legs[0].nodes[0].name, ...r.legs.slice(1).map(l => l.nodes[0].name), r.legs[r.legs.length - 1].nodes.slice(-1)[0].name].map(esc).join(' <i>›</i> ')}</div></div>`;
    }
    let autoGo = false;
    try { const last = JSON.parse(localStorage.getItem('deokjil_metro_route') || 'null'); if (last && M.byKey.get(last.from) && M.byKey.get(last.to)) { rf.from.value = M.byKey.get(last.from).name; rf.to.value = M.byKey.get(last.to).name; picked.from = M.byKey.get(last.from); picked.to = M.byKey.get(last.to); autoGo = !!last.go; } } catch (e) {}

    requestAnimationFrame(() => {
      const f = focus && (M.byKey.get(focus) || M.nodes.find(n => n.name === focus));
      if (f) { center(f, 1.8); select(f); } else core();
      if (autoGo && !f) rf.requestSubmit();
    });
  }

  window.MetroMap = { init: ctx => { X = ctx; }, view, build, findRoute: (A, B, pref) => findRoute(MODEL, A, B, pref), km, liveGuide };
})();
