// 덕질역 전철 노선도: 신세이키 오픈소스 수도권 지하철 노선도(MIT, data/seoul-subway-map.svg)를 바탕 그림으로 쓰려고
// 그림 속 역 동그라미 위치를 덕질역 역(js/metromap.js build()의 key)과 짝지어 data/metro-sinseiki.json 으로 저장해요.
//   node tools/sinseiki_map.js
// 1) SVG의 <text>(역 이름, 여러 줄이면 붙임)와 <circle>(역 표시)을 읽고, 이름마다 가장 가까운 동그라미를 그 역 자리로
// 2) 이름이 하나뿐인 역으로 실제 좌표 → 그림 좌표 어림식(1차식)을 맞추고, 같은 이름이 여럿이면 어림 자리에 가까운 쪽
// 3) 그림에 없는 역(새 노선 등)은 같은 갈래의 앞뒤 역 사이에 고르게, 그것도 없으면 어림식 자리 → missing 목록
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
global.window = { Common: { esc: s => s } };
new Function('window', fs.readFileSync(path.join(ROOT, 'js/stations.js'), 'utf8'))(global.window);
global.fetch = async u => ({ ok: fs.existsSync(path.join(ROOT, u)), json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, u), 'utf8')) });
new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'js/metromap.js'), 'utf8'))(global.window, {});

const svg = fs.readFileSync(path.join(ROOT, 'data/seoul-subway-map.svg'), 'utf8');
const norm = s => String(s).replace(/\(.*?\)/g, '').replace(/[\s·.]/g, '').replace(/역$/, '');
const unent = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

