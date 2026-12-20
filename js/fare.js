/* ==========================================================
   fare.js — 💳 길찾기 요금 어림 (window.Fare)
   · 수도권 통합환승: 이어 타는 버스·전철(갈아타기 4번까지)은 한 번에 셈
       기본운임 = 탄 것 중 가장 비싼 기본운임, 10km(광역버스가 끼면 30km) 넘으면 50km까지 5km마다·그 뒤 8km마다 +100원
       버스 한 대만 타면 거리와 상관없이 기본운임만(광역버스는 30km 넘으면 거리 요금)
       신분당선은 별도운임 +1,000원
   · 지방 도시철도: 같은 도시 안 갈아타기는 한 번 (부산은 10km 넘으면 2구간)
   · 간선열차: 정차역 좌표로 잰 거리 × 열차 종류별 km당 운임(일반실 어른 정상가, 서울–부산 KTX 59,800원에 맞춤), 최저 운임
   · 🚕 구간: 시내버스 1,500원으로 셈, 전철이 끊긴 시간(night)이면 택시 요금(기본 4,800원 1.6km + 131m마다 100원)
   모두 교통카드·어른 기준 어림 — 운임이 바뀌면 FARES 만 고치면 돼요.
   ========================================================== */
(function () {
  'use strict';
  const FARES = {
    sub: 1550,                       // 수도권 전철 기본(교통카드)
    bus: { trunk: 1500, branch: 1500, circle: 1400, village: 1200, wide: 3000, night: 2500, other: 1500 },
    shinbundang: 1000,               // 신분당선 별도운임
    local: { 부산: [1600, 1800], 대구: [1500], 대전: [1500], 동해선: [1550], 대경선: [1550] },
    train: { KTX: [143, 8400], 'KTX-이음': [135, 8400], 'ITX-새마을': [97, 4800], 'ITX-청춘': [105, 2600], '무궁화·ITX-마음': [65, 2600], 관광열차: [65, 2600], 교외선: [65, 2600], 열차: [65, 2600] },
    taxi: { base: 4800, baseM: 1600, step: 131, won: 100 },
    cityBus: 1500,
  };
  const R = Math.PI / 180;
  const dist = (a, b) => { if (!a || !b || a.lat == null || b.lat == null) return 0; const x = (b.lng - a.lng) * R * Math.cos((a.lat + b.lat) / 2 * R), y = (b.lat - a.lat) * R; return Math.sqrt(x * x + y * y) * 6371000; };
  const pt = n => n && n.ll ? { lat: n.ll[0], lng: n.ll[1] } : n;
  const along = list => { let s = 0; for (let i = 1; i < list.length; i++) s += dist(pt(list[i - 1]), pt(list[i])); return s; };
  const r100 = w => Math.round(w / 100) * 100;
  const won = w => w.toLocaleString('ko-KR') + '원';

  // 버스 종류 (trip.js busColor 와 같은 기준)
  //  서울 노선(노선 ID 1로 시작하는 9자리, 인천 16… 빼고·ID 없음)의 네 자리 번호는 9xxx만 광역, 나머지(3011·4425 등)는 지선
  const seoulRid = rid => !rid || (/^1\d{8}$/.test(String(rid)) && !/^16/.test(String(rid)));
  function busKind(nm, rid) {
    const n = String(nm || '').replace(/\s/g, '');
    if (/^N\d|^심야|^새벽/.test(n)) return 'night';
    if (/^(M|G|P)\d/.test(n) || (seoulRid(rid) ? /^9\d{3}$/ : /^(9|1|3|5|8)\d{3}$/).test(n)) return 'wide';
    if (/[가-힣]\d{1,2}(-\d)?$/.test(n)) return 'village';
    if (/^\d{4}$/.test(n)) return 'branch';
    if (/^\d{3}$/.test(n)) return 'trunk';
    if (/^\d{2}$/.test(n)) return 'circle';
    return 'other';
  }
  const KIND_NM = { trunk: '간선', branch: '지선', circle: '순환', village: '마을', wide: '광역', night: '심야', other: '시내' };
  const legKm = l => (l.nodes && l.nodes.length > 1 ? along(l.nodes) : l.list && l.list.length > 1 && l.list[0].lat != null ? along(l.list) : dist(l.f, l.t) * (l.k === 'bus' ? 1.35 : 1.15)) / 1000;
  const cityOf = nm => /동해선/.test(nm) ? '동해선' : /대경선/.test(nm) ? '대경선' : /부산/.test(nm) ? '부산' : /대구/.test(nm) ? '대구' : /대전/.test(nm) ? '대전' : '';
  const isLocal = l => l.k === 'sub' && l.local;

  // 수도권 통합환승 한 묶음
  function capGroup(g) {
    const km = g.reduce((s, l) => s + legKm(l), 0);
    const bases = g.map(l => l.k === 'bus' ? FARES.bus[busKind(l.nm, l.rid)] : FARES.sub);
    const wide = g.some(l => l.k === 'bus' && busKind(l.nm, l.rid) === 'wide');
    let base = Math.max(...bases), extra = 0;
    const single = g.length === 1 && g[0].k === 'bus';
    const free = wide ? 30 : 10;
    if (!(single && !wide) && km > free) {
      const a = Math.min(km, 50) - free; if (a > 0) extra += Math.ceil(a / 5) * 100;
      if (km > 50) extra += Math.ceil((km - Math.max(50, free)) / 8) * 100;
    }
    const sbd = g.some(l => /신분당/.test(l.nm || '')) ? FARES.shinbundang : 0;
    const label = g.map(l => l.k === 'bus' ? `${l.nm}(${KIND_NM[busKind(l.nm, l.rid)]})` : l.nm).join(' → ');
    return { ic: g.some(l => l.k === 'sub') ? '🚇' : '🚌', label: g.length > 1 ? '수도권 통합환승 · ' + label : label, won: base + extra + sbd,
      note: `기본 ${won(base)}${extra ? ` + 거리 ${won(extra)}` : ''}${sbd ? ` + 신분당선 ${won(sbd)}` : ''} · ${km.toFixed(1)}km` };
  }
  function trainFare(l) {
    const nm = String(l.nm || '').replace(/\s*\d+$/, ''), [rate, min] = FARES.train[nm] || FARES.train['열차'];
    const km = l.km || legKm(l);
    return { ic: '🚆', label: l.nm, won: Math.max(min, r100(km * rate)), note: `일반실 어른 · 약 ${Math.round(km)}km` };
  }
  function carFare(l) {
    const m = (l.km || 0) * 1000, T = FARES.taxi, taxi = T.base + Math.max(0, Math.ceil((m - T.baseM) / T.step)) * T.won;
    if (l.night) return { ic: '🚕', label: '택시', won: r100(taxi), note: `전철이 안 다니는 시간 · ${l.km}km (심야 할증 빼고)` };
    return { ic: '🚌', label: '시내버스', won: FARES.cityBus, note: `버스 노선 정보가 없어 어림 · 택시면 약 ${won(r100(taxi))}` };
  }
  function localGroup(g, city) {
    const km = g.reduce((s, l) => s + legKm(l), 0), t = FARES.local[city] || [1500];
    const w = t.length > 1 && km > 10 ? t[1] : t[0];
    return { ic: '🚇', label: g.map(l => l.nm).join(' → '), won: w, note: `${city}${t.length > 1 ? (km > 10 ? ' 2구간' : ' 1구간') : ''} · ${km.toFixed(1)}km` };
  }

  /* 경로 하나 → { won, items:[{ic,label,won,note}] } (걷기만이면 null) */
  function of(p) {
    if (!p || !p.legs || !p.legs.length) return null;
    const rides = p.legs.filter(l => l.k !== 'walk');
    const items = [];
    let cap = [], loc = [], locCity = '';
    const flushCap = () => { if (cap.length) items.push(capGroup(cap)); cap = []; };
    const flushLoc = () => { if (loc.length) items.push(localGroup(loc, locCity)); loc = []; locCity = ''; };
    rides.forEach(l => {
      if (isLocal(l)) { flushCap(); const c = cityOf(l.nm); if (loc.length && c !== locCity) flushLoc(); loc.push(l); locCity = c; return; }
      flushLoc();
      if (l.k === 'bus' || l.k === 'sub') { if (cap.length >= 5) flushCap(); cap.push(l); return; }
      flushCap();
      if (l.k === 'train') items.push(trainFare(l));
      else if (l.k === 'car') items.push(carFare(l));
    });
    flushCap(); flushLoc();
    if (!items.length) return null;
    return { won: items.reduce((s, x) => s + x.won, 0), items };
  }
  const text = p => { const f = of(p); return f ? won(f.won) : ''; };
  // 단계 카드 위에 붙이는 요금 상자
  function html(p, esc) {
    const f = of(p); if (!f) return '';
    esc = esc || (s => String(s));
    return `<details class="tp-fare"><summary>💳 요금 약 <b>${won(f.won)}</b> <small>교통카드·어른 어림</small></summary><ul>${f.items.map(x => `<li><span>${x.ic} ${esc(x.label)}</span><b>${won(x.won)}</b><small>${esc(x.note)}</small></li>`).join('')}</ul>
      <small class="hint">통합환승은 갈아탈 때마다 카드를 찍고, 내린 뒤 30분 안에 다음 차를 탄다고 보고 셈했어요. 간선열차는 정차역 사이 거리로 어림한 일반실 운임이에요.</small></details>`;
  }
  window.Fare = { of, text, html, won, FARES, busKind };
})();
