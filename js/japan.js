/* ==========================================================
   japan.js — 🇯🇵 일본 길찾기 · 일본 전철 실시간 (#/jp, #/jp/live[/Toei.Oedo])
   · 길찾기: data/jp-rail.json (tools/jp_rail.py, 駅データ CC BY 4.0) 일본 전국 역 약 9천·노선 600개 그래프
     (역, 노선) 다익스트라 · 시간은 거리 어림(신칸센·일반·지하철·노면 따로) + 처음 기다림 4분 · 갈아타기 5분(최소 환승은 25분으로 골라요)
     출발·도착: 역·🚏 버스 정류장 이름(일본어·한글 읽기) · 건물·장소(Photon 자동완성 → '더 찾기'·길찾기 누를 때 Nominatim, 한글 이름·주소도) · 📍 내 위치 → 2km 안 역·700m 안 정류장까지 걷기
     🚌 버스: 서버 jp-rail /bus(도에이 버스 정류장·계통 순서)를 그래프에 붙임(한 방향, 정류장↔역 300m·정류장끼리 250m 걷기), /bus/live 로 '지금 오는 버스'
   · 실시간: 서버 함수 jp-rail (공공교통 오픈데이터센터 ODPT) — 키 없이 도에이 노선, 키(금고 odpt_key)를 넣으면 도쿄메트로·JR동일본 등
   · 지도: js/kmap.js OSM 모드 (카카오맵은 일본 지도가 없어서)
   저장: localStorage deokjil_jp {from, to, pref}
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG || {}, K = window.Common;
  const esc = K ? K.esc : s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r = document) => r.querySelector(s);
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const dist = (a, b) => { const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const WALK = 70, DETOUR = 1.3;
  const walkMin = m => Math.max(1, Math.round(m * DETOUR / WALK));
  const hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const mins = m => m >= 60 ? `${Math.floor(m / 60)}<small>시간</small> ${m % 60}<small>분</small>` : `${m}<small>분</small>`;
  const KIND = ['일반', '신칸센', '지하철', '노면·신교통', '버스'];
  const DEF_COLOR = ['#5b6b7f', '#1f4fa3', '#0b8a5f', '#c2721a', '#2f9a48'];
  const BUS = 4, WAIT_BUS = 7;
  let tok = 0;

  /* ---------- 자료 ---------- */
  let G = null, gLoad = null;
  // 🚌 버스(도에이 버스 등, 서버 jp-rail /bus) — 못 받으면 철도만
  let busLoad = null;
  function loadBus() {
    if (!busLoad) busLoad = api('/bus').then(addBus).catch(e => { console.warn('jp bus', e); busLoad = null; return null; });
    return busLoad;
  }
  function addBus(d) {
    if (!G || G.bus || !d || !d.s) return G && G.bus;
    const base = G.S.length, lbase = G.L.length;
    d.s.forEach(([ja, ko, la, lo], j) => {
      G.S.push({ i: base + j, n: ja, k: ko, base: ja, q: ja.normalize('NFKC'), lat: la / 1e5, lng: lo / 1e5, lines: [], bus: true });
      G.adj.push([]); G.walk.push([]);
    });
    d.r.forEach(([name, dest, rid, opi, opName, st], j) => {
      const li = lbase + j, ss = st.map(x => base + x);
      G.L.push({ i: li, code: '', n: name, ko: `${opName} ${name}`, grp: 'bus:' + rid, color: DEF_COLOR[BUS], sym: name, kind: BUS, st: ss, ring: false, dest, rid, bus: true });
      for (let k = 1; k < ss.length; k++) {
        const a = ss[k - 1], b = ss[k]; if (a === b) continue;
        G.adj[a].push([b, li, dist(G.S[a], G.S[b])]);          // 버스는 한 방향
        if (!G.S[a].lines.includes(li)) G.S[a].lines.push(li);
      }
      const z = ss[ss.length - 1]; if (!G.S[z].lines.includes(li)) G.S[z].lines.push(li);
    });
    // 걸어서 잇기: 정류장 ↔ 역 300m · 정류장 ↔ 정류장 250m (격자로 가까운 것만)
    const cell = p => Math.floor(p.lat / 0.004) + ':' + Math.floor(p.lng / 0.005), grid = new Map();
    G.S.forEach(s => { const c = cell(s); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(s.i); });
    for (let i = base; i < G.S.length; i++) {
      const a = G.S[i], cy = Math.floor(a.lat / 0.004), cx = Math.floor(a.lng / 0.005);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get((cy + dy) + ':' + (cx + dx)) || []) {
        if (j === i || (j >= base && j < i)) continue;
        const m = dist(a, G.S[j]);
        if (m <= (j >= base ? 250 : 300)) { G.walk[i].push([j, m]); G.walk[j].push([i, m]); }
      }
    }
    G.bus = { n: d.s.length, ops: d.ops, at: d.at, base, lbase };
    return G.bus;
  }
  function loadGraph() {
    if (G) return Promise.resolve(G);
    if (!gLoad) gLoad = fetch('data/jp-rail.json').then(r => { if (!r.ok) throw new Error('일본 철도 자료를 못 불러왔어요 (' + r.status + ')'); return r.json(); }).then(build).catch(e => { gLoad = null; throw e; });
    return gLoad;
  }
  function build(d) {
    const S = d.s.map(([n, k, la, lo], i) => ({ i, n, k, base: n.replace(/[（(].*$/, ''), q: n.normalize('NFKC').replace(/[（(].*$/, ''), lat: la / 1e5, lng: lo / 1e5, lines: [] }));
    const L = d.l.map(([code, n, ko, color, sym, kind, st, ring], i) => ({ i, code, n, ko, grp: n.replace(/[（(].*$/, ''), color: color || DEF_COLOR[kind], sym, kind, st, ring }));
    const adj = S.map(() => []);
    for (const [li, a, b, m] of d.e) { adj[a].push([b, li, m]); adj[b].push([a, li, m]); }
    const walk = S.map(() => []);
    for (const [a, b, m] of d.w) { walk[a].push([b, m]); walk[b].push([a, m]); }
    L.forEach(l => l.st.forEach(s => { if (!S[s].lines.includes(l.i)) S[s].lines.push(l.i); }));
    // 이름 → 역 (실시간 화면에서 한글 읽기 찾기)
    const byName = new Map();
    S.forEach(s => { const k = s.base; if (!byName.has(k)) byName.set(k, s); });
    G = { S, L, adj, walk, byName, src: d.src, ver: d.ver };
    return G;
  }
  const lineName = l => (l.ko && l.ko !== l.n ? l.ko : l.n).replace(/\s*[（(].*$/, '').replace(/([^칸])센$/, '$1선');

  /* ---------- 시간 어림 ---------- */
  function rideMin(kind, m) {
    const km = m / 1000;
    if (kind === 1) return 1 + km * 0.26;                         // 신칸센 (도쿄–신오사카 약 2시간 30분)
    if (kind === 2) return 0.5 + km * 1.5;                        // 지하철 40km/h
    if (kind === 3) return 0.5 + km * 2.2;                        // 노면·모노레일·신교통
    if (kind === BUS) return 0.6 + km * 4;                        // 버스 (도심 15km/h, 정류장마다 섬)
    return 0.3 + km * (km <= 2 ? 1.3 : 1.0);                       // 일반 철도 (쾌속쯤, 60km/h)
  }
  const WAIT = 4, XFER = 5;

  /* ---------- 길찾기 (역, 노선) 다익스트라 ---------- */
  function heap() {
    const a = [];
    return {
      get size() { return a.length; },
      push(x) { a.push(x); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } },
      pop() { const top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; },
    };
  }
  // srcs: [{s, min}] (걸어서 그 역까지), dsts: Map(s → 걸어서 마지막 분)
  function route(srcs, dsts, xferCost, o = {}) {
    const NL = G.L.length + 1, key = (s, li) => s * NL + (li + 1);
    const D = new Map(), P = new Map(), H = heap();
    for (const x of srcs) { const k = key(x.s, -1); if (!D.has(k) || D.get(k) > x.min) { D.set(k, x.min); P.set(k, null); H.push([x.min, x.s, -1]); } }
    let best = Infinity, bestK = null;
    const relax = (d, s, li, from, how) => { const k = key(s, li); if (d < (D.has(k) ? D.get(k) : Infinity)) { D.set(k, d); P.set(k, [from, how]); H.push([d, s, li]); } };
    let n = 0;
    while (H.size) {
      const [d, s, li] = H.pop(), k = key(s, li);
      if (d > D.get(k)) continue;
      if (d >= best) break;
      if (++n > 400000) break;
      if (dsts.has(s)) { const t = d + dsts.get(s); if (t < best) { best = t; bestK = k; } }
      for (const [b, lj, m] of G.adj[s]) {
        const kd = G.L[lj].kind;
        if (kd === BUS && o.noBus) continue;
        let c = rideMin(kd, m) * (kd === BUS && o.busBias ? o.busBias : 1);
        if (lj !== li && !(li >= 0 && G.L[li].grp === G.L[lj].grp)) c += (li < 0 ? WAIT : xferCost) + (kd === 1 ? 8 : 0) + (kd === BUS ? WAIT_BUS - WAIT : 0);   // 신칸센은 표 사고 승강장까지 더 걸려요 · 버스는 더 기다려요
        relax(d + c, b, lj, k, 'ride');
      }
      // 걸어서 다른 역으로 (내려서 걸어가 갈아타면 갈아타기 벌점도 같이 — 다음에 탈 때 기다림 WAIT 이 붙으니 그만큼 빼요)
      for (const [b, m] of G.walk[s]) relax(d + walkMin(m) + 2 + (li >= 0 ? Math.max(0, xferCost - WAIT) : 0), b, -1, k, 'walk');
    }
    if (bestK == null) return null;
    // 되짚기
    const seq = []; let k = bestK;
    while (k != null) { const s = Math.floor(k / NL), li = (k % NL) - 1; const p = P.get(k); seq.push({ s, li, how: p ? p[1] : 'start' }); k = p ? p[0] : null; }
    seq.reverse();
    return { seq, total: best };
  }
  function toLegs(r) {
    const legs = [];
    for (let i = 1; i < r.seq.length; i++) {
      const a = r.seq[i - 1], b = r.seq[i];
      if (b.how === 'ride') {
        const last = legs[legs.length - 1];
        if (last && last.k === 'ride' && (last.li === b.li || G.L[last.li].grp === G.L[b.li].grp)) last.st.push(b.s);
        else legs.push({ k: 'ride', li: b.li, st: [a.s, b.s] });
      } else if (b.how === 'walk') legs.push({ k: 'walk', a: a.s, b: b.s, m: dist(G.S[a.s], G.S[b.s]) });
    }
    legs.forEach(l => {
      if (l.k === 'ride') {
        const ln = G.L[l.li]; let m = 0, t = 0;
        for (let i = 1; i < l.st.length; i++) { const d = dist(G.S[l.st[i - 1]], G.S[l.st[i]]); m += d; t += rideMin(ln.kind, d); }
        l.m = m; l.min = Math.max(1, Math.round(t)); l.dir = dirOf(ln, l.st[0], l.st[l.st.length - 1], l.st[1]);
      } else l.min = walkMin(l.m) + 2;
    });
    return legs;
  }
  function dirOf(ln, a, b, next) {
    if (ln.ring) return '순환';
    const ia = ln.st.indexOf(a), ib = ln.st.indexOf(b);
    if (ia < 0 || ib < 0) return '';
    const end = ib > ia ? ln.st[ln.st.length - 1] : ln.st[0];
    return stName(end) + ' 방면';
  }
  const stName = i => { const s = G.S[i]; return s.k ? s.k.replace(/[（(].*$/, '') : s.base; };
  const stWord = i => G.S[i].bus ? '정류장' : '역';
  const stBoth = i => { const s = G.S[i]; return s.k ? `<b>${esc(stName(i))}</b> <small lang="ja">${esc(s.base)}</small>` : `<b lang="ja">${esc(s.base)}</b>`; };

  /* ---------- 장소 ---------- */
  function nearStations(p, n = 5, maxM = 2000, bus = false) {
    const out = [];
    for (const s of G.S) {
      if (!!s.bus !== bus) continue;
      if (Math.abs(s.lat - p.lat) > 0.03 || Math.abs(s.lng - p.lng) > 0.04) continue;
      const d = dist(p, s); if (d <= maxM) out.push({ s: s.i, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, n);
  }
  function searchStations(q) {
    q = q.normalize('NFKC').trim().replace(/역$|駅$/, '').replace(/\s+/g, ''); if (!q) return [];
    const res = [];
    for (const s of G.S) {
      const a = s.q, k = s.k || '';
      let sc = -1;
      if (a === q || k === q) sc = 100; else if (a.startsWith(q) || k.startsWith(q)) sc = 60; else if (a.includes(q) || k.includes(q)) sc = 30;
      if (sc >= 0) res.push({ s, sc: sc + Math.min(s.lines.length, 8) * 2 - (s.bus ? 12 : 0) });
    }
    return res.sort((a, b) => b.sc - a.sc).slice(0, 8).map(({ s }) => {
      const ls = s.bus ? [...new Set(s.lines.map(li => G.L[li].n))] : s.lines.map(li => lineName(G.L[li]));
      return {
        n: s.k ? `${s.k.replace(/[（(].*$/, '')} (${s.base})` : s.base, sub: (s.bus ? '🚌 ' : '') + ls.slice(0, 4).join(' · ') + (ls.length > 4 ? ` 외 ${ls.length - 4}` : ''),
        lat: s.lat, lng: s.lng, st: s.i, ic: s.bus ? '🚏' : '🚉', bus: !!s.bus,
      };
    });
  }
  const inJP = p => p.lat > 24 && p.lat < 46 && p.lng > 122.9 && p.lng < 146;
  async function photon(q) {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&bbox=122.9,24,146,45.6&lat=35.68&lon=139.76`);
    if (!r.ok) throw new Error('장소 찾기 ' + r.status);
    const d = await r.json();
    return (d.features || []).map(f => {
      const pr = f.properties || {}, c = (f.geometry || {}).coordinates || [];
      return { n: pr.name || [pr.street, pr.housenumber].filter(Boolean).join(' '), sub: [pr.state, pr.city, pr.district || pr.locality].filter(Boolean).join(' '), lat: +c[1], lng: +c[0], ic: pr.osm_key === 'railway' ? '🚉' : pr.name ? '🏢' : '🏠' };
    }).filter(p => p.n && inJP(p));
  }

  // Nominatim: 한글 이름(name:ko)·주소까지 찾아요. 자동완성엔 안 쓰고 누를 때만(1초에 한 번 규칙)
  let nomAt = 0;
  async function nominatim(q) {
    const wait = 1100 - (Date.now() - nomAt); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    nomAt = Date.now();
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=jp&limit=8&addressdetails=1&accept-language=ko,ja&q=${encodeURIComponent(q)}`);
    if (!r.ok) throw new Error('주소 찾기 ' + r.status);
    const d = await r.json();
    return d.map(x => {
      const a = x.address || {}, isAddr = /^(house|building|residential|road|postcode)$/.test(x.addresstype || x.type) && !x.name;
      return { n: x.name || String(x.display_name || '').split(',').slice(0, 2).join(' '), sub: [a.province || a.state, a.city || a.town || a.village, a.suburb || a.quarter || a.neighbourhood].filter(Boolean).join(' '), lat: +x.lat, lng: +x.lon, ic: x.category === 'railway' ? '🚉' : isAddr ? '🏠' : '🏢' };
    }).filter(p => p.n && inJP(p));
  }

  /* ---------- 길찾기 화면 ---------- */
  let map = null;
  function shell(tab, inner) {
    return `<div class="jp-wrap">
      <div class="jp-head"><h2>🇯🇵 일본 전철</h2>
        <nav class="jp-tabs"><a href="#/jp" class="${tab === 'trip' ? 'on' : ''}">🧭 길찾기</a><a href="#/jp/live" class="${tab === 'live' ? 'on' : ''}">🛰 실시간</a></nav></div>
      ${inner}
      <p class="jp-src">역·노선: <a href="https://github.com/Seo-4d696b75/station_database" target="_blank" rel="noopener">駅データ</a> (CC BY 4.0) · 실시간·🚌 버스: <a href="https://www.odpt.org/" target="_blank" rel="noopener">公共交通オープンデータセンター</a>(ODPT, 都営バス) — 자료가 늦거나 틀릴 수 있어요 · 지도 © OpenStreetMap · 한글 이름은 가나를 덕질역이 읽은 것</p>
    </div>`;
  }
  async function viewTrip(content) {
    const my = ++tok;
    const saved = store.get('deokjil_jp', {});
    content.innerHTML = shell('trip', `
      <form class="jp-form" autocomplete="off">
        <div class="jp-in"><span class="jp-dot a">출</span><input class="input" name="from" placeholder="출발 — 역 이름(신주쿠·新宿)·장소" value="${esc(saved.from ? saved.from.n : '')}"><button type="button" class="jp-me" data-me="from" title="내 위치">📍</button><div class="jp-sug" hidden></div></div>
        <button type="button" class="jp-swap" title="바꾸기">⇅</button>
        <div class="jp-in"><span class="jp-dot b">도</span><input class="input" name="to" placeholder="도착 — 역 이름(교토·京都)·장소" value="${esc(saved.to ? saved.to.n : '')}"><button type="button" class="jp-me" data-me="to" title="내 위치">📍</button><div class="jp-sug" hidden></div></div>
        <div class="jp-row"><div class="mm-opt"><label><input type="radio" name="pref" value="fast" ${saved.pref !== 'xfer' ? 'checked' : ''}><span>최단 시간</span></label><label><input type="radio" name="pref" value="xfer" ${saved.pref === 'xfer' ? 'checked' : ''}><span>최소 환승</span></label></div>
        <label class="jp-busck"><input type="checkbox" name="bus" ${saved.bus !== false ? 'checked' : ''}><span>🚌 버스 포함</span></label>
        <button class="btn primary">길찾기</button></div>
        <div class="jp-ex">예: <a href="#" data-ex="新宿|浅草">신주쿠 → 아사쿠사</a> · <a href="#" data-ex="東京|京都">도쿄 → 교토</a> · <a href="#" data-ex="関西空港|難波">간사이공항 → 난바</a> · <a href="#" data-ex="羽田空港第1・第2ターミナル|渋谷">하네다 → 시부야</a> · <a href="#" data-ex="@35.6586,139.7454,도쿄타워 (東京タワー)|@35.6604,139.7292,롯폰기힐스 (六本木ヒルズ)">🚌 도쿄타워 → 롯폰기힐스</a></div>
      </form>
      <div class="jp-out"></div>`);
    const form = $('.jp-form', content), out = $('.jp-out', content);
    const pick = { from: saved.from || null, to: saved.to || null };
    try { await loadGraph(); } catch (e) { out.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (my !== tok) return;
    const busReady = loadBus();
    const withBus = async () => { if (!form.elements.bus.checked) return false; const b = await Promise.race([busReady, new Promise(r => setTimeout(() => r(null), 9000))]); return !!b; };

    ['from', 'to'].forEach(name => {
      const input = form.elements[name], box = input.parentNode.querySelector('.jp-sug');
      let timer = 0, list = [];
      const show = () => {
        box.hidden = !list.length && !input.value.trim();
        box.innerHTML = list.length ? list.map((x, i) => `<button type="button" data-i="${i}"><span class="jp-ic">${x.ic}</span><span><b>${esc(x.n)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></button>`).join('') : '<div class="jp-none">찾는 중…</div>';
      };
      input.addEventListener('input', () => {
        pick[name] = null; clearTimeout(timer);
        const q = input.value.trim(); if (!q) { list = []; box.hidden = true; return; }
        list = searchStations(q); show();
        if (q.length >= 2) timer = setTimeout(async () => {
          try { const ps = await photon(q); if (input.value.trim() !== q) return; list = searchStations(q).concat(ps.slice(0, 6)); }
          catch (e) { /* 역만 */ }
          show();
          box.insertAdjacentHTML('beforeend', `<button type="button" class="jp-more" data-more>🔎 건물·주소 더 찾기 <small>OpenStreetMap · 한글 이름도</small></button>`);
          if (!list.length) box.insertAdjacentHTML('afterbegin', '<div class="jp-none">못 찾았어요. 일본어(新宿)·한글 읽기(신주쿠)로 찾거나 아래 \'더 찾기\'를 눌러 보세요.</div>');
          box.hidden = false;
        }, 450);
      });
      input.addEventListener('focus', () => { if (list.length) box.hidden = false; });
      input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 200));
      box.addEventListener('mousedown', e => e.preventDefault());
      box.addEventListener('click', async e => {
        if (e.target.closest('[data-more]')) {
          const q = input.value.trim(); box.innerHTML = '<div class="jp-none">찾는 중…</div>';
          let ns = []; try { ns = await nominatim(q); } catch (_) {}
          if (input.value.trim() !== q) return;
          const seen = new Set(list.map(x => x.n));
          list = list.concat(ns.filter(x => !seen.has(x.n)));
          show(); if (!ns.length) box.insertAdjacentHTML('afterbegin', '<div class="jp-none">더 찾지 못했어요. 일본어 이름이나 주소(東京都港区…)로 찾아 보세요.</div>');
          return;
        }
        const b = e.target.closest('[data-i]'); if (!b) return;
        pick[name] = list[+b.dataset.i]; input.value = pick[name].n; box.hidden = true;
      });
    });
    form.addEventListener('click', e => {
      const me = e.target.closest('[data-me]');
      if (me) {
        const name = me.dataset.me, input = form.elements[name];
        if (!navigator.geolocation) return alert('이 기기는 위치를 못 써요.');
        input.value = '📍 위치 찾는 중…';
        navigator.geolocation.getCurrentPosition(p => { pick[name] = { n: '📍 내 위치', lat: p.coords.latitude, lng: p.coords.longitude, ic: '📍' }; input.value = pick[name].n; },
          () => { input.value = ''; alert('위치를 못 가져왔어요.'); }, { enableHighAccuracy: true, timeout: 10000 });
        return;
      }
      if (e.target.closest('.jp-swap')) {
        [pick.from, pick.to] = [pick.to, pick.from];
        const a = form.elements.from.value; form.elements.from.value = form.elements.to.value; form.elements.to.value = a;
        return;
      }
      const ex = e.target.closest('[data-ex]');
      if (ex) {
        e.preventDefault();
        const [a, b] = ex.dataset.ex.split('|');
        const at = q => { const m = q.match(/^@([\d.]+),([\d.]+),(.+)$/); return m ? { n: m[3], lat: +m[1], lng: +m[2], ic: '🏢' } : searchStations(q)[0] || null; };
        pick.from = at(a); pick.to = at(b);
        form.elements.from.value = pick.from ? pick.from.n : a; form.elements.to.value = pick.to ? pick.to.n : b;
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      for (const name of ['from', 'to']) if (!pick[name]) {
        const q = form.elements[name].value.trim(); if (!q) continue;
        let r = searchStations(q).find(x => !x.bus && x.n.replace(/\s*\(.*$/, '') === q.replace(/역$|駅$/, '')) || null;
        if (!r) {   // 건물·장소·주소 → Photon → Nominatim
          out.innerHTML = `<div class="empty">'${esc(q)}' 찾는 중…</div>`;
          try { r = (await photon(q))[0] || null; } catch (_) {}
          if (!r) try { r = (await nominatim(q))[0] || null; } catch (_) {}
          if (!r) r = searchStations(q)[0] || null;
        }
        if (r) { pick[name] = r; form.elements[name].value = r.n; }
      }
      if (!pick.from || !pick.to) { out.innerHTML = '<div class="empty">출발·도착을 못 찾았어요. 목록에서 골라 주세요. (일본어 이름·주소가 가장 잘 찾아져요)</div>'; return; }
      const pref = form.elements.pref.value, bus = form.elements.bus.checked;
      store.set('deokjil_jp', { from: pick.from, to: pick.to, pref, bus });
      out.innerHTML = '<div class="empty">길 찾는 중…</div>';
      run(out, pick.from, pick.to, pref, await withBus());
    });
    form.elements.bus.addEventListener('change', () => { if (pick.from && pick.to) form.requestSubmit(); });
    if (pick.from && pick.to) withBus().then(b => { if (my === tok) run(out, pick.from, pick.to, saved.pref, b); });
  }

  function endpoints(p, bus) {
    if (p.st != null && G.S[p.st]) return [{ s: p.st, min: 0, m: 0 }];
    const r = nearStations(p, 6, 2000), b = bus && G.bus ? nearStations(p, 4, 700, true) : [];
    return r.concat(b).map(x => ({ s: x.s, min: walkMin(x.d), m: x.d }));
  }
  function run(out, A, B, pref, bus) {
    if (A.bus && !G.bus || B.bus && !G.bus) { out.innerHTML = '<div class="empty">버스 자료를 아직 못 받았어요. 잠시 뒤 다시 눌러 주세요.</div>'; return; }
    const src = endpoints(A, bus), dstL = endpoints(B, bus);
    if (!src.length) { out.innerHTML = `<div class="empty">'${esc(A.n)}' 2km 안에 역이 없어요.</div>`; return; }
    if (!dstL.length) { out.innerHTML = `<div class="empty">'${esc(B.n)}' 2km 안에 역이 없어요.</div>`; return; }
    const direct = dist(A, B);
    const dsts = new Map(dstL.map(x => [x.s, x.min]));
    const opts = [];
    const add = (r, tag) => {
      if (!r) return;
      const legs = toLegs(r), sig = legs.map(l => l.k + (l.li ?? '') + ':' + (l.st ? l.st[0] + '-' + l.st[l.st.length - 1] : '')).join('|');
      if (opts.some(o => o.sig === sig)) return;
      const first = r.seq[0].s, last = r.seq[r.seq.length - 1].s;
      const w1 = (src.find(x => x.s === first) || { min: 0, m: 0 }), w2 = (dstL.find(x => x.s === last) || { min: 0, m: 0 });
      const rides = legs.filter(l => l.k === 'ride');
      const total = Math.round(w1.min + legs.reduce((t, l) => t + l.min, 0) + w2.min + Math.max(0, rides.length - 1) * XFER + rides.reduce((t, l) => t + (G.L[l.li].bus ? WAIT_BUS - WAIT : 0), WAIT));
      opts.push({ tag, legs, sig, w1, w2, first, last, total, xfers: Math.max(0, rides.length - 1) });
    };
    const t0 = performance.now();
    const nb = { noBus: !bus };
    add(route(src, dsts, XFER, nb), '최단 시간');
    add(route(src, dsts, 25, nb), '최소 환승');
    if (bus) {   // 버스를 조금 더 쳐 주는 길 (철도 갈아타기가 많을 때 버스 한 번이 나을 수도)
      const n0 = opts.length; add(route(src, dsts, XFER, { busBias: 0.7 }), '버스 활용');
      if (opts.length > n0 && !opts[n0].legs.some(l => l.k === 'ride' && G.L[l.li].bus)) opts.pop();
      if (!opts.some(o => o.legs.some(l => l.k === 'ride' && G.L[l.li].bus))) { const n1 = opts.length; add(route(src, dsts, XFER, { busBias: 0.45 }), '버스 활용'); if (opts.length > n1 && (!opts[n1].legs.some(l => l.k === 'ride' && G.L[l.li].bus) || opts[n1].total > opts[0].total * 1.6 + 10)) opts.pop(); }
    }
    if (direct < 2500 && A.st == null || direct < 1200) opts.push({ tag: '걷기', walkOnly: true, total: walkMin(direct), m: direct, legs: [], xfers: 0 });
    if (!opts.length) { out.innerHTML = '<div class="empty">이어지는 철도 길을 못 찾았어요. (섬·페리 구간은 없어요)</div>'; return; }
    if (pref === 'xfer') opts.sort((a, b) => a.xfers - b.xfers || a.total - b.total); else opts.sort((a, b) => a.total - b.total);
    console.debug('jp route', Math.round(performance.now() - t0) + 'ms');
    let sel = 0;
    const paint = () => {
      const now = new Date();
      out.innerHTML = `<div class="jp-res"><div class="jp-opts">${opts.map((o, i) => optCard(o, i, i === sel, now)).join('')}</div>
        <div class="jp-detail"><div class="jp-map" id="jpMap"></div>${detail(opts[sel], A, B, now)}</div></div>`;
      out.querySelectorAll('[data-opt]').forEach(b => b.addEventListener('click', () => { sel = +b.dataset.opt; paint(); }));
      drawMap(opts[sel], A, B);
      busLiveFill(out);
    };
    paint();
  }
  function optCard(o, i, on, now) {
    const arr = new Date(now.getTime() + o.total * 60000);
    const bar = o.walkOnly ? `<span style="--lc:#9aa4b1;flex-grow:1"><b>🚶</b></span>` : [
      o.w1.min ? `<span style="--lc:#c3cad3;flex-grow:${o.w1.min}"></span>` : '',
      ...o.legs.map(l => l.k === 'walk' ? `<span style="--lc:#c3cad3;flex-grow:${l.min}"></span>` : `<span style="--lc:${esc(G.L[l.li].color)};flex-grow:${l.min}"><b>${esc(short(G.L[l.li]))}</b></span>`),
      o.w2.min ? `<span style="--lc:#c3cad3;flex-grow:${o.w2.min}"></span>` : ''].join('');
    return `<button type="button" class="jp-opt${on ? ' on' : ''}" data-opt="${i}">
      <div class="jp-ot"><span class="jp-tag">${esc(o.tag)}</span><b class="jp-tm">${mins(o.total)}</b><span class="jp-arr">${hm(arr)} 도착 · 환승 ${o.xfers}번</span></div>
      <div class="jp-bar">${bar}</div>
      ${o.walkOnly ? `<div class="jp-sum">걸어서 ${Math.round(o.m * DETOUR).toLocaleString()}m</div>` : `<div class="jp-sum">${G.S[o.first].bus ? '🚏 ' : ''}${stBoth(o.first)} 에서 타기</div>`}
    </button>`;
  }
  const short = l => {
    const n = lineName(l).replace(/^(JR|도쿄메트로|도에이|오사카메트로) /, '').replace(/\(.*\)/, '');
    if (l.bus) return '🚌' + l.sym;
    return l.sym ? l.sym : n.length > 6 ? n.slice(0, 6) + '…' : n;
  };
  function detail(o, A, B, now) {
    if (o.walkOnly) return `<div class="jp-steps"><div class="jp-walk">🚶 ${esc(A.n)} → ${esc(B.n)} · 걸어서 ${o.total}분</div></div>`;
    let t = 0;
    const clk = () => hm(new Date(now.getTime() + t * 60000));
    const rows = [];
    rows.push(`<div class="jp-pt"><span class="jp-clock">${clk()}</span><b>${esc(A.n)}</b> 출발</div>`);
    if (o.w1.min) { rows.push(`<div class="jp-walk">🚶 ${stBoth(o.first)} ${stWord(o.first)}까지 걸어서 ${o.w1.min}분 <small>${Math.round(o.w1.m * DETOUR / 10) * 10}m</small></div>`); t += o.w1.min; }
    let first = true;
    o.legs.forEach(l => {
      if (l.k === 'walk') { rows.push(`<div class="jp-walk">🚶 ${stBoth(l.a)} → ${stBoth(l.b)} 걸어서 갈아타기 ${l.min}분</div>`); t += l.min; return; }
      const ln = G.L[l.li], mid = l.st.slice(1, -1);
      t += (first ? WAIT : XFER) + (ln.bus ? WAIT_BUS - WAIT : 0); first = false;
      rows.push(`<div class="jp-leg${ln.bus ? ' jp-busleg' : ''}" style="--lc:${esc(ln.color)}">
        <div class="jp-lh"><span class="jp-lc">${ln.bus ? '🚌' : esc(ln.sym || KIND[ln.kind][0])}</span><b>${esc(lineName(ln))}</b> ${ln.bus ? `<small lang="ja">${esc(ln.dest)}</small>` : `<small lang="ja">${esc(ln.n)}</small>`}</div>
        <div class="jp-ls"><span class="jp-clock">${clk()}</span>${ln.bus ? '🚏 ' : ''}${stBoth(l.st[0])} 타기 ${l.dir ? `<span class="jp-dir">${esc(l.dir)}</span>` : ''}</div>
        ${ln.bus && ln.rid ? `<div class="jp-blive" data-rid="${esc(ln.rid)}" data-li="${l.li}" data-st="${l.st[0]}">🚌 지금 오는 버스 불러오는 중…</div>` : ''}
        <details class="jp-mid"><summary>${l.st.length - 1}개 ${ln.bus ? '정류장' : '역'} · ${l.min}분 · ${(l.m / 1000).toFixed(1)}km</summary>${mid.length ? `<ol>${mid.map(s => `<li>${stBoth(s)}</li>`).join('')}</ol>` : '<p>바로 다음 역이에요</p>'}</details>
        ${(t += l.min, `<div class="jp-ls"><span class="jp-clock">${clk()}</span>${stBoth(l.st[l.st.length - 1])} 내리기</div>`)}
      </div>`);
    });
    if (o.w2.min) { rows.push(`<div class="jp-walk">🚶 ${esc(B.n)}까지 걸어서 ${o.w2.min}분 <small>${Math.round(o.w2.m * DETOUR / 10) * 10}m</small></div>`); t += o.w2.min; }
    rows.push(`<div class="jp-pt"><span class="jp-clock">${clk()}</span><b>${esc(B.n)}</b> 도착</div>`);
    return `<div class="jp-steps">${rows.join('')}<p class="jp-note">⏱ 시간은 거리로 어림한 값이에요(처음 기다림 ${WAIT}분·버스 ${WAIT_BUS}분·갈아타기 ${XFER}분 포함, 급행·특급·실제 시각표는 반영 안 됨). 신칸센·특급은 따로 표가 필요해요. 🚌 버스는 도쿄·가나가와권(도에이·세이부·도큐·게이오·오다큐·니시도쿄·요코하마시영·소테쓰)만 있어요 — 니시테쓰 등 다른 지역 버스는 공개 자료가 없어요.</p></div>`;
  }
  // 🚌 지금 오는 버스: 같은 계통(노선) 버스 중 타는 정류장 앞쪽에 있는 것 → 몇 정거장 전
  async function busLiveFill(out) {
    for (const el of out.querySelectorAll('.jp-blive')) {
      const rid = el.dataset.rid, st = +el.dataset.st, base = G.bus ? G.bus.base : 0;
      try {
        const d = await api('/bus/live?r=' + encodeURIComponent(rid));
        if (!el.isConnected) return;
        const lb = G.bus ? G.bus.lbase : 0, away = [];
        for (const b of d.buses || []) {
          const ln = G.L[lb + b.p]; if (!ln || ln.rid !== rid) continue;
          const at = ln.st.indexOf(base + b.from), me = ln.st.indexOf(st, Math.max(0, at));
          if (at >= 0 && me >= 0 && me >= at) away.push({ n: me - at, dest: ln.dest });
        }
        away.sort((a, b) => a.n - b.n);
        el.innerHTML = away.length ? '🚌 지금 오는 버스: ' + away.slice(0, 3).map(a => `<b>${a.n ? a.n + '정거장 전' : '곧 도착'}</b>${a.dest ? ` <small lang="ja">${esc(a.dest)}</small>` : ''}`).join(' · ')
          : '🚌 지금 이 정류장으로 오는 버스 위치가 없어요 <small>(배차가 뜸하거나 운행이 끝났을 수 있어요)</small>';
      } catch (e) { if (el.isConnected) el.textContent = '🚌 버스 위치를 못 받았어요'; }
    }
  }
  function drawMap(o, A, B) {
    const box = $('#jpMap'); if (!box || !window.KMap) return;
    if (map) { map.remove(); map = null; }
    const pts = [A, B];
    map = window.KMap.mount(box, {
      osm: true, wheel: false, center: [A.lat, A.lng], zoom: 12,
      draw(M) {
        M.clear();
        if (o.walkOnly) { M.line([A, B], { color: '#6b7684', weight: 4, dash: 'walk' }); }
        else {
          const S = G.S;
          if (o.w1.min) M.line([A, S[o.first]], { color: '#6b7684', weight: 4, dash: 'walk' });
          o.legs.forEach(l => {
            if (l.k === 'walk') { M.line([S[l.a], S[l.b]], { color: '#6b7684', weight: 4, dash: 'walk' }); return; }
            const ln = G.L[l.li], ps = l.st.map(s => S[s]); pts.push(...ps);
            M.line(ps, { color: ln.color, weight: 6, opacity: .9, title: lineName(ln) });
            ps.forEach((p, i) => M.dot(p, { r: i === 0 || i === ps.length - 1 ? 6 : 3.5, color: ln.color, weight: 2, fill: '#fff' }, stName(l.st[i])));
          });
          if (o.w2.min) M.line([S[o.last], B], { color: '#6b7684', weight: 4, dash: 'walk' });
        }
        M.pin(A, '<span class="jp-pin a">출</span>', { title: A.n }); M.pin(B, '<span class="jp-pin b">도</span>', { title: B.n });
        M.fit(pts, { pad: 30, maxZoom: 15 });
      },
    });
  }

  /* ---------- 실시간 ---------- */
  async function api(path) {
    if (!C.supabaseUrl) throw new Error('일본 실시간은 Supabase 서버를 연결해야 쓸 수 있어요.');
    let r;
    try { r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/jp-rail' + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('일본 실시간 서버에 연결하지 못했어요.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || d.error) throw new Error((d && d.error) || '일본 실시간 정보를 못 받았어요 (' + r.status + ')');
    return d;
  }
  const OP = { Toei: ['도에이', '都営'], TokyoMetro: ['도쿄메트로', '東京メトロ'], 'JR-East': ['JR동일본', 'JR'], TWR: ['린카이선', '東京臨海高速鉄道'], Yurikamome: ['유리카모메', 'ゆりかもめ'], TamaMonorail: ['다마 모노레일', '多摩'], TokyoMonorail: ['도쿄 모노레일', '東京モノレール'], Tokyu: ['도큐', '東急'], Odakyu: ['오다큐', '小田急'], Keio: ['게이오', '京王'], Seibu: ['세이부', '西武'], Tobu: ['도부', '東武'], Keikyu: ['게이큐', '京急'], Keisei: ['게이세이', '京成'], Sotetsu: ['소테쓰', '相鉄'], MIR: ['쓰쿠바 익스프레스', '首都圏新都市鉄道'], YokohamaMunicipal: ['요코하마 시영지하철', '横浜市営'] };
  const TYPE = { Local: '각역정차', Express: '급행', Rapid: '쾌속', LimitedExpress: '특급', SemiExpress: '준급', CommuterRapid: '통근쾌속', RapidExpress: '쾌속급행', CommuterExpress: '통근급행', CommuterSemiExpress: '통근준급', SectionExpress: '구간급행', SectionSemiExpress: '구간준급', AirportRapidLimitedExpress: '에어포트 쾌특', AccessExpress: '액세스 특급', RapidLimitedExpress: '쾌속특급', Liner: '라이너', SpecialRapid: '특별쾌속', CommuterLimitedExpress: '통근특급', THLiner: 'TH라이너', FLiner: 'F라이너', SLiner: 'S라이너', MorningExpress: '모닝 익스프레스' };
  // ODPT 노선 → 한글 이름 (jp-rail.json 의 같은 노선 찾기)
  function liveName(l) {
    if (G) {
      const pre = (OP[l.op] || [])[1] || '', ja = l.ja.replace(/（.*?）|\(.*?\)/g, '');
      const hit = G.L.find(x => x.n.startsWith(pre) && x.n.replace(/（.*?）|\(.*?\)/g, '').endsWith(ja)) || G.L.find(x => x.n.includes(ja));
      if (hit) return lineName(hit).replace(/^(JR|도에이|도쿄메트로) /, (OP[l.op] || [''])[0] + ' ');
    }
    return l.en || l.ja;
  }
  const stKo = t => { const s = G && G.byName.get(String(t.ja || '').replace(/[（(].*$/, '')); return s && s.k ? s.k : (t.en || t.ja); };
  // 다른 회사 노선으로 이어 가는 열차의 행선 (ODPT 역 ID 끝 → 한글)
  const DEST = { KeiseiNarita: '게이세이나리타', NaritaAirportTerminal1: '나리타공항', NaritaAirportTerminal2and3: '나리타공항 제2·3터미널', ImbaNihonIdai: '인바니혼이다이', KeiseiTakasago: '게이세이타카사고', Aoto: '아오토', KeiseiSakura: '게이세이사쿠라', ShibayamaChiyoda: '시바야마치요다', HanedaAirportTerminal1and2: '하네다공항 제1·2터미널', HanedaAirportTerminal3: '하네다공항 제3터미널', MisakiGuchi: '미사키구치', Misakiguchi: '미사키구치', KeikyuKurihama: '게이큐쿠리하마', ZushiHayama: '즈시·하야마', KanagawaShimmachi: '가나가와신마치', KeikyuKamata: '게이큐카마타', Shinagawa: '시나가와', Hiyoshi: '히요시', ShinYokohama: '신요코하마', Musashikosugi: '무사시코스기', Shonandai: '쇼난다이', Ebina: '에비나', Hashimoto: '하시모토', Sasazuka: '사사즈카', KeioTamaCenter: '게이오타마센터', Takaosanguchi: '다카오산구치', Chofu: '조후', Wakoshi: '와코시', Shinkiba: '신키바', Oshiage: '오시아게', Nishimagome: '니시마고메' };
  const camel = id => { const k = String(id || '').split('.').pop(); return DEST[k] || k.replace(/([a-z])([A-Z])/g, '$1 $2'); };
  function infoKo(t) {
    const s = String(t || '');
    if (!s) return { ic: '✅', txt: '평소대로 운행' };
    if (/見合わせ/.test(s)) return { ic: '⛔', txt: /一部|間で/.test(s) ? '일부 구간 운행 중지' : '운행 중지' };
    if (/遅延はありません|平常|通常/.test(s)) return { ic: '✅', txt: '평소대로 운행 (15분 넘는 지연 없음)' };
    if (/運転再開|再開/.test(s)) return { ic: '🔄', txt: '운행 재개' };
    if (/遅れ|遅延/.test(s)) return { ic: '⚠️', txt: '지연' };
    if (/運休/.test(s)) return { ic: '⛔', txt: '운휴' };
    return { ic: 'ℹ️', txt: '운행 안내' };
  }
  let liveTimer = 0;
  function stopLive() { clearInterval(liveTimer); liveTimer = 0; }
  async function viewLive(content, id) {
    const my = ++tok; stopLive();
    content.innerHTML = shell('live', '<div class="loading">일본 전철 불러오는 중…</div>');
    let L, I;
    try { [L, I] = await Promise.all([api('/lines'), api('/info').catch(() => ({ info: [] })), loadGraph().catch(() => null)]); }
    catch (e) { if (my === tok) content.innerHTML = shell('live', `<div class="empty">${esc(e.message)}</div>`); return; }
    if (my !== tok) return;
    const info = new Map((I.info || []).map(x => [x.r, x]));
    if (!id) {
      const byOp = {};
      L.lines.forEach(l => (byOp[l.op] = byOp[l.op] || []).push(l));
      content.innerHTML = shell('live', `
        ${L.key ? '' : '<div class="jp-keynote">지금은 <b>도에이(都営)</b> 노선만 보여요. 도쿄메트로·JR동일본 등은 ODPT 개발자 키를 넣으면 같이 나와요.</div>'}
        ${Object.entries(byOp).map(([op, ls]) => `<h3 class="jp-oph">${esc((OP[op] || [op])[0])}</h3><div class="jp-lines">${ls.map(l => {
          const f = info.get(l.id), k = infoKo(f && (f.status.ja || f.text.ja));
          return `<a class="jp-lcard" href="#/jp/live/${esc(l.id.split(':')[1])}" style="--lc:${esc(l.color || '#6b7684')}">
            <span class="jp-lc">${esc(l.code || '·')}</span><span class="jp-lt"><b>${esc(liveName(l))}</b><small lang="ja">${esc(l.ja)} · ${l.st.length}역</small></span>
            <span class="jp-inf" title="${esc(f ? f.text.ja : '')}">${k.ic}</span></a>`;
        }).join('')}</div>`).join('')}
        ${[...info.values()].filter(f => !/遅延はありません|平常/.test(f.text.ja || '') && f.text.ja).map(f => `<div class="jp-alert"><b>${infoKo(f.status.ja || f.text.ja).ic} ${esc(liveName(L.lines.find(l => l.id === f.r) || { ja: f.r, op: f.op, en: camel(f.r) }))}</b><p lang="ja">${esc(f.text.ja)}</p></div>`).join('')}`);
      return;
    }
    const line = L.lines.find(l => l.id === 'odpt.Railway:' + id);
    if (!line) { content.innerHTML = shell('live', '<div class="empty">없는 노선이에요. <a href="#/jp/live">노선 목록</a></div>'); return; }
    const f = info.get(line.id), k = infoKo(f && (f.status.ja || f.text.ja));
    content.innerHTML = shell('live', `
      <a class="jp-back" href="#/jp/live">‹ 노선 목록</a>
      <div class="jp-lhead" style="--lc:${esc(line.color || '#6b7684')}"><span class="jp-lc">${esc(line.code || '·')}</span><div><h3>${esc(liveName(line))}</h3><small lang="ja">${esc(line.ja)} · ${esc(line.en)}</small></div></div>
      <div class="jp-status">${k.ic} ${esc(k.txt)}${f && f.text.ja ? `<p lang="ja">${esc(f.text.ja)}</p>` : ''}</div>
      <div class="jp-board"><div class="loading">열차 위치 받는 중…</div></div>`);
    const board = $('.jp-board', content);
    const load = async () => {
      if (my !== tok || !document.body.contains(board)) { stopLive(); return; }
      try { const d = await api('/trains?r=' + encodeURIComponent(line.id)); if (my === tok) paintBoard(board, line, d); }
      catch (e) { if (my === tok) board.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    await load();
    liveTimer = setInterval(load, 20000);
  }
  function paintBoard(board, line, d) {
    if (d.needKey) { board.innerHTML = '<div class="empty">이 노선의 열차 위치는 ODPT 개발자 키가 있어야 받을 수 있어요.</div>'; return; }
    const idx = new Map(line.st.map((s, i) => [s.id, i]));
    const at = line.st.map(() => ({ up: [], dn: [] })), gap = line.st.map(() => ({ up: [], dn: [] }));
    let n = 0;
    for (const t of d.trains || []) {
      const a = idx.get(t.from), b = t.to ? idx.get(t.to) : null;
      if (a == null) continue;
      let down;
      if (b != null && b !== a) down = b > a; else down = t.dir === line.asc;
      const destId = (t.dest || [])[0], dIdx = idx.get(destId);
      const dest = dIdx != null ? stKo(line.st[dIdx]) : camel(destId);
      const chip = `<span class="jp-train${t.delay >= 60 ? ' late' : ''}" title="${esc(t.no)} ${esc(t.type)}"><b>${esc(t.no)}</b> <i class="jp-ty t-${esc(t.type)}">${esc(TYPE[t.type] || t.type)}</i> ${esc(dest)}행${t.delay >= 60 ? ` <em>+${Math.round(t.delay / 60)}분</em>` : ''}</span>`;
      if (b != null && b !== a) gap[Math.min(a, b)][down ? 'dn' : 'up'].push(chip);
      else at[a][down ? 'dn' : 'up'].push(chip);
      n++;
    }
    const first = stKo(line.st[0]), last = stKo(line.st[line.st.length - 1]);
    const late = (d.trains || []).filter(t => t.delay >= 60).length;
    board.innerHTML = `<div class="jp-bsum">열차 ${n}대${late ? ` · 지연 ${late}대` : ''} · ${d.at ? new Date(d.at).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : ''} 기준(일본 시각) · 20초마다 새로</div>
      <div class="jp-grid" style="--lc:${esc(line.color || '#6b7684')}">
        <div class="jp-gh"><span>▲ ${esc(first)} 방면</span><span></span><span>▼ ${esc(last)} 방면</span></div>
        ${line.st.map((s, i) => `
          <div class="jp-srow"><div class="jp-c up">${at[i].up.join('')}</div><div class="jp-sn"><i></i><b>${esc(stKo(s))}</b><small lang="ja">${esc(s.ja)}</small></div><div class="jp-c dn">${at[i].dn.join('')}</div></div>
          ${i < line.st.length - 1 ? `<div class="jp-grow"><div class="jp-c up">${gap[i].up.join('')}</div><div class="jp-sn gap"><i></i></div><div class="jp-c dn">${gap[i].dn.join('')}</div></div>` : ''}`).join('')}
      </div>`;
  }

  /* ---------- 라우터 ---------- */
  async function view(a, b) {
    const content = document.getElementById('content');
    if (window.Common && document.title) document.title = '일본 전철 · 덕질역';
    if (a === 'live') return viewLive(content, b);
    stopLive();
    return viewTrip(content);
  }
  window.Japan = { view, stop() { tok++; stopLive(); if (map) { map.remove(); map = null; } }, loadGraph, _find: (a, b, x = XFER) => { const A = searchStations(a)[0], B = searchStations(b)[0]; const r = route([{ s: A.st, min: 0 }], new Map([[B.st, 0]]), x); return r && toLegs(r).map(l => l.k === 'ride' ? lineName(G.L[l.li]) + ' ' + stName(l.st[0]) + '→' + stName(l.st[l.st.length - 1]) + ' ' + l.min + '분' : '걷기 ' + l.min).concat(['계 ' + Math.round(r.total)]); } };
})();