// 글자
const labels = [];
for (const m of svg.matchAll(/<text([^>]*)>([\s\S]*?)<\/text>/g)) {
  const tr = /transform="translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(m[1]); if (!tr) continue;
  const parts = [...m[2].matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map(x => unent(x[1]));
  const raw = (parts.length ? parts.join('') : unent(m[2].replace(/<[^>]+>/g, ''))).trim();
  if (!raw || /^[\dA-Z]{1,4}$/.test(raw)) continue;   // 노선 번호·역 번호
  // 글자는 -45° 등으로 기울어 있고 역 동그라미는 글자 시작이나 끝 쪽에 있어요 → 두 점 다 봄
  const rot = +((/rotate\(([-\d.]+)\)/.exec(m[1]) || [0, 0])[1]) * Math.PI / 180, sc = +((/scale\(([\d.]+)/.exec(m[1]) || [0, 1])[1]);
  const fs = +((new RegExp('\\.' + ((/class="([^"]+)"/.exec(m[1]) || [0, ''])[1]) + '\\s*\\{\\s*font-size:\\s*([\\d.]+)px').exec(svg) || [0, 4])[1]);
  const w = Math.max(...(parts.length ? parts : [raw]).map(t => t.trim().length)) * fs * sc;
  const x = +tr[1], y = +tr[2], pts = [[x, y], [x + w * Math.cos(rot), y + w * Math.sin(rot)]];
  labels.push({ raw, n: norm(raw), x, y, pts });
  const inner = /\(([^)]+)\)/.exec(raw); if (inner) labels.push({ raw: inner[1], n: norm(inner[1]), x, y, pts });
}
// 동그라미
const circles = [...svg.matchAll(/<circle[^>]*cx="([-\d.]+)"[^>]*cy="([-\d.]+)"[^>]*r="([\d.]+)"/g)].map(m => ({ x: +m[1], y: +m[2], r: +m[3] })).filter(c => c.r >= 2);
const dl = (l, c) => Math.min(...l.pts.map(p => Math.hypot(c.x - p[0], c.y - p[1])));
// 글자 → 가장 가까운 동그라미 (글자는 동그라미 오른쪽 위/왼쪽 아래 등에 붙어 있어요)
labels.forEach(l => {
  let best = null, bd = 1e9;
  circles.forEach(c => { const d = dl(l, c); if (d < bd) { bd = d; best = c; } });
  l.c = bd < 16 ? best : null; l.d = bd;
});

(async () => {
  const M = await window.MetroMap.build();
  const N = M.nodes, byN = new Map();
  labels.forEach(l => { if (l.c) (byN.get(l.n) || byN.set(l.n, []).get(l.n)).push(l); });
  const byAll = new Map(); labels.forEach(l => (byAll.get(l.n) || byAll.set(l.n, []).get(l.n)).push(l));
  const candOf = nd => byN.get(norm(nd.name)) || [];
  // 어림식: 그림 좌표 = A·[gx, gy, 1]
  const fit = pairs => {
    const solve = k => { // 최소제곱 3×3
      const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      pairs.forEach(([g, p]) => { const v = [g[0], g[1], 1]; for (let i = 0; i < 3; i++) { b[i] += v[i] * p[k]; for (let j = 0; j < 3; j++) S[i][j] += v[i] * v[j]; } });
      const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const D = det(S); return [0, 1, 2].map(i => det(S.map((r, ri) => r.map((v, ci) => ci === i ? b[ri] : v))) / D);
    };
    const ax = solve(0), ay = solve(1);
    return g => [ax[0] * g[0] + ax[1] * g[1] + ax[2], ay[0] * g[0] + ay[1] * g[1] + ay[2]];
  };
  let pairs = N.filter(nd => candOf(nd).length === 1 && N.filter(x => norm(x.name) === norm(nd.name)).length === 1).map(nd => [nd.geo, [candOf(nd)[0].c.x, candOf(nd)[0].c.y], nd]);
  let F = fit(pairs);
  for (let r = 0; r < 4; r++) { const err = pairs.map(p => Math.hypot(F(p[0])[0] - p[1][0], F(p[0])[1] - p[1][1])); const lim = Math.max(60, [...err].sort((a, b) => a - b)[Math.floor(err.length * .8)] * 2); pairs = pairs.filter((p, i) => err[i] < lim); F = fit(pairs); }
  // 역마다 고르기
  const pos = {}, used = new Map(), missing = [];
  N.forEach(nd => {
    const c = candOf(nd); if (!c.length) return;
    const g = F(nd.geo); const best = c.reduce((a, b) => Math.hypot(a.c.x - g[0], a.c.y - g[1]) <= Math.hypot(b.c.x - g[0], b.c.y - g[1]) ? a : b);
    if (Math.hypot(best.c.x - g[0], best.c.y - g[1]) > 420) return;
    pos[nd.key] = [best.c.x, best.c.y]; used.set(nd.key, best);
  });
  // 두 번째: 못 찾은 역은 갈라 쓴 이름("을지로"+"입구")까지 보고, 글자 25 안의 동그라미 중 (글자 거리 + 앞뒤 역으로 어림한 자리와의 거리)가 가장 작은 것
  labels.forEach(l => labels.forEach(m => { if (m !== l && Math.abs(m.x - l.x) < 9 && Math.abs(m.y - l.y) < 9) { const n = norm(l.raw + m.raw); (byAll.get(n) || byAll.set(n, []).get(n)).push({ x: l.x, y: l.y, pts: [...l.pts, ...m.pts] }); } }));
  const usedC = new Map(); Object.entries(pos).forEach(([k, p]) => usedC.set(p[0] + ',' + p[1], norm(k.split('@')[0])));
  const guess = nd => { for (const sg of M.segs) { const i = sg.ids.indexOf(nd); if (i < 0) continue; let a = i - 1, b = i + 1; while (a >= 0 && !(sg.ids[a] && pos[sg.ids[a].key])) a--; while (b < sg.ids.length && !(sg.ids[b] && pos[sg.ids[b].key])) b++;
    if (a >= 0 && b < sg.ids.length) { const A = pos[sg.ids[a].key], B = pos[sg.ids[b].key], t = (i - a) / (b - a); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; } } return F(nd.geo); };
  for (let pass = 0; pass < 3; pass++) N.forEach(nd => {
    if (pos[nd.key]) return; const ls = byAll.get(norm(nd.name)) || []; if (!ls.length) return;
    const g = guess(nd); let best = null, bs = 1e9;
    ls.forEach(l => circles.forEach(c => { const d = dl(l, c); if (d > 26) return; const u = usedC.get(c.x + ',' + c.y); if (u && u !== norm(nd.name)) return;
      const sc = d + .25 * Math.hypot(c.x - g[0], c.y - g[1]); if (sc < bs) { bs = sc; best = c; } }));
    if (best && bs < 80) { pos[nd.key] = [best.x, best.y]; usedC.set(best.x + ',' + best.y, norm(nd.name)); used.set(nd.key, 1); }
  });
  // 그림에 없는 역: 갈래 앞뒤 사이
  // 그림에 없는 역: 갈래 앞뒤 사이
  for (let pass = 0; pass < 3; pass++) M.segs.forEach(sg => sg.ids.forEach((nd, i) => {
    if (!nd || pos[nd.key]) return;
    let a = i - 1, b = i + 1; while (a >= 0 && !(sg.ids[a] && pos[sg.ids[a].key])) a--; while (b < sg.ids.length && !(sg.ids[b] && pos[sg.ids[b].key])) b++;
    if (a >= 0 && b < sg.ids.length) { const A = pos[sg.ids[a].key], B = pos[sg.ids[b].key], t = (i - a) / (b - a); pos[nd.key] = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; missing.push(nd.key); }
    else if (pass === 2) { pos[nd.key] = F(nd.geo); missing.push(nd.key); }
  }));
  N.forEach(nd => { if (!pos[nd.key]) { pos[nd.key] = F(nd.geo); missing.push(nd.key); } });
  Object.keys(pos).forEach(k => { pos[k] = pos[k].map(v => Math.round(v * 100) / 100); });
  // 4) 역 사이 선 모양: 그림의 노선 <line>(굵기 3px, 색깔별)을 따라가는 꺾는 점 — 강조선·길찾기 경로가 그림 위에 정확히 겹치게
  const stroke = {};
  for (const m of svg.matchAll(/([^{}]+)\{([^}]*)\}/g)) {   // 한 class의 속성이 여러 규칙에 나뉘어 있어요
    const c = /stroke:\s*(#[0-9a-f]+)/i.exec(m[2]), w = /stroke-width:\s*([\d.]+)px/.exec(m[2]);
    [...m[1].matchAll(/\.(cls-\d+)/g)].forEach(x => { const o = stroke[x[1]] || (stroke[x[1]] = { c: null, w: 1 }); if (c) o.c = c[1].toLowerCase(); if (w) o.w = +w[1]; });
  }
  const segsBy = {};
  for (const m of svg.matchAll(/<line([^>]*)\/?>/g)) {
    const g = k => +((new RegExp(k + '="([-\\d.]+)"').exec(m[1]) || [0, NaN])[1]);
    const st = stroke[(/class="([^"]+)"/.exec(m[1]) || [0, ''])[1]]; if (!st || !st.c || st.w < 2 || st.w > 6) continue;
    (segsBy[st.c] || (segsBy[st.c] = [])).push([[g('x1'), g('y1')], [g('x2'), g('y2')]]);
  }
  const proj = (p, s) => { const [a, b] = s, dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); const q = [a[0] + dx * t, a[1] + dy * t]; return { q, t, d: Math.hypot(p[0] - q[0], p[1] - q[1]) }; };
  const dd = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  // 색마다: 다른 조각 끝이 중간에 닿으면 거기서 나눠 그래프로
  const graphs = {};
  Object.entries(segsBy).forEach(([c, ss]) => {
    let segs = ss.slice();
    for (let pass = 0; pass < 2; pass++) {
      const ends = segs.flat(), out = [];
      segs.forEach(s => { const cut = ends.map(p => ({ p, r: proj(p, s) })).filter(x => x.r.d < .8 && x.r.t > .01 && x.r.t < .99).sort((a, b) => a.r.t - b.r.t);
        let a = s[0]; cut.forEach(x => { out.push([a, x.r.q]); a = x.r.q; }); out.push([a, s[1]]); });
      segs = out;
    }
    const pts = [], id = p => { let i = pts.findIndex(q => dd(p, q) < .8); if (i < 0) { pts.push(p); i = pts.length - 1; } return i; };
    const E = segs.map(s => [id(s[0]), id(s[1]), s]), adj = pts.map(() => []);
    E.forEach(([i, j, s]) => { if (i === j) return; const w = dd(pts[i], pts[j]); adj[i].push([j, w]); adj[j].push([i, w]); });
    // 조각 끝이 살짝 벌어진 곳(3 안)도 이어 줌
    pts.forEach((p, i) => pts.forEach((q, j) => { if (i < j && dd(p, q) < 3 && !adj[i].some(x => x[0] === j)) { const w = dd(p, q); adj[i].push([j, w]); adj[j].push([i, w]); } }));
    graphs[c] = { segs: E, pts, adj };
  });
  const near = (G, p) => { let b = null; G.segs.forEach(e => { const r = proj(p, e[2]); if (!b || r.d < b.d) b = { ...r, e }; }); return b; };
  const route = (G, A, B) => {
    const a = near(G, A), b = near(G, B); if (!a || !b || a.d > 40 || b.d > 40) return null;   // 환승역 동그라미는 선에서 조금 떨어져 있어요
    if (a.e === b.e) return [a.q, b.q];
    const dist = new Map(), prev = new Map(), Q = [];
    [[a.e[0], dd(a.q, G.pts[a.e[0]])], [a.e[1], dd(a.q, G.pts[a.e[1]])]].forEach(([i, w]) => { dist.set(i, w); Q.push(i); });
    while (Q.length) { Q.sort((x, y) => dist.get(x) - dist.get(y)); const u = Q.shift();
      G.adj[u].forEach(([v, w]) => { const nd = dist.get(u) + w; if (nd < (dist.get(v) ?? 1e9)) { dist.set(v, nd); prev.set(v, u); if (!Q.includes(v)) Q.push(v); } }); }
    let best = null, bc = 1e9; [b.e[0], b.e[1]].forEach(i => { const c = (dist.get(i) ?? 1e9) + dd(G.pts[i], b.q); if (c < bc) { bc = c; best = i; } });
    if (process.env.DBG && (best == null || bc > 2.5 * dd(a.q, b.q) + 6)) console.log('  R', best, bc && bc.toFixed(1), dd(a.q, b.q).toFixed(1), JSON.stringify(a.q), JSON.stringify(b.q), JSON.stringify(a.e[2]), JSON.stringify(b.e[2]));
    if (best == null || bc > 2.5 * dd(a.q, b.q) + 6) return null;
    const out = []; for (let u = best; u != null; u = prev.get(u)) out.unshift(G.pts[u]); return [a.q, ...out, b.q];
  };
  // 노선 → 그림 색 (역들이 가장 가까이 붙는 색)
  const lineColor = {};
  M.lines.forEach(L => {
    const ks = M.nodes.filter(n => n.lines.includes(L.name)).map(n => pos[n.key]); let bc = null, bs = 1e9;
    Object.entries(graphs).forEach(([c, G]) => { const sc = ks.reduce((t, p) => t + Math.min(6, near(G, p).d), 0) / (ks.length || 1); if (sc < bs) { bs = sc; bc = c; } });
    lineColor[L.name] = bs < 2 ? bc : null;
  });
  // 5) 역 자리 다시 보기: 그 역 노선 색 위에 있지 않으면, 이름 글자 근처 동그라미 중 노선들 위에 있는 것으로 바꿈
  const offOf = (nd, p) => Math.max(...nd.lines.map(L => graphs[lineColor[L]] ? near(graphs[lineColor[L]], p).d : 0));
  const owner = new Map(); Object.entries(pos).forEach(([k, p]) => owner.set(p[0] + ',' + p[1], norm(k.split('@')[0])));
  const moved = [];
  for (let pass = 0; pass < 2; pass++) N.forEach(nd => {
    if (!pos[nd.key] || missing.includes(nd.key)) return;
    const cur = offOf(nd, pos[nd.key]); if (cur <= 4) return;
    let best = null, bs = 1e9;
    (byAll.get(norm(nd.name)) || []).forEach(l => circles.forEach(c => {
      const d = dl(l, c); if (d > 30) return;
      const u = owner.get(c.x + ',' + c.y); if (u && u !== norm(nd.name)) return;
      const o = offOf(nd, [c.x, c.y]); if (o > 4) return;
      const sc = o * 4 + d; if (sc < bs) { bs = sc; best = c; }
    }));
    if (best) { owner.delete(pos[nd.key][0] + ',' + pos[nd.key][1]); pos[nd.key] = [best.x, best.y]; owner.set(best.x + ',' + best.y, norm(nd.name)); moved.push(nd.key); }
  });
  console.log('moved', moved.length, moved.join(' '));
  const paths = {}; let nPath = 0, nFail = 0;
  M.segs.forEach(sg => { const G = graphs[lineColor[sg.line.name]]; if (!G) return; sg.pairs.forEach(([a, b]) => {
    const [x, y] = a.key < b.key ? [a, b] : [b, a], k = sg.line.name + '|' + x.key + '|' + y.key; if (k in paths) return;
    const r = route(G, pos[x.key], pos[y.key]); if (!r) { nFail++; if (process.env.DBG) console.log('X', k, JSON.stringify(near(G, pos[x.key]).d), JSON.stringify(near(G, pos[y.key]).d)); return; }
    // 끝 점 근처(역 동그라미 안)는 빼고, 거의 곧은 점도 뺌
    const inner = r.filter(p => dd(p, pos[x.key]) > 1.2 && dd(p, pos[y.key]) > 1.2).map(p => p.map(v => Math.round(v * 100) / 100));
    const pl = [pos[x.key], ...inner, pos[y.key]], keep = inner.filter((p, i) => { const A = pl[i], B = pl[i + 2]; const cr = Math.abs((p[0] - A[0]) * (B[1] - p[1]) - (p[1] - A[1]) * (B[0] - p[0])) / ((dd(A, p) * dd(p, B)) || 1); return cr > .03; });
    if (keep.length) { paths[k] = keep; nPath++; }
  }); });
  console.log('line colors', JSON.stringify(lineColor), 'bent pairs', nPath, 'no route', nFail);
  const vb = /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);
  fs.writeFileSync(path.join(ROOT, 'data/metro-sinseiki.json'), JSON.stringify({ src: 'data/seoul-subway-map.svg', viewBox: vb, stations: pos, paths, missing: [...new Set(missing)] }));
  console.log('labels', labels.length, 'circles', circles.length, 'fit pairs', pairs.length, 'matched', used.size, '/', N.length, 'missing', new Set(missing).size);
  if (process.env.DBG) console.log([...new Set(missing)].join(' '));
})();
