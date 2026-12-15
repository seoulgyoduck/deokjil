/* ==========================================================
   trip.js — 🧭 종합 길찾기 (#/trip) · 버스·지하철·도보
   · 장소: 역 이름(덕질역 노선도 자료) · 장소 찾기(서울시 대중교통환승경로 getLocationInfo) · 📍 내 위치
   · 버스(+지하철) 경로: 서버 함수 trip(/path) — 서울시 대중교통환승경로 조회. 같은 정류장을 지나는 다른 버스는 한 경로로 묶어요(네이버 지도처럼 "741 외 3").
   · 지하철 경로: 덕질역 노선도 그래프(MetroMap.findRoute) + 출발·도착 근처 역까지 걷기(직선 × 1.3, 분속 70m)
   · 도보: 4km 안이면 걷기만
   · 지도: Leaflet + OSM (bus.js 와 같은 방식)
   저장: localStorage deokjil_trip {from, to} · deokjil_trip_recent (장소 10개)
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, K = window.Common;
  const { esc } = K;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, map = null, layer = null;
  const LEAFLET = { css: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', js: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js' };
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const WALK = 70, DETOUR = 1.3;   // 분속 70m, 실제 걷는 길은 직선의 1.3배쯤
  const dist = (a, b) => { const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const walkMin = (a, b) => Math.max(1, Math.round(dist(a, b) * DETOUR / WALK));
  const walkM = (a, b) => Math.round(dist(a, b) * DETOUR / 10) * 10;
  const hm = d => `${d.getHours() < 12 ? '오전' : '오후'} ${(d.getHours() % 12) || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  const mins = m => m >= 60 ? `${Math.floor(m / 60)}<small>시간</small> ${m % 60}<small>분</small>` : `${m}<small>분</small>`;

  /* ---------- 서버 ---------- */
  async function api(path) {
    if (!C.supabaseUrl) throw new Error('버스 길찾기는 Supabase 서버를 연결해야 쓸 수 있어요.');
    let r;
    try { r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/trip' + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('길찾기 서버에 연결하지 못했어요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d || !d.ok) throw new Error((d && d.message) || '길찾기 정보를 불러오지 못했어요.');
    return d;
  }

  /* ---------- 버스 색 (번호로 어림) ---------- */
  function busColor(nm) {
    const n = String(nm || '');
    if (/^N\d/.test(n) || /^새벽/.test(n)) return '#3a3f4a';
    if (/공항|^60\d\d/.test(n)) return '#00A0E9';
    if (/^(M|G|P|9\d{3}|1\d{3}|3\d{3}|5\d{3}|8\d{3})/.test(n) && /\d{4}|^[MGP]/.test(n)) return '#D76556';   // 광역·직행
    if (/[가-힣]\d{2}$|^[가-힣]+\d{1,2}(-\d)?$/.test(n)) return '#5BB025';   // 마을(마포08 등)
    if (/^\d{4}$/.test(n)) return '#5BB025';   // 서울 지선
    if (/^\d{3}$/.test(n)) return '#3D5BAB';   // 서울 간선
    if (/^\d{2}$/.test(n)) return '#F2B70A';   // 순환
    return '#2B806A';
  }
  const busLink = rid => !rid ? '' : /^1\d{8}$/.test(rid) ? '#/bus/route/s:' + rid : /^2\d{8}$/.test(rid) ? '#/bus/route/' + rid : /^16\d{7}$/.test(rid) ? '#/bus/route/i:' + rid : '';

  /* ---------- 지하철 (덕질역 노선도 그래프) ---------- */
  let MM = null;
  async function metro() { if (!MM && window.MetroMap) MM = await window.MetroMap.build(); return MM; }
  const ll = nd => ({ lat: nd.ll[0], lng: nd.ll[1] });
  function nearStations(M, p, n = 4, maxM = 2500) {
    return M.nodes.map(nd => ({ nd, d: dist(p, ll(nd)) })).filter(x => x.d <= maxM).sort((a, b) => a.d - b.d).slice(0, n);
  }
  function subLegs(r) {
    const legs = [];
    r.legs.forEach((l, i) => {
      if (i) legs.push({ k: 'walk', min: 4, xfer: true, at: l.nodes[0].name });
      legs.push({ k: 'sub', nm: l.line, color: l.color, toward: l.toward, min: Math.round(l.time), stops: l.nodes.length - 1, nodes: l.nodes, f: { n: l.nodes[0].name, ...ll(l.nodes[0]) }, t: { n: l.nodes[l.nodes.length - 1].name, ...ll(l.nodes[l.nodes.length - 1]) } });
    });
    return legs;
  }

  /* ---------- 버스 + 지하철: 역까지(또는 역에서) 버스를 타는 경로 ----------
     출발·도착 근처 7km 안 역 8개씩 짝지어 지하철 시간을 재고, 1km 넘는 쪽은 버스(분속 250m + 기다림 7분)로 어림해 좋은 짝 3개만
     실제 버스 경로를 서버에 물어봐요(mode=bus, 짧은 구간이라 API 한 번씩). */
  const busEst = d => Math.round(d * 1.25 / 250) + 7;
  async function bestBus(P, Q) {
    if (dist(P, Q) < 700) return null;
    const d = await api(`/path?mode=bus&sx=${P.lng}&sy=${P.lat}&ex=${Q.lng}&ey=${Q.lat}`);
    const ps = busPaths(d, P, Q).filter(p => p.kind === 'bus').sort((a, b) => a.total - b.total);
    return ps[0] || null;
  }
  async function comboPaths(A, B, best) {
    const M = await metro(); if (!M) return [];
    const as = nearStations(M, A, 8, 7000), bs = nearStations(M, B, 8, 7000), cand = [];
    as.forEach(a => bs.forEach(b => {
      if (a.nd === b.nd) return;
      const busA = a.d > 1000, busB = b.d > 1000; if (!busA && !busB) return;
      const r = window.MetroMap.findRoute(a.nd, b.nd, 'time'); if (!r) return;
      const est = (busA ? busEst(a.d) : walkMin(A, ll(a.nd))) + 3 + r.time + (busB ? busEst(b.d) : walkMin(ll(b.nd), B));
      cand.push({ a, b, r, busA, busB, est });
    }));
    cand.sort((x, y) => x.est - y.est);
    const pick = [];
    for (const c of cand) { if (pick.length >= 3) break; if (best && c.est > best + 20) break; if (pick.some(p => p.a.nd === c.a.nd && p.b.nd === c.b.nd)) continue; pick.push(c); }
    const out = [];
    await Promise.all(pick.map(async c => {
      const S = { n: c.a.nd.name + '역', ...ll(c.a.nd) }, E = { n: c.b.nd.name + '역', ...ll(c.b.nd) };
      const [pre, post] = await Promise.all([c.busA ? bestBus(A, S).catch(() => null) : null, c.busB ? bestBus(E, B).catch(() => null) : null]);
      if ((c.busA && !pre) || (c.busB && !post)) return;
      if (pre && walkM(pre.legs[pre.legs.length - 1].t, S) > 800) return;   // 버스가 역 가까이 안 감
      if (post && walkM(E, post.legs[0].f) > 800) return;
      const core = p => p.total - p.walk1 - p.walk2 - 3;   // 버스 타는 시간(+버스끼리 환승 걷기)
      const legs = [];
      let total = 0, walk1, walk2;
      if (pre) { legs.push(...pre.legs); walk1 = pre.walk1; const last = pre.legs[pre.legs.length - 1]; const w = walkMin(last.t, S) + 2; legs.push({ k: 'walk', min: w, m: walkM(last.t, S), xfer: true, at: S.n }); total += pre.walk1 + 3 + core(pre) + w; }
      else { walk1 = walkMin(A, S); total += walk1; }
      legs.push(...subLegs(c.r)); total += 3 + Math.round(c.r.time);
      if (post) { const first = post.legs[0]; const w = walkMin(E, first.f) + 2; legs.push({ k: 'walk', min: w, m: walkM(E, first.f), xfer: true, at: first.f.n }); legs.push(...post.legs); walk2 = post.walk2; total += w + 3 + core(post) + post.walk2; }
      else { walk2 = walkMin(E, B); total += walk2; }
      out.push(finish({ kind: 'mix', legs, walk1, walk2, total, src: 'combo', key: 'combo:' + legs.filter(l => l.k !== 'walk').map(l => (l.nm || '') + l.f.n + '>' + l.t.n).join('|') }, A, B));
    }));
    return out.filter(p => !best || p.total <= best + 20);
  }

  async function subwayPaths(A, B) {
    const M = await metro(); if (!M) return [];
    const as = nearStations(M, A), bs = nearStations(M, B), out = [];
    as.forEach(a => bs.forEach(b => {
      if (a.nd === b.nd) return;
      ['time', 'xfer'].forEach(pref => {
        const r = window.MetroMap.findRoute(a.nd, b.nd, pref); if (!r) return;
        const w1 = walkMin(A, ll(a.nd)), w2 = walkMin(ll(b.nd), B);
        const legs = subLegs(r);
        const total = w1 + 3 + Math.round(r.time) + w2;   // 3분 = 승강장까지·기다림
        out.push(finish({ kind: 'sub', legs, walk1: w1, walk2: w2, total, src: 'metro', r, pref, key: r.legs.map(l => l.line + l.nodes[0].name + '>' + l.nodes[l.nodes.length - 1].name).join('|') }, A, B));
      });
    }));
    const seen = new Set();
    return out.sort((a, b) => a.total - b.total).filter(p => !seen.has(p.key) && seen.add(p.key)).slice(0, 4);
  }

  /* ---------- 버스(+지하철) 경로: 서버 결과 묶기 ---------- */
  function busPaths(d, A, B) {
    const groups = new Map();
    (d.paths || []).forEach(p => {
      const sig = p.legs.map(l => l.k + ':' + l.f.n + '>' + l.t.n).join('|');
      const g = groups.get(sig);
      if (!g) groups.set(sig, { p, alts: p.legs.map(l => [{ nm: l.nm, rid: l.rid }]) });
      else p.legs.forEach((l, i) => { if (!g.alts[i].some(x => x.nm === l.nm)) g.alts[i].push({ nm: l.nm, rid: l.rid }); });
    });
    return [...groups.values()].map(({ p, alts }) => {
      const legs = [];
      p.legs.forEach((l, i) => {
        if (i) { const prev = p.legs[i - 1]; const a = { lat: prev.t.lat, lng: prev.t.lng }, b = { lat: l.f.lat, lng: l.f.lng }; legs.push({ k: 'walk', min: prev.t.n === l.f.n ? 1 : walkMin(a, b), m: walkM(a, b), xfer: true, at: l.f.n }); }
        const L = { k: l.k, nm: l.nm, rid: l.rid, alts: alts[i], f: l.f, t: l.t };
        L.color = l.k === 'sub' ? subColor(l.nm) : busColor(l.nm);
        legs.push(L);
      });
      const f0 = p.legs[0].f, tN = p.legs[p.legs.length - 1].t;
      const w1 = walkMin(A, f0), w2 = walkMin(tN, B);
      // 서버의 time 은 타는 시간(환승 포함). 걷기는 우리가 더해요.
      const ride = Math.max(1, Math.round(p.time || 0)), walkX = legs.filter(l => l.k === 'walk').reduce((s, l) => s + l.min, 0);
      let rideLeft = ride;
      const rideLegs = legs.filter(l => l.k !== 'walk'), tot = rideLegs.reduce((s, l) => s + dist(l.f, l.t), 0) || 1;
      rideLegs.forEach((l, i) => { l.min = i === rideLegs.length - 1 ? Math.max(1, rideLeft) : Math.max(1, Math.round(ride * dist(l.f, l.t) / tot)); rideLeft -= l.min; });
      const hasSub = rideLegs.some(l => l.k === 'sub'), hasBus = rideLegs.some(l => l.k === 'bus');
      return finish({ kind: hasSub && hasBus ? 'mix' : hasSub ? 'sub' : 'bus', legs, walk1: w1, walk2: w2, total: w1 + ride + walkX + w2 + 3, src: 'api', key: 'api:' + p.legs.map(l => l.f.n + '>' + l.t.n).join('|') }, A, B);
    });
  }
  let LINES = [];
  const subColor = nm => { const n = String(nm).replace(/\s/g, ''); const L = LINES.find(l => n.includes(l.name.replace(/\s/g, '')) || l.name.replace(/\s/g, '').includes(n)); return L ? L.color : '#7c8591'; };
  function finish(p, A, B) {
    const ride = p.legs.filter(l => l.k !== 'walk');
    p.xfers = Math.max(0, ride.length - 1);
    p.walk = p.walk1 + p.walk2 + p.legs.filter(l => l.k === 'walk').reduce((s, l) => s + l.min, 0);
    p.A = A; p.B = B;
    return p;
  }
  function walkOnly(A, B) {
    const m = walkM(A, B); if (m > 4500) return null;
    const t = walkMin(A, B);
    return { kind: 'walk', legs: [], walk1: t, walk2: 0, total: t, walk: t, xfers: 0, meters: m, A, B, key: 'walk' };
  }

  /* ---------- 장소 고르기 ---------- */
  const REC = 'deokjil_trip_recent';
  const recents = () => store.get(REC, []);
  const addRecent = p => { if (!p || p.here) return; const l = recents().filter(x => x.n !== p.n); l.unshift({ n: p.n, lat: p.lat, lng: p.lng, st: p.st }); store.set(REC, l.slice(0, 10)); };
  let poiTimer = 0, poiTok = 0;
  async function suggest(q) {
    const M = await metro(), qq = q.replace(/\s/g, '').replace(/역$/, '');
    const out = [];
    if (!qq) { recents().forEach(r => out.push({ ...r, ic: '🕘' })); return out; }
    if (M) {
      const seen = new Set();
      M.nodes.filter(n => n.name.replace(/\s/g, '').startsWith(qq) || (qq.length >= 2 && n.name.includes(qq))).slice(0, 6).forEach(n => {
        if (seen.has(n.name + n.lines[0])) return; seen.add(n.name + n.lines[0]);
        out.push({ n: n.name + '역', lat: n.ll[0], lng: n.ll[1], st: n.key, ic: '🚇', sub: n.lines.join(' · ') });
      });
    }
    return out;
  }
  function picker(input, side, onPick) {
    const box = document.createElement('div'); box.className = 'tp-sug'; box.hidden = true; input.parentNode.appendChild(box);
    const render = list => {
      box.innerHTML = list.length ? list.map((x, i) => `<button type="button" data-i="${i}"><span class="tp-ic">${x.ic || '📍'}</span><span><b>${esc(x.n)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></button>`).join('') : '<div class="tp-none">찾는 곳이 없어요. 다른 이름으로 찾아 보세요.</div>';
      box.hidden = false;
      box.querySelectorAll('[data-i]').forEach(b => b.onmousedown = e => { e.preventDefault(); const x = list[+b.dataset.i]; input.value = x.n; box.hidden = true; onPick(x); });
    };
    const run = async () => {
      const q = input.value.trim(); const tok = ++poiTok;
      let list = await suggest(q); render(list);
      clearTimeout(poiTimer);
      if (q.length >= 2) poiTimer = setTimeout(async () => {
        try { const d = await api('/poi?q=' + encodeURIComponent(q)); if (tok !== poiTok) return;
          const st = new Set(list.map(x => x.n));
          list = list.concat((d.places || []).filter(p => !st.has(p.n)).slice(0, 12).map(p => ({ n: p.n, lat: p.lat, lng: p.lng, ic: '📍' })));
          if (document.activeElement === input) render(list);
        } catch (e) { if (tok === poiTok && !list.length) { box.innerHTML = `<div class="tp-none">${esc(e.message)}</div>`; box.hidden = false; } }
      }, 350);
    };
    input.addEventListener('input', () => { onPick(null); run(); });
    input.addEventListener('focus', run);
    input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 150));
  }
  async function resolve(text, picked) {
    if (picked) return picked;
    const q = text.trim(); if (!q) return null;
    const s = (await suggest(q))[0]; if (s && s.n.replace(/역$/, '') === q.replace(/역$/, '')) return s;
    const d = await api('/poi?q=' + encodeURIComponent(q)); const p = (d.places || [])[0];
    if (p) return { n: p.n, lat: p.lat, lng: p.lng };
    return s || null;
  }

  /* ---------- 지도 ---------- */
  async function leaflet() {
    if (window.L) return;
    const add = (tag, attrs) => new Promise((ok, no) => { const el = document.createElement(tag); Object.assign(el, attrs); el.onload = ok; el.onerror = () => no(new Error('지도를 불러오지 못했어요.')); document.head.appendChild(el); });
    await add('link', { rel: 'stylesheet', href: LEAFLET.css }); await add('script', { src: LEAFLET.js });
  }
  async function drawMap(p) {
    const box = $('#tpMap'); if (!box) return;
    try { await leaflet(); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (!map || !document.body.contains(map.getContainer())) {
      map = L.map(box, { scrollWheelZoom: false, zoomControl: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
      layer = L.layerGroup().addTo(map);
    }
    layer.clearLayers();
    const pts = [];
    const line = (a, b, opt) => { const l = L.polyline([a, b].map(x => [x.lat, x.lng]), opt).addTo(layer); pts.push([a.lat, a.lng], [b.lat, b.lng]); return l; };
    const walkStyle = { color: '#8b95a1', weight: 4, dashArray: '2 8', lineCap: 'round' };
    if (p.kind === 'walk') line(p.A, p.B, walkStyle);
    else {
      const rides = p.legs.filter(l => l.k !== 'walk');
      line(p.A, rides[0].f, walkStyle);
      rides.forEach((l, i) => {
        if (l.nodes) { const ps = l.nodes.map(n => [n.ll[0], n.ll[1]]); L.polyline(ps, { color: l.color, weight: 6, opacity: .9 }).addTo(layer); pts.push(...ps); }
        else line(l.f, l.t, { color: l.color, weight: 6, opacity: .9 });
        if (i) line(rides[i - 1].t, l.f, walkStyle);
        L.circleMarker([l.f.lat, l.f.lng], { radius: 6, color: l.color, weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(esc(l.f.n)).addTo(layer);
        L.circleMarker([l.t.lat, l.t.lng], { radius: 6, color: l.color, weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(esc(l.t.n)).addTo(layer);
      });
      line(rides[rides.length - 1].t, p.B, walkStyle);
    }
    const pin = (q, c, t) => L.circleMarker([q.lat, q.lng], { radius: 9, color: '#fff', weight: 3, fillColor: c, fillOpacity: 1 }).bindTooltip(t + ' · ' + esc(q.n)).addTo(layer);
    pin(p.A, '#12a46b', '출발'); pin(p.B, '#f04452', '도착');
    map.invalidateSize();
    if (pts.length) map.fitBounds(pts, { padding: [28, 28] });
  }

  /* ---------- 버스 실시간 도착 (수도권 버스 서버: 서울·인천 capital-bus, 경기 gg-bus) ----------
     노선 정류장 목록에서 타는 정류장(같은 ID, 없으면 250m 안 가장 가까운 곳)을 찾아 그 노선 도착 예정을 받아요. 20초 기억. */
  const BFN = rid => /^1\d{8}$/.test(rid) ? 'capital-bus/s' : /^16\d{7}$/.test(rid) ? 'capital-bus/i' : /^2\d{8}$/.test(rid) ? 'gg-bus' : null;
  async function busApi(fn, path) {
    const r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/' + fn + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } });
    const d = await r.json(); if (!d || !d.ok) throw new Error((d && d.message) || '버스 정보 오류'); return d;
  }
  const stopsOf = new Map(), arrOf = new Map();
  async function busArr(rid, from, to) {
    const fn = rid && C.supabaseUrl && BFN(String(rid)); if (!fn) return null;
    const key = rid + '@' + from.id + '@' + from.lat, c = arrOf.get(key);
    if (c && Date.now() - c.t < 20000) return c.v;
    const v = (async () => {
      if (!stopsOf.has(rid)) stopsOf.set(rid, busApi(fn, `/routes/${rid}/stations`).then(d => d.stations || []).catch(e => { stopsOf.delete(rid); throw e; }));
      const list = await stopsOf.get(rid);
      const near = (x, P) => x.lat != null && P.lat != null ? dist(x, P) : 1e9;
      const pick = P => { const ids = list.filter(x => P.id && String(x.id) === String(P.id)); if (ids.length) return ids; const b = list.slice().sort((x, y) => near(x, P) - near(y, P))[0]; return b && near(b, P) < 250 ? [b] : []; };
      const fs = pick(from); if (!fs.length) return null;
      const ts = to ? pick(to) : [];
      const s = fs.find(x => ts.some(y => y.order > x.order)) || fs[0];
      const d = await busApi(fn, `/routes/${rid}/stations/${s.id}/arrivals?order=${s.order}`);
      return d.arrival || null;
    })().catch(() => null);
    arrOf.set(key, { t: Date.now(), v });
    return v;
  }
  const vehTxt = v => !v ? '' : v.predictMinutes != null ? (v.predictMinutes === 0 ? '곧 도착' : v.predictMinutes + '분') + (v.locationBefore ? ` <small>${v.locationBefore}정류장 전</small>` : '') : esc(v.message || '');
  // 한 구간의 묶인 노선들(최대 4개) 도착 → [{nm, a}] 빠른 순
  async function legArr(l) {
    const alts = (l.alts || [{ nm: l.nm, rid: l.rid }]).slice(0, 4);
    const rs = await Promise.all(alts.map(async x => ({ nm: x.nm, a: await busArr(x.rid, l.f, l.t) })));
    const m = r => r.a && r.a.first && r.a.first.predictMinutes != null ? r.a.first.predictMinutes : 999;
    return rs.filter(r => r.a && (r.a.first || r.a.second)).sort((x, y) => m(x) - m(y));
  }
  async function fillArr(box, p, all) {
    const legs = p.legs.filter(l => l.k === 'bus');
    for (const [i, l] of legs.entries()) {
      if (!all && i) break;
      const rs = await legArr(l);
      if (!box.isConnected) return;
      const html = rs.length ? rs.map(r => `<span class="tp-arr"><b style="color:${esc(busColor(r.nm))}">${esc(r.nm)}</b> ${vehTxt(r.a.first) || esc(r.a.status || '')}${r.a.second ? ` · 다음 ${vehTxt(r.a.second)}` : ''}${r.a.first && r.a.first.lastBus ? ' <i class="tp-last">막차</i>' : ''}</span>`).join('') : '<span class="tp-arr none">도착 정보 없음</span>';
      if (all) { const el = box.querySelector(`[data-arr="${p.legs.indexOf(l)}"]`); if (el) el.innerHTML = '🕒 ' + html; }
      else { const el = box.querySelector('.tp-live'); if (el && rs[0]) el.innerHTML = `🕒 ${esc(l.f.n)} <span class="tp-arr"><b style="color:${esc(busColor(rs[0].nm))}">${esc(rs[0].nm)}</b> ${vehTxt(rs[0].a.first) || esc(rs[0].a.status || '')}</span>`; }
    }
  }

  /* ---------- 그리기 (노선도 길찾기와 같은 모양: 요약 mr-* · 단계 카드 jr-*) ---------- */
  const KIND = { all: '전체', sub: '지하철', bus: '버스', mix: '버스+지하철', walk: '도보' };
  const altTxt = l => { const a = l.alts || [{ nm: l.nm }]; return a.length > 1 ? `${a[0].nm} 외 ${a.length - 1}` : a[0].nm; };
  const lineShort = nm => /^\d+호선$/.test(nm) ? nm.replace('호선', '') : String(nm).replace(/선$/, '');
  const clk = (t0, m) => { const d = new Date(t0 + m * 60000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const segs = p => [{ k: 'walk', min: p.walk1 }, ...p.legs, { k: 'walk', min: p.walk2 }].filter(x => x.min > 0);
  // 경로 하나 = 요약 카드 (시간 · 도착 · 환승 · 비율 막대 · 타는 곳)
  function card(p, i, now) {
    const rides = p.legs.filter(l => l.k !== 'walk');
    const sg = segs(p), tot = sg.reduce((t, x) => t + x.min, 0) || 1;
    const barH = p.kind === 'walk' ? `<span class="walk" style="flex-grow:1">🚶 걸어서 ${p.meters.toLocaleString()}m</span>`
      : sg.map(x => x.k === 'walk' ? `<span class="walk" style="flex-grow:${(x.min / tot).toFixed(3)}">${x.min >= 5 ? '🚶' + x.min : ''}</span>`
        : `<span style="--lc:${esc(x.color)};flex-grow:${(x.min / tot).toFixed(3)}"><b>${esc(x.k === 'sub' ? lineShort(x.nm) : altTxt(x))}</b>${x.min / tot >= 0.2 ? x.min + '분' : ''}</span>`).join('');
    const ends = p.kind === 'walk' ? [p.A.n, p.B.n] : [rides[0].f.n, ...rides.slice(1).map(l => l.f.n), rides[rides.length - 1].t.n];
    return `<article class="mr tp-opt${i === 0 ? ' on' : ''}" data-i="${i}" tabindex="0" role="button" aria-pressed="${i === 0}">
      <div class="mr-head"><span class="mr-time">${mins(p.total)}</span><span class="mr-meta">${clk(now, p.total)} 도착 · ${p.kind === 'walk' ? '도보만' : `환승 ${p.xfers}번 · 도보 ${p.walk}분`}</span>${i === 0 ? '<span class="tp-best">추천</span>' : ''}<span class="tp-kind">${KIND[p.kind]}</span></div>
      <div class="mr-bar">${barH}</div>
      <div class="mr-ends">${ends.map(esc).join(' <i>›</i> ')}</div>
      ${rides.some(l => l.k === 'bus') ? '<div class="tp-live"></div>' : ''}
    </article>`;
  }

  /* 고른 경로의 "지금 출발하면" 단계 카드 */
  let guideTok = 0;
  async function guide(p, box) {
    const tok = ++guideTok, alive = () => tok === guideTok && box.isConnected;
    // 지하철만 타는 길: 노선도 길찾기와 똑같은 안내(실시간 열차·환승 문·빠른하차) + 앞뒤 걷기
    if (p.src === 'metro' && p.r && window.MetroMap && window.MetroMap.liveGuide && window.MetroLive) {
      const a = p.r.legs[0].nodes[0], b = p.r.legs[p.r.legs.length - 1].nodes.slice(-1)[0];
      box.innerHTML = `<div class="tp-walkln">🚶 <b>${esc(p.A.n)}</b> → ${esc(a.name)}역 · 걸어서 ${p.walk1}분 <small>${walkM(p.A, ll(a)).toLocaleString()}m</small></div>
        <div id="tpMl"></div>
        <div class="tp-walkln">🚶 ${esc(b.name)}역 → <b>${esc(p.B.n)}</b> · 걸어서 ${p.walk2}분 <small>${walkM(ll(b), p.B).toLocaleString()}m</small></div>
        <a class="btn sm" href="#/metro/map" data-mm>🗺 노선도에서 이 길 보기</a>`;
      box.querySelector('[data-mm]').onclick = () => store.set('deokjil_metro_route', { from: a.key, to: b.key, go: true });
      window.MetroMap.liveGuide(p.r, p.pref || 'time', box.querySelector('#tpMl'));
      return;
    }
    const t0 = Date.now();
    if (p.kind === 'walk') {
      box.innerHTML = `<div class="ml-live jr"><div class="ml-lh"><b>지금 출발하면</b></div>
        <div class="jr-sum"><div><small>도착 예정</small><b>${clk(t0, p.total)}</b></div><div><small>걸리는 시간</small><b>${p.total}<i>분</i></b></div><div><small>거리</small><b>${(p.meters / 1000).toFixed(1)}<i>km</i></b></div></div>
        <ol class="jr-tl"><li class="jr-step" style="--lc:#8b95a1"><div class="jr-rail"><span class="jr-node">출</span></div><div class="jr-card now"><div class="jr-top"><span class="jr-clock">${clk(t0, 0)}</span><b class="jr-st">${esc(p.A.n)}</b> 출발</div></div></li>
          <li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 걸어서 ${p.total}분 <small>${p.meters.toLocaleString()}m</small></div></li>
          <li class="jr-step end" style="--lc:#8b95a1"><div class="jr-rail"><span class="jr-node">도</span></div><div class="jr-card"><div class="jr-top"><span class="jr-clock">${clk(t0, p.total)}</span><b class="jr-st">${esc(p.B.n)}</b> 도착</div></div></li></ol></div>`;
      return;
    }
    const rides = p.legs.filter(l => l.k !== 'walk');
    let t = p.walk1, first = true, h = '';
    h += `<li class="jr-step" style="--lc:#8b95a1"><div class="jr-rail"><span class="jr-node">출</span></div><div class="jr-card"><div class="jr-top"><span class="jr-clock">${clk(t0, 0)}</span><b class="jr-st">${esc(p.A.n)}</b> 출발</div></div></li>
      <li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(rides[0].f.n)}</b>까지 걸어서 ${p.walk1}분 <small>${walkM(p.A, rides[0].f).toLocaleString()}m</small></div></li>`;
    p.legs.forEach((l, i) => {
      if (l.k === 'walk') { h += `<li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(l.at || '')}</b>에서 갈아타기 · 걸어서 ${l.min}분${l.m ? ` <small>${l.m.toLocaleString()}m</small>` : ''}</div></li>`; t += l.min; return; }
      if (first) { t += 3; first = false; }
      const dep = t, arr = t + l.min; t = arr;
      const isBus = l.k === 'bus', alts = l.alts || [{ nm: l.nm, rid: l.rid }];
      const badge = isBus ? alts.map(a => { const u = busLink(a.rid), c = `<span class="mt-badge" style="--lc:${esc(busColor(a.nm))}">${esc(a.nm)}</span>`; return u ? `<a href="${u}">${c}</a>` : c; }).join(' ')
        : `<span class="mt-badge" style="--lc:${esc(l.color)}">${esc(l.nm)}</span>`;
      const plat = !isBus && l.nodes && l.nodes[1] ? `<div class="jr-plat"><div class="jr-cap">승강장에는 이렇게 보여요</div><div class="jr-dir">${esc(l.toward || l.nodes[1].name)} 방면</div><div class="jr-nx">다음 역 <span class="jr-sta">${esc(l.nodes[1].name)}</span></div>${window.MetroLive ? `<button type="button" class="jr-info" data-sinfo="${esc(l.nm)}|${esc(l.f.n)}" title="${esc(l.f.n)}역 정보">ⓘ</button>` : ''}</div>` : '';
      const ride = l.nodes ? `<details class="jr-ride"><summary><b>${l.stops}개 역 · ${l.min}분 승차</b><span>${esc(l.t.n)} ${clk(t0, arr)} 도착</span></summary><ol class="jr-stops">${l.nodes.map((n, k) => `<li${k === 0 || k === l.nodes.length - 1 ? ' class="ed"' : ''}>${esc(n.name)}</li>`).join('')}</ol></details>`
        : `<div class="jr-ride tp-ride"><b>약 ${l.min}분 ${isBus ? '버스' : '전철'} 승차</b><span>${esc(l.t.n)} ${clk(t0, arr)} ${isBus ? '하차' : '도착'}</span></div>`;
      const live = isBus || (l.nodes && l.nodes[1] && window.MetroLive) ? `<div class="jr-sec"><div class="jr-cap">지금 오는 ${isBus ? '버스' : '열차'}</div><div data-lv="${i}"><div class="jr-train"><span>확인 중…</span></div></div></div>` : '';
      h += `<li class="jr-step" style="--lc:${esc(l.color)}"><div class="jr-rail"><span class="jr-node">${isBus ? '🚌' : esc(lineShort(l.nm).slice(0, 2))}</span></div>
        <div class="jr-card${dep <= p.walk1 + 3 ? ' now' : ''}"><div class="jr-top"><span class="jr-clock">${clk(t0, dep)}</span><b class="jr-st">${esc(l.f.n)}</b> ${badge}</div>
          ${plat}${live}${ride}</div></li>`;
    });
    const last = rides[rides.length - 1];
    h += `<li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(p.B.n)}</b>까지 걸어서 ${p.walk2}분 <small>${walkM(last.t, p.B).toLocaleString()}m</small></div></li>
      <li class="jr-step end" style="--lc:${esc(last.color)}"><div class="jr-rail"><span class="jr-node">도</span></div><div class="jr-card"><div class="jr-top"><span class="jr-clock">${clk(t0, p.total)}</span><b class="jr-st">${esc(p.B.n)}</b> 도착</div></div></li>`;
    box.innerHTML = `<div class="ml-live jr"><div class="ml-lh"><b>지금 출발하면</b><span><button type="button" class="btn sm" id="tpRe" title="새로 고침">↻</button></span></div>
      <div class="jr-sum"><div><small>도착 예정</small><b>${clk(t0, p.total)}</b></div><div><small>걸리는 시간</small><b>${p.total}<i>분</i></b></div><div><small>환승</small><b>${p.xfers}<i>번</i></b></div></div>
      <ol class="jr-tl">${h}</ol>
      <small class="hint">버스는 실시간 도착정보, 시각은 경로 정보로 어림한 값이에요.</small></div>`;
    box.querySelector('#tpRe').onclick = () => guide(p, box);
    box.querySelectorAll('[data-sinfo]').forEach(b => b.onclick = () => { const [ln, st] = b.dataset.sinfo.split('|'); window.MetroLive.openStationInfo([ln], st); });
    // 실시간: 버스 도착 · 지하철 다음 열차
    p.legs.forEach(async (l, i) => {
      const el = box.querySelector(`[data-lv="${i}"]`); if (!el) return;
      if (l.k === 'bus') {
        const rs = await legArr(l); if (!alive()) return;
        el.innerHTML = rs.length ? rs.map((r, k) => `<div class="jr-train${k ? '' : ' first'}"><b>${vehTxt(r.a.first) || esc(r.a.status || '-')}</b><span>${esc(r.nm)}${r.a.destination && r.a.destination !== '정보 없음' ? ' · ' + esc(r.a.destination) + ' 방면' : ''}</span>${r.a.first && r.a.first.lastBus ? '<em class="mt-last">막차</em>' : ''}${r.a.second ? `<small>다음 ${vehTxt(r.a.second)}</small>` : ''}</div>`).join('')
          : '<div class="jr-train"><span>지금 도착 정보가 없어요.</span></div>';
      } else {
        try {
          const nt = await window.MetroLive.nextTrains(l.nm, l.f.n, l.nodes[1].name, l.t.n); if (!alive()) return;
          const list = (nt.list || []).slice(0, 3);
          el.innerHTML = list.length ? list.map((x, k) => `<div class="jr-train${k ? '' : ' first'}"><b>${Math.max(0, Math.round(x.sec / 60))}분 후</b><span>${x.terminal ? esc(x.terminal) + '행' : ''}</span>${x.express ? '<em class="mt-exp">급행</em>' : ''}${x.last ? '<em class="mt-last">막차</em>' : ''}</div>`).join('') : '<div class="jr-train"><span>지금 오는 열차 정보가 없어요.</span></div>';
        } catch (e) { if (alive()) el.innerHTML = '<div class="jr-train"><span>열차 정보를 못 받았어요.</span></div>'; }
      }
    });
  }
  // 요약 카드의 한 줄 버스 도착 (첫 버스 구간의 가장 빠른 버스)
  async function cardArr(el, p) {
    const l = p.legs.find(x => x.k === 'bus'); if (!l || !el) return;
    const rs = await legArr(l); if (!el.isConnected || !rs[0]) return;
    el.innerHTML = `🕒 ${esc(l.f.n)} <span class="tp-arr"><b style="color:${esc(busColor(rs[0].nm))}">${esc(rs[0].nm)}</b> ${vehTxt(rs[0].a.first) || esc(rs[0].a.status || '')}</span>`;
  }

  /* ---------- 화면 ---------- */
  async function view() {
    X.setAddr('', '길찾기');
    const M = await metro().catch(() => null); LINES = M ? M.lines : [];
    const last = store.get('deokjil_trip', {});
    X.content.innerHTML = `<div class="tp">
      <div class="mm-top"><h2 class="page-title">길찾기 <small class="gb-sub">지하철 · 버스 · 도보</small></h2><a class="btn sm" href="#/metro/map">전철 노선도 ›</a></div>
      <form class="mm-route tp-form" id="tpForm" autocomplete="off">
        <div class="mm-od">
          <label class="mm-in a"><span>출발</span><input class="input" name="from" placeholder="출발지 (역·장소)" maxlength="40" value="${esc(last.from ? last.from.n : '')}"><button type="button" class="tp-here" id="tpHere" title="내 위치에서 출발" aria-label="내 위치에서 출발">📍</button></label>
          <label class="mm-in b"><span>도착</span><input class="input" name="to" placeholder="도착지 (역·장소)" maxlength="40" value="${esc(last.to ? last.to.n : '')}"></label>
          <button type="button" class="mm-swap" id="tpSwap" aria-label="출발·도착 바꾸기" title="출발·도착 바꾸기">⇅</button>
        </div>
        <div class="mm-rrow"><span class="mm-opt" role="radiogroup" aria-label="길찾기 기준"><label><input type="radio" name="sort" value="time" checked><span>최단 시간</span></label><label><input type="radio" name="sort" value="xfer"><span>최소 환승</span></label><label><input type="radio" name="sort" value="walk"><span>최소 도보</span></label></span><button class="btn" type="button" id="tpClear" hidden>지우기</button><button class="btn primary" type="submit">길찾기</button></div>
      </form>
      <div class="tp-tabs" id="tpTabs" hidden></div>
      <div class="tp-body"><div class="tp-col"><div id="tpList"></div></div><div class="tp-col"><div id="tpLive"></div><div class="tp-mapw" id="tpMapw" hidden><div id="tpMap" class="tp-map"></div></div></div></div>
      <p class="hint">지하철 시간은 덕질역 노선도로 어림하고 실시간 열차·환승 문을 붙였어요. 버스 경로는 서울시 대중교통환승경로 정보(공공데이터포털)와 실시간 버스 도착정보예요. 걷는 시간은 직선 거리의 1.3배를 분속 70m로 셈했어요. 지도 © OpenStreetMap.</p>
    </div>`;
    const f = $('#tpForm'), picked = { from: last.from || null, to: last.to || null };
    picker(f.from, 'from', x => { picked.from = x; }); picker(f.to, 'to', x => { picked.to = x; });
    $('#tpSwap').onclick = () => { [f.from.value, f.to.value] = [f.to.value, f.from.value]; [picked.from, picked.to] = [picked.to, picked.from]; };
    $('#tpHere').onclick = () => {
      if (!navigator.geolocation) { X.toast ? X.toast('이 브라우저는 위치를 알 수 없어요.') : alert('이 브라우저는 위치를 알 수 없어요.'); return; }
      f.from.value = '내 위치 찾는 중…';
      navigator.geolocation.getCurrentPosition(pos => { picked.from = { n: '내 위치', lat: pos.coords.latitude, lng: pos.coords.longitude, here: true }; f.from.value = '내 위치'; },
        () => { f.from.value = ''; alert('위치를 가져오지 못했어요. 위치 권한을 확인해 주세요.'); }, { enableHighAccuracy: true, timeout: 10000 });
    };
    let results = [], tab = 'all', cur = null;
    const list = $('#tpList'), live = $('#tpLive');
    $('#tpClear').onclick = () => { results = []; guideTok++; list.innerHTML = ''; live.innerHTML = ''; $('#tpTabs').hidden = true; $('#tpMapw').hidden = true; $('#tpClear').hidden = true; };
    const pick = (p, scroll) => {
      cur = p; $('#tpMapw').hidden = false;
      guide(p, live); drawMap(p);
      if (scroll && window.matchMedia('(max-width: 900px)').matches) live.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const show = () => {
      const now = Date.now(), s = f.sort.value;
      const arr = results.filter(p => tab === 'all' || p.kind === tab).slice();
      arr.sort((a, b) => s === 'xfer' ? a.xfers - b.xfers || a.total - b.total : s === 'walk' ? a.walk - b.walk || a.total - b.total : a.total - b.total);
      const cnt = k => results.filter(p => k === 'all' || p.kind === k).length;
      const tabs = $('#tpTabs'); tabs.hidden = !results.length;
      tabs.innerHTML = Object.entries(KIND).filter(([k]) => k === 'all' || cnt(k)).map(([k, v]) => `<button type="button" class="${k === tab ? 'on' : ''}" data-t="${k}">${v} <small>${cnt(k)}</small></button>`).join('');
      tabs.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; show(); });
      list.innerHTML = arr.length ? arr.slice(0, 15).map((p, i) => card(p, i, now)).join('') : '<div class="empty">이 조건의 경로가 없어요.</div>';
      list.querySelectorAll('.tp-opt').forEach(c => {
        const p = arr[+c.dataset.i]; c.__p = p;
        const sel = () => { list.querySelectorAll('.tp-opt').forEach(x => { x.classList.toggle('on', x === c); x.setAttribute('aria-pressed', String(x === c)); }); pick(p, true); };
        c.onclick = e => { if (e.target.closest('a')) return; sel(); };
        c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sel(); } };
        if (+c.dataset.i < 8) cardArr(c.querySelector('.tp-live'), p);
      });
      $('#tpClear').hidden = false;
      if (arr[0]) pick(arr[0], false); else { live.innerHTML = ''; $('#tpMapw').hidden = true; }
    };
    f.querySelectorAll('[name=sort]').forEach(r => r.onchange = () => results.length && show());
    const tick = setInterval(() => {
      if (!list.isConnected) { clearInterval(tick); return; }
      if (document.hidden) return;
      list.querySelectorAll('.tp-opt').forEach(c => cardArr(c.querySelector('.tp-live'), c.__p));
    }, 30000);
    f.onsubmit = async e => {
      e.preventDefault();
      live.innerHTML = ''; $('#tpMapw').hidden = true;
      list.innerHTML = '<div class="loading">⏳ 길 찾는 중…</div>';
      let A, B;
      try { [A, B] = await Promise.all([resolve(f.from.value, picked.from), resolve(f.to.value, picked.to)]); }
      catch (err) { list.innerHTML = X.errBox(err); return; }
      if (!A || !B) { list.innerHTML = `<div class="msg err">⚠ ${!A ? '출발지' : '도착지'}를 찾지 못했어요. 목록에서 골라 주세요.</div>`; return; }
      picked.from = A; picked.to = B; f.from.value = A.n; f.to.value = B.n;
      store.set('deokjil_trip', { from: A.here ? null : A, to: B }); addRecent(A); addRecent(B);
      if (dist(A, B) < 150) { list.innerHTML = '<div class="msg info">출발지와 도착지가 너무 가까워요.</div>'; return; }
      let busErr = null;
      const [bus, sub] = await Promise.all([
        api(`/path?sx=${A.lng}&sy=${A.lat}&ex=${B.lng}&ey=${B.lat}`).then(d => busPaths(d, A, B)).catch(err => { busErr = err; return []; }),
        subwayPaths(A, B).catch(() => []),
      ]);
      const w = walkOnly(A, B);
      const base = [...sub, ...bus, ...(w ? [w] : [])];
      list.innerHTML = '<div class="loading">⏳ 버스+지하철 경로도 찾는 중…</div>';
      const combo = await comboPaths(A, B, base.length ? Math.min(...base.map(p => p.total)) : 0).catch(() => []);
      const seen = new Set();
      results = [...base, ...combo].filter(p => !seen.has(p.key) && seen.add(p.key));
      tab = 'all';
      if (!results.length) { list.innerHTML = `<div class="msg err">⚠ 경로를 찾지 못했어요.${busErr ? ' ' + esc(busErr.message) : ''}</div>`; return; }
      show();
      if (busErr && !bus.length) list.insertAdjacentHTML('afterbegin', `<div class="msg info">버스 경로를 불러오지 못해 지하철·도보만 보여 줘요. (${esc(busErr.message)})</div>`);
    };
    if (picked.from && picked.to && f.from.value && f.to.value) f.requestSubmit();
  }

  window.Trip = { init: ctx => { X = ctx; }, view };
})();
