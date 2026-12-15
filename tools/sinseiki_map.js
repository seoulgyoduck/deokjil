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
  const vb = /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);
  fs.writeFileSync(path.join(ROOT, 'data/metro-sinseiki.json'), JSON.stringify({ src: 'data/seoul-subway-map.svg', viewBox: vb, stations: pos, missing: [...new Set(missing)] }));
  console.log('labels', labels.length, 'circles', circles.length, 'fit pairs', pairs.length, 'matched', used.size, '/', N.length, 'missing', new Set(missing).size);
  if (process.env.DBG) console.log([...new Set(missing)].join(' '));
})();
