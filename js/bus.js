/* ==========================================================
   bus.js — 수도권 버스 (#/bus) · 서울·경기·인천 통합 · 경기 협력: 수도권버스 한눈에 (https://ggbusweb.rest/)
   버스 번호·정류장 검색(세 지역 한꺼번에), 노선 상세(운행시간·지도·정류장과 차량 위치), 정류장 도착정보, 즐겨찾기
   데이터: Supabase Edge Function — 경기 gg-bus(GBIS) · 서울·인천 capital-bus(서울시 버스정보시스템, 인천광역시 버스정보). 인증키는 서버에만 있어요.
   노선·정류장 ID: 경기는 그대로(예전 즐겨찾기 유지), 서울은 "s:", 인천은 "i:" 를 앞에 붙여요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, K = window.Common;
  const { esc } = K;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, timer = null, map = null;
  const PARTNER = 'https://ggbusweb.rest/';
  const FN = { g: 'gg-bus', s: 'capital-bus/s', i: 'capital-bus/i' };
  const REG = { g: '경기', s: '서울', i: '인천' };
  const LEAFLET = { css: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', js: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js' };
  const regOf = id => /^[si]:/.test(String(id)) ? String(id)[0] : 'g';
  const rawId = id => /^[si]:/.test(String(id)) ? String(id).slice(2) : String(id);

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
  const remember = r => { const m = store.get(ROUTE_CACHE, {}); m[r.id] = { id: r.id, number: r.number, type: r.type, start: r.start, end: r.end, region: r.region }; const keys = Object.keys(m); if (keys.length > 300) delete m[keys[0]]; store.set(ROUTE_CACHE, m); };
  const cachedRoute = id => store.get(ROUTE_CACHE, {})[id] || null;
  const addRecent = q => { const l = store.get(REC, []).filter(x => !(x.q === q.q && x.mode === q.mode)); l.unshift(q); store.set(REC, l.slice(0, 8)); };

  /* ---------- 서버 ---------- */
  async function api(path, reg = 'g') {
    if (!C.supabaseUrl) throw new Error('버스 정보는 Supabase 서버를 연결해야 볼 수 있어요.');
    const name = REG[reg] + ' 버스';
    let r;
    try { r = await fetch((C.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/' + FN[reg] + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error(name + ' 서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d) throw new Error(r.status === 404 ? name + ' 서버가 아직 준비되지 않았어요.' : name + ' 정보를 불러오지 못했어요.');
    if (!d.ok) throw new Error(d.message || name + ' 정보를 불러오지 못했어요.');
    return d;
  }

  /* ---------- 모양 ---------- */
  function routeColor(type) {
    type = String(type || '');
    if (/공항|리무진/.test(type)) return '#00A0E9';
    if (/간선/.test(type)) return '#3D5BAB';
    if (/지선/.test(type)) return '#5BB025';
    if (/순환/.test(type)) return '#F2B70A';
    if (/직행좌석|광역급행/.test(type)) return '#D76556';
    if (/좌석형\s*시내버스/.test(type)) return '#2D78B8';
    if (/광역|직행|좌석/.test(type)) return '#D76556';
    if (/마을/.test(type)) return '#E39B39';
    return '#2B806A';
  }
  const TYPES = [['', '전체'], ['간선', '간선'], ['지선|일반', '지선·일반'], ['좌석', '좌석'], ['직행|광역', '직행·광역'], ['마을', '마을'], ['시외|공항|리무진|순환', '그 밖']];
  const crowdTxt = c => ({ 1: '😊 여유', 2: '🙂 보통', 3: '😣 혼잡', 4: '🥵 매우 혼잡' }[c] || '');
  const ago = iso => { const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000)); return s < 60 ? s + '초 전' : Math.round(s / 60) + '분 전'; };
  const routeChip = r => `<span class="gb-num" style="--rc:${routeColor(r.type)}">${esc(r.number)}</span>`;
  const regBadge = id => { const g = regOf(id); return `<i class="gb-reg ${g}">${REG[g]}</i>`; };
  const SRC = {
    g: `경기: 경기도 버스정보(GBIS) · 🤝 <a href="${PARTNER}" target="_blank" rel="noopener">수도권버스 한눈에</a>와 함께 만들었어요`,
    s: '서울: 서울특별시 버스정보시스템(TOPIS)',
    i: '인천: 인천광역시 버스정보',
  };
  const notice = regs => `<div class="gb-credit">자료 — ${(regs || ['s', 'g', 'i']).map(g => SRC[g]).join(' · ')} (공공데이터포털)</div>`;
  const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } if (map) { try { map.remove(); } catch (e) {} map = null; } };
  const sub = r => { const ty = String(r.type || '').replace(/^(서울|인천)\s+/, ''), rg = String(r.region || '').replace(/^(서울|인천|경기)\s*/, ''); return esc(ty) + (rg ? ' · ' + esc(rg) : ''); };

  /* ---------- 홈: 검색 · 즐겨찾기 ---------- */
  const state = { mode: 'route', q: '', type: '', reg: '' };
  async function viewHome() {
    X.setAddr('', '수도권 버스');
    const f = favs(), rec = store.get(REC, []);
    X.content.innerHTML = `<h2 class="page-title">🚌 수도권 버스 <small class="gb-sub">서울·경기·인천 노선과 도착정보를 한눈에</small></h2>
      <div id="gbStatus"></div>
      <form class="gb-search panel raised" id="gbForm">
        <div class="tabs gb-mode"><button type="button" class="tab${state.mode === 'route' ? ' on' : ''}" data-mode="route">🚌 버스 번호</button><button type="button" class="tab${state.mode === 'station' ? ' on' : ''}" data-mode="station">🚏 정류장</button></div>
        <div class="row"><input class="input" name="q" maxlength="30" value="${esc(state.q)}" placeholder="${state.mode === 'route' ? '버스 번호 (예: 472, 7770, M6405, 1400)' : '정류장 이름 (예: 강남역, 수원역, 부평역)'}" required><button class="btn primary" type="submit">검색</button></div>
        ${rec.length ? `<div class="gb-recent">최근 검색 ${rec.map(x => `<button type="button" class="chip" data-rq="${esc(x.q)}" data-rm="${esc(x.mode)}">${x.mode === 'route' ? '🚌' : '🚏'} ${esc(x.q)}</button>`).join('')} <button type="button" class="chip" id="gbRecClr">지우기</button></div>` : ''}
      </form>
      <div id="gbResult"></div>
      <div class="sub-title"><span>⭐ 나의 즐겨찾기</span></div>
      ${f.routes.length || f.stations.length ? `<div class="gb-favs">
        ${f.routes.map(r => `<a class="gb-card raised" href="#/bus/route/${esc(r.id)}">${routeChip(r)}<span><b>${esc(r.start)} ↔ ${esc(r.end)}</b><small>${regBadge(r.id)} ${sub(r)}</small></span></a>`).join('')}
        ${f.stations.map(s => `<a class="gb-card raised" href="#/bus/station/${esc(s.id)}?n=${encodeURIComponent(s.name)}"><span class="gb-num" style="--rc:#555">🚏</span><span><b>${esc(s.name)}</b><small>${regBadge(s.id)} ${esc(s.shortId)}${s.region && s.region !== REG[regOf(s.id)] ? ' · ' + esc(String(s.region).replace(/^(서울|인천|경기)\s*/, '')) : ''}</small></span></a>`).join('')}</div>`
        : '<div class="empty">노선이나 정류장의 ☆를 누르면 여기에 모여요.</div>'}
      <div class="sub-title"><span>ℹ️ 이용 안내</span></div>
      <div class="panel sunken gb-help"><p>• 서울·경기·인천 버스를 한 번에 찾아요. 지역마다 자료를 주는 곳이 달라 보이는 정보가 조금씩 달라요.</p><p>• 경기·인천 차량 위치는 <b>정류장 순번 기준</b>이고, 서울은 GPS 위치를 지도에 같이 보여 줘요.</p><p>• 도착 예정 시간·잔여 좌석·혼잡도는 각 지역 버스정보가 주는 값이고, 주지 않은 값은 추측하지 않아요.</p><p>• 서울·인천 정보는 여러 사람이 같이 보도록 20초 정도 저장해 두고 보여 줘요.</p></div>
      ${notice()}`;
    X.content.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.mode = b.dataset.mode; viewHome(); });
    X.content.querySelectorAll('[data-rq]').forEach(b => b.onclick = () => { state.mode = b.dataset.rm; state.q = b.dataset.rq; viewHome().then(search); });
    const rc = $('#gbRecClr'); if (rc) rc.onclick = () => { store.set(REC, []); viewHome(); };
    $('#gbForm').onsubmit = e => { e.preventDefault(); state.q = e.target.q.value.trim(); state.reg = ''; state.type = ''; if (state.q) { addRecent({ q: state.q, mode: state.mode }); search(); } };
    if (state.q && $('#gbResult').innerHTML === '') search();
    Promise.allSettled([api('/status', 'g'), api('/status', 's')]).then(([g, s]) => {
      const off = [];
      if (g.status !== 'fulfilled' || !(g.value.routeConfigured && g.value.arrivalConfigured)) off.push('경기');
      if (s.status !== 'fulfilled' || !s.value.configured) off.push('서울·인천');
      const el = $('#gbStatus'); if (el && off.length) el.innerHTML = `<div class="msg info">🔧 ${off.join(', ')} 버스 서버를 준비하고 있어요. 곧 이용할 수 있어요.</div>`;
    });
  }
  /* 세 지역을 한꺼번에 찾고, 되는 지역부터 보여 줘요 */
  async function searchAll(path, field) {
    const regs = ['s', 'g', 'i'];
    const res = await Promise.allSettled(regs.map(g => api(path, g)));
    const items = [], errs = [];
    res.forEach((x, k) => { if (x.status === 'fulfilled') items.push(...(x.value[field] || []).map(it => ({ ...it, region: it.region || REG[regs[k]] }))); else errs.push(REG[regs[k]] + ': ' + x.reason.message); });
    return { items, errs };
  }
  async function search() {
    const box = $('#gbResult'); if (!box) return;
    box.innerHTML = '<div class="loading">⏳ 서울·경기·인천에서 찾는 중…</div>';
    const q = state.q;
    const errHtml = errs => errs.length ? `<div class="hint gb-errs">⚠ ${errs.map(esc).join(' · ')}</div>` : '';
    const regChips = list => `<div class="gb-filter">${[['', '전체'], ['s', '서울'], ['g', '경기'], ['i', '인천']].map(([v, t]) => `<button type="button" class="chip${state.reg === v ? ' on' : ''}" data-reg="${v}">${t}${v ? ` <small>${list.filter(x => regOf(x.id) === v).length}</small>` : ''}</button>`).join('')}</div>`;
    try {
      if (state.mode === 'route') {
        const { items, errs } = await searchAll('/routes?keyword=' + encodeURIComponent(q), 'routes');
        if (q !== state.q) return;
        // 경기(GBIS)가 함께 주는 서울·인천 노선은 그 지역 자료가 있으면 빼요
        const own = new Set(items.filter(r => regOf(r.id) !== 'g').map(r => regOf(r.id) + r.number));
        const list0 = items.filter(r => !(regOf(r.id) === 'g' && /^(서울|인천)/.test(r.region || '') && own.has((/^서울/.test(r.region) ? 's' : 'i') + r.number)));
        const exact = r => (r.number === q ? 0 : String(r.number).startsWith(q) ? 1 : 2);
        list0.sort((a, b) => exact(a) - exact(b) || String(a.number).length - String(b.number).length || String(a.number).localeCompare(String(b.number), 'ko'));
        list0.forEach(remember);
        const paint = () => {
          const list = list0.filter(r => (!state.reg || regOf(r.id) === state.reg) && (!state.type || new RegExp(state.type).test(r.type)));
          box.innerHTML = `${regChips(list0)}<div class="gb-filter">${TYPES.map(([v, t]) => `<button type="button" class="chip${state.type === v ? ' on' : ''}" data-t="${esc(v)}">${t}</button>`).join('')}</div>${errHtml(errs)}
            ${list.length ? `<div class="gb-list">${list.map(r => `<div class="gb-card raised"><a class="gb-go" href="#/bus/route/${esc(r.id)}">${routeChip(r)}<span><b>${esc(r.start)} ↔ ${esc(r.end)}</b><small>${regBadge(r.id)} ${sub(r)}</small></span></a>${favBtn('routes', r)}</div>`).join('')}</div>` : '<div class="empty">찾는 버스가 없어요.</div>'}`;
          box.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { state.type = b.dataset.t; paint(); });
          box.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => { state.reg = b.dataset.reg; paint(); });
          bindFav(box, list0);
        };
        paint();
      } else {
        const { items, errs } = await searchAll('/stations?keyword=' + encodeURIComponent(q), 'stations');
        if (q !== state.q) return;
        const paint = () => {
          const list = items.filter(s => !state.reg || regOf(s.id) === state.reg);
          box.innerHTML = `${regChips(items)}${errHtml(errs)}${list.length ? `<div class="gb-list">${list.map(s => `<div class="gb-card raised"><a class="gb-go" href="#/bus/station/${esc(s.id)}?n=${encodeURIComponent(s.name)}"><span class="gb-num" style="--rc:#555">🚏</span><span><b>${esc(s.name)}</b><small>${regBadge(s.id)} ${esc(s.shortId)}${s.region && s.region !== REG[regOf(s.id)] ? ' · ' + esc(String(s.region).replace(/^(서울|인천|경기)\s*/, '')) : ''}</small></span></a>${favBtn('stations', s)}</div>`).join('')}</div>` : '<div class="empty">찾는 정류장이 없어요.</div>'}`;
          box.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => { state.reg = b.dataset.reg; paint(); });
          bindFav(box, items);
        };
        paint();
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
  /* 정류장 페이지 ID: 경기는 정류소 ID, 서울은 정류소 번호(arsId), 인천은 정류소 ID */
  const stationPageId = (reg, s) => reg === 's' ? (/^\d{5}$/.test(s.shortId) ? 's:' + s.shortId : null) : reg === 'i' ? 'i:' + s.id : s.id;
  async function viewRoute(id, focusStation) {
    const reg = regOf(id), rid = rawId(id);
    const r = cachedRoute(id) || { id, number: '노선', type: '', start: '', end: '', region: REG[reg] };
    X.setAddr('', r.number + '번 버스');
    X.content.innerHTML = `<p><a class="btn sm" href="#/bus">← 수도권 버스</a></p>
      <div class="gb-head" style="--rc:${routeColor(r.type)}">${routeChip(r)}<div><h2 class="page-title" style="margin:0">${esc(r.start)} ↔ ${esc(r.end)}</h2><small>${regBadge(id)} ${sub(r)}</small></div>${favBtn('routes', r)}</div>
      <div id="gbSched" class="panel raised"><div class="loading">⏳ 운행시간 확인 중…</div></div>
      <div class="sub-title"><span>🗺 노선 지도</span><button class="btn sm" type="button" id="gbRefresh">🔄 차량 새로고침</button></div>
      <div id="gbMap" class="gb-map"></div>
      <div class="sub-title"><span>🚏 정류장과 차량 위치</span><small id="gbUpd"></small></div>
      <div id="gbArr"></div>
      <div id="gbStops"><div class="loading">⏳ 정류장 목록 확인 중…</div></div>
      ${notice([reg])}`;
    bindFav(X.content, [r]);
    let stations = [], vehicles = [];
    const focusOf = s => focusStation && (focusStation === s.id || focusStation === stationPageId(reg, s));
    const busTag = v => `<span class="gb-bus" title="${esc(v.model || '')}">🚌 ${esc(String(v.plate).slice(-4))}${v.lowFloor ? ' ♿' : ''}${v.remainingSeat != null ? ` · ${v.remainingSeat}석` : ''}${v.crowded ? ' · ' + crowdTxt(v.crowded).split(' ')[1] : ''}${v.lastBus ? ' · 막차' : ''}</span>`;
    const drawStops = () => {
      const at = new Map(); vehicles.forEach(v => { if (v.stationOrder != null) at.set(v.stationOrder, (at.get(v.stationOrder) || []).concat(v)); });
      $('#gbStops').innerHTML = stations.length ? `<ol class="gb-stops" style="--rc:${routeColor(r.type)}">${stations.map(s => {
        const vs = at.get(s.order) || [];
        return `<li class="${s.turn ? 'turn' : ''}${vs.length ? ' has-bus' : ''}${focusOf(s) ? ' focus' : ''}"><button type="button" data-st="${esc(s.id)}" data-ord="${s.order}"><b>${esc(s.name)}</b>${s.nonStop ? ' <small class="gb-tag">무정차</small>' : ''}${s.turn ? ' <small class="gb-tag">회차</small>' : ''}<small>${esc(s.shortId)}</small></button>
          ${vs.map(busTag).join('')}</li>`;
      }).join('')}</ol>` : '<div class="empty">제공된 정류장 정보가 없어요.</div>';
      $('#gbStops').querySelectorAll('[data-st]').forEach(b => b.onclick = () => showArrival(r, stations.find(s => s.id === b.dataset.st && String(s.order) === b.dataset.ord)));
      drawMapLayer();
    };
    let layer = null;
    const drawMapLayer = () => {
      if (!map || !window.L) return;
      if (layer) layer.remove(); layer = L.layerGroup().addTo(map);
      stations.forEach(s => { if (s.lat != null) L.circleMarker([s.lat, s.lng], { radius: 4, color: routeColor(r.type), weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(s.name).on('click', () => showArrival(r, s)).addTo(layer); });
      vehicles.forEach(v => {
        const s = stations.find(x => x.order === v.stationOrder);
        const ll = v.lat != null && v.lng != null ? [v.lat, v.lng] : s && s.lat != null ? [s.lat, s.lng] : null;
        if (ll) L.marker(ll, { icon: L.divIcon({ className: 'gb-pin', html: '🚌', iconSize: [22, 22] }) }).bindTooltip(`${v.plate}${v.model ? ' · ' + v.model : ''}${v.vehicleType ? ' · ' + v.vehicleType : ''}`).addTo(layer);
      });
    };
    const loadVehicles = async () => {
      try { const d = await api(`/routes/${rid}/vehicles`, reg); vehicles = d.vehicles; $('#gbUpd').textContent = `운행 ${vehicles.length}대 · ${ago(d.updatedAt)} 기준${reg === 's' ? '' : ' (정류장 순번 기준 위치)'}`; drawStops(); }
      catch (e) { $('#gbUpd').textContent = '⚠ ' + e.message; }
    };
    $('#gbRefresh').onclick = loadVehicles;
    api(`/routes/${rid}/info`, reg).then(d => {
      const s = d.schedule;
      if (s.route && !cachedRoute(id)) { remember({ id, ...s.route, region: s.route.region || REG[reg] }); }
      if (s.today) {
        $('#gbSched').innerHTML = `<table class="tbl gb-sched"><thead><tr><th>첫차</th><th>막차</th><th>배차간격</th></tr></thead><tbody><tr><td>${s.today.upFirst || '-'}</td><td>${s.today.upLast || '-'}</td><td>${s.weekdayIntervalMin != null ? s.weekdayIntervalMin + (s.weekdayIntervalMax && s.weekdayIntervalMax !== s.weekdayIntervalMin ? '~' + s.weekdayIntervalMax : '') + '분' : '-'}</td></tr></tbody></table>
          <div class="hint">${reg === 's' ? '오늘 기준 기점 출발 첫차·막차예요.' : '기점 출발 첫차·막차예요.'}${s.turn ? ' 회차: ' + esc(s.turn) : ''}${s.length ? ` · 노선 길이 ${s.length >= 1000 ? (s.length / 1000).toFixed(1) + 'km' : s.length + 'km'}` : ''}${s.company ? ' · ' + esc(s.company) : ''}</div>`;
        return;
      }
      const row = (t, p) => `<tr><th>${t}</th><td>${p.upFirst || '-'} ~ ${p.upLast || '-'}</td><td>${p.downFirst || '-'} ~ ${p.downLast || '-'}</td></tr>`;
      $('#gbSched').innerHTML = `<table class="tbl gb-sched"><thead><tr><th>운행일</th><th>기점 첫차~막차</th><th>종점 첫차~막차</th></tr></thead><tbody>${row('평일', s.weekday)}${row('토요일', s.saturday)}${row('일요일', s.sunday)}${row('공휴일', s.holiday)}</tbody></table>
        ${s.weekdayIntervalMin || s.weekdayIntervalMax ? `<div class="hint">평일 배차간격: 출퇴근 ${s.weekdayIntervalMin ?? '-'}분 · 평시 ${s.weekdayIntervalMax ?? '-'}분</div>` : ''}`;
    }).catch(e => { $('#gbSched').innerHTML = `<div class="hint">운행시간: ${esc(e.message)}</div>`; });
    try { stations = (await api(`/routes/${rid}/stations`, reg)).stations; drawStops(); }
    catch (e) { $('#gbStops').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    loadMap(rid, reg, r).then(drawMapLayer).catch(e => { const m = $('#gbMap'); if (m) m.innerHTML = `<div class="hint" style="padding:12px">지도를 불러오지 못했어요: ${esc(e.message)} 정류장 목록으로 확인해 주세요.</div>`; });
    await loadVehicles();
    const f = stations.find(focusOf); if (f) showArrival(r, f);
    timer = setInterval(() => { if (!document.hidden && $('#gbStops')) loadVehicles(); }, 30000);
  }
  async function loadMap(rid, reg, r) {
    const add = (tag, attrs) => new Promise((ok, no) => { const el = document.createElement(tag); Object.assign(el, attrs); el.onload = ok; el.onerror = () => no(new Error('지도 라이브러리를 불러오지 못했어요.')); document.head.appendChild(el); });
    if (!window.L) { await add('link', { rel: 'stylesheet', href: LEAFLET.css }); await add('script', { src: LEAFLET.js }); }
    const box = $('#gbMap'); if (!box) return;
    const pts = (await api(`/routes/${rid}/line`, reg)).points;
    if (!$('#gbMap')) return;
    map = L.map(box, { scrollWheelZoom: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    if (pts.length) { const line = L.polyline(pts.map(p => [p.lat, p.lng]), { color: routeColor(r.type), weight: 5, opacity: .85 }).addTo(map); map.fitBounds(line.getBounds(), { padding: [20, 20] }); }
    else map.setView(reg === 's' ? [37.56, 126.98] : reg === 'i' ? [37.46, 126.7] : [37.41, 127.25], 11);
  }

  /* ---------- 도착정보 ---------- */
  const vehHtml = (v, i) => !v ? '' : `<div class="gb-veh"><b>${i}번째</b> ${v.predictMinutes != null ? `<span class="gb-min">${v.predictMinutes === 0 ? '곧 도착' : v.predictMinutes + '분'}</span>` : `<span class="gb-min">${esc(v.message || '-')}</span>`} ${v.locationBefore != null && v.predictMinutes !== 0 ? `<small>${v.locationBefore}정류장 전</small>` : ''}${v.lastBus ? ' <small class="gb-tag">막차</small>' : ''}${v.full ? ' <small class="gb-tag">만차</small>' : ''}
      <div><small>${esc(v.plate)}${v.model ? ' · ' + esc(v.model) : ''}${v.vehicleType ? ' · ' + esc(v.vehicleType) : ''}${v.remainingSeat != null ? ` · 잔여 ${v.remainingSeat}석` : ''}${v.crowded ? ' · ' + crowdTxt(v.crowded) : ''}${v.tagless ? ' · 태그리스' : ''}${v.stationName && v.stationName !== '정보 없음' ? ' · 지금 ' + esc(v.stationName) : ''}</small></div></div>`;
  async function showArrival(r, s) {
    const box = $('#gbArr'); if (!box || !s) return;
    const reg = regOf(r.id), rid = rawId(r.id), page = stationPageId(reg, s);
    box.innerHTML = `<div class="panel raised gb-arr"><div class="loading">⏳ ${esc(s.name)} 도착정보 확인 중…</div></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const d = await api(`/routes/${rid}/stations/${s.id}/arrivals?order=${s.order}`, reg);
      const a = d.arrival;
      box.innerHTML = `<div class="panel raised gb-arr"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>🚏 ${esc(s.name)} <small>${esc(s.shortId)}</small></b><span>${reg === 'g' ? '<button class="btn sm" type="button" data-hist>🧾 도착 예정 기록</button> ' : ''}${page ? `<a class="btn sm" href="#/bus/station/${esc(page)}?n=${encodeURIComponent(s.name)}">다른 노선</a>` : ''}</span></div>
        ${a ? `<div class="hint">${esc(a.status)}${a.destination && a.destination !== '정보 없음' ? ' · ' + esc(a.destination) + ' 방면' : ''} · ${ago(d.updatedAt)} 기준</div>${vehHtml(a.first, 1)}${vehHtml(a.second, 2)}${!a.first && !a.second ? '<div class="empty">현재 도착 예정 차량이 없어요.</div>' : ''}` : '<div class="empty">현재 도착 예정 차량이 없어요.</div>'}
        <div id="gbHist"></div></div>`;
      const hb = box.querySelector('[data-hist]');
      if (hb) hb.onclick = async () => {
        const h = $('#gbHist'); h.innerHTML = '<div class="loading">⏳ 수집 기록 확인 중…</div>';
        try {
          const d2 = await api(`/routes/${rid}/stations/${s.id}/arrivals/history?order=${s.order}&days=7`);
          h.innerHTML = d2.history.length ? `<div class="hint">최근 7일 동안 조회된 순간의 <b>도착 예정</b> 정보예요. 실제 도착 기록이 아니에요.</div><table class="tbl"><thead><tr><th>조회 시각</th><th>1번째</th><th>2번째</th></tr></thead><tbody>${d2.history.slice(0, 50).map(x => `<tr><td>${new Date(x.observedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${x.first ? `${x.first.predictMinutes ?? '-'}분 · ${esc(String(x.first.plate).slice(-4))}` : '-'}</td><td>${x.second ? `${x.second.predictMinutes ?? '-'}분 · ${esc(String(x.second.plate).slice(-4))}` : '-'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">아직 수집된 기록이 없어요.</div>';
        } catch (e) { h.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
      };
    } catch (e) { box.innerHTML = `<div class="panel raised gb-arr"><div class="msg err">⚠ ${esc(e.message)}</div></div>`; }
  }

  /* ---------- 정류장 상세: 도착정보(서울·인천) · 지나가는 노선 ---------- */
  async function viewStation(id, name) {
    const reg = regOf(id), sid = rawId(id);
    X.setAddr('', (name || '정류장') + ' 정류장');
    const st = favs().stations.find(s => s.id === id) || { id, name: name || '정류장', shortId: reg === 's' ? sid : '', region: REG[reg] };
    X.content.innerHTML = `<p><a class="btn sm" href="#/bus">← 수도권 버스</a></p>
      <div class="gb-head"><span class="gb-num" style="--rc:#555">🚏</span><div><h2 class="page-title" style="margin:0">${esc(st.name)}</h2><small>${regBadge(id)} ${esc(st.shortId)}${st.region && st.region !== REG[reg] ? ' · ' + esc(String(st.region).replace(/^(서울|인천|경기)\s*/, '')) : ''}</small></div>${favBtn('stations', st)}</div>
      ${reg !== 'g' ? '<div class="sub-title"><span>⏱ 도착 예정</span><small id="gbStUpd"></small></div><div id="gbStArr"><div class="loading">⏳ 도착정보 확인 중…</div></div>' : ''}
      <div class="sub-title"><span>🚌 이 정류장을 지나는 노선</span></div><div id="gbVia"><div class="loading">⏳ 경유 노선 확인 중…</div></div>${notice([reg])}`;
    bindFav(X.content, [st]);
    let via = [];
    const loadArr = async () => {
      const box = $('#gbStArr'); if (!box) return;
      try {
        const d = await api(`/stations/${sid}/arrivals`, reg);
        $('#gbStUpd').textContent = ago(d.updatedAt) + ' 기준' + (d.stale ? ' · 조회 한도로 예전 정보' : '');
        const rows = d.arrivals.map(a => ({ ...a, type: a.type || (via.find(v => v.id === a.routeId) || {}).type }));
        rows.forEach(a => { if (!cachedRoute(a.routeId)) remember({ id: a.routeId, number: a.number, type: a.type, start: '', end: a.destination, region: REG[reg] }); });
        box.innerHTML = rows.length ? `<div class="gb-starr">${rows.map(a => {
          const f = a.first, s2 = a.second;
          const tm = v => !v ? '' : v.predictMinutes != null ? (v.predictMinutes === 0 ? '곧 도착' : v.predictMinutes + '분') + (v.locationBefore ? ` <small>${v.locationBefore}전</small>` : '') : esc(v.message || '');
          return `<a class="gb-card raised" href="#/bus/route/${esc(a.routeId)}/${esc(id)}">${routeChip({ number: a.number, type: a.type })}<span class="gb-sa"><b>${esc(a.destination)} 방면</b><small>${f ? `<span class="gb-min sm">${tm(f)}</span>` : esc(a.message || '도착 예정 없음')}${s2 ? ` · 다음 ${tm(s2)}` : ''}${f && f.crowded ? ' · ' + crowdTxt(f.crowded) : ''}${f && f.remainingSeat != null ? ` · ${f.remainingSeat}석` : ''}${f && f.lastBus ? ' · <i class="gb-tag">막차</i>' : ''}</small></span></a>`;
        }).join('')}</div>` : '<div class="empty">지금 도착 예정인 버스가 없어요.</div>';
      } catch (e) { box.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    };
    try {
      const d = await api(`/stations/${sid}/routes`, reg);
      via = d.routes;
      via.forEach(r => { if (!cachedRoute(r.id)) remember(r); });
      $('#gbVia').innerHTML = via.length ? `<div class="gb-list">${via.map(r => `<a class="gb-card raised" href="#/bus/route/${esc(r.id)}/${esc(id)}">${routeChip(r)}<span><b>${esc(r.end)} 방면</b><small>${sub(r)}</small></span></a>`).join('')}</div>` : '<div class="empty">경유 노선 정보가 없어요.</div>';
    } catch (e) { $('#gbVia').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    if (reg !== 'g') { await loadArr(); timer = setInterval(() => { if (!document.hidden && $('#gbStArr')) loadArr(); }, 30000); }
  }

  async function route(a, b, c) {
    stopTimer();
    if (a === 'route' && b) return viewRoute(b, c ? c.split('?')[0] : c);
    if (a === 'station' && b) { const n = (location.hash.split('?n=')[1] || ''); return viewStation(b.split('?')[0], n ? decodeURIComponent(n) : ''); }
    return viewHome();
  }
  window.addEventListener('hashchange', () => { if (!/^#\/bus/.test(location.hash)) stopTimer(); });
  window.Bus = { init: ctx => { X = ctx; }, route };
})();
