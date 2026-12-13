// 덕질역 수도권 전철 노선도 SVG 만들기: node tools/metro_map_svg.js [출력.svg]  (기본 images/metro-map.svg)
// 모양: 2호선 본선은 큰 원, 나머지 노선은 가로·세로·45°(꺾는 점 하나까지), 흰 환승역, 국문·영문 역 이름, 한강 띠, 노선 번호 배지.
// 1) js/metromap.js build() 로 역·구간 그래프(실제 좌표)를 만들고
// 2) 2호선 고리 역을 원 위에 고르게 놓은 뒤, 나머지 좌표를 원에 맞게 휘어(안쪽은 원 안으로, 바깥은 원 밖으로) 처음 위치로 써요.
// 3) 환승·갈림·종점(핵심 역) 사이 "사슬"마다 길이 = 역 수, 방향 = 8방향이 되게 반복해서 맞춰요(고리 역은 고정, 원 안/밖은 지킴).
// 4) 격자에 맞추고 사슬을 직선(또는 꺾는 점 하나)으로, 사이 역은 고르게 놓아요. 역 이름은 선·다른 이름과 덜 겹치는 자리로.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
global.window = { Common: { esc: s => s } };
new Function('window', fs.readFileSync(path.join(ROOT, 'js/stations.js'), 'utf8'))(global.window);
global.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, u), 'utf8')) });
new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'js/metromap.js'), 'utf8'))(global.window, {});
const OUT = process.argv[2] || path.join(ROOT, 'images/metro-map.svg');

/* ---------- 한글 → 로마자 (국어의 로마자 표기법, 자주 나오는 소리 바뀜만) ---------- */
const CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
// 받침 다음 첫소리가 모음(ㅇ)일 때 넘어가는 소리
const LIA = { 1: 'g', 2: 'kk', 4: 'n', 7: 'd', 8: 'r', 16: 'm', 17: 'b', 19: 's', 20: 'ss', 22: 'j', 23: 'ch', 24: 'k', 25: 't', 26: 'p' };
function roman(name) {
  const s = [...name.replace(/\(.*?\)/g, '').trim()];
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i].charCodeAt(0) - 0xAC00;
    if (c < 0 || c > 11171) { out += s[i] === '·' ? '·' : s[i]; continue; }
    const cho = Math.floor(c / 588), jung = Math.floor(c % 588 / 28), jong = c % 28;
    const nx = i + 1 < s.length ? s[i + 1].charCodeAt(0) - 0xAC00 : -1, nCho = nx >= 0 && nx <= 11171 ? Math.floor(nx / 588) : -1;
    const pv = i > 0 ? s[i - 1].charCodeAt(0) - 0xAC00 : -1, pJong = pv >= 0 && pv <= 11171 ? pv % 28 : -1;
    // 첫소리
    let ini = CHO[cho];
    if (pJong > 0) {
      if (cho === 11 && LIA[pJong]) ini = '';                      // 앞에서 넘어옴
      else if (cho === 5) ini = [4, 8].includes(pJong) ? 'l' : 'n';  // ㄹ: ㄴ/ㄹ 뒤 l, 다른 받침 뒤 n
      else if (cho === 2 && pJong === 8) ini = 'l';                 // ㄹ+ㄴ → ll
    } else if (cho === 5 && i === 0) ini = 'r';
    // 받침
    let fin = JONG[jong];
    if (jong && nCho === 11 && LIA[jong]) fin = LIA[jong];
    else if (jong && (nCho === 2 || nCho === 6 || nCho === 5)) {      // 비음화
      if ([1, 2, 3, 9, 24].includes(jong)) fin = 'ng';
      else if ([17, 18, 26, 14].includes(jong)) fin = 'm';
      else if ([7, 19, 20, 22, 23, 25, 27].includes(jong)) fin = 'n';
      else if (jong === 4 && nCho === 5) fin = 'l';
    } else if (jong === 8 && nCho === 5) fin = 'l';
    out += ini + JUNG[jung] + fin;
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}

