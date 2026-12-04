/* ==========================================================
   bus.js — 경기버스 (#/bus) · 협력: 경기버스 한눈에 (https://ggbusweb.rest/)
   버스 번호·정류장 검색, 노선 상세(운행시간·지도·정류장과 차량 위치), 정류장 도착정보, 도착 예정 기록, 즐겨찾기
   데이터: Supabase Edge Function gg-bus (supabase/functions/gg-bus) → 경기도 버스정보(GBIS). 인증키는 서버에만 있어요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, K = window.Common;
  const { esc, alertBox } = K;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, timer = null, map = null;
  const PARTNER = 'https://ggbusweb.rest/';
  const BASE = () => (C.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/gg-bus';
  const LEAFLET = { css: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', js: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js' };

  /* ---------- 저장 (이 브라우저) ---------- */
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const FAV = 'deokjil_bus_fav', REC = 'deokjil_bus_recent', ROUTE_CACHE = 'deokjil_bus_routes';
  const favs = () => store.get(FAV, { routes: [], stations: [] });
  const isFav = (kind, id) => favs()[kind].some(x => x.id === id);
  function toggleFav(kind, item) {
    const f = favs(); const i = f[kind].findIndex(x => x.id === item.id);
    if (i >= 0) f[kind].splice(i, 1); else f[kind].unshift(item);
    f[kind] = f[kind].slice(0, 30); store.set(FAV, f); return i < 0;
  }
  const remember = r => { const m = store.get(ROUTE_CACHE, {}); m[r.id] = { id: r.id, number: r.number, type: r.type, start: r.start, end: r.end, region: r.region }; const keys = Object.keys(m); if (keys.length > 200) delete m[keys[0]]; store.set(ROUTE_CACHE, m); };
  const cachedRoute = id => store.get(ROUTE_CACHE, {})[id] || null;
  const addRecent = q => { const l = store.get(REC, []).filter(x => !(x.q === q.q && x.mode === q.mode)); l.unshift(q); store.set(REC, l.slice(0, 8)); };

  /* ---------- 서버 ---------- */
  async function api(path) {
    if (!C.supabaseUrl) throw new Error('경기버스 정보는 Supabase 서버를 연결해야 볼 수 있어요.');
    let r;
    try { r = await fetch(BASE() + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('경기버스 서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d) throw new Error(r.status === 404 ? '경기버스 서버가 아직 준비되지 않았어요.' : '경기버스 정보를 불러오지 못했어요.');
    if (!d.ok) throw new Error(d.message || '경기버스 정보를 불러오지 못했어요.');
    return d;
  }

  /* ---------- 모양 ---------- */
  function routeColor(type) {
    type = String(type || '');
    if (/직행좌석|광역급행/.test(type)) return '#D76556';
    if (/좌석형\s*시내버스/.test(type)) return '#2D78B8';
    if (/광역|직행|좌석/.test(type)) return '#D76556';
    if (/마을/.test(type)) return '#E39B39';
    return '#2B806A';
  }
  const TYPES = [['', '전체'], ['일반', '일반'], ['좌석', '좌석'], ['직행|광역', '직행·광역'], ['마을', '마을'], ['시외|공항|순환', '그 밖']];
  const crowdTxt = c => ({ 1: '😊 여유', 2: '🙂 보통', 3: '😣 혼잡', 4: '🥵 매우 혼잡' }[c] || '');
  const ago = iso => { const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000)); return s < 60 ? s + '초 전' : Math.round(s / 60) + '분 전'; };
  const routeChip = r => `<span class="gb-num" style="--rc:${routeColor(r.type)}">${esc(r.number)}</span>`;
  const notice = () => `<div class="gb-credit">🤝 이 기능은 <a href="${PARTNER}" target="_blank" rel="noopener">경기버스 한눈에</a>와 함께 만들었어요 · 자료: 경기도 버스정보(GBIS) 공공데이터</div>`;
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } if (map) { try { map.remove(); } catch (e) {} map = null; } };

  /* ---------- 홈: 검색 · 즐겨찾기 ---------- */
  const state = { mode: 'route', q: '', type: '' };
  async function viewHome() {
    X.setAddr('', '경기버스');
    const f = favs(), rec = store.get(REC, []);
    X.content.innerHTML = `<h2 class="page-title">🚌 경기버스 <small class="gb-sub">노선과 도착정보를 한눈에</small></h2>
      ${notice()}
      <div id="gbStatus"></div>
      <form class="gb-search panel raised" id="gbForm">
        <div class="tabs gb-mode"><button type="button" class="tab${state.mode === 'route' ? ' on' : ''}" data-mode="route">🚌 버스 번호</button><button type="button" class="tab${state.mode === 'station' ? ' on' : ''}" data-mode="station">🚏 정류장</button></div>
        <div class="row"><input class="input" name="q" maxlength="100" value="${esc(state.q)}" placeholder="${state.mode === 'route' ? '버스 번호 (예: 7770, M5107, 5100)' : '정류장 이름 또는 번호 (예: 수원역, 02150)'}" required><button class="btn primary" type="submit">검색</button></div>
        ${rec.length ? `<div class="gb-recent">최근 검색 ${rec.map(x => `<button type="button" class="chip" data-rq="${esc(x.q)}" data-rm="${esc(x.mode)}">${x.mode === 'route' ? '🚌' : '🚏'} ${esc(x.q)}</button>`).join('')} <button type="button" class="chip" id="gbRecClr">지우기</button></div>` : ''}
      </form>
      <div id="gbResult"></div>
      <div class="sub-title"><span>⭐ 나의 즐겨찾기</span></div>
      ${f.routes.length || f.stations.length ? `<div class="gb-favs">
        ${f.routes.map(r => `<a class="gb-card raised" href="#/bus/route/${esc(r.id)}">${routeChip(r)}<span><b>${esc(r.start)} ↔ ${esc(r.end)}</b><small>${esc(r.type)} · ${esc(r.region)}</small></span></a>`).join('')}
        ${f.stations.map(s => `<a class="gb-card raised" href="#/bus/station/${esc(s.id)}"><span class="gb-num" style="--rc:#555">🚏</span><span><b>${esc(s.name)}</b><small>${esc(s.shortId)} · ${esc(s.region)}</small></span></a>`).join('')}</div>`
        : '<div class="empty">노선이나 정류장의 ☆를 누르면 여기에 모여요.</div>'}
      <div class="sub-title"><span>ℹ️ 이용 안내</span></div>
      <div class="panel sunken gb-help"><p>• 차량 위치는 <b>정류장 순번 기준</b>이에요. GPS 실시간 좌표가 아니에요.</p><p>• 도착 예정 시간·잔여 좌석·혼잡도는 경기도 버스정보가 주는 값이고, 주지 않은 값은 추측하지 않아요.</p><p>• "도착 예정 기록"은 누군가 도착정보를 조회한 순간의 예정 정보를 모은 것이에요. 실제 도착 기록과 달라요.</p></div>`;
    X.content.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.mode = b.dataset.mode; viewHome(); });
    X.content.querySelectorAll('[data-rq]').forEach(b => b.onclick = () => { state.mode = b.dataset.rm; state.q = b.dataset.rq; viewHome().then(search); });
    const rc = $('#gbRecClr'); if (rc) rc.onclick = () => { store.set(REC, []); viewHome(); };
    $('#gbForm').onsubmit = e => { e.preventDefault(); state.q = e.target.q.value.trim(); if (state.q) { addRecent({ q: state.q, mode: state.mode }); search(); } };
    if (state.q && $('#gbResult').innerHTML === '') search();
    api('/status').then(s => { if (!(s.routeConfigured && s.arrivalConfigured)) $('#gbStatus').innerHTML = '<div class="msg info">🔧 경기버스 서버의 인증키를 준비하고 있어요. 곧 이용할 수 있어요.</div>'; })
      .catch(e => { $('#gbStatus').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; });
  }
  async function search() {
    const box = $('#gbResult'); if (!box) return;
    box.innerHTML = '<div class="loading">⏳ 찾는 중…</div>';
    try {
      if (state.mode === 'route') {
        const d = await api('/routes?keyword=' + encodeURIComponent(state.q));
        d.routes.forEach(remember);
        const paint = () => {
          const list = state.type ? d.routes.filter(r => new RegExp(state.type).test(r.type)) : d.routes;
          box.innerHTML = `<div class="gb-filter">${TYPES.map(([v, t]) => `<button type="button" class="chip${state.type === v ? ' on' : ''}" data-t="${esc(v)}">${t}</button>`).join('')}</div>
            ${list.length ? `<div class="gb-list">${list.map(r => `<div class="gb-card raised"><a class="gb-go" href="#/bus/route/${esc(r.id)}">${routeChip(r)}<span><b>${esc(r.start)} ↔ ${esc(r.end)}</b><small>${esc(r.type)} · ${esc(r.region)}</small></span></a>${favBtn('routes', r)}</div>`).join('')}</div>` : '<div class="empty">찾는 버스가 없어요.</div>'}`;
          box.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { state.type = b.dataset.t; paint(); });
          bindFav(box, d.routes);
        };
        paint();
      } else {
        const d = await api('/stations?keyword=' + encodeURIComponent(state.q));
        box.innerHTML = d.stations.length ? `<div class="gb-list">${d.stations.map(s => `<div class="gb-card raised"><a class="gb-go" href="#/bus/station/${esc(s.id)}?n=${encodeURIComponent(s.name)}"><span class="gb-num" style="--rc:#555">🚏</span><span><b>${esc(s.name)}</b><small>${esc(s.shortId)} · ${esc(s.region)}</small></span></a>${favBtn('stations', s)}</div>`).join('')}</div>` : '<div class="empty">찾는 정류장이 없어요.</div>';
        bindFav(box, d.stations);
      }
    } catch (e) { box.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
  }
  const favBtn = (kind, it) => `<button type="button" class="gb-star" data-fav="${kind}" data-id="${esc(it.id)}" aria-label="즐겨찾기" aria-pressed="${isFav(kind, it.id)}">${isFav(kind, it.id) ? '★' : '☆'}</button>`;
  function bindFav(box, items) {
    box.querySelectorAll('[data-fav]').forEach(b => b.onclick = e => {
      e.preventDefault(); const it = items.find(x => x.id === b.dataset.id); if (!it) return;
      const on = toggleFav(b.dataset.fav, it); b.textContent = on ? '★' : '☆'; b.setAttribute('aria-pressed', on);
    });
  }

  /* ---------- 노선 상세 ---------- */
  async function viewRoute(id, focusStation) {
    const r = cachedRoute(id) || { id, number: '노선', type: '', start: '', end: '', region: '' };
    X.setAddr('', r.number + '번 버스');
    X.content.innerHTML = `<p><a class="btn sm" href="#/bus">← 경기버스</a></p>
      <div class="gb-head" style="--rc:${routeColor(r.type)}">${routeChip(r)}<div><h2 class="page-title" style="margin:0">${esc(r.start)} ↔ ${esc(r.end)}</h2><small>${esc(r.type)} · ${esc(r.region)}</small></div>${favBtn('routes', r)}</div>
      <div id="gbSched" class="panel raised"><div class="loading">⏳ 운행시간 확인 중…</div></div>
      <div class="sub-title"><span>🗺 노선 지도</span><button class="btn sm" type="button" id="gbRefresh">🔄 차량 새로고침</button></div>
      <div id="gbMap" class="gb-map"></div>
      <div class="sub-title"><span>🚏 정류장과 차량 위치</span><small id="gbUpd"></small></div>
      <div id="gbArr"></div>
      <div id="gbStops"><div class="loading">⏳ 정류장 목록 확인 중…</div></div>
      ${notice()}`;
    bindFav(X.content, [r]);
    let stations = [], vehicles = [];
    const drawStops = () => {
      const at = new Map(); vehicles.forEach(v => { if (v.stationOrder != null) at.set(v.stationOrder, (at.get(v.stationOrder) || []).concat(v)); });
      $('#gbStops').innerHTML = stations.length ? `<ol class="gb-stops" style="--rc:${routeColor(r.type)}">${stations.map(s => {
        const vs = at.get(s.order) || [];
        return `<li class="${s.turn ? 'turn' : ''}${vs.length ? ' has-bus' : ''}${focusStation === s.id ? ' focus' : ''}"><button type="button" data-st="${esc(s.id)}" data-ord="${s.order}"><b>${esc(s.name)}</b>${s.nonStop ? ' <small class="gb-tag">무정차</small>' : ''}${s.turn ? ' <small class="gb-tag">회차</small>' : ''}<small>${esc(s.shortId)}</small></button>
          ${vs.map(v => `<span class="gb-bus" title="${esc(v.model || '')}">🚌 ${esc(v.plate.slice(-4))}${v.lowFloor ? ' ♿' : ''}${v.remainingSeat != null ? ` · ${v.remainingSeat}석` : ''}</span>`).join('')}</li>`;
      }).join('')}</ol>` : '<div class="empty">제공된 정류장 정보가 없어요.</div>';
      $('#gbStops').querySelectorAll('[data-st]').forEach(b => b.onclick = () => showArrival(r, stations.find(s => s.id === b.dataset.st)));
      drawMapLayer();
    };
    let layer = null;
    const drawMapLayer = () => {
      if (!map || !window.L) return;
      if (layer) layer.remove(); layer = L.layerGroup().addTo(map);
      stations.forEach(s => { if (s.lat != null) L.circleMarker([s.lat, s.lng], { radius: 4, color: routeColor(r.type), weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(s.name).on('click', () => showArrival(r, s)).addTo(layer); });
      vehicles.forEach(v => { const s = stations.find(x => x.order === v.stationOrder); if (s && s.lat != null) L.marker([s.lat, s.lng], { icon: L.divIcon({ className: 'gb-pin', html: '🚌', iconSize: [22, 22] }) }).bindTooltip(`${v.plate}${v.model ? ' · ' + v.model : ''}`).addTo(layer); });
    };
    const loadVehicles = async () => {
      try { const d = await api(`/routes/${id}/vehicles`); vehicles = d.vehicles; $('#gbUpd').textContent = `운행 ${vehicles.length}대 · ${ago(d.updatedAt)} 기준 (정류장 순번 기준 위치)`; drawStops(); }
      catch (e) { $('#gbUpd').textContent = '⚠ ' + e.message; }
    };
    $('#gbRefresh').onclick = loadVehicles;
    api(`/routes/${id}/info`).then(d => {
      const s = d.schedule, row = (t, p) => `<tr><th>${t}</th><td>${p.upFirst || '-'} ~ ${p.upLast || '-'}</td><td>${p.downFirst || '-'} ~ ${p.downLast || '-'}</td></tr>`;
      $('#gbSched').innerHTML = `<table class="tbl gb-sched"><thead><tr><th>운행일</th><th>기점 첫차~막차</th><th>종점 첫차~막차</th></tr></thead><tbody>${row('평일', s.weekday)}${row('토요일', s.saturday)}${row('일요일', s.sunday)}${row('공휴일', s.holiday)}</tbody></table>
        ${s.weekdayIntervalMin || s.weekdayIntervalMax ? `<div class="hint">평일 배차간격: 출퇴근 ${s.weekdayIntervalMin ?? '-'}분 · 평시 ${s.weekdayIntervalMax ?? '-'}분</div>` : ''}`;
    }).catch(e => { $('#gbSched').innerHTML = `<div class="hint">운행시간: ${esc(e.message)}</div>`; });
    try { stations = (await api(`/routes/${id}/stations`)).stations; drawStops(); }
    catch (e) { $('#gbStops').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    loadMap(id, r).then(drawMapLayer).catch(e => { const m = $('#gbMap'); if (m) m.innerHTML = `<div class="hint" style="padding:12px">지도를 불러오지 못했어요: ${esc(e.message)} 정류장 목록으로 확인해 주세요.</div>`; });
    await loadVehicles();
    const f = stations.find(s => s.id === focusStation); if (f) showArrival(r, f);
    timer = setInterval(() => { if (!document.hidden && $('#gbStops')) loadVehicles(); }, 30000);
  }
  async function loadMap(id, r) {
    const add = (tag, attrs) => new Promise((ok, no) => { const el = document.createElement(tag); Object.assign(el, attrs); el.onload = ok; el.onerror = () => no(new Error('지도 라이브러리를 불러오지 못했어요.')); document.head.appendChild(el); });
    if (!window.L) { await add('link', { rel: 'stylesheet', href: LEAFLET.css }); await add('script', { src: LEAFLET.js }); }
    const box = $('#gbMap'); if (!box) return;
    const pts = (await api(`/routes/${id}/line`)).points;
    map = L.map(box, { scrollWheelZoom: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    if (pts.length) { const line = L.polyline(pts.map(p => [p.lat, p.lng]), { color: routeColor(r.type), weight: 5, opacity: .85 }).addTo(map); map.fitBounds(line.getBounds(), { padding: [20, 20] }); }
    else map.setView([37.41, 127.25], 10);
  }

  /* ---------- 정류장 도착정보 ---------- */
  async function showArrival(r, s) {
    const box = $('#gbArr'); if (!box || !s) return;
    box.innerHTML = `<div class="panel raised gb-arr"><div class="loading">⏳ ${esc(s.name)} 도착정보 확인 중…</div></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const veh = (v, i) => !v ? '' : `<div class="gb-veh"><b>${i}번째</b> ${v.predictMinutes != null ? `<span class="gb-min">${v.predictMinutes}분</span>` : '<span class="gb-min">-</span>'} ${v.locationBefore != null ? `<small>${v.locationBefore}정류장 전</small>` : ''}
      <div><small>${esc(v.plate)}${v.model ? ' · ' + esc(v.model) : ''}${v.vehicleType ? ' · ' + esc(v.vehicleType) : ''}${v.remainingSeat != null ? ` · 잔여 ${v.remainingSeat}석` : ''}${v.crowded ? ' · ' + crowdTxt(v.crowded) : ''}${v.tagless ? ' · 태그리스' : ''}</small></div></div>`;
    try {
      const d = await api(`/routes/${r.id}/stations/${s.id}/arrivals?order=${s.order}`);
      const a = d.arrival;
      box.innerHTML = `<div class="panel raised gb-arr"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>🚏 ${esc(s.name)} <small>${esc(s.shortId)}</small></b><span><button class="btn sm" type="button" data-hist>🧾 도착 예정 기록</button> <a class="btn sm" href="#/bus/station/${esc(s.id)}?n=${encodeURIComponent(s.name)}">다른 노선</a></span></div>
        ${a ? `<div class="hint">${esc(a.status)}${a.destination && a.destination !== '정보 없음' ? ' · ' + esc(a.destination) + ' 방면' : ''} · ${ago(d.updatedAt)} 기준</div>${veh(a.first, 1)}${veh(a.second, 2)}${!a.first && !a.second ? '<div class="empty">현재 도착 예정 차량이 없어요.</div>' : ''}` : '<div class="empty">현재 도착 예정 차량이 없어요.</div>'}
        <div id="gbHist"></div></div>`;
      box.querySelector('[data-hist]').onclick = async () => {
        const h = $('#gbHist'); h.innerHTML = '<div class="loading">⏳ 수집 기록 확인 중…</div>';
        try {
          const d2 = await api(`/routes/${r.id}/stations/${s.id}/arrivals/history?order=${s.order}&days=7`);
          h.innerHTML = d2.history.length ? `<div class="hint">최근 7일 동안 조회된 순간의 <b>도착 예정</b> 정보예요. 실제 도착 기록이 아니에요.</div><table class="tbl"><thead><tr><th>조회 시각</th><th>1번째</th><th>2번째</th></tr></thead><tbody>${d2.history.slice(0, 50).map(x => `<tr><td>${new Date(x.observedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${x.first ? `${x.first.predictMinutes ?? '-'}분 · ${esc(String(x.first.plate).slice(-4))}` : '-'}</td><td>${x.second ? `${x.second.predictMinutes ?? '-'}분 · ${esc(String(x.second.plate).slice(-4))}` : '-'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">아직 수집된 기록이 없어요.</div>';
        } catch (e) { h.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
      };
    } catch (e) { box.innerHTML = `<div class="panel raised gb-arr"><div class="msg err">⚠ ${esc(e.message)}</div></div>`; }
  }

  /* ---------- 정류장 상세: 지나가는 노선 ---------- */
  async function viewStation(id, name) {
    X.setAddr('', (name || '정류장') + ' 정류장');
    const st = favs().stations.find(s => s.id === id) || { id, name: name || '정류장', shortId: '', region: '' };
    X.content.innerHTML = `<p><a class="btn sm" href="#/bus">← 경기버스</a></p>
      <div class="gb-head"><span class="gb-num" style="--rc:#555">🚏</span><div><h2 class="page-title" style="margin:0">${esc(st.name)}</h2><small>${esc(st.shortId)} ${esc(st.region)}</small></div>${favBtn('stations', st)}</div>
      <div class="sub-title"><span>🚌 이 정류장을 지나는 노선</span></div><div id="gbVia"><div class="loading">⏳ 경유 노선 확인 중…</div></div>${notice()}`;
    bindFav(X.content, [st]);
    try {
      const d = await api(`/stations/${id}/routes`);
      d.routes.forEach(r => { if (!cachedRoute(r.id)) remember(r); });
      $('#gbVia').innerHTML = d.routes.length ? `<div class="gb-list">${d.routes.map(r => `<a class="gb-card raised" href="#/bus/route/${esc(r.id)}/${esc(id)}">${routeChip(r)}<span><b>${esc(r.end)} 방면</b><small>${esc(r.type)} · ${esc(r.region)}</small></span></a>`).join('')}</div>` : '<div class="empty">경유 노선 정보가 없어요.</div>';
    } catch (e) { $('#gbVia').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
  }

  async function route(a, b, c) {
    stopTimer();
    if (a === 'route' && b) return viewRoute(b, c);
    if (a === 'station' && b) { const n = (location.hash.split('?n=')[1] || ''); return viewStation(b.split('?')[0], n ? decodeURIComponent(n) : ''); }
    return viewHome();
  }
  window.addEventListener('hashchange', () => { if (!/^#\/bus/.test(location.hash)) stopTimer(); });
  window.Bus = { init: ctx => { X = ctx; }, route };
})();
