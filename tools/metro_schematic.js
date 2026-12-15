// 덕질역 전철 노선도(간결한 그림) 배치 만들기: node tools/metro_schematic.js → data/metro-schematic.json
// 1) js/metromap.js 의 build() 로 역·구간 그래프(실제 좌표)를 만들고
// 2) 환승역·갈림역·종점(=핵심 역)만 남긴 "사슬"(핵심 역 사이 구간)마다 길이 = 역 수 × 간격, 방향 = 가로·세로·45° 가 되도록 반복해서 맞춰요.
//    실제 좌표 쪽으로 약하게 당겨 모양을 지키고, 가까운 역끼리는 밀어내요.
// 3) 핵심 역을 격자에 맞추고, 사슬이 45° 배수 방향이 아니면 꺾는 점 하나(직선 + 대각선)로 그려요. 사이 역은 고르게 놓아요.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
global.window = { Common: { esc: s => s } };
new Function('window', fs.readFileSync(path.join(ROOT, 'js/stations.js'), 'utf8'))(global.window);
global.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, u), 'utf8')) });
new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'js/metromap.js'), 'utf8'))(global.window, {});

(async () => {
  const M = await window.MetroMap.build();
  const N = M.nodes, isKey = n => n.edges.length !== 2 || n.lines.length > 1;
  const keys = N.filter(isKey);
  // 사슬 찾기
  const chains = [], seen = new Set();
  keys.forEach(k => k.edges.forEach(e0 => {
    if (seen.has(e0)) return;
    const seq = [k]; let e = e0, cur = k;
    for (;;) { seen.add(e); const nx = e.a === cur ? e.b : e.a; seq.push(nx); if (isKey(nx) || nx === k) break; const ne = nx.edges.find(x => x !== e); if (!ne) break; e = ne; cur = nx; }
    chains.push({ seq, a: seq[0], b: seq[seq.length - 1], steps: seq.length - 1 });
  }));
  // 처음 위치: 실제 좌표(로그 축소)를 "역 간격 = 1" 단위로
  const lens = chains.map(c => Math.hypot(c.b.xy[0] - c.a.xy[0], c.b.xy[1] - c.a.xy[1]) / c.steps).sort((a, b) => a - b);
  const sc = 1 / lens[Math.floor(lens.length / 2)];
  const P = new Map(keys.map(k => [k, [k.xy[0] * sc, k.xy[1] * sc]])), G = new Map(keys.map(k => [k, [k.xy[0] * sc, k.xy[1] * sc]]));
  const snapDir = (x, y) => { const a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4); return [Math.cos(a), Math.sin(a)]; };
  // 노선을 따라 이어지는 핵심 역 세 개(a-k-b): k를 a-b 직선 쪽으로 당겨 쓸데없는 지그재그를 없앰
  const trip = [];
  M.segs.forEach(sg => { const ks = sg.ids.filter(n => n && isKey(n)); for (let i = 1; i + 1 < ks.length; i++) if (ks[i - 1] !== ks[i + 1]) trip.push([ks[i - 1], ks[i], ks[i + 1]]); });
  const STR = +(process.env.STR || 1), REP = +(process.env.REP || 1.8);
  const SH = +(process.env.SH || 1.6);
  const IT = 4000;
  for (let it = 0; it < IT; it++) {
    const w = Math.min(1, it / (IT * .45)), rate = .5 * (1 - it / IT * .6), F = new Map(keys.map(k => [k, [0, 0]]));
    const push = (k, x, y) => { const f = F.get(k); if (f) { f[0] += x; f[1] += y; } };
    chains.forEach(c => {
      if (c.a === c.b) return;
      const pa = P.get(c.a), pb = P.get(c.b), vx = pb[0] - pa[0], vy = pb[1] - pa[1], l = Math.hypot(vx, vy) || 1e-6;
      const d = [vx / l, vy / l], s = snapDir(vx, vy), tx = d[0] + (s[0] - d[0]) * w, ty = d[1] + (s[1] - d[1]) * w, tl = Math.hypot(tx, ty) || 1;
      const L = c.steps <= 3 ? c.steps * SH : SH * 3 + (c.steps - 3) * .8;   // 도심(짧은 사슬)은 넉넉히, 긴 교외 구간은 조금 줄여
      const ex = tx / tl * L - vx, ey = ty / tl * L - vy;
      push(c.a, -ex * .25, -ey * .25); push(c.b, ex * .25, ey * .25);
    });
    // 곧게 펴기: k를 a-b 선분 위의 가장 가까운 점 쪽으로, 양 끝은 반대로 조금
    trip.forEach(([a, k, b]) => {
      const pa = P.get(a), pk = P.get(k), pb = P.get(b), vx = pb[0] - pa[0], vy = pb[1] - pa[1], l2 = vx * vx + vy * vy || 1e-6;
      const t = Math.max(0, Math.min(1, ((pk[0] - pa[0]) * vx + (pk[1] - pa[1]) * vy) / l2)), qx = pa[0] + vx * t - pk[0], qy = pa[1] + vy * t - pk[1];
      const sw = STR * w; push(k, qx * sw, qy * sw); push(a, -qx * sw / 2, -qy * sw / 2); push(b, -qx * sw / 2, -qy * sw / 2);
    });
    // 실제 모양 쪽으로 약하게
    const ga = .02 * (1 - w * .8);
    keys.forEach(k => { const p = P.get(k), g = G.get(k); push(k, (g[0] - p[0]) * ga, (g[1] - p[1]) * ga); });
    // 역끼리 밀어내기 (사이 역은 사슬 직선 위에 있다고 보고 양 끝에 나눠 줌)
    if (it % 2 === 0) {
      const pts = [];
      keys.forEach(k => pts.push({ k1: k, k2: k, t: 0, p: P.get(k), c: null }));
      chains.forEach(c => { const pa = P.get(c.a), pb = P.get(c.b); for (let i = 1; i < c.steps; i++) { const t = i / c.steps; pts.push({ k1: c.a, k2: c.b, t, p: [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t], c }); } });
      const cell = new Map(), key = (x, y) => Math.floor(x) + ',' + Math.floor(y);
      pts.forEach((q, i) => { const k = key(q.p[0], q.p[1]); (cell.get(k) || cell.set(k, []).get(k)).push(i); });
      const D = REP;
      pts.forEach((q, i) => {
        const cx = Math.floor(q.p[0]), cy = Math.floor(q.p[1]);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) (cell.get((cx + dx) + ',' + (cy + dy)) || []).forEach(j => {
          if (j <= i) return; const r = pts[j];
          if (q.c && q.c === r.c) return;
          if ((q.k1 === r.k1 && q.t === 0 && r.t === 0)) return;
          if ((!q.c && (r.k1 === q.k1 || r.k2 === q.k1)) || (!r.c && (q.k1 === r.k1 || q.k2 === r.k1))) return;
          const vx = r.p[0] - q.p[0], vy = r.p[1] - q.p[1], d = Math.hypot(vx, vy);
          if (d >= D || d < 1e-6) return;
          const f = (D - d) / d * .25, fx = vx * f, fy = vy * f;
          push(q.k1, -fx * (1 - q.t), -fy * (1 - q.t)); push(q.k2, -fx * q.t, -fy * q.t);
          push(r.k1, fx * (1 - r.t), fy * (1 - r.t)); push(r.k2, fx * r.t, fy * r.t);
        });
      });
    }
    keys.forEach(k => { const p = P.get(k), f = F.get(k), m = Math.hypot(f[0], f[1]), cap = 1; const s = m > cap ? cap / m : 1; p[0] += f[0] * rate * s; p[1] += f[1] * rate * s; });
  }
  // ── 곧게: 노선을 따라 이어지는 사슬 묶음(run)마다 방향 하나(8방향)를 정하고, 모든 핵심 역 좌표를 최소제곱으로 한 번에 풀어요.
  //    사슬 벡터 = 길이 × 정한 방향(강하게), 길이 ≈ 목표 길이(약하게), 지금 자리(아주 약하게).
  const OCT = [...Array(8)].map((_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  const octOf = (x, y) => ((Math.round(Math.atan2(y, x) / (Math.PI / 4)) % 8) + 8) % 8;
  const angOf = (x, y) => Math.atan2(y, x), adiff = (a, b) => { let d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
  const edgeChain = new Map(); chains.forEach(c => { for (let i = 0; i < c.steps; i++) { const u = c.seq[i], v = c.seq[i + 1]; const e = u.edges.find(e => (e.a === u && e.b === v) || (e.b === u && e.a === v)); if (e) edgeChain.set(e, c); } });
  const dirOf = new Map();   // 사슬 → a→b 방향 번호
  const TURN = +(process.env.TURN || 40) * Math.PI / 180;
  [...M.segs].sort((x, y) => y.ids.length - x.ids.length).forEach(sg => {
    const ids = sg.ids; let prevOct = null, last = null;
    for (let i = 0; i + 1 < ids.length; i++) {
      const u = ids[i], v = ids[i + 1]; if (!u || !v) { prevOct = null; last = null; continue; }
      const e = u.edges.find(e => (e.a === u && e.b === v) || (e.b === u && e.a === v)); const c = e && edgeChain.get(e);
      if (!c || c === last || c.a === c.b) continue; last = c;
      const fwd = c.seq.indexOf(u) < c.seq.indexOf(v);   // 이 노선이 사슬을 a→b 로 지나가나
      const pa = P.get(c.a), pb = P.get(c.b), vx = (pb[0] - pa[0]) * (fwd ? 1 : -1), vy = (pb[1] - pa[1]) * (fwd ? 1 : -1);
      let o;
      if (dirOf.has(c)) o = fwd ? dirOf.get(c) : (dirOf.get(c) + 4) % 8;
      else {
        o = octOf(vx, vy);
        if (prevOct !== null && adiff(angOf(vx, vy), prevOct * Math.PI / 4) <= TURN) o = prevOct;
        dirOf.set(c, fwd ? o : (o + 4) % 8);
      }
      prevOct = o;
    }
  });
  chains.forEach(c => { if (!dirOf.has(c) && c.a !== c.b) { const pa = P.get(c.a), pb = P.get(c.b); dirOf.set(c, octOf(pb[0] - pa[0], pb[1] - pa[1])); } });
  {
    const K = keys.length, idx = new Map(keys.map((k, i) => [k, i])), CC = chains.filter(c => c.a !== c.b), NV = 2 * K + CC.length;
    const tgt = c => c.steps <= 3 ? c.steps * SH : SH * 3 + (c.steps - 3) * .8;
    const AW = +(process.env.AW || .3), minL = new Map(), LW = +(process.env.LW || 4), DW = +(process.env.DW || 2000);
    for (let outer = 0; outer < 8; outer++) {
    for (let round = 0; round < 6; round++) {
      const A = [...Array(NV)].map(() => new Float64Array(NV)), B = new Float64Array(NV);
      const eq = (terms, rhs, w) => { for (const [i, a] of terms) { for (const [j, b] of terms) A[i][j] += w * a * b; B[i] += w * a * rhs; } };
      CC.forEach((c, ci) => {
        const d = OCT[dirOf.get(c)], ia = idx.get(c.a), ib = idx.get(c.b), li = 2 * K + ci;
        eq([[2 * ib, 1], [2 * ia, -1], [li, -d[0]]], 0, DW);
        eq([[2 * ib + 1, 1], [2 * ia + 1, -1], [li, -d[1]]], 0, DW);
        eq([[li, 1]], minL.get(c) || tgt(c), minL.has(c) ? 60 : LW);
      });
      keys.forEach((k, i) => { const p = P.get(k); eq([[2 * i, 1]], p[0], AW); eq([[2 * i + 1, 1]], p[1], AW); });
      // 가우스 소거
      for (let i = 0; i < NV; i++) {
        let m = i; for (let r = i + 1; r < NV; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
        [A[i], A[m]] = [A[m], A[i]]; [B[i], B[m]] = [B[m], B[i]];
        const piv = A[i][i] || 1e-12;
        for (let r = i + 1; r < NV; r++) { const f = A[r][i] / piv; if (!f) continue; const Ar = A[r], Ai = A[i]; for (let cI = i; cI < NV; cI++) Ar[cI] -= f * Ai[cI]; B[r] -= f * B[i]; }
      }
      const X = new Float64Array(NV);
      for (let i = NV - 1; i >= 0; i--) { let sum = B[i]; for (let cI = i + 1; cI < NV; cI++) sum -= A[i][cI] * X[cI]; X[i] = sum / (A[i][i] || 1e-12); }
      let bad = 0;
      CC.forEach((c, ci) => { const L = X[2 * K + ci], need = Math.max(1, c.steps * (+process.env.MINS || 1)); if (L < need) { minL.set(c, Math.max(need, tgt(c) * .8)); bad++; } });
      keys.forEach((k, i) => { const p = P.get(k); p[0] = X[2 * i]; p[1] = X[2 * i + 1]; });
      if (!bad) break;
    }
    // 실제로 놓인 방향과 정한 방향이 다르면(고리에서 서로 안 맞음) 놓인 방향으로 바꾸고 다시 풀기
    let changed = 0;
    CC.forEach(c => { const pa = P.get(c.a), pb = P.get(c.b), o = octOf(pb[0] - pa[0], pb[1] - pa[1]), d = OCT[dirOf.get(c)];
      const l = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1, cosv = ((pb[0] - pa[0]) * d[0] + (pb[1] - pa[1]) * d[1]) / l;
      if (cosv < Math.cos(3 * Math.PI / 180) && o !== dirOf.get(c)) { dirOf.set(c, o); changed++; } });
    if (process.env.DBG) console.log('outer', outer, 'changed', changed);
    if (!changed) break;
    }
  }
  // 사슬 그리기: 45° 배수면 직선, 아니면 꺾는 점 하나. 사이 역은 고르게.
  const S = 40, pos = new Map(keys.map(k => [k, P.get(k).map(v => v * S)])), bends = {};
  const ekey = (a, b) => a.key < b.key ? a.key + '|' + b.key : b.key + '|' + a.key;
  let bent = 0, nudged = 0;
  const drawn = [];
  // 두 선분이 거의 같은 직선 위에서 포개지는 길이
  function overlap(p, q) {
    let tot = 0; const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy); if (L < 1e-6) return 0;
    const ux = dx / L, uy = dy / L;
    for (const [a, b] of drawn) {
      const ex = b[0] - a[0], ey = b[1] - a[1], M = Math.hypot(ex, ey); if (M < 1e-6) continue;
      if (Math.abs(ux * ey / M - uy * ex / M) > .08) continue;            // 평행 아님
      if (Math.abs((a[0] - p[0]) * uy - (a[1] - p[1]) * ux) > S * .25) continue;   // 같은 줄 아님
      const t1 = (a[0] - p[0]) * ux + (a[1] - p[1]) * uy, t2 = (b[0] - p[0]) * ux + (b[1] - p[1]) * uy;
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(L, Math.max(t1, t2));
      if (hi - lo > 1) tot += hi - lo;
    }
    return tot;
  }
  chains.forEach(c => {
    const pa = pos.get(c.a), pb = pos.get(c.b), vx = pb[0] - pa[0], vy = pb[1] - pa[1];
    let poly = [pa, pb];
    const ax = Math.abs(vx), ay = Math.abs(vy);
    if (ax > 5 && ay > 5 && Math.abs(ax - ay) > 5) {
      const m = Math.min(ax, ay), sx = Math.sign(vx), sy = Math.sign(vy);
      const b1 = [pa[0] + sx * m, pa[1] + sy * m], b2 = [pb[0] - sx * m, pb[1] - sy * m];   // 대각선 먼저 / 직선 먼저
      // 실제 사이 역 무게중심에 가까운 쪽 (실제 좌표 기준)
      const mid = c.seq.slice(1, -1); let gx = 0, gy = 0;
      if (mid.length) { mid.forEach(n => { gx += n.xy[0]; gy += n.xy[1]; }); gx /= mid.length; gy /= mid.length; }
      const ga = c.a.xy, gb = c.b.xy, side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      const want = mid.length ? side(ga, gb, [gx, gy]) : 0, s1 = side(pa, pb, b1);
      poly = [pa, want && s1 !== want ? b2 : b1, pb]; bent++;
    }
    // 이미 그린 선과 겹치면(같은 방향으로 포개짐) 반대로 꺾거나 옆으로 비켜 감
    {
      const cand = [{ poly, cost: 0 }];
      if (poly.length === 3) { const o = [pa[0] + pb[0] - poly[1][0], pa[1] + pb[1] - poly[1][1]]; cand.push({ poly: [pa, o, pb], cost: 2 }); }
      const L = Math.hypot(vx, vy);
      // 나란히: 사이 역만 옆으로 조금 옮긴 평행선 (끝 환승역에서 살짝 갈라짐)
      if (L > 1) for (const sg of [1, -1]) {
        const base = cand[cand.length > 1 ? 0 : 0].poly, off = S * .35 * sg;
        const pv = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l * off, (b[0] - a[0]) / l * off]; };
        const sh = base.map((q, i) => { if (i === 0 || i === base.length - 1) return q; const n1 = pv(base[i - 1], q), n2 = pv(q, base[i + 1]); return [q[0] + (n1[0] + n2[0]) / 2, q[1] + (n1[1] + n2[1]) / 2]; });
        const n0 = pv(base[0], base[1]), nE = pv(base[base.length - 2], base[base.length - 1]);
        const pl = [base[0], [base[0][0] + n0[0], base[0][1] + n0[1]], ...sh.slice(1, -1), [base[base.length - 1][0] + nE[0], base[base.length - 1][1] + nE[1]], base[base.length - 1]];
        cand.push({ poly: pl, cost: 3, par: 1 });
      }
      const ov = pl => { let t = 0; for (let i = 0; i + 1 < pl.length; i++) t += overlap(pl[i], pl[i + 1]); return t; };
      let best = null;
      cand.forEach(x => { x.score = ov(x.poly) / S * 20 + x.cost; if (!best || x.score < best.score) best = x; });
      if (best.poly !== poly) { poly = best.poly; nudged++; }
      for (let i = 0; i + 1 < poly.length; i++) drawn.push([poly[i], poly[i + 1]]);
    }
    // 사슬 길이를 따라 역 놓기
    const segL = []; let tot = 0; for (let i = 0; i + 1 < poly.length; i++) { const l = Math.hypot(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]); segL.push(l); tot += l; }
    const at = t => { let r = t * tot; for (let i = 0; i < segL.length; i++) { if (r <= segL[i] || i === segL.length - 1) { const u = segL[i] ? r / segL[i] : 0; return [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * u, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * u, i]; } r -= segL[i]; } };
    const where = c.seq.map((n, i) => at(i / c.steps));
    c.seq.forEach((n, i) => { if (!isKey(n)) pos.set(n, [where[i][0], where[i][1]]); });
    if (poly.length === 3) for (let i = 0; i < c.steps; i++) if (where[i][2] !== where[i + 1][2] || (where[i][2] === 0 && where[i + 1][2] === 1)) {
      if (where[i][2] === 0 && where[i + 1][2] === 1) { bends[ekey(c.seq[i], c.seq[i + 1])] = { from: c.seq[i].key, p: poly[1].map(v => Math.round(v * 10) / 10) }; break; }
    }
  });
  const out = { made: new Date().toISOString().slice(0, 10), spacing: S, stations: {}, bends };
  N.forEach(n => { const p = pos.get(n); out.stations[n.key] = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]; });
  fs.writeFileSync(process.env.OUT || path.join(ROOT, 'data/metro-schematic.json'), JSON.stringify(out));
  console.log('keys', keys.length, 'chains', chains.length, 'bent', bent, 'nudged', nudged, 'stations', N.length);
})();