(async () => {
  const M = await window.MetroMap.build();
  const N = M.nodes, EDGES = M.edges instanceof Map ? [...M.edges.values()] : M.edges;
  const lineByName = new Map(M.lines.map((L, i) => [L.name, Object.assign(L, { order: i })]));
  const loopSeg = M.segs.find(s => s.loop && s.line.name === '2호선');
  const loop = loopSeg.ids.filter(Boolean), loopSet = new Set(loop), nL = loop.length;
  const isKey = n => n.edges.length !== 2 || n.lines.length > 1 || loopSet.has(n);
  const keys = N.filter(isKey);

  /* 사슬 */
  const chains = [], seen = new Set();
  keys.forEach(k => k.edges.forEach(e0 => {
    if (seen.has(e0)) return;
    const seq = [k]; let e = e0, cur = k; const es = [];
    for (;;) { seen.add(e); es.push(e); const nx = e.a === cur ? e.b : e.a; seq.push(nx); if (isKey(nx) || nx === k) break; const ne = nx.edges.find(x => x !== e); if (!ne) break; e = ne; cur = nx; }
    const arc = seq.length === 2 && loopSet.has(seq[0]) && loopSet.has(seq[1]) && es[0].lines.includes('2호선')
      && Math.abs(loop.indexOf(seq[0]) - loop.indexOf(seq[1])) % (nL - 2) === 1;
    chains.push({ seq, es, a: seq[0], b: seq[seq.length - 1], steps: seq.length - 1, arc });
  }));

  /* 단위: 역 간격 중앙값 = 1 */
  const el = []; EDGES.forEach(e => el.push(Math.hypot(e.a.xy[0] - e.b.xy[0], e.a.xy[1] - e.b.xy[1])));
  el.sort((a, b) => a - b); const sc = 1 / el[Math.floor(el.length / 2)];

  /* 2호선 원 */
  const C = [0, 0]; loop.forEach(n => { C[0] += n.xy[0] / nL; C[1] += n.xy[1] / nL; });
  const R = nL * 1.5 / (2 * Math.PI);
  const ang = p => Math.atan2(p[1] - C[1], p[0] - C[0]);
  const phi = loop.map(n => ang(n.xy));
  let area = 0; loop.forEach((n, i) => { const m = loop[(i + 1) % nL]; area += n.xy[0] * m.xy[1] - m.xy[0] * n.xy[1]; });
  const dir = area > 0 ? 1 : -1;
  let sx = 0, sy = 0; phi.forEach((p, i) => { const d = p - dir * 2 * Math.PI * i / nL; sx += Math.cos(d); sy += Math.sin(d); });
  const th0 = Math.atan2(sy, sx), theta = loop.map((n, i) => th0 + dir * 2 * Math.PI * i / nL);
  const P = new Map(), fixed = new Set(loop);
  loop.forEach((n, i) => P.set(n, [Math.cos(theta[i]) * R, Math.sin(theta[i]) * R]));
  // 각도 대응표(실제 각 → 원 위 각)와 고리 반지름
  const norm = a => { while (a < 0) a += 2 * Math.PI; while (a >= 2 * Math.PI) a -= 2 * Math.PI; return a; };
  const tab = loop.map((n, i) => ({ g: norm(phi[i]), t: theta[i], r: Math.hypot(n.xy[0] - C[0], n.xy[1] - C[1]) })).sort((a, b) => a.g - b.g);
  function warp(p) {
    const g = norm(ang(p)), r = Math.hypot(p[0] - C[0], p[1] - C[1]);
    let j = tab.findIndex(x => x.g > g); if (j < 0) j = 0;
    const A = tab[(j - 1 + tab.length) % tab.length], B = tab[j];
    let span = norm(B.g - A.g) || 2 * Math.PI, u = norm(g - A.g) / span;
    let dt = B.t - A.t; while (dt > Math.PI) dt -= 2 * Math.PI; while (dt < -Math.PI) dt += 2 * Math.PI;
    const t = A.t + dt * u, rl = A.r + (B.r - A.r) * u;
    const rr = r <= rl ? r / rl * R * .96 : R + (r - rl) * sc * 1.05;
    return [Math.cos(t) * rr, Math.sin(t) * rr];
  }
  N.forEach(n => { if (!P.has(n)) P.set(n, warp(n.xy)); });
  const G = new Map(keys.map(k => [k, P.get(k).slice()]));
  const side = new Map(keys.filter(k => !fixed.has(k)).map(k => [k, Math.hypot(...P.get(k)) < R ? -1 : 1]));
  const free = keys.filter(k => !fixed.has(k));

  /* 힘으로 맞추기 */
  const snapDir = (x, y) => { const a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4); return [Math.cos(a), Math.sin(a)]; };
  const IT = 5000;
  for (let it = 0; it < IT; it++) {
    const w = Math.min(1, it / (IT * .45)), rate = .5 * (1 - it / IT * .6), F = new Map(free.map(k => [k, [0, 0]]));
    const push = (k, x, y) => { const f = F.get(k); if (f) { f[0] += x; f[1] += y; } };
    chains.forEach(c => {
      if (c.a === c.b || c.arc) return;
      const pa = P.get(c.a), pb = P.get(c.b), vx = pb[0] - pa[0], vy = pb[1] - pa[1], l = Math.hypot(vx, vy) || 1e-6;
      const d = [vx / l, vy / l], s = snapDir(vx, vy), tx = d[0] + (s[0] - d[0]) * w, ty = d[1] + (s[1] - d[1]) * w, tl = Math.hypot(tx, ty) || 1;
      const term = c.a.edges.length === 1 || c.b.edges.length === 1, L = c.steps <= 3 ? c.steps * 1.3 : 3.9 + (c.steps - 3) * (term && c.steps > 8 ? .66 : .8);
      const ex = tx / tl * L - vx, ey = ty / tl * L - vy;
      const fa = fixed.has(c.a), fb = fixed.has(c.b), k = fa || fb ? .5 : .25;
      push(c.a, -ex * k, -ey * k); push(c.b, ex * k, ey * k);
    });
    const ga = .02 * (1 - w * .8);
    free.forEach(k => { const p = P.get(k), g = G.get(k); push(k, (g[0] - p[0]) * ga, (g[1] - p[1]) * ga); });
    if (it % 2 === 0) {
      const pts = [];
      keys.forEach(k => pts.push({ k1: k, k2: k, t: 0, p: P.get(k), c: fixed.has(k) ? 'loop' : null }));
      chains.forEach(c => { if (c.arc) return; const pa = P.get(c.a), pb = P.get(c.b); for (let i = 1; i < c.steps; i++) { const t = i / c.steps; pts.push({ k1: c.a, k2: c.b, t, p: [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t], c }); } });
      const cell = new Map(), key = (x, y) => Math.floor(x) + ',' + Math.floor(y);
      pts.forEach((q, i) => { const k = key(q.p[0], q.p[1]); (cell.get(k) || cell.set(k, []).get(k)).push(i); });
      const D = 1.1;
      pts.forEach((q, i) => {
        const cx = Math.floor(q.p[0]), cy = Math.floor(q.p[1]);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) (cell.get((cx + dx) + ',' + (cy + dy)) || []).forEach(j => {
          if (j <= i) return; const r = pts[j];
          if (q.c && q.c === r.c) return;
          if (q.k1 === r.k1 && q.t === 0 && r.t === 0) return;
          if ((q.t === 0 && (r.k1 === q.k1 || r.k2 === q.k1)) || (r.t === 0 && (q.k1 === r.k1 || q.k2 === r.k1))) return;
          const vx = r.p[0] - q.p[0], vy = r.p[1] - q.p[1], d = Math.hypot(vx, vy);
          if (d >= D || d < 1e-6) return;
          const f = (D - d) / d * .25, fx = vx * f, fy = vy * f;
          push(q.k1, -fx * (1 - q.t), -fy * (1 - q.t)); push(q.k2, -fx * q.t, -fy * q.t);
          push(r.k1, fx * (1 - r.t), fy * (1 - r.t)); push(r.k2, fx * r.t, fy * r.t);
        });
        // 원을 가로지르지 않게: 사슬 사이 점이 원 안팎 다른 쪽이면 밀어 줌
        if (q.c && q.c !== 'loop') {
          const s1 = side.get(q.k1), s2 = side.get(q.k2), sd = s1 || s2;
          if (sd && (!s1 || !s2 || s1 === s2)) {
            const r0 = Math.hypot(q.p[0], q.p[1]) || 1e-6, want = sd < 0 ? R - .5 : R + .5;
            if ((sd < 0 && r0 > want) || (sd > 0 && r0 < want)) { const m = (want - r0) * .3, fx = q.p[0] / r0 * m, fy = q.p[1] / r0 * m; push(q.k1, fx * (1 - q.t), fy * (1 - q.t)); push(q.k2, fx * q.t, fy * q.t); }
          }
        }
      });
    }
    free.forEach(k => {
      const p = P.get(k), f = F.get(k), m = Math.hypot(f[0], f[1]), s = m > 1 ? 1 / m : 1;
      p[0] += f[0] * rate * s; p[1] += f[1] * rate * s;
      const r0 = Math.hypot(p[0], p[1]) || 1e-6, sd = side.get(k);
      if (sd < 0 && r0 > R - .8) { p[0] *= (R - .8) / r0; p[1] *= (R - .8) / r0; }
      if (sd > 0 && r0 < R + .8) { p[0] *= (R + .8) / r0; p[1] *= (R + .8) / r0; }
    });
  }
  const GRID = .5;
  free.forEach(k => { const p = P.get(k); p[0] = Math.round(p[0] / GRID) * GRID; p[1] = Math.round(p[1] / GRID) * GRID; });

  /* 그리기 좌표 */
  const S = 50, pos = new Map(), edgePoly = new Map(), LW = 6.5, GAP = 7;   // 선 굵기, 나란한 노선 간격
  keys.forEach(k => pos.set(k, P.get(k).map(v => v * S)));
  loop.forEach(n => pos.set(n, P.get(n).map(v => v * S)));
  const RS = R * S;
  // 사슬마다 그릴 길 후보(직선·꺾임 둘·Z 모양·옆으로 벌린 길)를 만들고,
  // 다른 사슬과 포개지는 길이·남의 역 위를 지나는 것·원을 가로지르는 것·꺾인 수·실제 모양과 다른 정도로 점수를 매겨 가장 좋은 걸 골라요(여러 번 돌림).
  const sgn = v => v > 0 ? 1 : v < 0 ? -1 : 0;
  function cands(c) {
    const pa = pos.get(c.a), pb = pos.get(c.b), vx = pb[0] - pa[0], vy = pb[1] - pa[1], ax = Math.abs(vx), ay = Math.abs(vy), L0 = Math.hypot(vx, vy) || 1;
    const out = [], add = (poly, cost) => out.push({ poly, cost });
    const oct = ax < 1 || ay < 1 || Math.abs(ax - ay) < 1;
    add([pa, pb], oct ? 0 : 40);
    if (!oct) {
      const m = Math.min(ax, ay), sx = sgn(vx), sy = sgn(vy), ex = ax > ay ? [sx, 0] : [0, sy], e = Math.max(ax, ay) - m;
      add([pa, [pa[0] + sx * m, pa[1] + sy * m], pb], 2);
      add([pa, [pb[0] - sx * m, pb[1] - sy * m], pb], 2);
      add([pa, [pa[0] + ex[0] * e / 2, pa[1] + ex[1] * e / 2], [pb[0] - ex[0] * e / 2, pb[1] - ex[1] * e / 2], pb], 4);
      add([pa, [pa[0] + sx * m / 2, pa[1] + sy * m / 2], [pb[0] - sx * m / 2, pb[1] - sy * m / 2], pb], 4);
    }
    // 끝 구간(종점까지)은 방향을 8가지로 돌려 볼 수 있어요
    const tEnd = !fixed.has(c.b) && c.b.edges.length === 1 ? 'b' : !fixed.has(c.a) && c.a.edges.length === 1 ? 'a' : null;
    if (tEnd) {
      const base = tEnd === 'b' ? pa : pb, tip = tEnd === 'b' ? c.b : c.a, len = Math.max(L0, c.steps * .66 * S);
      const g = warp(tip.xy), g0 = warp((tEnd === 'b' ? c.a : c.b).xy), ga2 = Math.atan2(g[1] - g0[1], g[0] - g0[0]);
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, q = [base[0] + Math.cos(a) * len, base[1] + Math.sin(a) * len];
        let da = Math.abs(a - ga2) % (2 * Math.PI); if (da > Math.PI) da = 2 * Math.PI - da;
        out.push({ poly: tEnd === 'b' ? [base, q] : [q, base], cost: da * 25, move: { node: tip, p: q } });
      }
    }
    const u = [vx / L0, vy / L0], n = [-u[1], u[0]];
    [-1.3, -.65, .65, 1.3].forEach(f => {
      const off = f * S, k = Math.min(Math.abs(off), L0 / 3);
      add([pa, [pa[0] + u[0] * k + n[0] * off, pa[1] + u[1] * k + n[1] * off], [pb[0] - u[0] * k + n[0] * off, pb[1] - u[1] * k + n[1] * off], pb], 8 + Math.abs(f) * 6 + (oct ? 0 : 30));
    });
    return out;
  }
  const segsOf = poly => { const r = []; for (let i = 0; i + 1 < poly.length; i++) r.push([poly[i], poly[i + 1]]); return r; };
  function overlapLen(A, B) {
    const dx = A[1][0] - A[0][0], dy = A[1][1] - A[0][1], l = Math.hypot(dx, dy); if (l < 1) return 0;
    const ux = dx / l, uy = dy / l, ex = B[1][0] - B[0][0], ey = B[1][1] - B[0][1], m = Math.hypot(ex, ey); if (m < 1) return 0;
    if (Math.abs(ux * ey - uy * ex) / m > .08) return 0;
    if (Math.abs((B[0][0] - A[0][0]) * uy - (B[0][1] - A[0][1]) * ux) > GAP * 1.6) return 0;
    const t1 = (B[0][0] - A[0][0]) * ux + (B[0][1] - A[0][1]) * uy, t2 = (B[1][0] - A[0][0]) * ux + (B[1][1] - A[0][1]) * uy;
    return Math.max(0, Math.min(l, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)));
  }
  const cross = (A, B) => {
    const d = (p, q, r2) => (q[0] - p[0]) * (r2[1] - p[1]) - (q[1] - p[1]) * (r2[0] - p[0]);
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2;
    if (near(A[0], B[0]) || near(A[0], B[1]) || near(A[1], B[0]) || near(A[1], B[1])) return false;
    const d1 = d(A[0], A[1], B[0]), d2 = d(A[0], A[1], B[1]), d3 = d(B[0], B[1], A[0]), d4 = d(B[0], B[1], A[1]);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };
  const distSeg = (p, s) => { const [a, b] = s, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
  const keyPts = { forEach: f => keys.forEach(k => f({ k, p: pos.get(k) })) };
  function score(c, cand, placed) {
    let sc = cand.cost; const ss = segsOf(cand.poly);
    placed.forEach((segs2, c2) => { if (c2 === c) return; segs2.forEach(B => ss.forEach(A => { sc += overlapLen(A, B) * 3 + (cross(A, B) ? 70 : 0); })); });
    keyPts.forEach(({ k, p }) => { if (k === c.a || k === c.b) return; ss.forEach(A => { const d = distSeg(p, A); if (d < 14) sc += (14 - d) * 25; }); });
    // 원을 가로지르면 크게 깎음 (원 위 역에서 시작·끝나는 부분은 빼고)
    const sd = side.get(c.a) || side.get(c.b) || 0;
    if (sd) cand.poly.forEach((q, i) => { if (i === 0 || i === cand.poly.length - 1) return; const r0 = Math.hypot(q[0], q[1]); if ((sd > 0 && r0 < RS + 8) || (sd < 0 && r0 > RS - 8)) sc += 400; });
    // 실제 모양 쪽(사이 역의 휜 좌표 무게중심)에 가까울수록 좋음
    const mid = c.seq.slice(1, -1);
    if (mid.length) { let gx = 0, gy = 0; mid.forEach(x => { const w = warp(x.xy); gx += w[0] * S / mid.length; gy += w[1] * S / mid.length; }); sc += Math.min(...ss.map(A => distSeg([gx, gy], A))) * .05; }
    return sc;
  }
  const drawn = chains.filter(c => !c.arc && c.a !== c.b).sort((x, y) => y.steps - x.steps);
  const placed = new Map();
  for (let pass = 0; pass < 4; pass++) drawn.forEach(c => {
    placed.delete(c);
    let best = null; cands(c).forEach(cd => { const v = score(c, cd, placed); if (!best || v < best.v) best = { v, cd }; });
    c.poly = best.cd.poly; if (best.cd.move) pos.set(best.cd.move.node, best.cd.move.p); placed.set(c, segsOf(c.poly));
  });
  chains.forEach(c => {
    if (c.arc) { c.es.forEach(e => edgePoly.set(e, { arc: true })); return; }
    const poly = c.poly || [pos.get(c.a), pos.get(c.b)];
    const segL = []; let tot = 0; for (let i = 0; i + 1 < poly.length; i++) { const l = Math.hypot(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]); segL.push(l); tot += l; }
    const at = t => { let r = t * tot; for (let i = 0; i < segL.length; i++) { if (r <= segL[i] + 1e-9 || i === segL.length - 1) { const u = segL[i] ? r / segL[i] : 0; return [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * u, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * u, i]; } r -= segL[i]; } };
    const where = c.seq.map((n, i) => at(i / c.steps));
    c.seq.forEach((n, i) => { if (!isKey(n)) pos.set(n, [where[i][0], where[i][1]]); });
    c.es.forEach((e, i) => {
      const p1 = where[i], p2 = where[i + 1], pl = [[p1[0], p1[1]]];
      for (let v = p1[2] + 1; v <= p2[2]; v++) pl.push(poly[v]);
      pl.push([p2[0], p2[1]]);
      const fwd = c.seq[i] === e.a; edgePoly.set(e, { pts: fwd ? pl : pl.slice().reverse() });
    });
  });

  /* 겹침 점검: 다른 사슬의 선분이 같은 자리에 포개지면 알려 줘요 */
  {
    const segs = []; chains.forEach((c, ci) => c.es.forEach(e => { const g = edgePoly.get(e); if (g && g.pts) for (let i = 0; i + 1 < g.pts.length; i++) segs.push({ ci, p: g.pts[i], q: g.pts[i + 1], c }); }));
    const bad = [];
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const A = segs[i], B = segs[j]; if (A.ci === B.ci) continue;
      const dx = A.q[0] - A.p[0], dy = A.q[1] - A.p[1], l = Math.hypot(dx, dy); if (l < 1) continue;
      const ux = dx / l, uy = dy / l, ex = B.q[0] - B.p[0], ey = B.q[1] - B.p[1], m = Math.hypot(ex, ey); if (m < 1) continue;
      if (Math.abs(ux * ey - uy * ex) / m > .05) continue;
      const d = Math.abs((B.p[0] - A.p[0]) * uy - (B.p[1] - A.p[1]) * ux); if (d > 4) continue;
      const t1 = (B.p[0] - A.p[0]) * ux + (B.p[1] - A.p[1]) * uy, t2 = (B.q[0] - A.p[0]) * ux + (B.q[1] - A.p[1]) * uy;
      const ov = Math.min(l, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)); if (ov > 8) bad.push(A.c.a.name + '~' + A.c.b.name + ' / ' + B.c.a.name + '~' + B.c.b.name);
    }
    let cr = 0; for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) if (segs[i].ci !== segs[j].ci && cross([segs[i].p, segs[i].q], [segs[j].p, segs[j].q])) { cr++; if (process.env.V) console.log('  ×', segs[i].c.a.name + '~' + segs[i].c.b.name, '/', segs[j].c.a.name + '~' + segs[j].c.b.name); }
    console.log('가로지름', cr);
    console.log('겹친 곳', bad.length, [...new Set(bad)].slice(0, 30).join(', '));
  }

  /* ---------- SVG ---------- */
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const f1 = v => Math.round(v * 10) / 10;
  const all = [...pos.values()];
  let x0 = Math.min(...all.map(p => p[0])), x1 = Math.max(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), y1 = Math.max(...all.map(p => p[1]));
  const lineOrder = n => (lineByName.get(n) || {}).order ?? 99;
  const colorOf = n => (lineByName.get(n) || {}).color || '#888';
  const offPoly = (pts, off) => {
    if (!off) return pts;
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      let k = 1;
      if (i > 0 && i < pts.length - 1) { const d1 = [p[0] - a[0], p[1] - a[1]], d2 = [b[0] - p[0], b[1] - p[1]], l1 = Math.hypot(...d1) || 1, l2 = Math.hypot(...d2) || 1; k = 1 / Math.max(.5, Math.cos(Math.acos(Math.max(-1, Math.min(1, (d1[0] * d2[0] + d1[1] * d2[1]) / l1 / l2))) / 2)); }
      return [p[0] - dy * off * k, p[1] + dx * off * k];
    });
  };
  // 노선별 선 (같은 구간 여러 노선은 나란히)
  const segsOut = [], lineSegs = [];
  EDGES.forEach(e => {
    const g = edgePoly.get(e); if (!g || g.arc) return;
    const ls = e.lines.slice().sort((a, b) => lineOrder(a) - lineOrder(b));
    ls.forEach((ln, i) => {
      const off = (i - (ls.length - 1) / 2) * GAP, pts = offPoly(g.pts, off);
      segsOut.push({ ln, d: 'M' + pts.map(p => f1(p[0]) + ',' + f1(p[1])).join('L') });
    });
    for (let i = 0; i + 1 < g.pts.length; i++) lineSegs.push([g.pts[i], g.pts[i + 1]]);
  });
  for (let i = 0; i < 180; i++) { const a = i / 180 * 2 * Math.PI, b = (i + 1) / 180 * 2 * Math.PI; lineSegs.push([[Math.cos(a) * RS, Math.sin(a) * RS], [Math.cos(b) * RS, Math.sin(b) * RS]]); }

  // 한강: 강을 건너는 역 짝의 가운데를 서→동으로 이음
  const byName = new Map(); N.forEach(n => { if (!byName.has(n.name)) byName.set(n.name, n); });
  const RIV = [['합정', '당산'], ['마포', '여의나루'], ['용산', '노량진'], ['이촌', '동작'], ['옥수', '압구정'], ['서울숲', '압구정로데오'], ['뚝섬유원지', '청담'], ['강변', '잠실나루'], ['광나루', '천호']];
  const riv = RIV.map(([a, b]) => { const A = byName.get(a), B = byName.get(b); if (!A || !B) return null; const p = pos.get(A), q = pos.get(B); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; }).filter(Boolean);
  if (riv.length > 1) { const a = riv[0], b = riv[1], d = [a[0] - b[0], a[1] - b[1]], l = Math.hypot(...d); riv.unshift([a[0] + d[0] / l * 260, a[1] + d[1] / l * 260]); const c2 = riv[riv.length - 1], c1 = riv[riv.length - 2], e2 = [c2[0] - c1[0], c2[1] - c1[1]], l2 = Math.hypot(...e2); riv.push([c2[0] + e2[0] / l2 * 260, c2[1] + e2[1] / l2 * 260]); }
  const smooth = pts => { let d = `M${f1(pts[0][0])},${f1(pts[0][1])}`; for (let i = 0; i + 1 < pts.length; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`; } return d; };

  // 노선 배지 (노선 끝)
  const SHORT = { '경의중앙선': '경의중앙', '공항철도': '공항', '경춘선': '경춘', '수인분당선': '수인분당', '신분당선': '신분당', '우이신설선': '우이', '서해선': '서해', '경강선': '경강' };
  const badges = [];
  M.lines.forEach(L => {
    const deg = new Map();
    EDGES.forEach(e => { if (e.lines.includes(L.name)) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); } });
    deg.forEach((d, n) => {
      if (d !== 1 || n.lines.length > 1) return;   // 환승역에서 끝나는 노선은 배지 생략(복잡해서)
      const e = EDGES.find(x => x.lines.includes(L.name) && (x.a === n || x.b === n)), g = edgePoly.get(e); if (!g || g.arc) return;
      const pts = g.pts, p = pos.get(n), q = e.a === n ? pts[1] : pts[pts.length - 2];
      let dx = p[0] - q[0], dy = p[1] - q[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      badges.push({ L, x: p[0] + dx * 24, y: p[1] + dy * 24, n });
    });
  });

  // 역 표시
  const stations = N.map(n => ({ n, p: pos.get(n), xfer: n.lines.length > 1 }));
  // 이름 자리 고르기
  const boxes = [];
  badges.forEach(b => boxes.push([b.x - 14, b.y - 11, b.x + 14, b.y + 11]));
  stations.forEach(s => boxes.push([s.p[0] - 5, s.p[1] - 5, s.p[0] + 5, s.p[1] + 5]));
  const textW = (t, fs) => [...t].reduce((a, ch) => a + (/[가-힣]/.test(ch) ? fs * .98 : /[A-Z0-9]/.test(ch) ? fs * .62 : fs * .52), 0);
  const hit = (b, c) => !(b[2] <= c[0] || c[2] <= b[0] || b[3] <= c[1] || c[3] <= b[1]);
  const segHit = (b, s) => {
    const [p, q] = s; if (Math.max(p[0], q[0]) < b[0] || Math.min(p[0], q[0]) > b[2] || Math.max(p[1], q[1]) < b[1] || Math.min(p[1], q[1]) > b[3]) return 0;
    const n = Math.max(2, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3)); let c = 0;
    for (let i = 0; i <= n; i++) { const x = p[0] + (q[0] - p[0]) * i / n, y = p[1] + (q[1] - p[1]) * i / n; if (x > b[0] - 3 && x < b[2] + 3 && y > b[1] - 3 && y < b[3] + 3) c++; }
    return c;
  };
  const labels = [], labelClash = [];
  stations.slice().sort((a, b) => (b.xfer - a.xfer) || (Math.hypot(...a.p) - Math.hypot(...b.p))).forEach(s => {
    const ko = s.n.name, en = roman(s.n.name), fk = s.xfer ? 12 : 10.5, fe = s.xfer ? 6.6 : 6;
    const w = Math.max(textW(ko, fk), textW(en, fe)), h = fk + fe + 2.5, r = s.xfer ? 9 : 6.5;
    const C2 = [
      ['l', r + 2, -h / 2], ['r', -r - 2 - w, -h / 2], ['m', -w / 2, -r - 2 - h], ['m', -w / 2, r + 2],
      ['l', r - 1, -r - h + 1], ['l', r - 1, r - 1], ['r', -r + 1 - w, -r - h + 1], ['r', -r + 1 - w, r - 1],
      ['l', r + 12, -h / 2], ['r', -r - 12 - w, -h / 2], ['m', -w / 2, -r - 10 - h], ['m', -w / 2, r + 10]];
    let best = null;
    C2.forEach(([al, dx, dy], ci) => {
      const b = [s.p[0] + dx, s.p[1] + dy, s.p[0] + dx + w, s.p[1] + dy + h];
      let sc2 = ci < 2 ? 0 : ci < 4 ? 3 : ci < 8 ? 6 : 30;
      boxes.forEach(c => { if (hit(b, c)) sc2 += 500; });
      lineSegs.forEach(sg => { sc2 += segHit(b, sg) * 6; });
      if (!best || sc2 < best.sc) best = { sc: sc2, b, al };
    });
    if (best.sc >= 500) labelClash.push(s.n.name);
    boxes.push(best.b);
    const x = best.al === 'l' ? best.b[0] : best.al === 'r' ? best.b[2] : (best.b[0] + best.b[2]) / 2, anchor = best.al === 'l' ? 'start' : best.al === 'r' ? 'end' : 'middle';
    labels.push(`<text x="${f1(x)}" y="${f1(best.b[1] + fk - 1)}" text-anchor="${anchor}"${s.xfer ? ' class="x"' : ''}>${esc(ko)}</text><text x="${f1(x)}" y="${f1(best.b[1] + fk + fe + 1)}" text-anchor="${anchor}" class="e${s.xfer ? ' x' : ''}">${esc(en)}</text>`);
    x0 = Math.min(x0, best.b[0]); x1 = Math.max(x1, best.b[2]); y0 = Math.min(y0, best.b[1]); y1 = Math.max(y1, best.b[3]);
  });
  badges.forEach(b => { x0 = Math.min(x0, b.x - 20); x1 = Math.max(x1, b.x + 20); y0 = Math.min(y0, b.y - 20); y1 = Math.max(y1, b.y + 20); });

  const pad = 40, top = 150;
  x0 -= pad; x1 += pad; y1 += pad; const yT = y0 - top;
  const W = x1 - x0, H = y1 - yT;
  const badgeSvg = b => {
    const t = /^\d호선$/.test(b.L.name) ? b.L.name[0] : SHORT[b.L.name] || b.L.name, c = b.L.color;
    if (t.length === 1) return `<g class="bd"><circle cx="${f1(b.x)}" cy="${f1(b.y)}" r="11" fill="${c}"/><text x="${f1(b.x)}" y="${f1(b.y + 4.6)}">${esc(t)}</text></g>`;
    const w = textW(t, 9.5) + 12;
    return `<g class="bd"><rect x="${f1(b.x - w / 2)}" y="${f1(b.y - 9)}" width="${f1(w)}" height="18" rx="9" fill="${c}"/><text x="${f1(b.x)}" y="${f1(b.y + 3.6)}" class="s">${esc(t)}</text></g>`;
  };
  // 범례
  const legend = M.lines.map((L, i) => {
    const col = i % 6, row = Math.floor(i / 6), x = x0 + 20 + col * 150, y = yT + 92 + row * 24;
    const t = /^\d호선$/.test(L.name) ? L.name[0] : null;
    return `<g transform="translate(${f1(x)},${f1(y)})"><line x1="0" y1="0" x2="34" y2="0" stroke="${L.color}" stroke-width="${LW}" stroke-linecap="round"/>${t ? `<circle cx="17" cy="0" r="8" fill="${L.color}" stroke="#fff" stroke-width="1.5"/><text x="17" y="3.4" class="lgn">${t}</text>` : ''}<text x="44" y="4" class="lg">${esc(L.name)}</text></g>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(x0)} ${f1(yT)} ${f1(W)} ${f1(H)}" width="${Math.round(W)}" height="${Math.round(H)}" font-family="Pretendard, 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif">
<title>덕질역 수도권 전철 노선도</title>
<style>
text{fill:#222;font-size:10.5px;font-weight:600}
text.x{font-size:12px;font-weight:800}
text.e{fill:#8a8f98;font-size:6px;font-weight:500}
text.e.x{font-size:6.6px;fill:#6c7280}
.bd text{fill:#fff;font-size:13px;font-weight:900;text-anchor:middle}.bd text.s{font-size:9.5px;font-weight:800}
.lg{font-size:12px;font-weight:700}.lgn{fill:#fff;font-size:10px;font-weight:900;text-anchor:middle}
.rv{fill:#3d8cc4;font-size:13px;font-weight:700;letter-spacing:6px}
</style>
<rect x="${f1(x0)}" y="${f1(yT)}" width="${f1(W)}" height="${f1(H)}" fill="#fff"/>
<g transform="translate(${f1(x0 + 20)},${f1(yT + 46)})"><text x="0" y="0" style="font-size:30px;font-weight:900;fill:#1b1f27">덕질역 수도권 전철 노선도</text><text x="2" y="24" style="font-size:13px;font-weight:600;fill:#8a8f98">Deokjil Station · Seoul Metropolitan Subway Map</text></g>
<line x1="${f1(x0 + 20)}" y1="${f1(yT + 76)}" x2="${f1(x0 + 20 + 900)}" y2="${f1(yT + 76)}" stroke="#1b1f27" stroke-width="1.5"/>
${legend}
<g transform="translate(${f1(x0 + 20)},${f1(yT + 92 + 3 * 24)})"><circle cx="8" cy="0" r="8" fill="#fff" stroke="#333" stroke-width="2.2"/><text x="24" y="4" class="lg">환승역</text><circle cx="98" cy="0" r="5.5" fill="#fff" stroke="#00A84D" stroke-width="2.2"/><text x="112" y="4" class="lg">역</text></g>
${riv.length > 2 ? `<path d="${smooth(riv)}" fill="none" stroke="#d6ecf8" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/><path d="${smooth(riv)}" fill="none" stroke="#bfe0f3" stroke-width="2" stroke-dasharray="1 0"/>` : ''}
<g fill="none" stroke-width="${LW}" stroke-linecap="round" stroke-linejoin="round">
<circle cx="0" cy="0" r="${f1(RS)}" stroke="${colorOf('2호선')}"/>
${segsOut.map(s => `<path d="${s.d}" stroke="${colorOf(s.ln)}"/>`).join('\n')}
</g>
<g>${stations.map(s => s.xfer
    ? `<circle cx="${f1(s.p[0])}" cy="${f1(s.p[1])}" r="${s.n.lines.length > 2 ? 8.5 : 7.5}" fill="#fff" stroke="#3a3f47" stroke-width="2.4"/>`
    : `<circle cx="${f1(s.p[0])}" cy="${f1(s.p[1])}" r="3.6" fill="#fff" stroke="${colorOf(s.n.lines[0])}" stroke-width="2"/>`).join('')}</g>
<g>${badges.map(badgeSvg).join('')}</g>
<g>${labels.join('\n')}</g>
<text x="${f1(x1 - 12)}" y="${f1(y1 - 14)}" text-anchor="end" style="font-size:10px;font-weight:500;fill:#9aa0a8">덕질역 deokjil.xyz · ${new Date().toISOString().slice(0, 10)} · 실제 거리·위치와 다를 수 있어요</text>
</svg>`;
  fs.writeFileSync(OUT, svg);
  console.log('이름 겹침', labelClash.length, labelClash.join(', '));
  console.log('stations', N.length, 'keys', keys.length, 'chains', chains.length, 'R', R.toFixed(2), 'size', Math.round(W) + 'x' + Math.round(H), 'river', riv.length, 'badges', badges.length);
})();
