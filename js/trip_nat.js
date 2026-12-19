/* ==========================================================
   trip_nat.js — 🧭 길찾기의 서울 밖 경로 (window.TripNat, js/trip.js 가 씀)
   · 간선열차(KTX·ITX·무궁화 등): 서버 korail /day = 같은 요일 지난주 코레일 운행정보로 만든 하루 시각표
       → 연결 훑기(CSA)로 가장 빨리 닿는 열차(갈아타기 8분 이상), 다음 열차로 두 번 더(모두 3개)
   · 지방 도시철도(부산·대구·대전·동해선·대경선): js/stations.js 좌표로 그래프(같은 이름 1.5km 안 = 환승 5분)
   · 역까지 / 역에서: 걷기(1.5km 안) · 지방 도시철도 · 수도권 전철(trip.js 의 지하철 길찾기) · 그래도 멀면 🚕 시내버스·택시 어림
     (전국 시내버스 API(TAGO)는 운영진 키 활용신청이 아직이라 어림값)
   경로 모양은 trip.js 와 같음: { kind, legs:[{k:'walk'|'sub'|'train'|'car', …}], walk1, walk2, total, xfers, walk, A, B, key }
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG;
  const dist = (a, b) => { const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const WALK = 70, DETOUR = 1.3;
  const walkMin = (a, b) => Math.max(1, Math.round(dist(a, b) * DETOUR / WALK));
  const walkM = (a, b) => Math.round(dist(a, b) * DETOUR / 10) * 10;
  const nrm = s => String(s || '').replace(/^S(?=[가-힣])/, '').replace(/\(.*?\)/g, '').replace(/\s/g, '').replace(/역$/, '');
  const hhmm = sec => { const m = Math.floor(sec / 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  // 수도권(서울·인천·경기 대부분) — 이 안끼리는 trip.js 의 기존 길찾기
  const inCap = p => p.lat > 36.9 && p.lat < 38.1 && p.lng > 126.3 && p.lng < 127.75;
  const needed = (A, B) => !(inCap(A) && inCap(B)) || dist(A, B) > 60000;

  /* ---------- 자료 ---------- */
  const addScript = src => new Promise((ok, no) => { const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = () => no(new Error(src)); document.head.appendChild(el); });
  let stP = null;
  const stations = () => window.STATION_DATA ? Promise.resolve(window.STATION_DATA) : stP || (stP = addScript('js/stations.js').then(() => window.STATION_DATA).catch(e => { stP = null; throw e; }));
  // 기차역 목록 [[이름, 위도, 경도]…] (예전 모양인 노선별 묶음도 받음)
  const railList = S => { const r = Object.values(S.rail || {}); return r.length && Array.isArray(r[0]) && Array.isArray(r[0][0]) ? r.flat() : r; };
  // 코레일 역 이름 → 좌표
  let KST = null;
  async function kstations() {
    if (KST) return KST;
    const S = await stations(), m = new Map(), alias = S.alias || {};
    const put = (n, la, lo) => { const k = nrm(n); if (k && !m.has(k)) m.set(k, { lat: la, lng: lo }); };
    railList(S).forEach(([n, la, lo]) => put(n, la, lo));
    Object.values(S.urban || {}).forEach(l => l.forEach(([n, la, lo]) => put(n, la, lo)));
    Object.entries(alias).forEach(([a, b]) => { const p = m.get(nrm(b)); if (p && !m.has(nrm(a))) m.set(nrm(a), p); });
    KST = m; return m;
  }
  // 지방 도시철도 그래프
  const LOCAL = ['bs1', 'bs2', 'bs3', 'bs4', 'bsgh', 'donghae', 'dg1', 'dg2', 'dg3', 'dgk', 'dj1'];
  let LG = null;
  async function localGraph() {
    if (LG) return LG;
    const S = await stations(), meta = {};
    ((C && C.routeGroups) || []).forEach(g => g.lines.forEach(([id, nm, color, full]) => { meta[id] = { nm: full || nm, color }; }));
    const nodes = [];
    LOCAL.forEach(id => {
      const l = (S.urban || {})[id]; if (!l) return;
      const M = meta[id] || { nm: id, color: '#7c8591' };
      let prev = null;
      l.forEach(([n, la, lo]) => {
        const nd = { id: nodes.length, name: nrm(n), lat: la, lng: lo, line: M.nm, color: M.color, e: [] };
        nodes.push(nd);
        if (prev) { const km = dist(prev, nd) / 1000, t = 0.6 + Math.min(km, 2) * 1.4 + Math.max(0, km - 2) * 0.85; prev.e.push([nd, t, 0]); nd.e.push([prev, t, 0]); }
        prev = nd;
      });
    });
    nodes.forEach(a => nodes.forEach(b => { if (a !== b && a.line !== b.line && a.name === b.name && dist(a, b) < 1500) a.e.push([b, 5, 1]); }));
    LG = nodes; return nodes;
  }
  // 여러 출발점(이미 든 시간) → 모든 역까지 가장 짧은 시간
  function dijkstra(nodes, seeds) {
    const d = new Map(), pv = new Map(), done = new Set(), q = [];
    seeds.forEach(([nd, t]) => { if (!d.has(nd) || t < d.get(nd)) { d.set(nd, t); q.push([t, nd]); } });
    while (q.length) {
      q.sort((a, b) => a[0] - b[0]);
      const [t, nd] = q.shift(); if (done.has(nd)) continue; done.add(nd);
      nd.e.forEach(([o, w]) => { const nt = t + w; if (!d.has(o) || nt < d.get(o)) { d.set(o, nt); pv.set(o, nd); q.push([nt, o]); } });
    }
    return { d, pv };
  }
  // 그래프 경로 → 노선별 구간 legs
  function localLegs(pv, end) {
    const seq = []; let x = end; while (x) { seq.unshift(x); x = pv.get(x); }
    const legs = [];
    seq.forEach((nd, i) => {
      const L = legs[legs.length - 1];
      if (L && L.line === nd.line) { L.list.push(nd); return; }
      if (L && L.list.length === 1) { legs.pop(); }   // 갈아타기 점 하나뿐인 조각은 버림
      legs.push({ line: nd.line, color: nd.color, list: [nd] });
    });
    return legs.filter(l => l.list.length > 1).map(l => {
      const f = l.list[0], t = l.list[l.list.length - 1];
      let min = 0; for (let i = 1; i < l.list.length; i++) { const km = dist(l.list[i - 1], l.list[i]) / 1000; min += 0.6 + Math.min(km, 2) * 1.4 + Math.max(0, km - 2) * 0.85; }
      return { k: 'sub', nm: l.line, color: l.color, min: Math.max(1, Math.round(min)), stops: l.list.length - 1, f: { n: f.name + '역', lat: f.lat, lng: f.lng }, t: { n: t.name + '역', lat: t.lat, lng: t.lng }, list: l.list.map(n => ({ n: n.name, lat: n.lat, lng: n.lng })), local: true };
    });
  }
  // 지방 도시철도로 P → Q (둘 다 2.5km 안에 역이 있을 때)
  async function localPath(P, Q) {
    const G = await localGraph();
    const sa = G.filter(n => dist(P, n) < 2500).map(n => [n, walkMin(P, n) + 3]);
    if (!sa.length) return null;
    const { d, pv } = dijkstra(G, sa);
    let best = null;
    G.filter(n => dist(Q, n) < 2500 && d.has(n)).forEach(n => { const t = d.get(n) + walkMin(n, Q); if (!best || t < best.t) best = { t, n }; });
    if (!best) return null;
    const legs = localLegs(pv, best.n); if (!legs.length) return null;
    return pathOf(P, Q, legs, 0);
  }
  // legs 사이에 환승 걷기를 끼우고 합계 계산
  function pathOf(P, Q, rides, extra) {
    const legs = [];
    rides.forEach((l, i) => { if (i) legs.push({ k: 'walk', min: l.local && rides[i - 1].local ? 4 : 2, xfer: true, at: l.f.n }); legs.push(l); });
    const w1 = walkMin(P, rides[0].f), w2 = walkMin(rides[rides.length - 1].t, Q);
    const total = w1 + 3 + legs.reduce((s, l) => s + l.min, 0) + w2 + (extra || 0);
    return { legs, walk1: w1, walk2: w2, total };
  }
  // 🚕 시내버스·택시 어림 (거리×1.35, 10km 안 분속 330m·넘으면 500m + 기다림 8분)
  function carLeg(P, Q, nP, nQ) {
    const m = dist(P, Q) * 1.35, min = Math.round(m / (m > 10000 ? 500 : 330)) + 8;
    return { k: 'car', nm: '시내버스·택시', color: '#8b95a1', min, km: Math.round(m / 100) / 10, f: { n: nP, lat: P.lat, lng: P.lng }, t: { n: nQ, lat: Q.lat, lng: Q.lng } };
  }

  /* ---------- 간선열차 ---------- */
  function ktype(no) {
    const n = +no;
    if (n >= 700 && n < 800) return ['KTX-이음', '#00A3B4'];
    if (n < 1000 || (n >= 4000 && n < 4200)) return ['KTX', '#1B5BA8'];
    if (n < 1100) return ['ITX-새마을', '#C1272D'];
    if (n < 2000) return ['무궁화·ITX-마음', '#E57A00'];
    if (n < 2100) return ['ITX-청춘', '#2E9C49'];
    if (n >= 2500 && n < 2600) return ['관광열차', '#8E5BA6'];
    if (n >= 2600 && n < 2700) return ['교외선', '#5B7F3A'];
    return ['열차', '#555'];
  }
  const DAY = new Map();
  async function dayTable(ymd) {
    if (DAY.has(ymd)) return DAY.get(ymd);
    const p = (async () => {
      const r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/korail/day?day=' + ymd, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } });
      const d = await r.json(); if (!d || !d.ok) throw new Error((d && d.message) || '기차 시각표를 불러오지 못했어요.');
      const conns = [];
      Object.entries(d.tr || {}).forEach(([no, t]) => {
        const s = t.s; const stops = [];
        for (let k = 0; k + 2 < s.length; k += 3) stops.push({ i: s[k], a: s[k + 1] >= 0 ? s[k + 1] : s[k + 2], d: s[k + 2] >= 0 ? s[k + 2] : s[k + 1] });
        for (let k = 0; k + 1 < stops.length; k++) conns.push({ f: stops[k].i, t: stops[k + 1].i, dep: stops[k].d, arr: stops[k + 1].a, no, k });
        t.stops = stops;
      });
      conns.sort((a, b) => a.dep - b.dep);
      return { st: d.st, names: d.st.map(nrm), tr: d.tr, conns, base: d.day };
    })();
    DAY.set(ymd, p); p.catch(() => DAY.delete(ymd));
    return p;
  }
  // 연결 훑기: srcs {역번호: 탈 수 있는 시각(초)} → 역마다 가장 이른 도착
  const XFER = 480;
  function csa(T, srcs) {
    const arr = new Map(), ready = new Map(), via = new Map(), enter = new Map();
    Object.entries(srcs).forEach(([i, t]) => { ready.set(+i, t); });
    for (const c of T.conns) {
      if (enter.has(c.no) || (ready.has(c.f) && ready.get(c.f) <= c.dep)) {
        if (!enter.has(c.no)) enter.set(c.no, c);
        if (!arr.has(c.t) || c.arr < arr.get(c.t)) {
          arr.set(c.t, c.arr); via.set(c.t, { in: enter.get(c.no), out: c });
          const r = c.arr + XFER; if (!ready.has(c.t) || r < ready.get(c.t)) ready.set(c.t, r);
        }
      }
    }
    return { arr, via };
  }
  function trainLegs(T, via, end) {
    const out = []; let st = end, guard = 0;
    while (via.has(st) && guard++ < 8) {
      const { in: a, out: b } = via.get(st), t = T.tr[a.no], list = t.stops.slice(a.k, b.k + 2);
      const [nm, color] = ktype(a.no);
      out.unshift({ k: 'train', nm: `${nm} ${a.no}`, no: a.no, color, depS: a.dep, arrS: b.arr, min: Math.max(1, Math.round((b.arr - a.dep) / 60)), stops: list.length - 1,
        f: { n: T.st[a.f].replace(/^S(?=[가-힣])/, '') + '역' }, t: { n: T.st[b.t].replace(/^S(?=[가-힣])/, '') + '역' },
        list: list.map(x => ({ n: T.st[x.i].replace(/^S(?=[가-힣])/, ''), tm: hhmm(x === list[0] ? x.d : x.a) })), line: T.tr[a.no].l || '' });
      st = a.f;
      if (via.has(st) && via.get(st).out.arr > a.dep) break;
    }
    return out;
  }

  /* ---------- 역까지 가는 법 (가장 빠른 것) ---------- */
  async function access(P, K, kName, side, opt) {
    const d = dist(P, K), cands = [];
    if (d < 1500) cands.push({ min: walkMin(P, K), legs: [], walk: walkMin(P, K) });
    if (d < 40000) {
      const lp = await (side === 'a' ? localPath(P, K) : localPath(K, P)).catch(() => null);
      if (lp) cands.push({ min: lp.total, path: lp });
      if (opt.metro && inCap(P) && inCap(K)) {
        const ps = await (side === 'a' ? opt.metro(P, K) : opt.metro(K, P)).catch(() => []);
        if (ps && ps[0]) cands.push({ min: ps[0].total, path: ps[0] });
      }
    }
    const c = side === 'a' ? carLeg(P, K, P.n, kName) : carLeg(K, P, kName, P.n), carC = { min: c.min, car: c };
    if (d >= 1000) cands.push(carC);
    // 🚕 어림은 막힘·기다림이 들쭉날쭉해서 전철·걷기가 10분 안쪽으로 비슷하면 그쪽을 고름
    cands.sort((a, b) => (a.min + (a.car ? 10 : 0)) - (b.min + (b.car ? 10 : 0)));
    return cands[0] ? { ...cands[0], carAlt: carC } : null;
  }

  /* ---------- 서울 밖 경로들 ---------- */
  function svcNow() {
    const k = new Date(Date.now() + 9 * 36e5); let sec = k.getUTCHours() * 3600 + k.getUTCMinutes() * 60 + k.getUTCSeconds();
    if (sec < 3 * 3600) { k.setUTCDate(k.getUTCDate() - 1); sec += 86400; }
    return { ymd: k.toISOString().slice(0, 10).replace(/-/g, ''), sec };
  }
  async function paths(A, B, opt) {
    opt = opt || {};
    const out = [];
    // 1) 지방 도시철도만으로
    const lp = await localPath(A, B).catch(() => null);
    if (lp) out.push(done({ kind: 'sub', ...lp, key: 'local:' + lp.legs.filter(l => l.k !== 'walk').map(l => l.nm + l.f.n + '>' + l.t.n).join('|') }, A, B));
    // 2) 간선열차
    const D = dist(A, B);
    if (D > 15000) {
      const KS = await kstations(), { ymd, sec: now } = svcNow();
      const T = await dayTable(ymd);
      const st = T.names.map((n, i) => ({ i, n, p: KS.get(n) })).filter(x => x.p);
      const near = (P, n, max) => st.map(x => ({ ...x, d: dist(P, x.p) })).filter(x => x.d < max).sort((a, b) => a.d - b.d).slice(0, n);
      const as = near(A, 5, 40000), bs = near(B, 5, 40000);
      if (as.length && bs.length) {
        const acc = await Promise.all(as.map(x => access(A, x.p, T.st[x.i].replace(/^S(?=[가-힣])/, '') + '역', 'a', opt)));
        const egr = await Promise.all(bs.map(x => access(B, x.p, T.st[x.i].replace(/^S(?=[가-힣])/, '') + '역', 'b', opt)));
        const run = (start, offDay) => {
          const srcs = {}; as.forEach((x, j) => { if (acc[j]) srcs[x.i] = Math.max(srcs[x.i] || 0, start + (acc[j].min + 5) * 60); });
          const r = csa(T, srcs); let best = null;
          bs.forEach((x, j) => { if (!egr[j] || !r.arr.has(x.i)) return; const t = r.arr.get(x.i) + egr[j].min * 60; if (!best || t < best.t) best = { t, x, j }; });
          if (!best) return null;
          const tl = trainLegs(T, r.via, best.x.i); if (!tl.length) return null;
          const ai = as.findIndex(x => T.st[x.i].replace(/^S(?=[가-힣])/, '') + '역' === tl[0].f.n);
          return { tl, a: acc[ai >= 0 ? ai : 0], aPt: (as[ai >= 0 ? ai : 0] || {}).p, e: egr[best.j], ePt: best.x.p, end: best.t, offDay };
        };
        let start = now, tmr = false;
        for (let k = 0; k < 3; k++) {
          let r = run(start, tmr);
          if (!r && !tmr) { tmr = true; start = 4 * 3600; r = run(start, true); }   // 오늘 기차가 끝났으면 내일 첫차부터
          if (!r) break;
          out.push(railPath(A, B, r, now, r.offDay ? 86400 : 0));
          start = r.tl[0].depS - (r.a.min + 5) * 60 + 60;   // 다음 열차
        }
        out.forEach(p => { if (p.kind === 'rail') p.base = T.base; });
      }
    }
    // 3) 아무것도 없으면 차로 어림
    if (!out.length && D > 1500) {
      const c = carLeg(A, B, A.n, B.n);
      out.push(done({ kind: 'car', legs: [c], walk1: 0, walk2: 0, total: c.min, key: 'car' }, A, B));
    }
    const seen = new Set();
    return out.filter(p => !seen.has(p.key) && seen.add(p.key));
  }
  // 간선열차 경로 하나 → legs
  function railPath(A, B, r, now, off) {
    const legs = [], add = l => legs.push(l);
    // 전철·도시철도는 새벽 5시 반 전·밤 0시 반 넘어선 안 다녀서 그때는 🚕 어림으로
    const d0 = r.tl[0].depS % 86400, a1 = r.tl[r.tl.length - 1].arrS;
    if (d0 < 5.75 * 3600 && r.a.path && r.a.carAlt) r.a = { ...r.a.carAlt, car: { ...r.a.carAlt.car, night: true } };
    if (a1 > 24.5 * 3600 && r.e.path && r.e.carAlt) r.e = { ...r.e.carAlt, car: { ...r.e.carAlt.car, night: true } };
    const K1 = { lat: r.aPt.lat, lng: r.aPt.lng }, K2 = { lat: r.ePt.lat, lng: r.ePt.lng };
    let walk1 = 0, walk2 = 0;
    // 역까지
    if (r.a.path) { walk1 = r.a.path.walk1; r.a.path.legs.forEach(add); add({ k: 'walk', min: walkMin(r.a.path.legs.slice(-1)[0].t, K1) + 3, xfer: true, at: r.tl[0].f.n }); }
    else if (r.a.car) { add(r.a.car); add({ k: 'walk', min: 3, xfer: true, at: r.tl[0].f.n }); }
    else walk1 = r.a.walk;
    // 기차
    r.tl.forEach((l, i) => {
      if (i) add({ k: 'walk', min: 2, xfer: true, at: l.f.n });
      add({ ...l, f: { ...l.f, ...(i ? {} : K1) }, t: { ...l.t, ...(i === r.tl.length - 1 ? K2 : {}) }, dep: Math.round((l.depS + off - now) / 60), clock: hhmm(l.depS), aclock: hhmm(l.arrS) });
    });
    // 기차 사이 역 좌표 채우기
    legs.forEach(l => { if (l.k === 'train') [l.f, l.t].forEach(q => { if (q.lat == null && KST) { const p = KST.get(nrm(q.n)); if (p) Object.assign(q, p); } }); });
    // 요금용 거리: 정차역 좌표를 차례로 이은 길이 ×1.08 (js/fare.js)
    legs.forEach(l => { if (l.k !== 'train' || !KST) return; let m = 0, q = null; l.list.forEach(x => { const c = KST.get(nrm(x.n)); if (c && q) m += dist(q, c); if (c) q = c; }); if (m) l.km = Math.round(m * 1.08 / 100) / 10; });
    // 역에서
    if (r.e.path) { add({ k: 'walk', min: walkMin(K2, r.e.path.legs[0].f) + 3, xfer: true, at: r.tl[r.tl.length - 1].t.n }); r.e.path.legs.forEach(add); walk2 = r.e.path.walk2; }
    else if (r.e.car) { add({ k: 'walk', min: 3, xfer: true, at: r.tl[r.tl.length - 1].t.n }); add(r.e.car); }
    else walk2 = r.e.walk;
    // 단계 카드(trip.js guide)와 같은 셈: 첫 열차 시각에 맞춰 떠나고(leave, 지금부터 몇 분 뒤) 끝까지 더함
    const ti = legs.findIndex(l => l.k === 'train'), tr0 = legs[ti];
    const pre = walk1 + legs.slice(0, ti).reduce((s, l) => s + l.min, 0) + (ti > 0 ? 3 : 0);
    const leave = Math.max(0, tr0.dep - pre);
    let end = 0; legs.forEach(l => { if (l.k === 'train') end = l.dep + l.min; else if (end) end += l.min; });
    end += walk2;
    const total = end - leave;
    const p = { kind: 'rail', legs, walk1, walk2, total, leave, tomorrow: !!r.offDay, key: 'rail:' + r.tl.map(l => l.no + l.f.n + '>' + l.t.n).join('|') };
    return done(p, A, B);
  }
  function done(p, A, B) {
    const rides = p.legs.filter(l => l.k !== 'walk');
    p.xfers = Math.max(0, rides.filter(l => l.k !== 'car').length - 1);
    p.walk = (p.walk1 || 0) + (p.walk2 || 0) + p.legs.filter(l => l.k === 'walk').reduce((s, l) => s + l.min, 0);
    p.A = A; p.B = B;
    return p;
  }

  /* ---------- 장소 고르기에 넣을 전국 역 ---------- */
  async function suggest(q) {
    const qq = nrm(q); if (!qq) return [];
    const S = await stations().catch(() => null); if (!S) return [];
    const out = [], seen = new Set(), meta = {};
    ((C && C.routeGroups) || []).forEach(g => g.lines.forEach(([id, nm, , full]) => { meta[id] = full || nm; }));
    const hit = n => { const k = nrm(n); return k.startsWith(qq) || (qq.length >= 2 && k.includes(qq)); };
    railList(S).forEach(([n, la, lo]) => { const k = nrm(n); if (hit(n) && !seen.has(k)) { seen.add(k); out.push({ n: k + '역', lat: la, lng: lo, ic: '🚆', sub: '기차역' }); } });
    LOCAL.forEach(id => ((S.urban || {})[id] || []).forEach(([n, la, lo]) => { const k = nrm(n); if (hit(n) && !seen.has(k + id)) { seen.add(k + id); out.push({ n: k + '역', lat: la, lng: lo, ic: '🚇', sub: meta[id] || '' }); } }));
    return out.slice(0, 6);
  }

  window.TripNat = { needed, paths, suggest, inCap, ktype };
})();
