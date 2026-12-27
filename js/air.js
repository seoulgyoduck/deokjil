/* 덕질역 ✈️ 항공 (#/air)
   · 🛰 실시간 지도 #/air            — 지금 하늘의 비행기(ADS-B, adsb.lol), 누르면 편명·기체·노선
   · 🛫 공항 #/air/apt/ICN           — 공항 이름·코드로 찾기 → 그 공항에 내리는 중·뜬 뒤·지상·지나가는 비행기
   · 🔎 편명 #/air/flt/KE123         — 편명(KE123·KAL123)으로 노선·지금 위치·남은 거리
   · ✈️ 내 탑승 기록 #/air/log       — 기기에만 저장(localStorage deokjil_flights), 통계·지도·글로 자랑하기
   · 🎮 공항 코드 퀴즈 #/air/quiz
   서버: supabase/functions/air (adsb.lol 위치 + adsbdb 노선·기체), 자료: data/airports.json · data/airlines.json (tools/air_data.py) */
(function () {
  'use strict';
  const C = window.SITE_CONFIG || {}, K = window.Common || {};
  const esc = K.esc || (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const alertBox = K.alertBox || ((m) => alert(m)), confirmBox = K.confirmBox || (async (m) => confirm(m));
  const $ = (s, r = document) => r.querySelector(s);
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const LOG_KEY = 'deokjil_flights', RECENT_KEY = 'deokjil_air_recent', QUIZ_KEY = 'deokjil_air_quiz_best';
  const R = Math.PI / 180;
  const km = (a, b) => { const dLa = (b[0] - a[0]) * R, dLo = (b[1] - a[1]) * R; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(b[0] * R) * Math.sin(dLo / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
  const fmt = n => Math.round(n).toLocaleString('ko-KR');

  /* ---------- 서버 ---------- */
  async function api(path) {
    const base = String(C.supabaseUrl || '').replace(/\/$/, '');
    if (!base) throw new Error('서버 주소가 없어요');
    const r = await fetch(base + '/functions/v1/air' + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('서버 오류 ' + r.status));
    return j;
  }
  const routeMemo = new Map();
  async function routes(cs) {
    const need = [...new Set(cs.filter(c => c && !routeMemo.has(c)))];
    for (let i = 0; i < need.length; i += 40) {
      try { const j = await api('/routes?c=' + encodeURIComponent(need.slice(i, i + 40).join(','))); for (const [k, v] of Object.entries(j.r || {})) routeMemo.set(k, v); }
      catch (e) { need.slice(i, i + 40).forEach(c => routeMemo.set(c, null)); }
    }
    return cs.map(c => routeMemo.get(c) || null);
  }
  const acMemo = new Map();
  const acInfo = async h => { if (!acMemo.has(h)) acMemo.set(h, api('/ac?h=' + h).then(j => j.ac).catch(() => null)); return acMemo.get(h); };

  /* ---------- 공항·항공사 자료 ---------- */
  let AP = null, AL = null;
  async function loadData() {
    if (AP && AL) return;
    const [a, l] = await Promise.all([fetch('data/airports.json').then(r => r.json()), fetch('data/airlines.json').then(r => r.json())]);
    AP = { list: a.a.map(x => ({ iata: x[0], icao: x[1], en: x[2], ko: x[3], lat: x[4], lon: x[5], cc: x[6], city: x[7], big: x[8] === 'L' })), iata: new Map(), icao: new Map() };
    AP.list.forEach(p => { AP.iata.set(p.iata, p); if (p.icao) AP.icao.set(p.icao, p); });
    AL = { list: l.a.map(x => ({ icao: x[0], iata: x[1], en: x[2], ko: x[3], cc: x[4] })), icao: new Map(), iata: new Map() };
    AL.list.forEach(x => { AL.icao.set(x.icao, x); if (x.iata && (!AL.iata.has(x.iata) || x.ko)) AL.iata.set(x.iata, x); });
  }
  const CC = { KR: '한국', JP: '일본', CN: '중국', TW: '대만', HK: '홍콩', MO: '마카오', US: '미국', CA: '캐나다', GB: '영국', FR: '프랑스', DE: '독일', IT: '이탈리아', ES: '스페인', NL: '네덜란드', CH: '스위스', AT: '오스트리아', FI: '핀란드', PL: '폴란드', TR: '튀르키예', RU: '러시아', AE: '아랍에미리트', QA: '카타르', TH: '태국', VN: '베트남', PH: '필리핀', SG: '싱가포르', MY: '말레이시아', ID: '인도네시아', KH: '캄보디아', LA: '라오스', MM: '미얀마', IN: '인도', NP: '네팔', MN: '몽골', KZ: '카자흐스탄', UZ: '우즈베키스탄', AU: '호주', NZ: '뉴질랜드', GU: '괌', MP: '사이판', PW: '팔라우', MX: '멕시코', BR: '브라질', CZ: '체코', HU: '헝가리', DK: '덴마크', PT: '포르투갈', GR: '그리스', HR: '크로아티아', KP: '북한' };
  const ccName = c => CC[c] || c || '';
  const apName = p => p ? (p.ko || p.en) : '';
  const apOf = code => { const c = String(code || '').toUpperCase(); return (AP && (AP.iata.get(c) || AP.icao.get(c))) || null; };
  // 서버 노선의 공항 [iata, icao, name, city, cc, lat, lon] → 우리 자료로 한글 이름
  const rApt = x => { if (!x) return null; const p = apOf(x[0]) || apOf(x[1]); return { iata: x[0] || (p && p.iata) || '', icao: x[1] || (p && p.icao) || '', name: p ? apName(p) : x[2], en: x[2], city: x[3], cc: x[4], lat: x[5] ?? (p && p.lat), lon: x[6] ?? (p && p.lon) }; };
  const alOfCs = cs => { const m = /^([A-Z]{3})\d/.exec(cs || ''); return m && AL ? AL.icao.get(m[1]) : null; };
  const alName = a => a ? (a.ko || a.en) : '';
  // 편명 IATA(KE645) → ICAO(KAL645) 어림
  const toIcao = q => { const m = /^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/.exec(q); if (!m || !AL) return null; const a = AL.iata.get(m[1]); return a ? a.icao + m[2] : null; };
  function searchAirports(q, n = 12) {
    q = String(q || '').trim(); if (!q || !AP) return [];
    const u = q.toUpperCase(), l = q.toLowerCase(), out = [];
    const ex = AP.iata.get(u) || AP.icao.get(u); if (ex) out.push(ex);
    for (const p of AP.list) {
      if (p === ex) continue;
      if ((p.ko && p.ko.includes(q)) || p.en.toLowerCase().includes(l) || p.city.toLowerCase().includes(l) || (CC[p.cc] && CC[p.cc] === q)) out.push(p);
    }
    out.sort((a, b) => (b === ex) - (a === ex) || (!!b.ko - !!a.ko) || (b.big - a.big));
    return out.slice(0, n);
  }

  /* ---------- 공용 그림 ---------- */
  const PLANE = '<svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" stroke="#fff" stroke-width="1" d="M12 1.5c.9 0 1.4 1 1.4 2.4v5.2l8.1 4.7v2.1l-8.1-2.3v4.6l2.4 1.8v1.7L12 20.6l-3.8 1.1V20l2.4-1.8v-4.6l-8.1 2.3v-2.1l8.1-4.7V3.9c0-1.4.5-2.4 1.4-2.4z"/></svg>';
  const altColor = al => al === 'ground' || al == null ? '#7b8794' : al < 5000 ? '#e8590c' : al < 15000 ? '#2f9e44' : al < 30000 ? '#1c7ed6' : '#7048e8';
  const planeHtml = (a, sel) => `<div class="ar-pl${sel ? ' sel' : ''}${a.e || /^7[567]00$/.test(a.sq) ? ' emg' : ''}" style="color:${altColor(a.al)};transform:rotate(${Math.round(a.tr || 0)}deg)">${PLANE}</div>`;
  const altTxt = al => al === 'ground' ? '지상' : al == null ? '?' : `${fmt(al)}ft <small>(${fmt(al * 0.3048)}m)</small>`;
  const spdTxt = gs => gs == null ? '?' : `${Math.round(gs)}kt <small>(${fmt(gs * 1.852)}km/h)</small>`;
  const vrTxt = vr => vr == null || Math.abs(vr) < 300 ? '수평' : vr > 0 ? `▲ 상승 ${fmt(vr)}ft/분` : `▼ 강하 ${fmt(-vr)}ft/분`;
  const SQ = { '7500': '🚨 7500 납치', '7600': '📻 7600 통신 두절', '7700': '🆘 7700 비상' };
  // 대권(지구 위 가장 짧은 길) 점들 — 날짜변경선 넘으면 경도를 이어 붙임
  function gc(a, b, n = 64) {
    const [la1, lo1, la2, lo2] = [a[0] * R, a[1] * R, b[0] * R, b[1] * R];
    const d = 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
    if (!d) return [a, b];
    const pts = []; let prev = null;
    for (let i = 0; i <= n; i++) {
      const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
      const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2), y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2), z = A * Math.sin(la1) + B * Math.sin(la2);
      let lo = Math.atan2(y, x) / R; const la = Math.atan2(z, Math.sqrt(x * x + y * y)) / R;
      if (prev != null) while (lo - prev > 180) lo -= 360; if (prev != null) while (lo - prev < -180) lo += 360;
      prev = lo; pts.push([la, lo]);
    }
    return pts;
  }
  // 점 p 가 a→b 대권에서 몇 km 떨어졌는지
  function xtrack(a, b, p) {
    const d13 = km(a, p) / 6371, t = (x, y) => Math.atan2(Math.sin((y[1] - x[1]) * R) * Math.cos(y[0] * R), Math.cos(x[0] * R) * Math.sin(y[0] * R) - Math.sin(x[0] * R) * Math.cos(y[0] * R) * Math.cos((y[1] - x[1]) * R));
    return Math.abs(Math.asin(Math.sin(d13) * Math.sin(t(a, p) - t(a, b)))) * 6371;
  }

  /* ---------- 화면 틀 ---------- */
  let tok = 0, timer = null, map = null;
  function stop() { tok++; clearInterval(timer); timer = null; if (map) { try { map.remove(); } catch (e) {} map = null; } }
  const TABS = [['', '🛰', '실시간 지도'], ['apt', '🛫', '공항'], ['flt', '🔎', '편명'], ['log', '✈️', '내 탑승 기록'], ['quiz', '🎮', '코드 퀴즈']];
  function shell(c, cur, inner) {
    c.innerHTML = `<div class="ar">
      <div class="ar-head"><h2 class="page-title">✈️ 항공</h2>
        <form class="ar-q" autocomplete="off"><input class="input" name="q" placeholder="공항 이름·코드 또는 편명 (예: 인천, NRT, KE703)" maxlength="40"><button class="btn primary">찾기</button><div class="ar-sug" hidden></div></form></div>
      <nav class="ar-tabs">${TABS.map(([k, i, n]) => `<a href="#/air${k ? '/' + k : ''}" class="${k === cur ? 'on' : ''}">${i} ${n}</a>`).join('')}</nav>
      <div class="ar-body">${inner}</div>
      <p class="ar-src">비행기 위치: <a href="https://adsb.lol" target="_blank" rel="noopener">adsb.lol</a> (ADS-B, ODbL) · 노선: <a href="https://github.com/vradarserver/standing-data" target="_blank" rel="noopener">VRS standing data</a>·adsbdb · 기체: <a href="https://www.adsbdb.com" target="_blank" rel="noopener">adsbdb</a> · 공항: OurAirports · 항공사: OpenFlights. 수신기가 없는 곳·트랜스폰더를 끈 비행기는 안 보이고, 노선은 등록 정보라 실제와 다를 수 있어요.</p>
    </div>`;
    bindSearch(c);
    return $('.ar-body', c);
  }
  function bindSearch(c) {
    const f = $('.ar-q', c), inp = f.q, sug = $('.ar-sug', c);
    const show = () => {
      const q = inp.value.trim(), list = searchAirports(q, 8);
      const fl = /^[A-Za-z0-9]{2}\s?\d{1,4}[A-Za-z]?$|^[A-Za-z]{3}\d{1,4}[A-Za-z]?$/.test(q) ? q.toUpperCase().replace(/\s/g, '') : '';
      if (!q || (!list.length && !fl)) { sug.hidden = true; return; }
      sug.innerHTML = (fl ? `<a href="#/air/flt/${esc(fl)}">🔎 편명 <b>${esc(fl)}</b> 찾기</a>` : '') + list.map(p => `<a href="#/air/apt/${p.iata}">🛫 <b>${esc(p.iata)}</b> ${esc(apName(p))} <small>${esc(p.city)} · ${esc(ccName(p.cc))}</small></a>`).join('');
      sug.hidden = false;
    };
    inp.addEventListener('input', show); inp.addEventListener('focus', show);
    inp.addEventListener('blur', () => setTimeout(() => { sug.hidden = true; }, 200));
    f.onsubmit = e => {
      e.preventDefault();
      const q = inp.value.trim(); if (!q) return;
      const ex = apOf(q);
      if (ex && (q.length === 3 || q.length === 4) && !/\d/.test(q)) return void (location.hash = '#/air/apt/' + ex.iata);
      if (/\d/.test(q)) return void (location.hash = '#/air/flt/' + q.toUpperCase().replace(/[\s-]/g, ''));
      const l = searchAirports(q, 1); if (l[0]) return void (location.hash = '#/air/apt/' + l[0].iata);
      alertBox('그 이름의 공항을 못 찾았어요. 공항 코드(ICN)나 편명(KE703)으로도 찾아 보세요.', '못 찾았어요', '🔎');
    };
  }
  // 지도(Leaflet)가 안 떠도 목록은 돌아가게 — 아무것도 안 그리는 가짜 지도
  function fakeMap(o) {
    const nop = () => ({}), ctr = { lat: o.center[0], lng: o.center[1] }, d = 360 / 2 ** (o.zoom || 7);
    const g = { clear() {}, line: nop, dot: nop, pin: nop, label: nop, poly: nop };
    const map = { getCenter: () => ctr, getBounds: () => ({ getNorth: () => ctr.lat + d / 2, getEast: () => ctr.lng + d }), panTo() {}, on() {} };
    return { M: Object.assign({}, g, { map, group: () => Object.assign({}, g), fit() {}, view() {} }), remove() {} };
  }
  async function mountMap(box, o) {
    o = Object.assign({ osm: true, center: [36.5, 127.8], zoom: 7, minZoom: 2 }, o);
    const h = window.KMap ? window.KMap.mount(box, o) : null;
    if (h) await Promise.race([h.ready, new Promise(r => setTimeout(r, 15000))]);
    return h && h.M ? h : fakeMap(o);
  }

  /* ---------- 비행기 정보 카드 (지도·공항·편명 공용) ---------- */
  function routeHtml(rt, a) {
    if (!rt || !rt.o || !rt.d) return '<div class="ar-rt none">등록된 노선 정보가 없어요</div>';
    const o = rApt(rt.o), d = rApt(rt.d);
    let warn = '', prog = '';
    if (o.lat != null && d.lat != null && a && a.la != null) {
      const tot = km([o.lat, o.lon], [d.lat, d.lon]), off = xtrack([o.lat, o.lon], [d.lat, d.lon], [a.la, a.lo]);
      const from = km([o.lat, o.lon], [a.la, a.lo]), left = km([a.la, a.lo], [d.lat, d.lon]);
      if (off > Math.max(250, tot * 0.25) || from > tot + 200) warn = '<div class="ar-warn">⚠️ 지금 위치가 등록된 노선과 안 맞아요 — 노선 정보가 오래됐을 수 있어요</div>';
      else if (a.al !== 'ground') {
        const pct = Math.max(0, Math.min(100, from / (from + left) * 100)), eta = a.gs > 50 ? left / (a.gs * 1.852) * 60 : null;
        prog = `<div class="ar-prog"><i style="width:${pct.toFixed(1)}%"></i></div><div class="ar-progt">${fmt(from)}km 옴 · 남은 거리 ${fmt(left)}km${eta ? ` · 약 ${eta >= 60 ? Math.floor(eta / 60) + '시간 ' : ''}${Math.round(eta % 60)}분 뒤 도착` : ''}</div>`;
      }
    }
    const ap = p => `<a class="ar-ap" href="#/air/apt/${esc(p.iata || p.icao)}"><b>${esc(p.iata || p.icao)}</b><span>${esc(p.name)}</span><small>${esc(p.city)}${p.cc ? ' · ' + esc(ccName(p.cc)) : ''}</small></a>`;
    const via = (rt.via || []).map(rApt).filter(Boolean);
    return `<div class="ar-rt">${ap(o)}<span class="ar-arrow">✈</span>${ap(d)}</div>${via.length ? `<div class="ar-progt">경유 ${via.map(v => `<a href="#/air/apt/${esc(v.iata || v.icao)}">${esc(v.iata || v.icao)} ${esc(v.name)}</a>`).join(' · ')}</div>` : ''}${prog}${warn}`;
  }
  async function infoCard(box, a, opt = {}) {
    const al = alOfCs(a.f);
    const sq = SQ[a.sq] || (a.e ? '🆘 ' + a.e : '');
    box.innerHTML = `<div class="ar-info">
      <div class="ar-ih"><span class="ar-cs">${esc(a.f || '(편명 없음)')}</span>${al ? `<span class="ar-al">${esc(alName(al))}</span>` : ''}<button class="ar-x" type="button" title="닫기">✕</button></div>
      ${sq ? `<div class="ar-emg">${sq}</div>` : ''}
      <div class="ar-rtbox"><div class="ar-rt none">노선 불러오는 중…</div></div>
      <div class="ar-grid"><div><small>고도</small>${altTxt(a.al)}</div><div><small>속도</small>${spdTxt(a.gs)}</div><div><small>상승·강하</small>${vrTxt(a.vr)}</div><div><small>방향</small>${a.tr != null ? Math.round(a.tr) + '°' : '?'}</div>
        <div><small>등록번호</small>${esc(a.r || '?')}</div><div><small>기종</small>${esc(a.t || '?')}</div><div><small>스쿽</small>${esc(a.sq || '?')}</div><div><small>ICAO 24비트</small>${esc(a.h)}</div></div>
      <div class="ar-acbox"></div>
      <div class="ar-acts">${a.f ? `<a class="btn sm" href="#/air/flt/${esc(a.f)}">🔎 편명 화면</a>` : ''}<button class="btn sm" type="button" data-log>✈️ 내 기록에 추가</button></div>
    </div>`;
    $('.ar-x', box).onclick = () => { box.innerHTML = ''; opt.onClose && opt.onClose(); };
    let rt = null;
    if (a.f) { [rt] = await routes([a.f]); $('.ar-rtbox', box) && ($('.ar-rtbox', box).innerHTML = routeHtml(rt, a)); }
    else $('.ar-rtbox', box).innerHTML = '';
    opt.onRoute && opt.onRoute(rt);
    $('[data-log]', box).onclick = () => { store.set('deokjil_air_prefill', { flt: rt && rt.iata ? rt.iata : a.f, from: rt && rt.o ? rt.o[0] : '', to: rt && rt.d ? rt.d[0] : '', al: al ? al.icao : '', type: a.t, reg: a.r }); location.hash = '#/air/log'; };
    const info = await acInfo(a.h);
    const ab = $('.ar-acbox', box);
    if (info && ab) ab.innerHTML = `<div class="ar-ac">${info.th ? `<a href="${esc(info.ph || info.th)}" target="_blank" rel="noopener"><img src="${esc(info.th)}" alt="" loading="lazy"></a>` : ''}<div><b>${esc(info.mf)} ${esc(info.type)}</b><br><small>${esc(info.own)}${info.cc ? ' · ' + esc(ccName(info.cc)) : ''}</small>${info.th ? '<br><small class="ar-dim">사진: airport-data.com</small>' : ''}</div></div>`;
  }

  /* ---------- 🛰 실시간 지도 ---------- */
  async function viewLive(c) {
    const my = tok;
    const body = shell(c, '', `<div class="ar-live"><div class="ar-mapwrap"><div class="ar-map"></div><div class="ar-legend"><i style="background:#e8590c"></i>~5천ft <i style="background:#2f9e44"></i>~1.5만 <i style="background:#1c7ed6"></i>~3만 <i style="background:#7048e8"></i>3만ft~ <i style="background:#7b8794"></i>지상</div><div class="ar-stat"></div></div>
      <div class="ar-side"><input class="input ar-filter" placeholder="편명·등록번호·기종으로 거르기"><div class="ar-sel"></div><div class="ar-list"></div></div></div>`);
    const h = await mountMap($('.ar-map', body), { center: [36.6, 127.6], zoom: 7 });
    if (my !== tok) { h.remove(); return; }
    map = h;
    const M = h.M, lm = M.map, g = M.group(), rg = M.group();
    let acs = [], sel = null, last = 0;
    const filt = $('.ar-filter', body), side = $('.ar-sel', body), list = $('.ar-list', body), stat = $('.ar-stat', body);
    const draw = () => {
      g.clear();
      const f = filt.value.trim().toUpperCase();
      const shown = acs.filter(a => !f || [a.f, a.r, a.t].some(x => String(x || '').toUpperCase().includes(f)));
      for (const a of shown) g.pin([a.la, a.lo], planeHtml(a, sel && sel.h === a.h), { cls: 'ar-pin', size: [24, 24], title: `${a.f || a.r || a.h} · ${a.t || ''} · ${a.al === 'ground' ? '지상' : (a.al || '?') + 'ft'}`, click: () => pick(a) });
      stat.textContent = `비행기 ${shown.length}대${f ? ` (전체 ${acs.length})` : ''}`;
      const ctr = lm.getCenter(), cc = [ctr.lat, ctr.lng];
      list.innerHTML = shown.slice().sort((x, y) => km(cc, [x.la, x.lo]) - km(cc, [y.la, y.lo])).slice(0, 60).map(a => {
        const al = alOfCs(a.f);
        return `<button type="button" class="ar-row" data-h="${esc(a.h)}"><span class="ar-dot" style="background:${altColor(a.al)}"></span><b>${esc(a.f || a.r || a.h)}</b><span>${esc(al ? alName(al) : '')}</span><small>${esc(a.t || '')} · ${a.al === 'ground' ? '지상' : a.al != null ? fmt(a.al) + 'ft' : ''}</small></button>`;
      }).join('') || '<div class="empty">이 화면엔 비행기가 없어요</div>';
      list.querySelectorAll('.ar-row').forEach(b => b.onclick = () => { const a = acs.find(x => x.h === b.dataset.h); if (a) { pick(a); lm.panTo([a.la, a.lo]); } });
    };
    const pick = a => {
      sel = a; draw(); rg.clear();
      infoCard(side, a, { onClose: () => { sel = null; rg.clear(); draw(); }, onRoute: rt => {
        if (!rt || !rt.o || !rt.d || sel !== a) return;
        const o = rApt(rt.o), d = rApt(rt.d); if (o.lat == null || d.lat == null) return;
        rg.line(gc([o.lat, o.lon], [a.la, a.lo]), { color: '#1c7ed6', weight: 3, opacity: .8 });
        rg.line(gc([a.la, a.lo], [d.lat, d.lon]), { color: '#1c7ed6', weight: 2, opacity: .6, dash: 'dot' });
        rg.dot([o.lat, o.lon], { r: 5, color: '#fff', weight: 2, fill: '#1c7ed6' }, o.name); rg.dot([d.lat, d.lon], { r: 5, color: '#fff', weight: 2, fill: '#e03131' }, d.name);
      } });
    };
    const load = async () => {
      if (my !== tok || document.hidden) return;
      const b = lm.getBounds(), ctr = lm.getCenter();
      const r = Math.min(250, Math.max(10, km([ctr.lat, ctr.lng], [b.getNorth(), b.getEast()]) / 1.852));
      const t = ++last;
      try {
        const j = await api(`/near?lat=${ctr.lat.toFixed(2)}&lon=${ctr.lng.toFixed(2)}&r=${Math.round(r)}`);
        if (my !== tok || t !== last) return;
        acs = j.ac || [];
        if (sel) { const s = acs.find(x => x.h === sel.h); if (s) sel = s; }
        draw();
        if (r >= 249) stat.textContent += ' · 반경 250해리까지만 보여요(확대하면 다른 곳)';
      } catch (e) { stat.textContent = '⚠️ ' + e.message; }
    };
    filt.oninput = draw;
    let mv = null; lm.on('moveend', () => { clearTimeout(mv); mv = setTimeout(load, 500); });
    await load();
    timer = setInterval(load, 15000);
  }

  /* ---------- 🛫 공항 ---------- */
  const POP = ['ICN', 'GMP', 'CJU', 'PUS', 'TAE', 'CJJ', 'NRT', 'HND', 'KIX', 'FUK', 'CTS', 'PVG', 'PEK', 'TPE', 'HKG', 'BKK', 'SGN', 'DAD', 'SIN', 'GUM', 'LAX', 'JFK', 'CDG', 'LHR'];
  async function viewApt(c, code) {
    const my = tok;
    const p = code ? apOf(code) : null;
    if (!p) {
      const rec = store.get(RECENT_KEY, []).map(apOf).filter(Boolean);
      const chip = x => `<a class="ar-chip" href="#/air/apt/${x.iata}"><b>${x.iata}</b> ${esc(apName(x))}</a>`;
      shell(c, 'apt', `${code ? `<div class="msg err">'${esc(code)}' 공항을 못 찾았어요.</div>` : ''}<p class="ar-hint">위 칸에 공항 이름(인천·나리타·Haneda)이나 코드(ICN·RKSI)를 적으면 그 공항에 <b>지금 내리는 중·막 뜬·지상에 있는</b> 비행기를 보여 줘요.</p>
        ${rec.length ? `<h3 class="ar-h3">최근 본 공항</h3><div class="ar-chips">${rec.map(chip).join('')}</div>` : ''}
        <h3 class="ar-h3">많이 찾는 공항</h3><div class="ar-chips">${POP.map(apOf).filter(Boolean).map(chip).join('')}</div>`);
      return;
    }
    store.set(RECENT_KEY, [p.iata, ...store.get(RECENT_KEY, []).filter(x => x !== p.iata)].slice(0, 8));
    document.title = `${apName(p)} (${p.iata}) · 항공 · 덕질역`;
    const body = shell(c, 'apt', `<div class="ar-apthead"><div><span class="ar-code">${esc(p.iata)}</span><span class="ar-code s">${esc(p.icao)}</span></div><h3>${esc(apName(p))}</h3><small>${esc(p.ko ? p.en : '')} · ${esc(p.city)} · ${esc(ccName(p.cc))}</small></div>
      <div class="ar-live"><div class="ar-mapwrap"><div class="ar-map sm"></div><div class="ar-stat"></div></div><div class="ar-side"><div class="ar-sel"></div></div></div>
      <div class="ar-sch"></div>
      <h3 class="ar-h3">🛰 지금 레이더에 잡힌 비행기</h3>
      <div class="ar-boards"></div>
      <p class="ar-hint">공항 60해리(약 110km) 안에서 지금 레이더(ADS-B)에 잡힌 비행기를 등록 노선·고도·상승/강하로 나눴어요. 운항 시간표가 아니라서 아직 안 뜬 비행기·트랜스폰더 꺼진 비행기는 안 보여요.</p>`);
    const h = await mountMap($('.ar-map', body), { center: [p.lat, p.lon], zoom: 9 });
    if (my !== tok) { h.remove(); return; }
    map = h;
    const M = h.M, g = M.group();
    M.dot([p.lat, p.lon], { r: 7, color: '#fff', weight: 2, fill: '#e03131' }, apName(p));
    const boards = $('.ar-boards', body), stat = $('.ar-stat', body), side = $('.ar-sel', body);
    let acs = [];
    const load = async () => {
      if (my !== tok || document.hidden) return;
      try {
        const j = await api(`/near?lat=${p.lat}&lon=${p.lon}&r=60`);
        if (my !== tok) return;
        acs = (j.ac || []).map(a => Object.assign(a, { dk: km([p.lat, p.lon], [a.la, a.lo]) })).sort((x, y) => x.dk - y.dk);
        const rts = await routes(acs.slice(0, 80).map(a => a.f).filter(Boolean));
        const rm = new Map(acs.slice(0, 80).filter(a => a.f).map((a, i) => [a.f, rts[i]]));
        if (my !== tok) return;
        const B = { arr: [], dep: [], gnd: [], pass: [] };
        for (const a of acs) {
          const rt = a.f ? rm.get(a.f) : null; a.rt = rt;
          const isO = rt && rt.o && (rt.o[1] === p.icao || rt.o[0] === p.iata), isD = rt && rt.d && (rt.d[1] === p.icao || rt.d[0] === p.iata);
          const low = a.al === 'ground' || (a.al != null && a.al < 1500 && (a.gs || 0) < 60);
          if (low && a.dk < 8) B.gnd.push(a);
          else if (isD && !isO) B.arr.push(a);
          else if (isO && !isD) B.dep.push(a);
          else if (a.dk < 45 && a.al != null && a.al < 12000 && (a.vr || 0) < -300) B.arr.push(a);
          else if (a.dk < 45 && a.al != null && a.al < 15000 && (a.vr || 0) > 300) B.dep.push(a);
          else B.pass.push(a);
        }
        g.clear();
        for (const a of acs) g.pin([a.la, a.lo], planeHtml(a), { cls: 'ar-pin', size: [24, 24], title: `${a.f || a.r || a.h} · ${a.t || ''}`, click: () => infoCard(side, a) });
        stat.textContent = `반경 60해리 안 ${acs.length}대 · ${new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
        const other = (a, k) => { const x = a.rt && a.rt[k]; if (!x) return '<small class="ar-dim">노선 정보 없음</small>'; const q = rApt(x); return `<a href="#/air/apt/${esc(q.iata || q.icao)}">${esc(q.iata || q.icao)} ${esc(q.name)}</a>`; };
        const row = (a, k) => {
          const al = alOfCs(a.f), eta = k === 'o' && a.gs > 60 && a.al !== 'ground' ? Math.round(a.dk / (a.gs * 1.852) * 60) : null;
          return `<tr data-h="${esc(a.h)}"><td><a href="#/air/flt/${esc(a.f)}"><b>${esc(a.f || a.r || a.h)}</b></a><br><small>${esc(al ? alName(al) : '')}</small></td><td>${k ? other(a, k) : `<small>${esc(a.r || '')}</small>`}</td><td>${esc(a.t || '')}</td><td>${a.al === 'ground' ? '지상' : fmt(a.al || 0) + 'ft'}<br><small>${vrTxt(a.vr)}</small></td><td>${fmt(a.dk)}km${eta != null ? `<br><small>약 ${eta}분</small>` : ''}</td></tr>`;
        };
        const tbl = (t, list, k, cols) => `<section class="ar-board"><h3>${t} <small>${list.length}</small></h3>${list.length ? `<table class="ar-tbl"><thead><tr><th>편명</th><th>${cols}</th><th>기종</th><th>고도</th><th>거리</th></tr></thead><tbody>${list.slice(0, 30).map(a => row(a, k)).join('')}</tbody></table>` : '<div class="empty">지금은 없어요</div>'}</section>`;
        boards.innerHTML = tbl('🛬 도착·접근 중', B.arr, 'o', '출발 공항') + tbl('🛫 출발·이륙 후', B.dep, 'd', '도착 공항') + tbl('🅿️ 지상', B.gnd, 'd', '다음 행선(등록)') + tbl('✈️ 주변을 지나는 비행기', B.pass.slice(0, 20), 'd', '도착 공항');
        boards.querySelectorAll('tr[data-h]').forEach(tr => tr.onclick = e => { if (e.target.closest('a')) return; const a = acs.find(x => x.h === tr.dataset.h); if (a) { infoCard(side, a); M.map.panTo([a.la, a.lo]); } });
      } catch (e) { stat.textContent = '⚠️ ' + e.message; }
    };
    const sch = schedBox($('.ar-sch', body), p, my);
    await load();
    timer = setInterval(() => { load(); sch(); }, 20000);
  }

  /* ---------- 📋 출발·도착 예정 시간표 (인천=인천국제공항공사, 김포·제주 등 14곳=한국공항공사) ---------- */
  const SCH_AP = new Set(['ICN', 'GMP', 'CJU', 'PUS', 'TAE', 'CJJ', 'KWJ', 'MWX', 'RSU', 'USN', 'KPO', 'YNY', 'WJU', 'HIN', 'KUV']);
  const hm = t => { t = String(t || ''); const x = t.length >= 12 ? t.slice(8, 12) : t.length === 4 ? t : ''; return x ? x.slice(0, 2) + ':' + x.slice(2) : ''; };
  const tmin = t => { t = String(t || ''); const x = t.length >= 12 ? t.slice(8, 12) : t; return x.length === 4 ? +x.slice(0, 2) * 60 + +x.slice(2) : null; };
  const stCls = st => /결항|취소|회항/.test(st) ? 'bad' : /지연/.test(st) ? 'late' : /탑승|마감|게이트|수속/.test(st) ? 'board' : /출발|도착|착륙|이륙/.test(st) ? 'done' : '';
  function schedBox(box, p, my) {
    if (!SCH_AP.has(p.iata)) { box.innerHTML = `<p class="ar-hint">📋 출발·도착 예정 시간표는 한국 공항(인천·김포·제주·김해 등 15곳)만 있어요 — 공항공사가 공개한 자료라서요.</p>`; return () => {}; }
    let io = 'd', past = false, q = '', data = { d: null, a: null }, last = 0;
    box.innerHTML = `<section class="ar-board ar-schb"><div class="ar-schh"><h3>📋 오늘 운항 시간표</h3><div class="ar-seg"><button type="button" data-io="d" class="on">🛫 출발</button><button type="button" data-io="a">🛬 도착</button></div>
      <input class="input ar-schq" placeholder="편명·도시 거르기" maxlength="20"><label class="ar-chk"><input type="checkbox" data-past> 지난 편도</label></div><div class="ar-schl"><div class="loading">불러오는 중…</div></div></section>`;
    const list = $('.ar-schl', box);
    const draw = () => {
      const j = data[io];
      if (!j) { list.innerHTML = '<div class="loading">불러오는 중…</div>'; return; }
      if (j.err) {
        list.innerHTML = j.err === 'key' ? `<div class="empty">시간표 자료를 아직 못 받아요 — 운영진 공공데이터포털 키에 <b>${p.iata === 'ICN' ? '인천국제공항공사_항공기 운항 현황 상세 조회' : '한국공항공사_실시간 항공기 운항정보 조회_GW'}</b> 활용신청이 필요해요.</div>` : `<div class="empty">⚠️ ${esc(j.err)}</div>`;
        return;
      }
      const now = (() => { const d = new Date(Date.now() + 9 * 36e5); return d.getUTCHours() * 60 + d.getUTCMinutes(); })();
      // 공동운항(코드셰어) 편은 실제 운항편 아래로 묶음
      const rows = j.rows || [], main = rows.filter(r => !r.cs), byM = new Map();
      rows.filter(r => r.cs).forEach(r => { if (!byM.has(r.cs)) byM.set(r.cs, []); byM.get(r.cs).push(r.f); });
      const f = q.trim().toUpperCase();
      let L = main.map(r => Object.assign({}, r, { sub: byM.get(r.f) || [], m: tmin(r.e) ?? tmin(r.t) }))
        .filter(r => !f || [r.f, r.al, r.on, r.oc, ...r.sub].some(x => String(x || '').toUpperCase().includes(f)))
        .sort((a, b) => (tmin(a.t) ?? 0) - (tmin(b.t) ?? 0));
      const hidden = past || f ? 0 : L.filter(r => r.m != null && r.m < now - 20 && /출발|도착|착륙|결항|취소|회항/.test(r.st)).length;
      if (!past && !f) L = L.filter(r => !(r.m != null && r.m < now - 20 && /출발|도착|착륙|결항|취소|회항/.test(r.st)));
      const icn = j.src === 'icn';
      list.innerHTML = L.length ? `<table class="ar-tbl ar-stbl"><thead><tr><th>예정</th><th>변경</th><th>편명</th><th>${io === 'd' ? '목적지' : '출발지'}</th>${icn ? `<th>${io === 'd' ? '탑승구' : '게이트·수취대'}</th>` : ''}<th>상태</th></tr></thead><tbody>${L.slice(0, 300).map(r => {
        const al = (r.f && AL && AL.iata.get(r.f.slice(0, 2))) || null, ch = r.e && r.e !== r.t;
        const ap = apOf(r.oc);
        return `<tr class="${r.m != null && r.m < now - 20 ? 'past' : ''}"><td><b>${hm(r.t)}</b></td><td class="${ch ? 'chg' : ''}">${ch ? hm(r.e) : ''}</td>
          <td><a href="#/air/flt/${esc(r.f)}"><b>${esc(r.f)}</b></a><br><small>${esc(al ? alName(al) : r.al)}</small>${r.sub.length ? `<br><small class="ar-dim">공동운항 ${esc(r.sub.slice(0, 4).join(' '))}${r.sub.length > 4 ? ' 외' : ''}</small>` : ''}</td>
          <td>${ap ? `<a href="#/air/apt/${esc(ap.iata)}">${esc(apName(ap))}</a>` : esc(r.on)} <small class="ar-dim">${esc(r.oc)}</small>${icn && r.ty ? `<br><small class="ar-dim">${esc(r.ty)}${r.rg ? ' · ' + esc(r.rg) : ''}</small>` : ''}</td>
          ${icn ? `<td>${esc(r.tm || '')} ${esc(r.g || '')}${io === 'a' && r.bl ? `<br><small>수취대 ${esc(r.bl)}</small>` : ''}${io === 'd' && r.ck ? `<br><small>카운터 ${esc(r.ck)}</small>` : ''}</td>` : ''}
          <td><span class="ar-st ${stCls(r.st)}">${esc(r.st || '예정')}</span></td></tr>`;
      }).join('')}</tbody></table>` : '<div class="empty">조건에 맞는 편이 없어요</div>';
      list.insertAdjacentHTML('beforeend', `<p class="ar-src">${hidden ? `이미 떠난·도착한 ${hidden}편은 숨겼어요 · ` : ''}${icn ? '인천국제공항공사' : '한국공항공사'} 운항 정보(공공데이터포털), 3분마다 갱신 · 시각은 한국 시간</p>`);
    };
    const load = async (force) => {
      if (my !== tok) return;
      if (!force && Date.now() - last < 120e3 && data[io]) return draw();
      last = Date.now();
      try { data[io] = await api(`/sched?ap=${p.iata}&io=${io}`); } catch (e) { data[io] = { err: e.message }; }
      if (my === tok) draw();
    };
    box.querySelectorAll('[data-io]').forEach(b => b.onclick = () => { io = b.dataset.io; box.querySelectorAll('[data-io]').forEach(x => x.classList.toggle('on', x === b)); data[io] ? draw() : (draw(), load(true)); });
    $('[data-past]', box).onchange = e => { past = e.target.checked; draw(); };
    $('.ar-schq', box).oninput = e => { q = e.target.value; draw(); };
    load(true);
    return () => load(false);
  }

  /* ---------- 🔎 편명 ---------- */
  async function viewFlt(c, q) {
    const my = tok;
    q = String(q || '').toUpperCase().replace(/[\s-]/g, '');
    if (!q) {
      shell(c, 'flt', `<p class="ar-hint">위 칸에 편명을 적어 보세요 — <b>KE703</b>(IATA)·<b>KAL703</b>(ICAO) 둘 다 돼요. 등록된 노선(출발·도착 공항)과 지금 하늘에 있으면 위치·고도·남은 거리를 보여 줘요.</p>
        <div class="ar-chips">${['KE17', 'OZ102', '7C1101', 'LJ201', 'TW211', 'JL95', 'NH862', 'CX411'].map(x => `<a class="ar-chip" href="#/air/flt/${x}">${x}</a>`).join('')}</div>`);
      return;
    }
    document.title = `${q} · 항공 · 덕질역`;
    const body = shell(c, 'flt', `<div class="ar-flt"><div class="ar-fhead"><span class="ar-cs big">${esc(q)}</span><span class="ar-al"></span></div><div class="ar-fbody"><div class="loading">불러오는 중…</div></div></div>
      <div class="ar-mapwrap"><div class="ar-map sm"></div></div><div class="ar-sel"></div>`);
    const fb = $('.ar-fbody', body);
    let first = true;
    const h = await mountMap($('.ar-map', body), { center: [36.5, 127.8], zoom: 5 });
    if (my !== tok) { h.remove(); return; }
    map = h;
    const M = h.M, g = M.group();
    const load = async () => {
      if (my !== tok || document.hidden) return;
      let j;
      try {
        j = await api('/flight?q=' + encodeURIComponent(q));
        const alt = toIcao(q);
        if (!j.route && !(j.ac || []).length && alt && alt !== q) j = await api('/flight?q=' + encodeURIComponent(alt));
      } catch (e) { fb.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
      if (my !== tok) return;
      const rt = j.route, a = (j.ac || [])[0] || null;
      const al = (rt && rt.al && AL.icao.get(rt.al[1])) || alOfCs(j.icao);
      $('.ar-al', body).textContent = al ? alName(al) : (rt && rt.al ? rt.al[0] : '');
      fb.innerHTML = `<div class="ar-nums">${rt && rt.iata ? `<span>IATA <b>${esc(rt.iata)}</b></span>` : ''}<span>ICAO·호출부호 <b>${esc(j.icao)}</b></span></div>
        ${routeHtml(rt, a)}
        ${a ? `<div class="ar-livebox"><div class="ar-badge on">🟢 지금 비행 중</div><div class="ar-grid"><div><small>고도</small>${altTxt(a.al)}</div><div><small>속도</small>${spdTxt(a.gs)}</div><div><small>상승·강하</small>${vrTxt(a.vr)}</div><div><small>기종</small>${esc(a.t || '?')}</div><div><small>등록번호</small>${esc(a.r || '?')}</div><div><small>스쿽</small>${esc(a.sq || '?')}${SQ[a.sq] ? ' ' + SQ[a.sq] : ''}</div></div></div>`
          : `<div class="ar-livebox"><div class="ar-badge">⚪ 지금 하늘에서 안 보여요</div><small class="ar-dim">아직 안 떴거나 이미 내렸거나, ADS-B 수신 범위 밖이에요. 15초마다 다시 봐요.</small></div>`}
        <div class="ar-acts"><button class="btn sm" type="button" data-log>✈️ 내 기록에 추가</button>${rt && rt.o ? `<a class="btn sm" href="#/air/apt/${esc(rt.o[0] || rt.o[1])}">🛫 출발 공항</a>` : ''}${rt && rt.d ? `<a class="btn sm" href="#/air/apt/${esc(rt.d[0] || rt.d[1])}">🛬 도착 공항</a>` : ''}</div>
        ${!rt && !a ? '<div class="msg info">등록된 노선도, 지금 나는 비행기도 없어요. 편명을 확인해 보세요.</div>' : ''}`;
      $('[data-log]', fb).onclick = () => { store.set('deokjil_air_prefill', { flt: rt && rt.iata ? rt.iata : q, from: rt && rt.o ? rt.o[0] : '', to: rt && rt.d ? rt.d[0] : '', al: al ? al.icao : '', type: a ? a.t : '', reg: a ? a.r : '' }); location.hash = '#/air/log'; };
      g.clear();
      const pts = [];
      if (rt && rt.o && rt.d) {
        const o = rApt(rt.o), d = rApt(rt.d);
        if (o.lat != null && d.lat != null) {
          const path = gc([o.lat, o.lon], [d.lat, d.lon], 96);
          g.line(path, { color: '#1c7ed6', weight: 2, opacity: .7, dash: 'dot' }); pts.push([o.lat, o.lon], [d.lat, d.lon]);
          g.dot([o.lat, o.lon], { r: 6, color: '#fff', weight: 2, fill: '#1c7ed6' }, o.name); g.dot([d.lat, d.lon], { r: 6, color: '#fff', weight: 2, fill: '#e03131' }, d.name);
          g.label([o.lat, o.lon], o.iata || o.icao); g.label([d.lat, d.lon], d.iata || d.icao);
        }
      }
      if (a) { g.pin([a.la, a.lo], planeHtml(a, true), { cls: 'ar-pin', size: [28, 28], title: a.f, click: () => infoCard($('.ar-sel', body), a) }); pts.push([a.la, a.lo]); }
      if (first && pts.length) { M.fit(pts, { pad: 40, maxZoom: 8 }); first = false; }
    };
    await load();
    timer = setInterval(load, 15000);
  }

  /* ---------- ✈️ 내 탑승 기록 ---------- */
  const logs = () => store.get(LOG_KEY, []);
  const saveLogs = l => store.set(LOG_KEY, l);
  const CLS = { Y: '일반석', W: '프리미엄 일반석', C: '비즈니스', F: '퍼스트' };
  function stats(L) {
    const s = { n: L.length, km: 0, min: 0, aps: new Set(), cc: new Set(), al: {}, ty: {}, rt: {}, longest: null, years: {} };
    for (const f of L) {
      const o = apOf(f.from), d = apOf(f.to);
      const d1 = o && d ? km([o.lat, o.lon], [d.lat, d.lon]) : 0;
      f._km = d1; s.km += d1; s.min += d1 ? d1 / 780 * 60 + 25 : 0;
      [o, d].forEach(p => { if (p) { s.aps.add(p.iata); s.cc.add(p.cc); } });
      if (f.al) s.al[f.al] = (s.al[f.al] || 0) + 1;
      if (f.type) s.ty[f.type] = (s.ty[f.type] || 0) + 1;
      if (o && d) { const k = [o.iata, d.iata].sort().join('–'); s.rt[k] = (s.rt[k] || 0) + 1; }
      if (!s.longest || d1 > s.longest._km) s.longest = f;
      const y = String(f.date || '').slice(0, 4); if (y) s.years[y] = (s.years[y] || 0) + 1;
    }
    return s;
  }
  const top = (o, n = 5) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
  async function viewLog(c) {
    const my = tok;
    const L = logs().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const s = stats(L);
    const pre = store.get('deokjil_air_prefill', null); if (pre) store.set('deokjil_air_prefill', null);
    const majors = AP.list.filter(p => p.big || p.ko);
    const alOpts = AL.list.filter(a => a.ko || a.iata).map(a => `<option value="${esc(a.icao)}">${esc(alName(a))}${a.iata ? ' (' + esc(a.iata) + ')' : ''}</option>`).join('');
    const altLabel = a => { const x = AL.icao.get(a); return x ? alName(x) : a; };
    const body = shell(c, 'log', `
      <div class="ar-stats">
        <div><b>${fmt(s.n)}</b><small>번 탔어요</small></div><div><b>${fmt(s.km)}</b><small>km</small></div><div><b>${fmt(s.min / 60)}</b><small>시간 (어림)</small></div>
        <div><b>${s.aps.size}</b><small>공항</small></div><div><b>${s.cc.size}</b><small>나라</small></div><div><b>${(s.km / 40075).toFixed(2)}</b><small>지구 바퀴</small></div>
      </div>
      ${s.n ? `<div class="ar-mapwrap"><div class="ar-map sm"></div></div>
      <div class="ar-tops"><div><h4>🏢 항공사</h4>${top(s.al).map(([k, v]) => `<p>${esc(altLabel(k))} <b>${v}</b></p>`).join('') || '<p class="ar-dim">-</p>'}</div>
        <div><h4>🛩 기종</h4>${top(s.ty).map(([k, v]) => `<p>${esc(k)} <b>${v}</b></p>`).join('') || '<p class="ar-dim">-</p>'}</div>
        <div><h4>🔁 노선</h4>${top(s.rt).map(([k, v]) => `<p>${esc(k)} <b>${v}</b></p>`).join('') || '<p class="ar-dim">-</p>'}</div>
        <div><h4>📏 가장 먼 비행</h4>${s.longest && s.longest._km ? `<p>${esc(s.longest.from)}→${esc(s.longest.to)} <b>${fmt(s.longest._km)}km</b></p><p class="ar-dim">${esc(s.longest.date)} ${esc(s.longest.flt || '')}</p>` : '<p class="ar-dim">-</p>'}</div></div>` : ''}
      <details class="ar-add" ${pre || !s.n ? 'open' : ''}><summary>➕ 탑승 기록 추가</summary>
        <form class="ar-form" autocomplete="off">
          <label>날짜<input class="input" type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}"></label>
          <label>편명<input class="input" name="flt" maxlength="8" placeholder="KE703" value="${esc(pre ? pre.flt : '')}"></label>
          <label>출발 공항<input class="input" name="from" list="arApList" required maxlength="40" placeholder="ICN 또는 인천" value="${esc(pre ? pre.from : '')}"></label>
          <label>도착 공항<input class="input" name="to" list="arApList" required maxlength="40" placeholder="NRT 또는 나리타" value="${esc(pre ? pre.to : '')}"></label>
          <label>항공사<select class="input" name="al"><option value="">(고르기)</option>${alOpts}</select></label>
          <label>기종<input class="input" name="type" maxlength="20" placeholder="B77W, A321" value="${esc(pre ? pre.type : '')}"></label>
          <label>등록번호<input class="input" name="reg" maxlength="12" placeholder="HL8011" value="${esc(pre ? pre.reg : '')}"></label>
          <label>좌석<input class="input" name="seat" maxlength="6" placeholder="32A"></label>
          <label>좌석 등급<select class="input" name="cls">${Object.entries(CLS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="wide">메모<input class="input" name="note" maxlength="100" placeholder="창가에서 후지산 봄"></label>
          <button class="btn primary wide">저장</button>
        </form>
        <datalist id="arApList">${majors.map(p => `<option value="${p.iata}">${esc(apName(p))} · ${esc(p.city)}</option>`).join('')}</datalist>
      </details>
      <div class="ar-acts"><button class="btn sm" type="button" data-post ${s.n ? '' : 'disabled'}>📝 글로 자랑하기</button><button class="btn sm" type="button" data-exp ${s.n ? '' : 'disabled'}>📤 내보내기</button><label class="btn sm">📥 가져오기<input type="file" accept=".json,application/json" hidden data-imp></label></div>
      <p class="ar-hint">기록은 이 기기에만 저장돼요(서버로 안 감). 기기를 바꾸려면 내보내기 → 가져오기.</p>
      <div class="ar-logs">${L.map(f => { const o = apOf(f.from), d = apOf(f.to); return `<div class="ar-log" data-id="${esc(f.id)}"><div class="ar-ld">${esc(f.date)}</div><div class="ar-lr"><b>${esc(f.from)}</b> → <b>${esc(f.to)}</b> <small>${esc(apName(o))} → ${esc(apName(d))}</small></div><div class="ar-lm">${[f.flt, f.al && altLabel(f.al), f.type, f.reg, f.seat && f.seat + ' ' + (CLS[f.cls] || ''), f._km && fmt(f._km) + 'km'].filter(Boolean).map(esc).join(' · ')}${f.note ? `<br><small>${esc(f.note)}</small>` : ''}</div><button class="ar-del" type="button" title="지우기">🗑</button></div>`; }).join('')}</div>`);
    const form = $('.ar-form', body);
    if (pre && pre.al) form.al.value = pre.al;
    const toCode = v => { v = String(v || '').trim(); const ex = apOf(v); if (ex) return ex.iata; const l = searchAirports(v, 1); return l[0] ? l[0].iata : ''; };
    form.onsubmit = e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form));
      const from = toCode(fd.from), to = toCode(fd.to);
      if (!from || !to) return alertBox('공항을 못 찾았어요. 코드(ICN)나 이름으로 적어 주세요.', '공항', '🛫');
      const L2 = logs(); L2.push({ id: Date.now().toString(36), date: fd.date, flt: String(fd.flt || '').toUpperCase().trim(), from, to, al: fd.al, type: String(fd.type || '').toUpperCase().trim(), reg: String(fd.reg || '').toUpperCase().trim(), seat: String(fd.seat || '').toUpperCase().trim(), cls: fd.cls, note: fd.note });
      saveLogs(L2.slice(-2000)); viewLog(c);
    };
    body.querySelectorAll('.ar-del').forEach(b => b.onclick = async () => {
      if (!await confirmBox('이 기록을 지울까요?', '기록 지우기', '지우기')) return;
      saveLogs(logs().filter(x => x.id !== b.closest('.ar-log').dataset.id)); viewLog(c);
    });
    $('[data-exp]', body).onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(logs(), null, 1)], { type: 'application/json' })); a.download = 'deokjil-flights.json'; a.click(); };
    $('[data-imp]', body).onchange = async e => {
      try {
        const arr = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(arr)) throw new Error('형식이 달라요');
        const cur = logs(), ids = new Set(cur.map(x => x.id));
        const add = arr.filter(x => x && x.from && x.to && !ids.has(x.id)).map(x => ({ id: String(x.id || Math.random().toString(36).slice(2)), date: String(x.date || ''), flt: String(x.flt || ''), from: String(x.from), to: String(x.to), al: String(x.al || ''), type: String(x.type || ''), reg: String(x.reg || ''), seat: String(x.seat || ''), cls: String(x.cls || 'Y'), note: String(x.note || '') }));
        saveLogs(cur.concat(add)); await alertBox(`${add.length}개를 가져왔어요.`, '가져오기', '✅'); viewLog(c);
      } catch (err) { alertBox('파일을 못 읽었어요: ' + err.message, '가져오기', '⚠️'); }
    };
    $('[data-post]', body).onclick = () => {
      const lines = [`✈️ 지금까지 **${s.n}번** 탔고, **${fmt(s.km)}km**(지구 ${(s.km / 40075).toFixed(2)}바퀴) 날았어요!`, '', `- 🛫 공항 ${s.aps.size}곳 · 🌏 나라 ${s.cc.size}곳 · ⏱ 하늘에서 약 ${fmt(s.min / 60)}시간`];
      const ta = top(s.al, 3); if (ta.length) lines.push(`- 🏢 많이 탄 항공사: ${ta.map(([k, v]) => `${altLabel(k)} ${v}번`).join(', ')}`);
      const tt = top(s.ty, 3); if (tt.length) lines.push(`- 🛩 많이 탄 기종: ${tt.map(([k, v]) => `${k} ${v}번`).join(', ')}`);
      if (s.longest && s.longest._km) lines.push(`- 📏 가장 먼 비행: ${s.longest.from} → ${s.longest.to} (${fmt(s.longest._km)}km)`);
      lines.push('', '최근 탑승', ...L.slice(0, 5).map(f => `- ${f.date} ${f.flt || ''} ${f.from}→${f.to} ${f.type || ''}`.replace(/\s+/g, ' ')), '', '여러분의 탑승 기록도 들려주세요! (덕질역 ✈️ 항공 → 내 탑승 기록)');
      try { localStorage.setItem('deokjil_mdraft_new', JSON.stringify({ board: 'daily', title: `✈️ 내 비행 기록 ${s.n}번 · ${fmt(s.km)}km`, body: lines.join('\n') })); } catch (e) {}
      location.hash = '#/write/daily';
    };
    if (s.n) {
      const h = await mountMap($('.ar-map', body), { center: [36.5, 127.8], zoom: 3 });
      if (my !== tok) { h.remove(); return; }
      map = h;
      const M = h.M, pts = [], seen = new Set();
      for (const f of L) {
        const o = apOf(f.from), d = apOf(f.to); if (!o || !d) continue;
        M.line(gc([o.lat, o.lon], [d.lat, d.lon]), { color: '#1c7ed6', weight: 2, opacity: .65 });
        for (const p of [o, d]) if (!seen.has(p.iata)) { seen.add(p.iata); M.dot([p.lat, p.lon], { r: 4, color: '#fff', weight: 1.5, fill: '#e03131' }, `${p.iata} ${apName(p)}`); pts.push([p.lat, p.lon]); }
      }
      M.fit(pts, { pad: 30, maxZoom: 6 });
    }
  }

  /* ---------- 🎮 공항 코드 퀴즈 ---------- */
  function viewQuiz(c) {
    const my = tok;
    const pool = AP.list.filter(p => p.ko);
    const alPool = AL.list.filter(a => a.ko && a.iata);
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const make = () => {
      const kind = Math.random();
      if (kind < 0.4) { const ans = pool[Math.floor(Math.random() * pool.length)]; const opts = shuffle([ans, ...shuffle(pool.filter(p => p !== ans && p.ko !== ans.ko)).slice(0, 3)]); return { q: `<b class="ar-big">${ans.iata}</b> 는 어느 공항?`, opts: opts.map(p => p.ko), ans: ans.ko, sub: `${ans.iata} · ${ans.icao} · ${ans.en}` }; }
      if (kind < 0.75) { const ans = pool[Math.floor(Math.random() * pool.length)]; const opts = shuffle([ans, ...shuffle(pool.filter(p => p !== ans && p.iata !== ans.iata)).slice(0, 3)]); return { q: `<b>${esc(ans.ko)}</b>의 IATA 코드는?`, opts: opts.map(p => p.iata), ans: ans.iata, sub: `${ans.ko} = ${ans.iata} (ICAO ${ans.icao})` }; }
      const ans = alPool[Math.floor(Math.random() * alPool.length)]; const opts = shuffle([ans, ...shuffle(alPool.filter(a => a !== ans && a.ko !== ans.ko)).slice(0, 3)]);
      return { q: `항공사 코드 <b class="ar-big">${ans.iata}</b> · <b>${ans.icao}</b> 는?`, opts: opts.map(a => a.ko), ans: ans.ko, sub: `${ans.ko} = ${ans.iata} / ${ans.icao}` };
    };
    let n = 0, score = 0, cur = null;
    const body = shell(c, 'quiz', `<div class="ar-quiz"></div>`), box = $('.ar-quiz', body);
    const next = () => {
      if (my !== tok) return;
      if (n >= 10) {
        const best = Math.max(score, store.get(QUIZ_KEY, 0)); store.set(QUIZ_KEY, best);
        box.innerHTML = `<div class="ar-qend"><div class="ar-big">${score} / 10</div><p>${score >= 9 ? '🏆 공항 박사!' : score >= 7 ? '✈️ 베테랑 승객' : score >= 4 ? '🧳 여행 좀 다녀 봤네요' : '🛫 이제 막 탑승!'}</p><p class="ar-dim">내 최고 ${best}점</p><button class="btn primary" type="button">다시 하기</button></div>`;
        $('button', box).onclick = () => { n = 0; score = 0; next(); };
        return;
      }
      cur = make(); n++;
      box.innerHTML = `<div class="ar-qn">${n} / 10 · 점수 ${score}</div><div class="ar-qq">${cur.q}</div><div class="ar-qo">${cur.opts.map(o => `<button class="btn" type="button">${esc(o)}</button>`).join('')}</div><div class="ar-qs"></div>`;
      box.querySelectorAll('.ar-qo button').forEach(b => b.onclick = () => {
        const ok = b.textContent === cur.ans; if (ok) score++;
        box.querySelectorAll('.ar-qo button').forEach(x => { x.disabled = true; if (x.textContent === cur.ans) x.classList.add('ok'); else if (x === b) x.classList.add('no'); });
        $('.ar-qs', box).innerHTML = `${ok ? '⭕ 정답!' : '❌ 아쉬워요'} <small>${esc(cur.sub)}</small>`;
        setTimeout(next, ok ? 900 : 1800);
      });
    };
    next();
  }

  /* ---------- 라우트 ---------- */
  async function view(a, b) {
    stop();
    const c = document.getElementById('content');
    document.title = '항공 · 덕질역';
    try { await loadData(); } catch (e) { c.innerHTML = `<div class="msg err">공항 자료를 못 불러왔어요: ${esc(e.message)}</div>`; return; }
    if (a === 'apt') return viewApt(c, b);
    if (a === 'flt') return viewFlt(c, b);
    if (a === 'log') return viewLog(c);
    if (a === 'quiz') return viewQuiz(c);
    return viewLive(c);
  }
  window.Air = { view, stop, _search: searchAirports, _gc: gc };
})();
