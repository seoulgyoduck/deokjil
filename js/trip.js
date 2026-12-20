/* ==========================================================
   trip.js — 🧭 종합 길찾기 (#/trip) · 버스·지하철·도보
   · 장소: 역 이름(덕질역 노선도 자료) · 장소 찾기(서울시 대중교통환승경로 getLocationInfo) · 📍 내 위치
   · 버스(+지하철) 경로: 서버 함수 trip(/path) — 서울시 대중교통환승경로 조회. 같은 정류장을 지나는 다른 버스는 한 경로로 묶어요(네이버 지도처럼 "741 외 3").
   · 지하철 경로: 덕질역 노선도 그래프(MetroMap.findRoute) + 출발·도착 근처 역까지 걷기(직선 × 1.3, 분속 70m)
   · 도보: 4km 안이면 걷기만
   · 지도: Leaflet + OSM (bus.js 와 같은 방식)
   · 서울 밖: js/trip_nat.js (간선열차·지방 도시철도·시내버스·택시 어림)
   저장: localStorage deokjil_trip {from, to} · deokjil_trip_recent (장소 10개)
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, K = window.Common;
  const { esc } = K;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, map = null;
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
  const addRecent = p => { if (!p || p.here) return; const l = recents().filter(x => x.n !== p.n); l.unshift({ n: p.n, lat: p.lat, lng: p.lng, st: p.st, sub: p.sub }); store.set(REC, l.slice(0, 10)); };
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
    // 서울 밖 기차역·지방 도시철도역 (js/trip_nat.js)
    if (window.TripNat && out.length < 6) {
      const more = await window.TripNat.suggest(q).catch(() => []);
      const have = new Set(out.map(x => x.n));
      more.forEach(x => { if (out.length < 8 && !(have.has(x.n) && x.ic === '🚆')) out.push(x); });
    }
    return out;
  }
  function picker(input, side, onPick) {
    const box = document.createElement('div'); box.className = 'tp-sug'; box.hidden = true; input.parentNode.appendChild(box);
    const render = list => {
      const q = input.value.trim(), ab = q.length >= 3 && (addrLike(q) || list.length < 3) ? `<button type="button" data-addr><span class="tp-ic">🔎</span><span><b>'${esc(q)}' 주소로 찾기</b><small>도로명·지번 주소</small></span></button>` : '';
      box.innerHTML = ab + (list.length ? list.map((x, i) => `<button type="button" data-i="${i}"><span class="tp-ic">${x.ic || '📍'}</span><span><b>${esc(x.n)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></button>`).join('') : (ab ? '' : '<div class="tp-none">찾는 곳이 없어요. 다른 이름이나 주소로 찾아 보세요.</div>'));
      box.hidden = false;
      const ad = box.querySelector('[data-addr]');
      if (ad) ad.onmousedown = async e => {
        e.preventDefault(); ad.querySelector('small').textContent = '찾는 중…';
        try { const r = await addrFind(q); if (!r.length) { ad.querySelector('small').textContent = '이 주소를 찾지 못했어요.'; return; } list = r.concat(list.filter(x => !r.some(y => y.n === x.n))); render(list); }
        catch (err) { ad.querySelector('small').textContent = '주소 찾기에 실패했어요.'; }
      };
      box.querySelectorAll('[data-i]').forEach(b => b.onmousedown = e => { e.preventDefault(); const x = list[+b.dataset.i]; input.value = x.n; box.hidden = true; onPick(x); });
    };
    const run = async () => {
      const q = input.value.trim(); const tok = ++poiTok;
      let list = await suggest(q); render(list);
      clearTimeout(poiTimer);
      if (q.length >= 2) poiTimer = setTimeout(async () => {
        const add = more => { if (tok !== poiTok) return; const st = new Set(list.map(x => x.n + '@' + (+x.lat).toFixed(3))); list = list.concat(more.filter(p => !st.has(p.n + '@' + (+p.lat).toFixed(3)))); if (document.activeElement === input) render(list); };
        let errs = 0;
        await Promise.all([
          geoFind(q).then(ps => add(ps.slice(0, 12))).catch(() => { errs++; }),
          api('/poi?q=' + encodeURIComponent(q)).then(d => add((d.places || []).slice(0, 8).map(p => ({ n: p.n, lat: p.lat, lng: p.lng, ic: '🚏' })))).catch(() => { errs++; }),
        ]);
        if (tok === poiTok && !list.length && errs === 2) { box.innerHTML = '<div class="tp-none">장소를 찾지 못했어요. 잠시 뒤에 다시 해 보세요.</div>'; box.hidden = false; }
      }, 350);
    };
    input.addEventListener('input', () => { onPick(null); run(); });
    input.addEventListener('focus', run);
    input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 150));
  }
  // 실제 장소·도로명/지번 주소
  //  · 서버 /geo = 카카오 로컬(운영진이 KAKAO_REST_KEY 를 넣었을 때만, 지번까지 정확)
  //  · 브라우저에서 바로 OpenStreetMap Photon(장소·주소 자동완성) — Photon·Nominatim 은 클라우드 서버 주소를 막아서 서버에서 못 불러요
  //  · Nominatim(주소 정밀 찾기)은 자동완성 금지라 '주소로 찾기'를 누르거나 길찾기를 누를 때만, 1초에 한 번
  const gmemo = new Map();
  let geoNear = null, geoNone = false;   // 가까운 곳 먼저(내 위치·출발지 기준)
  const addrLike = q => /\d/.test(q) && /(로|길|동|리|가|읍|면)\s*\d/.test(q);
  const inKR = p => p.lat > 33 && p.lat < 39 && p.lng > 124 && p.lng < 132;
  async function photon(q) {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=12&bbox=124.5,33,131.9,38.7&lat=37.55&lon=126.98`);
    if (!r.ok) throw new Error('장소 찾기 ' + r.status);
    const d = await r.json();
    return (d.features || []).map(f => {
      const pr = f.properties || {}, c = (f.geometry || {}).coordinates || [];
      const street = [pr.street, pr.housenumber].filter(Boolean).join(' '), area = [pr.city, pr.district || pr.locality].filter(Boolean).join(' ');
      const isAddr = !pr.name || pr.osm_key === 'place' || pr.osm_key === 'highway' || pr.type === 'street';
      return { n: pr.name || street, sub: [area, pr.name ? street : ''].filter(Boolean).join(' '), lat: +c[1], lng: +c[0], ic: isAddr ? '🏠' : '🏢' };
    }).filter(p => p.n && inKR(p));
  }
  let nomAt = 0;
  async function nominatim(q) {
    const wait = nomAt + 1100 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); nomAt = Date.now();
    const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&countrycodes=kr&format=jsonv2&addressdetails=1&limit=8&accept-language=ko`);
    if (!r.ok) throw new Error('주소 찾기 ' + r.status);
    return (await r.json()).map(x => {
      const a = x.address || {}, road = [a.road, a.house_number].filter(Boolean).join(' ');
      const full = [a.city || a.province, a.borough || a.county || a.town, a.quarter || a.suburb, road].filter(Boolean).join(' ');
      const named = x.name && x.name !== a.road;
      return { n: named ? x.name : full || x.name, sub: named ? full : '', lat: +x.lat, lng: +x.lon, ic: named && /amenity|shop|tourism|building|office/.test(x.category) ? '🏢' : '🏠' };
    }).filter(p => p.n && inKR(p));
  }
  const once = (k, f) => { if (!gmemo.has(k)) gmemo.set(k, f().catch(e => { gmemo.delete(k); throw e; })); return gmemo.get(k); };
  async function geoFind(q) {
    const [kk, ph] = await Promise.allSettled([
      once('k:' + q + (geoNear ? '@' + geoNear.lat.toFixed(1) + ',' + geoNear.lng.toFixed(1) : ''), () => api('/geo?q=' + encodeURIComponent(q) + (geoNear ? `&lat=${geoNear.lat}&lng=${geoNear.lng}` : '')).then(d => (geoNone = d.src === 'none', d.places || []).map(p => ({ n: p.n, lat: p.lat, lng: p.lng, sub: p.addr || '', ic: p.kind === 'addr' ? '🏠' : '🏢' })))),
      once('p:' + q, () => photon(q).then(ps => geoNear ? ps.sort((x, y) => dist(x, geoNear) - dist(y, geoNear)) : ps)),
    ]);
    const a = kk.status === 'fulfilled' ? kk.value : [], b = ph.status === 'fulfilled' ? ph.value : [];
    if (!a.length && !b.length && kk.status === 'rejected' && ph.status === 'rejected') throw ph.reason;
    return a.length >= 5 ? a : a.concat(b);
  }
  const addrFind = q => once('n:' + q, () => nominatim(q));
  async function resolve(text, picked) {
    if (picked) return picked;
    const q = text.trim(); if (!q) return null;
    const s = (await suggest(q))[0]; if (s && s.n.replace(/역$/, '') === q.replace(/역$/, '')) return s;
    const g = addrLike(q) ? await addrFind(q).catch(() => []) : []; if (g[0]) return g[0];
    const g2 = await geoFind(q).catch(() => []); if (g2[0]) return g2[0];
    const d = await api('/poi?q=' + encodeURIComponent(q)).catch(() => ({})); const p = (d.places || [])[0];
    if (p) return { n: p.n, lat: p.lat, lng: p.lng };
    if (!addrLike(q)) { const g3 = await addrFind(q).catch(() => []); if (g3[0]) return g3[0]; }
    return s || null;
  }

  /* ---------- 지도 ---------- */
  async function leaflet() {
    if (window.L) return;
    const add = (tag, attrs) => new Promise((ok, no) => { const el = document.createElement(tag); Object.assign(el, attrs); el.onload = ok; el.onerror = () => no(new Error('지도를 불러오지 못했어요.')); document.head.appendChild(el); });
    await add('link', { rel: 'stylesheet', href: LEAFLET.css }); await add('script', { src: LEAFLET.js });
  }
  /* ---------- 실제 길 모양 ----------
     걷기: 서버 /walk(OSM 보행 길 OSRM) · 버스: 노선 모양(capital-bus·gg-bus /line)을 타는 곳~내리는 곳만 잘라 씀,
     없으면 정류장 순서대로 찻길(/drive) · 지하철: js/rails.js 선로 위를 역에서 역으로(RailRoute). 못 구하면 곧은 선. */
  const addScript = src => new Promise((ok, no) => { const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = () => no(new Error(src)); document.head.appendChild(el); });
  let railP = null;
  const rails = () => window.RailRoute && window.RAIL_DATA ? Promise.resolve(true)
    : railP || (railP = (window.RAIL_DATA ? Promise.resolve() : addScript('js/rails.js')).then(() => window.RailRoute ? 0 : addScript('js/railroute.js')).then(() => true).catch(() => { railP = null; return false; }));
  const RAIL_NAMES = {
    '1호선': ['서울 지하철 1호선', '경부선', '경인선', '경원선', '경부본선', '경원본선', '장항선', '천안직결선', '평택선', '구로삼각선'],
    '2호선': ['2호선', '성수지선', '신정지선'], '3호선': ['3호선', '서울 지하철 3호선', '일산선'], '4호선': ['4호선', '과천선', '안산선', '진접선', '수인선'],
    '5호선': ['5호선', '하남선', '마천지선'], '6호선': ['6호선'], '7호선': ['7호선'], '8호선': ['8호선', '별내선'], '9호선': ['9호선'],
    '경의중앙선': ['경의선', '경의본선', '중앙선', '용산선', '망우선', '수색직결선'], '공항철도': ['인천국제공항선'], '경춘선': ['경춘선', '망우선'],
    '수인분당선': ['분당선', '수인선'], '신분당선': ['신분당선'], '우이신설선': ['우이신설선'], '서해선': ['서해선', '교외선'], '경강선': ['경강선'],
    '신림선': ['신림선'], '김포골드라인': ['김포 골드라인'], '의정부': ['의정부경전철'], '용인': ['용인경전철'], '인천1호선': ['인천 도시철도 1호선'], '인천2호선': ['인천 도시철도 2호선'],
  };
  const railNames = nm => { const n = String(nm || '').replace(/\s/g, ''); for (const [k, v] of Object.entries(RAIL_NAMES)) if (n.includes(k.replace(/\s/g, '')) || k.includes(n)) return v; return []; };
  const P = q => [q.lat, q.lng];
  const geoCache = new Map();
  const memo = (k, f) => { if (!geoCache.has(k)) geoCache.set(k, f().catch(() => null)); return geoCache.get(k); };
  const k4 = (...qs) => qs.map(q => (+q.lng).toFixed(4) + ',' + (+q.lat).toFixed(4)).join(';');
  function walkGeo(a, b) {
    if (dist(a, b) < 40) return Promise.resolve(null);
    return memo('w' + k4(a, b), async () => { const d = await api(`/walk?a=${k4(a)}&b=${k4(b)}`); return d.pts && d.pts.length > 1 ? [P(a), ...d.pts, P(b)] : null; });
  }
  const near = (list, q, max) => { let bi = -1, bd = max; list.forEach((x, i) => { const d = dist(x, q); if (d < bd) { bd = d; bi = i; } }); return bi; };
  // 노선 모양에서 f~t 부분만 (같은 길을 오가는 노선이면 f 다음에 오는 t 중 가까운 것)
  function cutLine(pts, f, t) {
    if (!pts || pts.length < 2) return null;
    const cf = [], ct = [];
    pts.forEach((x, i) => { const df = dist(x, f), dt = dist(x, t); if (df < 300) cf.push([i, df]); if (dt < 300) ct.push([i, dt]); });
    let best = null;
    for (const [i, df] of cf) for (const [j, dt] of ct) { if (j <= i) continue; const sc = df + dt + (j - i) * 2; if (!best || sc < best[2]) best = [i, j, sc]; }
    if (!best) return null;
    return [P(f), ...pts.slice(best[0], best[1] + 1).map(P), P(t)];
  }
  function busGeo(l) {
    const alts = (l.alts || [{ nm: l.nm, rid: l.rid }]).filter(x => x.rid).slice(0, 3);
    return memo('b' + alts.map(x => x.rid).join(',') + k4(l.f, l.t), async () => {
      for (const x of alts) {
        const fn = C.supabaseUrl && BFN(String(x.rid)); if (!fn) continue;
        if (fn !== 'capital-bus/i') {   // 인천은 노선 모양이 정류장 좌표뿐이라 찻길로
          const line = await memo('L' + x.rid, () => busApi(fn, `/routes/${x.rid}/line`).then(d => (d.points || []).filter(q => q.lat && q.lng)));
          const cut = cutLine(line, l.f, l.t); if (cut) return cut;
        }
        if (!stopsOf.has(x.rid)) stopsOf.set(x.rid, busApi(fn, `/routes/${x.rid}/stations`).then(d => d.stations || []).catch(e => { stopsOf.delete(x.rid); throw e; }));
        const st = (await stopsOf.get(x.rid).catch(() => [])).filter(q => q.lat != null);
        const byId = (q) => q.id ? st.findIndex(s => String(s.id) === String(q.id)) : -1;
        let i = byId(l.f); if (i < 0) i = near(st, l.f, 300);
        let j = -1; if (i >= 0) { const rest = st.slice(i + 1); j = rest.findIndex(s => l.t.id && String(s.id) === String(l.t.id)); if (j < 0) j = near(rest, l.t, 300); if (j >= 0) j += i + 1; }
        if (i < 0 || j < 0) continue;
        let seq = st.slice(i, j + 1);
        if (seq.length > 25) { const step = (seq.length - 1) / 24; seq = Array.from({ length: 25 }, (_, k) => seq[Math.round(k * step)]); }
        const d = await api('/drive?pts=' + seq.map(q => k4(q)).join(';')).catch(() => null);
        return d && d.pts && d.pts.length > 1 ? [P(l.f), ...d.pts, P(l.t)] : seq.map(P);
      }
      return null;
    });
  }
  async function subGeo(l) {
    if (!(await rails())) return null;
    const nodes = l.nodes ? l.nodes.map(ll) : [l.f, l.t], spec = { names: railNames(l.nm) }, out = [];
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1]; let seg = null;
      try { const r = window.RailRoute.route(P(a), P(b), spec); if (r && r.pts.length > 1 && r.km * 1000 < dist(a, b) * 2.2 + 600) seg = [P(a), ...r.pts, P(b)]; } catch (e) {}
      seg = seg || [P(a), P(b)];
      out.push(...(i ? seg.slice(1) : seg));
      if (i % 6 === 5) await new Promise(r => setTimeout(r));   // 화면이 멈추지 않게
    }
    return out;
  }
  // 경로를 그릴 조각들: 걷기 · 버스 · 지하철
  function pieces(p) {
    if (p.kind === 'walk') return [{ k: 'walk', a: p.A, b: p.B }];
    const rides = p.legs.filter(l => l.k !== 'walk'), out = [{ k: 'walk', a: p.A, b: rides[0].f }];
    rides.forEach((l, i) => { if (i) out.push({ k: 'walk', a: rides[i - 1].t, b: l.f }); out.push({ k: l.k, l }); });
    out.push({ k: 'walk', a: rides[rides.length - 1].t, b: p.B });
    return out;
  }
  const straight = s => s.k === 'walk' ? [P(s.a), P(s.b)] : s.l.nodes ? s.l.nodes.map(n => [n.ll[0], n.ll[1]]) : s.l.list && s.l.list.every(n => n.lat != null) ? s.l.list.map(P) : [P(s.l.f), P(s.l.t)];
  // 🚕 시내버스·택시 어림 구간은 찻길로
  const carGeo = l => memo('c' + k4(l.f, l.t), async () => { const d = await api('/drive?pts=' + k4(l.f) + ';' + k4(l.t)); return d.pts && d.pts.length > 1 ? [P(l.f), ...d.pts, P(l.t)] : null; });
  /* 지도 그리기: 카카오맵(JS 키는 서버 /kjs 가 금고 'kakao_js_key'에서, 카카오 앱에 사이트 도메인 등록 필요) → 안 되면 Leaflet+OSM */
  let kakaoP = null, kakaoBad = false;
  function kakaoSdk() {
    if (kakaoBad) return Promise.resolve(false);
    if (window.kakao && kakao.maps && kakao.maps.LatLng) return Promise.resolve(true);
    return kakaoP || (kakaoP = (async () => {
      const d = await api('/kjs'); if (!d || !d.key) return false;
      await addScript('https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=' + encodeURIComponent(d.key));
      if (!(window.kakao && kakao.maps && kakao.maps.load)) return false;
      return await Promise.race([new Promise(ok => kakao.maps.load(() => ok(!!kakao.maps.LatLng))), new Promise(ok => setTimeout(() => ok(false), 8000))]);
    })().catch(() => false));
  }
  // 두 지도에 같은 모양으로 그리는 도구: line(점들, {color, weight, opacity, dash:'walk'|'car'}) · dot(점, {r, color, weight, fill}, 이름) · clear · fit
  function kakaoDrawer(box) {
    const K = kakao.maps, LL = q => new K.LatLng(q[0], q[1]);
    box.innerHTML = '';
    const m = new K.Map(box, { center: new K.LatLng(37.5547, 126.9707), level: 6 });
    m.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
    let items = [];
    return {
      kind: 'kakao', box,
      clear() { items.forEach(x => x.setMap(null)); items = []; },
      line(pts, o) {
        const pl = new K.Polyline({ path: pts.map(LL), strokeWeight: o.weight, strokeColor: o.color, strokeOpacity: o.opacity == null ? 1 : o.opacity, strokeStyle: o.dash === 'walk' ? 'shortdot' : o.dash === 'car' ? 'shortdash' : 'solid' });
        pl.setMap(m); items.push(pl);
      },
      dot(q, o, title) {
        const el = document.createElement('div'), d = o.r * 2;
        el.className = 'tp-kdot'; el.title = title || '';
        el.style.cssText = `width:${d}px;height:${d}px;border:${o.weight}px solid ${o.color};background:${o.fill};`;
        const ov = new K.CustomOverlay({ position: LL(q), content: el, xAnchor: .5, yAnchor: .5, zIndex: o.r > 6 ? 3 : 2 });
        ov.setMap(m); items.push(ov);
      },
      fit(all) { const go = () => { m.relayout(); const b = new K.LatLngBounds(); all.forEach(q => b.extend(LL(q))); m.setBounds(b, 28, 28, 28, 28); }; go(); setTimeout(go, 300); },
      // 지도 그림(타일)이 실제로 떴는지 — 카카오 앱에 사이트 도메인이 등록 안 되면 회색만 나와요
      tilesOk: () => [...box.querySelectorAll('img')].some(i => i.complete && i.naturalWidth > 0 && /daumcdn|kakao/.test(i.src)),
    };
  }
  function leafletDrawer(box) {
    box.innerHTML = '';
    const m = L.map(box, { scrollWheelZoom: false, zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    const g = L.layerGroup().addTo(m);
    return {
      kind: 'osm', box,
      clear() { g.clearLayers(); },
      line(pts, o) { L.polyline(pts, { color: o.color, weight: o.weight, opacity: o.opacity == null ? 1 : o.opacity, lineJoin: 'round', lineCap: 'round', dashArray: o.dash === 'walk' ? '1 8' : o.dash === 'car' ? '8 8' : null }).addTo(g); },
      dot(q, o, title) { const c = L.circleMarker(q, { radius: o.r, color: o.color, weight: o.weight, fillColor: o.fill, fillOpacity: 1 }); if (title) c.bindTooltip(esc(title)); c.addTo(g); },
      fit(all) { m.invalidateSize(); m.fitBounds(all, { padding: [28, 28] }); },
    };
  }
  let mapTok = 0, lastP = null;
  async function drawMap(p) {
    const box = $('#tpMap'); if (!box) return;
    lastP = p;
    const tok = ++mapTok;
    if (!map || !document.body.contains(map.box) || map.box !== box) {
      map = null;
      if (await kakaoSdk().catch(() => false)) { try { map = kakaoDrawer(box); } catch (e) { map = null; } }
      if (!map) {
        try { await leaflet(); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
        map = leafletDrawer(box);
      }
      box.parentNode.classList.toggle('tp-mapk', map.kind === 'kakao');
    }
    if (tok !== mapTok) return;
    const M = map, ps = pieces(p);
    const render = (geo, rough) => {
      M.clear();
      const all = [];
      ps.forEach((s, i) => {
        const pts = (geo[i] || straight(s)).filter(q => q[0] != null); all.push(...pts);
        if (s.k === 'car') { M.line(pts, { color: '#8b95a1', weight: 5, dash: 'car', opacity: .9 }); return; }
        if (s.k === 'walk') { M.line(pts, { color: '#6b7684', weight: 4, dash: 'walk', opacity: rough && !geo[i] ? .5 : 1 }); return; }
        M.line(pts, { color: '#fff', weight: 9, opacity: .9 });
        M.line(pts, { color: s.l.color, weight: 6, opacity: rough && !geo[i] ? .45 : .95 });
        const small = { r: 3, color: s.l.color, weight: 2, fill: '#fff' };
        if (s.l.list && !s.l.nodes) s.l.list.slice(1, -1).filter(n => n.lat != null).forEach(n => M.dot(P(n), small, n.n));
        if (s.l.nodes) s.l.nodes.slice(1, -1).forEach(n => M.dot([n.ll[0], n.ll[1]], small, n.name));
        [s.l.f, s.l.t].forEach(q => M.dot(P(q), { r: 6, color: s.l.color, weight: 3, fill: '#fff' }, q.n));
      });
      M.dot(P(p.A), { r: 9, color: '#fff', weight: 3, fill: '#12a46b' }, '출발 · ' + p.A.n);
      M.dot(P(p.B), { r: 9, color: '#fff', weight: 3, fill: '#f04452' }, '도착 · ' + p.B.n);
      return all;
    };
    const all = render([], true);
    if (all.length) M.fit(all);
    if (M.kind === 'kakao' && !M.checked) {
      M.checked = true;
      setTimeout(() => {
        if (map !== M || M.tilesOk()) return;
        kakaoBad = true; map = null; console.warn('카카오맵 그림이 안 떠서 OSM 지도로 바꿔요(카카오 앱의 Web 도메인 등록을 확인).');
        if (lastP) drawMap(lastP);
      }, 6000);
    }
    // 실제 길 모양은 받는 대로 다시 그림
    const geo = [];
    await Promise.all(ps.map(async (s, i) => {
      geo[i] = await (s.k === 'walk' ? walkGeo(s.a, s.b) : s.k === 'bus' ? busGeo(s.l) : s.k === 'car' ? carGeo(s.l) : s.k === 'sub' && !s.l.local ? subGeo(s.l) : Promise.resolve(null)).catch(() => null);
    }));
    if (tok !== mapTok || map !== M) return;
    render(geo, false);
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
  const KIND = { all: '전체', rail: '기차', sub: '지하철', bus: '버스', mix: '버스+지하철', walk: '도보', car: '차·택시' };
  const altTxt = l => { const a = l.alts || [{ nm: l.nm }]; return a.length > 1 ? `${a[0].nm} 외 ${a.length - 1}` : a[0].nm; };
  const lineShort = nm => /^\d+호선$/.test(nm) ? nm.replace('호선', '') : /^(부산|대구|대전|광주) \d호선$/.test(nm) ? nm[0] + nm.match(/\d/)[0] : String(nm).replace(/선$/, '');
  const clk = (t0, m) => { const d = new Date(t0 + m * 60000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const segs = p => [{ k: 'walk', min: p.walk1 }, ...p.legs, { k: 'walk', min: p.walk2 }].filter(x => x.min > 0);
  // 경로 하나 = 요약 카드 (시간 · 도착 · 환승 · 비율 막대 · 타는 곳)
  function card(p, i, now) {
    const rides = p.legs.filter(l => l.k !== 'walk');
    const sg = segs(p), tot = sg.reduce((t, x) => t + x.min, 0) || 1;
    const barH = p.kind === 'walk' ? `<span class="walk" style="flex-grow:1">🚶 걸어서 ${p.meters.toLocaleString()}m</span>`
      : sg.map(x => x.k === 'walk' ? `<span class="walk" style="flex-grow:${(x.min / tot).toFixed(3)}">${x.min >= 5 ? '🚶' + x.min : ''}</span>`
        : `<span style="--lc:${esc(x.color)};flex-grow:${(x.min / tot).toFixed(3)}"><b>${esc(x.k === 'sub' ? lineShort(x.nm) : x.k === 'car' ? '🚕' : altTxt(x))}</b>${x.min / tot >= 0.2 ? x.min + '분' : ''}</span>`).join('');
    const ends = p.kind === 'walk' ? [p.A.n, p.B.n] : [rides[0].f.n, ...rides.slice(1).map(l => l.f.n), rides[rides.length - 1].t.n];
    return `<article class="mr tp-opt${i === 0 ? ' on' : ''}" data-i="${i}" tabindex="0" role="button" aria-pressed="${i === 0}">
      <div class="mr-head"><span class="mr-time">${mins(p.total)}</span><span class="mr-meta">${p.leave ? (p.tomorrow ? '내일 ' : '') + clk(now, p.leave) + ' 출발 · ' : p.tomorrow ? '내일 ' : ''}${clk(now, (p.leave || 0) + p.total)} 도착 · ${p.kind === 'walk' ? '도보만' : `환승 ${p.xfers}번 · 도보 ${p.walk}분`}</span>${i === 0 ? '<span class="tp-best">추천</span>' : ''}<span class="tp-kind">${KIND[p.kind]}</span>${window.Fare && window.Fare.text(p) ? `<span class="tp-won">💳 ${window.Fare.text(p)}</span>` : ''}</div>
      <div class="mr-bar">${barH}</div>
      <div class="mr-ends">${ends.map(esc).join(' <i>›</i> ')}</div>
      ${rides.some(l => l.k === 'bus') ? '<div class="tp-live"></div>' : ''}
    </article>`;
  }

  /* 서버(버스+지하철) 경로의 지하철 구간엔 지나는 역 목록이 없어서 노선도 그래프로 채워요(승강장 방면·실시간 열차·빠른하차에 씀) */
  const nrmSt = s => String(s || '').replace(/\(.*?\)/g, '').replace(/\s/g, '').replace(/역$/, '');
  async function fillSub(p) {
    const need = (p.legs || []).filter(l => l.k === 'sub' && !l.nodes); if (!need.length) return;
    const M = await metro().catch(() => null); if (!M || !window.MetroMap.findRoute) return;
    const near = pt => M.nodes.filter(nd => nrmSt(nd.name) === nrmSt(pt.n) && dist(pt, ll(nd)) < 1500);
    need.forEach(l => {
      let best = null;
      near(l.f).forEach(a => near(l.t).forEach(b => {
        if (a === b) return;
        const r = window.MetroMap.findRoute(a, b, 'xfer'); if (!r || r.legs.length !== 1) return;
        if (!best || r.time < best.time) best = r;
      }));
      if (!best) return;
      const g = best.legs[0];
      Object.assign(l, { nm: g.line, color: g.color, toward: g.toward, nodes: g.nodes, stops: g.nodes.length - 1 });
      if (l.alts) l.alts = [{ nm: g.line }];
    });
  }
  /* 내릴 때·갈아탈 때 몇 호차 몇 번 문 (노선도 길찾기와 같은 자료: 서울교통공사 빠른하차 → 코레일 빠른 환승 → 계단·엘리베이터 가까운 문) */
  async function legDoors(l, nx) {
    const ML = window.MetroLive; if (!ML || !ML.exits || !l.nodes || l.nodes.length < 2) return null;
    const last = l.nodes[l.nodes.length - 1].name, prev = l.nodes[l.nodes.length - 2].name, xf = !!(nx && nx.k === 'sub');
    let after = '';
    try { const L = (await ML.lines()).find(x => x.name === l.nm); if (L) { const nb = [...(ML.graphOf(L).get(last) || [])].filter(x => x !== prev); if (nb.length === 1) after = nb[0]; } } catch (e) { /* */ }
    const [ex, rs] = await Promise.all([ML.exits(last).catch(() => []), ML.railStation(l.nm, last).catch(() => null)]);
    const exArr = Array.isArray(ex) ? ex : [];
    let doors = xf ? ML.doorsFor(exArr, l.nm, after, 'xf', nx.nm) : ML.doorsFor(exArr, l.nm, after, 'out'), src = '';
    if (!doors.length && rs && xf && ML.xferDoors) doors = ML.xferDoors(rs, nx.nm, l.toward);
    if (!doors.length && rs) { doors = ML.railDoors(rs, after).slice(0, 4); src = doors.length ? 'rail' : ''; }
    return doors.length ? { doors, src, xf } : null;
  }
  function doorHtml(l, d) {
    const d0 = d.doors[0], m = String(d0.door).match(/(\d+)\D+(\d+)/) || String(d0.door).match(/(\d+)/);
    const car = m ? +m[1] : 0, n = Math.max((window.MetroLive.CARS || {})[l.nm] || 10, car);
    const what = (d0.pos || d0.fac || '').replace(/^[^\p{L}\d]+/u, '');
    return `<div class="jr-door"><div class="jr-cap">${d.xf ? '갈아탈 때' : '내릴 때'}</div>
      <div class="jr-big">${car ? `${car}호차 · 문 ${esc(d0.door)}` : `문 ${esc(d0.door)}`}</div>
      ${car ? `<div class="jr-cars" aria-hidden="true">${Array.from({ length: n }, (_, k) => `<i${k + 1 === car ? ' class="on"' : ''}></i>`).join('')}</div>` : ''}
      ${what ? `<div class="jr-note">${esc(what)}${d.src ? ' 가까운 칸' : ''}</div>` : ''}
      ${d.doors.length > 1 ? `<div class="jr-more">${d.doors.slice(1).map(o => `<span>문 <b>${esc(o.door)}</b>${o.pos || o.fac ? ' ' + esc((o.pos || o.fac).replace(/^[^\p{L}\d]+/u, '')) : ''}</span>`).join('')}</div>` : ''}</div>`;
  }

  /* 고른 경로의 "지금 출발하면" 단계 카드 */
  let guideTok = 0;
  /* ---------- 🧭 안내 시작 (js/tripnav.js): GPS로 따라가며 내릴 곳 알림 ---------- */
  const navBtn = '<button type="button" class="btn primary tp-navgo" data-nav>🧭 안내 시작 <small>GPS로 내릴 곳 알림</small></button>';
  function bindNav(box, p) {
    const b = box.querySelector('[data-nav]'); if (!b) return;
    if (!window.TripNav) { b.hidden = true; return; }
    b.onclick = async () => { b.disabled = true; try { await fillSub(p); await window.TripNav.start(p, navDeps); } finally { b.disabled = false; } };
  }
  // 버스 구간의 정류장 목록(타는 곳~내리는 곳, 좌표) — 지나간 정류장을 세려고
  async function busStops(l) {
    const alts = (l.alts || [{ nm: l.nm, rid: l.rid }]).filter(x => x.rid);
    for (const x of alts) {
      const fn = C.supabaseUrl && BFN(String(x.rid)); if (!fn) continue;
      if (!stopsOf.has(x.rid)) stopsOf.set(x.rid, busApi(fn, `/routes/${x.rid}/stations`).then(d => d.stations || []).catch(e => { stopsOf.delete(x.rid); throw e; }));
      const st = (await stopsOf.get(x.rid).catch(() => [])).filter(q => q.lat != null);
      const byId = q => q.id ? st.findIndex(s => String(s.id) === String(q.id)) : -1;
      let i = byId(l.f); if (i < 0) i = near(st, l.f, 300); if (i < 0) continue;
      const rest = st.slice(i + 1); let j = rest.findIndex(s => l.t.id && String(s.id) === String(l.t.id)); if (j < 0) j = near(rest, l.t, 300); if (j < 0) continue;
      return st.slice(i, i + j + 2).map(s => ({ n: s.name, lat: s.lat, lng: s.lng }));
    }
    return null;
  }
  // 타기 전: 지금 오는 버스·열차 한 줄
  async function waitInfo(l) {
    if (l.k === 'bus') {
      const rs = await legArr(l); if (!rs.length) return '';
      return '🕒 ' + rs.slice(0, 3).map(r => `<b style="color:${esc(busColor(r.nm))}">${esc(r.nm)}</b> ${vehTxt(r.a.first) || esc(r.a.status || '')}`).join(' · ');
    }
    if (l.k === 'sub' && l.nodes && l.nodes[1] && window.MetroLive) {
      const nt = await window.MetroLive.nextTrains(l.nm, l.f.n, l.nodes[1].name, l.t.n);
      const list = (nt.list || []).slice(0, 3); if (!list.length) return '';
      return '🕒 ' + list.map(x => `<b>${Math.max(0, Math.round(x.sec / 60))}분</b>${x.terminal ? ' ' + esc(x.terminal) + '행' : ''}`).join(' · ');
    }
    return '';
  }
  const navDeps = { busStops, waitInfo };
  async function guide(p, box) {
    const tok = ++guideTok, alive = () => tok === guideTok && box.isConnected;
    // 지하철만 타는 길: 노선도 길찾기와 똑같은 안내(실시간 열차·환승 문·빠른하차) + 앞뒤 걷기
    if (p.src === 'metro' && p.r && window.MetroMap && window.MetroMap.liveGuide && window.MetroLive) {
      const a = p.r.legs[0].nodes[0], b = p.r.legs[p.r.legs.length - 1].nodes.slice(-1)[0];
      box.innerHTML = `${navBtn}<div class="tp-walkln">🚶 <b>${esc(p.A.n)}</b> → ${esc(a.name)}역 · 걸어서 ${p.walk1}분 <small>${walkM(p.A, ll(a)).toLocaleString()}m</small></div>
        ${window.Fare ? window.Fare.html(p, esc) : ''}<div id="tpMl"></div>
        <div class="tp-walkln">🚶 ${esc(b.name)}역 → <b>${esc(p.B.n)}</b> · 걸어서 ${p.walk2}분 <small>${walkM(ll(b), p.B).toLocaleString()}m</small></div>
        <a class="btn sm" href="#/metro/map" data-mm>🗺 노선도에서 이 길 보기</a>`;
      box.querySelector('[data-mm]').onclick = () => store.set('deokjil_metro_route', { from: a.key, to: b.key, go: true });
      bindNav(box, p);
      window.MetroMap.liveGuide(p.r, p.pref || 'time', box.querySelector('#tpMl'));
      return;
    }
    const t0 = Date.now();
    if (p.kind === 'walk') {
      box.innerHTML = `${navBtn}<div class="ml-live jr"><div class="ml-lh"><b>지금 출발하면</b></div>
        <div class="jr-sum"><div><small>도착 예정</small><b>${clk(t0, p.total)}</b></div><div><small>걸리는 시간</small><b>${p.total}<i>분</i></b></div><div><small>거리</small><b>${(p.meters / 1000).toFixed(1)}<i>km</i></b></div></div>
        <ol class="jr-tl"><li class="jr-step" style="--lc:#8b95a1"><div class="jr-rail"><span class="jr-node">출</span></div><div class="jr-card now"><div class="jr-top"><span class="jr-clock">${clk(t0, 0)}</span><b class="jr-st">${esc(p.A.n)}</b> 출발</div></div></li>
          <li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 걸어서 ${p.total}분 <small>${p.meters.toLocaleString()}m</small></div></li>
          <li class="jr-step end" style="--lc:#8b95a1"><div class="jr-rail"><span class="jr-node">도</span></div><div class="jr-card"><div class="jr-top"><span class="jr-clock">${clk(t0, p.total)}</span><b class="jr-st">${esc(p.B.n)}</b> 도착</div></div></li></ol></div>`;
      bindNav(box, p);
      return;
    }
    await fillSub(p); if (!alive()) return;
    const rides = p.legs.filter(l => l.k !== 'walk');
    const lv = p.leave || 0;
    let t = lv + p.walk1, first = true, h = '';
    h += `<li class="jr-step" style="--lc:#8b95a1"><div class="jr-rail"><span class="jr-node">출</span></div><div class="jr-card"><div class="jr-top"><span class="jr-clock">${clk(t0, lv)}</span><b class="jr-st">${esc(p.A.n)}</b> 출발</div></div></li>
      ${p.walk1 > 0 ? `<li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(rides[0].f.n)}</b>까지 걸어서 ${p.walk1}분 <small>${walkM(p.A, rides[0].f).toLocaleString()}m</small></div></li>` : ''}`;
    p.legs.forEach((l, i) => {
      if (l.k === 'walk') { h += `<li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(l.at || '')}</b>에서 갈아타기 · 걸어서 ${l.min}분${l.m ? ` <small>${l.m.toLocaleString()}m</small>` : ''}</div></li>`; t += l.min; return; }
      if (first && l.dep == null) t += 3;
      first = false;
      const dep = l.dep != null ? Math.max(t, l.dep) : t, arr = dep + l.min; t = arr;
      const isBus = l.k === 'bus', alts = l.alts || [{ nm: l.nm, rid: l.rid }];
      const dc = l.clock || clk(t0, dep), ac = l.aclock || clk(t0, arr);
      const badge = isBus ? alts.map(a => { const u = busLink(a.rid), c = `<span class="mt-badge" style="--lc:${esc(busColor(a.nm))}">${esc(a.nm)}</span>`; return u ? `<a href="${u}">${c}</a>` : c; }).join(' ')
        : `<span class="mt-badge" style="--lc:${esc(l.color)}">${esc(l.nm)}</span>`;
      const plat = !isBus && l.nodes && l.nodes[1] ? `<div class="jr-plat"><div class="jr-cap">승강장에는 이렇게 보여요</div><div class="jr-dir">${esc(l.toward || l.nodes[1].name)} 방면</div><div class="jr-nx">다음 역 <span class="jr-sta">${esc(l.nodes[1].name)}</span></div>${window.MetroLive ? `<button type="button" class="jr-info" data-sinfo="${esc(l.nm)}|${esc(l.nodes[0].name)}" title="${esc(l.nodes[0].name)}역 정보">ⓘ</button>` : ''}</div>` : '';
      const ride = l.nodes ? `<details class="jr-ride"><summary><b>${l.stops}개 역 · ${l.min}분 승차</b><span>${esc(l.t.n)} ${clk(t0, arr)} 도착</span></summary><ol class="jr-stops">${l.nodes.map((n, k) => `<li${k === 0 || k === l.nodes.length - 1 ? ' class="ed"' : ''}>${esc(n.name)}</li>`).join('')}</ol></details>`
        : l.list ? `<details class="jr-ride"><summary><b>${l.stops}개 역 · ${l.min}분 승차</b><span>${esc(l.t.n)} ${ac} 도착</span></summary><ol class="jr-stops">${l.list.map((n, k) => `<li${k === 0 || k === l.list.length - 1 ? ' class="ed"' : ''}>${esc(n.n)}${n.tm ? ` <small>${esc(n.tm)}</small>` : ''}</li>`).join('')}</ol></details>${l.k === 'train' ? `<div class="jr-note tp-tnote">${l.line ? esc(l.line) + ' · ' : ''}시각은 같은 요일 지난주 운행 기록이에요. 승차권은 코레일에서 예매해요.</div>` : ''}`
        : l.k === 'car' ? `<div class="jr-ride tp-ride"><b>시내버스·택시로 약 ${l.min}분</b><span>${esc(l.t.n)} ${ac} 쯤 · ${l.km}km</span></div><div class="jr-note tp-tnote">이 지역 버스 노선 정보가 아직 없어 거리로 어림한 시간이에요.</div>`
        : `<div class="jr-ride tp-ride"><b>약 ${l.min}분 ${isBus ? '버스' : '전철'} 승차</b><span>${esc(l.t.n)} ${clk(t0, arr)} ${isBus ? '하차' : '도착'}</span></div>`;
      const live = isBus || (l.nodes && l.nodes[1] && window.MetroLive) ? `<div class="jr-sec"><div class="jr-cap">지금 오는 ${isBus ? '버스' : '열차'}</div><div data-lv="${i}"><div class="jr-train"><span>확인 중…</span></div></div></div>` : '';
      h += `<li class="jr-step" style="--lc:${esc(l.color)}"><div class="jr-rail"><span class="jr-node">${isBus ? '🚌' : l.k === 'train' ? '🚆' : l.k === 'car' ? '🚕' : esc(lineShort(l.nm).slice(0, 2))}</span></div>
        <div class="jr-card${dep <= lv + p.walk1 + 3 ? ' now' : ''}"><div class="jr-top"><span class="jr-clock">${dc}</span><b class="jr-st">${esc(l.f.n)}</b> ${badge}</div>
          ${plat}${live}${ride}${!isBus && l.nodes ? `<div data-dr="${i}"></div>` : ''}${!isBus && l.nodes && window.MetroLive ? (() => { const al = l.nodes[l.nodes.length - 1].name; return `<button type="button" class="jr-link" data-sinfo="${esc(l.nm)}|${esc(al)}">${esc(al)}역 화장실·엘리베이터 ›</button>`; })() : ''}</div></li>`;
    });
    const last = rides[rides.length - 1];
    h += `${p.walk2 > 0 ? `<li class="jr-walk"><div class="jr-rail"></div><div class="jr-wk">🚶 <b>${esc(p.B.n)}</b>까지 걸어서 ${p.walk2}분 <small>${walkM(last.t, p.B).toLocaleString()}m</small></div></li>` : ''}
      <li class="jr-step end" style="--lc:${esc(last.color)}"><div class="jr-rail"><span class="jr-node">도</span></div><div class="jr-card"><div class="jr-top"><span class="jr-clock">${p.tomorrow ? '내일 ' : ''}${clk(t0, lv + p.total)}</span><b class="jr-st">${esc(p.B.n)}</b> 도착</div></div></li>`;
    box.innerHTML = `${navBtn}<div class="ml-live jr"><div class="ml-lh"><b>${lv ? '열차 시각에 맞춰 출발하면' : '지금 출발하면'}</b><span><button type="button" class="btn sm" id="tpRe" title="새로 고침">↻</button></span></div>
      <div class="jr-sum">${lv ? `<div><small>출발</small><b>${p.tomorrow ? '<i>내일</i> ' : ''}${clk(t0, lv)}</b></div>` : ''}<div><small>도착 예정</small><b>${p.tomorrow ? '<i>내일</i> ' : ''}${clk(t0, lv + p.total)}</b></div><div><small>걸리는 시간</small><b>${p.total >= 60 ? Math.floor(p.total / 60) + '<i>시간</i> ' + (p.total % 60) : p.total}<i>분</i></b></div><div><small>환승</small><b>${p.xfers}<i>번</i></b></div></div>
      ${window.Fare ? window.Fare.html(p, esc) : ''}<ol class="jr-tl">${h}</ol>
      <small class="hint">버스는 실시간 도착정보, 시각은 경로 정보로 어림한 값이에요.</small></div>`;
    box.querySelector('#tpRe').onclick = () => guide(p, box);
    bindNav(box, p);
    box.querySelectorAll('[data-sinfo]').forEach(b => b.onclick = () => { const [ln, st] = b.dataset.sinfo.split('|'); window.MetroLive.openStationInfo([ln], st); });
    // 빠른하차·빠른환승 문
    p.legs.forEach(async (l, i) => {
      const el = box.querySelector(`[data-dr="${i}"]`); if (!el) return;
      const nx = p.legs.slice(i + 1).find(x => x.k !== 'walk');
      const d = await legDoors(l, nx).catch(() => null); if (!alive() || !d) return;
      el.innerHTML = doorHtml(l, d);
    });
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
      <div class="mm-top"><h2 class="page-title">길찾기 <small class="gb-sub">지하철 · 버스 · 기차 · 도보</small></h2><a class="btn sm" href="#/metro/map">전철 노선도 ›</a></div>
      <form class="mm-route tp-form" id="tpForm" autocomplete="off">
        <div class="mm-od">
          <label class="mm-in a"><span>출발</span><input class="input" name="from" placeholder="출발지 (역·장소·주소)" maxlength="60" value="${esc(last.from ? last.from.n : '')}"><button type="button" class="tp-here" id="tpHere" title="내 위치에서 출발" aria-label="내 위치에서 출발">📍</button></label>
          <label class="mm-in b"><span>도착</span><input class="input" name="to" placeholder="도착지 (역·장소·주소)" maxlength="60" value="${esc(last.to ? last.to.n : '')}"></label>
          <button type="button" class="mm-swap" id="tpSwap" aria-label="출발·도착 바꾸기" title="출발·도착 바꾸기">⇅</button>
        </div>
        <div class="mm-rrow"><span class="mm-opt" role="radiogroup" aria-label="길찾기 기준"><label><input type="radio" name="sort" value="time" checked><span>최단 시간</span></label><label><input type="radio" name="sort" value="xfer"><span>최소 환승</span></label><label><input type="radio" name="sort" value="walk"><span>최소 도보</span></label></span><button class="btn" type="button" id="tpClear" hidden>지우기</button><button class="btn primary" type="submit">길찾기</button></div>
      </form>
      <div class="tp-tabs" id="tpTabs" hidden></div>
      <div class="tp-body"><div class="tp-col"><div id="tpList"></div></div><div class="tp-col"><div id="tpLive"></div><div class="tp-mapw" id="tpMapw" hidden><div id="tpMap" class="tp-map"></div></div></div></div>
      <p class="hint">지하철 시간은 덕질역 노선도로 어림하고 실시간 열차·환승 문을 붙였어요. 버스 경로는 서울시 대중교통환승경로 정보(공공데이터포털)와 실시간 버스 도착정보예요. 서울 밖은 코레일 열차운행정보(같은 요일 지난주 기록)로 KTX·ITX·무궁화 등을, 부산·대구·대전 도시철도는 역 좌표로 어림해요. 장소·주소 찾기와 지도는 카카오맵, 지도 위 길 모양(걷는 길·버스 노선·선로)은 OpenStreetMap 자료예요(카카오맵이 안 뜨면 OSM 지도). 걷는 시간은 직선 거리의 1.3배를 분속 70m로 어림했어요.</p>
    </div>`;
    const f = $('#tpForm'), picked = { from: last.from || null, to: last.to || null };
    picker(f.from, 'from', x => { picked.from = x; if (x && x.lat) geoNear = { lat: +x.lat, lng: +x.lng }; }); picker(f.to, 'to', x => { picked.to = x; });
    $('#tpSwap').onclick = () => { [f.from.value, f.to.value] = [f.to.value, f.from.value]; [picked.from, picked.to] = [picked.to, picked.from]; };
    $('#tpHere').onclick = () => {
      if (!navigator.geolocation) { X.toast ? X.toast('이 브라우저는 위치를 알 수 없어요.') : alert('이 브라우저는 위치를 알 수 없어요.'); return; }
      f.from.value = '내 위치 찾는 중…';
      navigator.geolocation.getCurrentPosition(pos => { picked.from = { n: '내 위치', lat: pos.coords.latitude, lng: pos.coords.longitude, here: true }; geoNear = { lat: pos.coords.latitude, lng: pos.coords.longitude }; f.from.value = '내 위치'; },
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
      live.innerHTML = ''; $('#tpMapw').hidden = true; results = []; $('#tpTabs').hidden = true;
      list.innerHTML = '<div class="loading">⏳ 길 찾는 중…</div>';
      let A, B;
      try { [A, B] = await Promise.all([resolve(f.from.value, picked.from), resolve(f.to.value, picked.to)]); }
      catch (err) { list.innerHTML = X.errBox(err); return; }
      if (!A || !B) { list.innerHTML = `<div class="msg err">⚠ ${!A ? '출발지' : '도착지'}를 찾지 못했어요. 입력칸에 이름을 다시 넣고 나오는 목록에서 골라 주세요.${geoNone ? ' (지금은 학원·가게 같은 작은 장소가 잘 안 나와요 — 근처 역·건물 이름이나 도로명 주소로 찾아 보세요.)' : ''}</div>`; return; }
      picked.from = A; picked.to = B; f.from.value = A.n; f.to.value = B.n;
      store.set('deokjil_trip', { from: A.here ? null : A, to: B }); addRecent(A); addRecent(B);
      if (dist(A, B) < 150) { list.innerHTML = '<div class="msg info">출발지와 도착지가 너무 가까워요.</div>'; return; }
      let busErr = null, natErr = null;
      const TN = window.TripNat, far = TN && TN.needed(A, B), cap = !TN || (TN.inCap(A) && TN.inCap(B));
      if (far) list.innerHTML = '<div class="loading">⏳ 기차·지방 전철 경로 찾는 중…</div>';
      const [bus, sub, nat] = await Promise.all([
        cap ? api(`/path?sx=${A.lng}&sy=${A.lat}&ex=${B.lng}&ey=${B.lat}`).then(d => busPaths(d, A, B)).catch(err => { busErr = err; return []; }) : [],
        cap ? subwayPaths(A, B).catch(() => []) : [],
        far ? TN.paths(A, B, { metro: subwayPaths }).catch(err => { natErr = err; return []; }) : [],
      ]);
      const w = walkOnly(A, B);
      const base = [...nat, ...sub, ...bus, ...(w ? [w] : [])];
      if (cap) list.innerHTML = '<div class="loading">⏳ 버스+지하철 경로도 찾는 중…</div>';
      const combo = cap ? await comboPaths(A, B, base.length ? Math.min(...base.map(p => p.total)) : 0).catch(() => []) : [];
      const seen = new Set();
      results = [...base, ...combo].filter(p => !seen.has(p.key) && seen.add(p.key));
      tab = 'all';
      if (!results.length) { list.innerHTML = `<div class="msg err">⚠ 경로를 찾지 못했어요.${busErr ? ' ' + esc(busErr.message) : ''}${natErr ? ' ' + esc(natErr.message) : ''}</div>`; return; }
      show();
      if (!cap && results.some(p => p.legs && p.legs.some(l => l.k === 'car'))) list.insertAdjacentHTML('afterbegin', '<div class="msg info">서울·경기·인천 밖 시내버스는 노선 정보가 아직 없어서 🚕 시내버스·택시 구간은 거리로 어림했어요.</div>');
      if (busErr && !bus.length) list.insertAdjacentHTML('afterbegin', `<div class="msg info">버스 경로를 불러오지 못해 지하철·도보만 보여 줘요. (${esc(busErr.message)})</div>`);
    };
    if (picked.from && picked.to && f.from.value && f.to.value) f.requestSubmit();
  }

  window.Trip = { init: ctx => { X = ctx; }, view };
})();
