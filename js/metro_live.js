/* ==========================================================
   metro_live.js — 실시간 전철 공용 도구 (window.MetroLive)
   · 다음 열차: 서버 함수 metro /arrivals(도착정보) → 안 되면 /positions(열차 위치)로 "몇 정거장 전" 어림
   · 서울교통공사(공공데이터포털) metro-plus: /path 최단경로·환승 이동 시간, /exit 빠른하차·빠른환승 문, /sch 역 시간표(막차)
   · 즐겨찾기(localStorage deokjil_favs: 역·길찾기 경로, 버스는 bus.js 즐겨찾기 deokjil_bus_fav 그대로) → 홈 알림판
   · 막차 알리미(localStorage deokjil_last_alarm): 사이트가 열려 있는 동안 30초마다 확인해 브라우저 알림
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG || {}, K = window.Common || {};
  const esc = K.esc || (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/역$/, '').replace(/\s+/g, '');
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const FAV = 'deokjil_favs', ALARM = 'deokjil_last_alarm', BUSFAV = 'deokjil_bus_fav';

  /* ---------- 서버 ---------- */
  const MEM = new Map();
  async function fn(name, path, ttl) {
    if (!C.supabaseUrl) throw new Error('실시간 정보는 Supabase 서버를 연결해야 볼 수 있어요.');
    const url = C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/' + name + path, hit = MEM.get(url);
    if (hit && Date.now() - hit.at < ttl) return hit.p;
    const p = (async () => {
      let r; try { r = await fetch(url, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
      catch (e) { throw new Error('서버에 연결하지 못했어요.'); }
      let d = null; try { d = await r.json(); } catch (e) {}
      if (!d) throw new Error(r.status === 404 ? '서버가 아직 준비되지 않았어요.' : '정보를 불러오지 못했어요.');
      if (!d.ok) { const e = new Error(d.message || '정보를 불러오지 못했어요.'); e.code = d.code; throw e; }
      return d;
    })();
    MEM.set(url, { at: Date.now(), p }); p.catch(() => MEM.delete(url));
    if (MEM.size > 300) MEM.delete(MEM.keys().next().value);
    return p;
  }
  const q = o => '?' + Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  const arrivals = (line, st) => fn('metro', '/arrivals' + q({ line, station: st }), 20e3);
  const positions = line => fn('metro', '/positions' + q({ line }), 20e3);
  const plusPath = (from, to, at, type) => fn('metro-plus', '/path' + q({ from, to, at, type: type || 'duration' }), 60e3).then(d => d.path);
  const exits = st => fn('metro-plus', '/exit' + q({ station: st }), 36e5).then(d => d.exits || []);
  // 역 정보: 서울교통공사 1~8호선 역은 서울 열린데이터광장(station-info 함수),
  // 코레일 등 나머지 역은 국가철도공단 파일 데이터로 만든 data/korail-stinfo.json (tools/korail_stinfo.py)
  let KR = null;
  const korail = () => KR || (KR = fetch('data/korail-stinfo.json').then(r => r.ok ? r.json() : { st: {} }).catch(() => ({ st: {} })));
  const kkey = s => String(s || '').replace(/\(.*?\)|\s/g, '').replace(/역$/, '');
  // 서울 자료가 없는 역(코레일 등)은 레일포털(rail 함수 /station: 환승 칸·계단/엘리베이터 칸·화장실)을 먼저 받고 파일 자료로 채워요
  const kricStation = (line, st) => fn('rail', '/station' + q({ line, station: st }), 36e5).catch(() => null);
  async function railStation(line, st) {
    st = kkey(st);   // '구룡역'처럼 끝에 역이 붙어 오면 레일포털에서 못 찾아요
    const [d, K] = await Promise.all([fn('station-info', '/station' + q({ line, station: st }), 36e5).catch(e => ({ err: e })), korail()]);
    const k = (K.st || {})[kkey(st)];
    const xferCar = k ? (k.xferCar || []).filter(r => sameLine(r.ln, line)) : [];
    const good = d && !d.err && !d.notFound && d.configured !== false;
    if (good) return xferCar.length ? { ...d, xferCar } : d;
    const kr = await kricStation(line, st);
    const kg = kr && !kr.notFound && (kr.transfer || []).length + (kr.stairCar || []).length + (kr.elevCar || []).length + (kr.toilet || []).length > 0;
    if (!k && !kg) { if (d && d.err) throw d.err; return d; }
    const mine = a => { const l = (a || []).filter(r => sameLine(r.ln, line)); return l.length ? l : (a || []); };
    const pick = (a, b) => (a && a.length ? a : (b || []));
    const r = { ok: true, line, station: st, src: kg ? 'kric' : 'korail',
      transfer: kg ? kr.transfer || [] : [],
      // 방면이 적힌 파일 자료가 있으면 그걸(방면별로 고를 수 있어요), 없으면 레일포털 승강장별 자료
      stairCar: pick(k && k.stairCar, kg && kr.stairCar), elevCar: pick(k && k.elevCar, kg && kr.elevCar),
      toilet: pick(kg && kr.toilet, k && mine(k.toilet)), elevator: pick(k && mine(k.elevator), kg && kr.elevator), gate: k ? mine(k.gate) : [], xferCar, missing: [] };
    if (!r.toilet.length && !r.elevator.length && !r.gate.length && !xferCar.length && !r.stairCar.length && !r.elevCar.length && !r.transfer.length) return { ok: true, src: r.src, notFound: true };
    return r;
  }
  /* 코레일 빠른 환승 문 → doorsFor 와 같은 모양 */
  function xferDoors(d, toLine, term) {
    let l = (d && d.xferCar || []).filter(r => sameLine(r.to, toLine));
    const t = term && l.filter(r => r.dir && norm(term).includes(norm(r.dir)));
    if (t && t.length) l = t;
    const seen = new Set();
    return l.filter(r => { const k = r.car + '-' + r.door; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4)
      .map(r => ({ door: r.car + '-' + r.door, pos: '빠른 환승' + (r.after ? ` · ${r.after} 방면` : ''), fac: '빠른 환승' }));
  }
  const sch = (st, wk) => fn('metro-plus', '/sch' + q({ station: st, wk }), 36e5).then(d => d.trains || []);

  /* ---------- 시간 ---------- */
  const kst = (t = Date.now()) => new Date(t + 9 * 36e5);
  const pad = n => String(n).padStart(2, '0');
  const atStr = (t = Date.now()) => { const k = kst(t); return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`; };
  const clock = t => { const k = kst(t); return pad(k.getUTCHours()) + ':' + pad(k.getUTCMinutes()); };
  /* "HH:MM:SS" → 그날(한국 시간) 그 시각의 ms. 새벽 3시 전 시각은 운행일 다음 날로 */
  function todayAt(hms, base = Date.now()) {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(hms || ''); if (!m) return null;
    const k = kst(base); let day0 = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - 9 * 36e5;
    if (k.getUTCHours() < 3) day0 -= 864e5;                       // 지금이 새벽이면 운행일은 어제
    let h = +m[1]; if (h < 3) h += 24;
    return day0 + ((h * 60 + +m[2]) * 60 + (+m[3] || 0)) * 1000;
  }
  const minsLeft = ms => Math.round((ms - Date.now()) / 60e3);
  const wkNow = () => { const RT = window.RailTime; const d = RT ? RT.serviceNow().day : (kst().getUTCDay() === 0 ? 9 : kst().getUTCDay() === 6 ? 7 : 8); return d === 7 ? '주말' : d === 9 ? '공휴일' : '평일'; };

  /* ---------- 노선 자료 ---------- */
  let LINES = null;
  const lines = () => LINES || (LINES = fetch('data/metro-lines.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('노선 자료를 불러오지 못했어요.'); return r.json(); }).then(d => d.lines).catch(e => { LINES = null; throw e; }));
  /* 노선 안 역 그래프: 거리(정거장 수) */
  function graphOf(L) {
    if (L._g) return L._g;
    const g = new Map(), add = (a, b) => { (g.get(a) || g.set(a, new Set()).get(a)).add(b); (g.get(b) || g.set(b, new Set()).get(b)).add(a); };
    L.segments.forEach((sg, si) => { const s = sg.stations; for (let i = 0; i + 1 < s.length; i++) add(s[i], s[i + 1]); if (L.circle && si === 0) add(s[s.length - 1], s[0]); });
    return (L._g = g);
  }
  function dist(L, a, b) {
    const g = graphOf(L); if (!g.has(a) || !g.has(b)) return null; if (a === b) return 0;
    const seen = new Map([[a, 0]]), qu = [a];
    while (qu.length) { const x = qu.shift(), d = seen.get(x); for (const y of g.get(x)) if (!seen.has(y)) { if (y === b) return d + 1; seen.set(y, d + 1); qu.push(y); } }
    return null;
  }
  /* 진행 방향: from → next 가 어느 갈래에서 앞(0번)쪽인지 */
  function dirOf(L, from, next) {
    for (let si = 0; si < L.segments.length; si++) {
      const s = L.segments[si].stations, i = s.indexOf(from), j = s.indexOf(next); if (i < 0 || j < 0) continue;
      const loop = L.circle && si === 0, n = s.length;
      if (loop) { const fwd = (i + 1) % n === j; return { loop: true, seg: s, i, fwd, label: fwd ? '내선' : '외선' }; }
      if (Math.abs(i - j) !== 1) continue;
      const low = j < i, dirs = L.dirs || ['상행', '하행'];
      return { loop: false, seg: s, i, low, label: low ? dirs[0] : dirs[1] };
    }
    return null;
  }
  /* 순환선에서 그 방향으로 몇 정거장 */
  const loopSteps = (D, a, b) => { const s = D.seg, n = s.length, i = s.indexOf(a), j = s.indexOf(b); if (i < 0 || j < 0) return null; return D.fwd ? (j - i + n) % n : (i - j + n) % n; };
  /* 종착역이 내릴 역(alight)까지 가는가 */
  function reaches(L, D, from, alight, terminal) {
    const T = norm(terminal); if (!T) return true;
    if (D && D.loop) { const a = loopSteps(D, from, alight), t = loopSteps(D, from, T); return a == null || t == null || t === 0 || t >= a; }
    const da = dist(L, from, alight), dt = dist(L, from, T), at = dist(L, alight, T);
    if (da == null || dt == null || at == null) return true;     // 다른 노선 직통(모르는 역)은 통과
    return dt === da + at;
  }

  /* ---------- 다음 열차 ---------- */
  /* 도착정보 한 줄 → 지금부터 몇 초 뒤 (모르면 null) */
  function etaOf(a, fetchedAt) {
    let s = null; const m = String(a.message || ''), st = String(a.state || '');
    if (a.seconds > 0) s = a.seconds;
    else { let r;
      if ((r = /(\d+)\s*분\s*(?:(\d+)\s*초)?/.exec(m))) s = +r[1] * 60 + (+r[2] || 0);
      else if ((r = /(\d+)\s*초/.exec(m))) s = +r[1];
      else if ((r = /\[(\d+)\]\s*번째/.exec(m))) s = +r[1] * 120;
      else if (/전역\s*(도착|진입)/.test(m) || /전역/.test(st)) s = 100;
      else if (/전역\s*출발/.test(m)) s = 80;
      else if (/진입/.test(m + st)) s = 30;
      else if (/도착/.test(m + st)) s = 0;
      else if (/출발/.test(m + st)) return null;
    }
    if (s == null) return null;
    const lag = fetchedAt ? Math.max(0, (Date.now() - new Date(fetchedAt)) / 1000) : 0;
    return Math.max(0, Math.round(s - lag));
  }
  /* line 에서 from 역, 다음 역 next 쪽으로, alight 까지 가는 열차 → [{sec, terminal, trainNo, express, last, src}] */
  async function nextTrains(lineName, from, next, alight) {
    const Ls = await lines(), L = Ls.find(l => l.name === lineName); if (!L) return { list: [], src: '' };
    from = norm(from); next = norm(next); alight = norm(alight || next);
    const D = dirOf(L, from, next);
    try {
      const d = await arrivals(L.name, from);
      const list = (d.arrivals || []).filter(a => {
        const tw = String(a.towards || '').replace(/\s+/g, ''), byTw = tw.includes(next + '방면');
        const byDir = !!(D && a.direction && (a.direction === D.label || (D.loop && a.direction.startsWith(D.label))));
        if (!byTw && !byDir) return false;
        if (!byTw && [...(graphOf(L).get(from) || [])].some(x => x !== next && tw.includes(x + '방면'))) return false;   // 반대쪽 이웃 역 방면
        return reaches(L, D, from, alight, a.terminal || tw.split('행')[0]);
      }).map(a => ({ sec: etaOf(a, d.fetchedAt), terminal: a.terminal || String(a.towards || '').split('행')[0], trainNo: a.trainNo, express: a.express, last: a.lastTrain, msg: a.message, src: 'arr' }))
        .filter(a => a.sec != null).sort((a, b) => a.sec - b.sec);
      if (list.length || (d.arrivals || []).length) return { list, src: 'arr', at: d.fetchedAt };
    } catch (e) {}
    if (!D || D.loop) return { list: [], src: '' };
    try {
      const d = await positions(L.name), lag = Math.max(0, (Date.now() - new Date(d.fetchedAt)) / 1000);
      const list = (d.trains || []).filter(t => t.direction === D.label).map(t => {
        const s = norm(t.station), k = dist(L, s, from);
        if (k == null || (k === 0 && t.state === '출발')) return null;
        const dn = dist(L, s, next);                                         // 열차가 from 앞쪽(아직 안 온 쪽)에 있어야
        if (k > 0 && dn != null && dn !== k + 1) return null;
        if (!reaches(L, D, from, alight, t.terminal)) return null;
        const sec = Math.max(0, Math.round(k * 120 - (t.state === '출발' ? 40 : 0) - lag));
        return { sec, terminal: t.terminal, trainNo: t.trainNo, express: t.express, last: t.lastTrain, stops: k, src: 'pos' };
      }).filter(Boolean).sort((a, b) => a.sec - b.sec);
      return { list, src: 'pos', at: d.fetchedAt };
    } catch (e) { return { list: [], src: '', err: e.message }; }
  }
  const etaTxt = s => s == null ? '' : s < 45 ? '곧 도착' : s < 3600 ? Math.round(s / 60) + '분 후' : clock(Date.now() + s * 1000);

  /* ---------- 빠른하차·빠른환승 ---------- */
  const lineKey = s => norm(s).replace(/선$/, '').replace(/^0/, '');
  const sameLine = (a, b) => { const x = lineKey(a), y = lineKey(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
  /* rows: /exit 결과 · line: 타고 온 노선 · prev/toward: 들어온 방향 판단(그 역 다음 역 이름) · want: 'xf'(환승할 노선 이름) 또는 'out' */
  function doorsFor(rows, line, next, want, toLine) {
    let l = rows.filter(r => sameLine(r.line, line));
    const byDir = next ? l.filter(r => norm(r.next).includes(norm(next)) || norm(r.dir).includes(norm(next))) : [];
    if (byDir.length) l = byDir;
    const txt = r => (r.fac + ' ' + r.pos + ' ' + r.fn);
    let pick;
    if (want === 'xf') pick = l.filter(r => /환승/.test(txt(r)) && (!toLine || sameLine(txt(r).match(/[0-9가-힣]+선|\d+호선/g)?.find(x => sameLine(x, toLine)) || '', toLine)));
    if (want === 'xf' && !(pick && pick.length)) pick = l.filter(r => /환승/.test(txt(r)));
    if (want === 'out') pick = l.filter(r => /출구|계단|에스컬|엘리|승강/.test(txt(r)) && !/환승/.test(txt(r)));
    const seen = new Set();
    return (pick || []).filter(r => { const k = r.door + '|' + r.pos; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
  }
  const doorHtml = l => l.map(r => `<span class="ml-door"><b>${esc(r.door)}</b> <small>${esc([r.pos || r.fac, r.elv ? '엘리베이터 ' + r.elv : ''].filter(Boolean).join(' · '))}</small></span>`).join('');

  /* 레일포털 역 정보 → 빠른하차 문(계단·승강기 가까운 문) */
  function railDoors(d, toward) {
    if (toward && d) { const f = l => (l || []).filter(r => r.kind && norm(r.kind).includes(norm(toward))); const st = f(d.stairCar), el = f(d.elevCar); if (st.length || el.length) d = { ...d, stairCar: st, elevCar: el }; }
    const one = (r, what) => ({ door: r.car && r.door ? `${r.car}-${r.door}` : (r.car || r.door), pos: what + (r.plf ? ` · ${r.plf}번 승강장` : '') + (r.kind && !/일반|^$/.test(r.kind) ? ' · ' + r.kind : ''), fac: what });
    const l = [...(d.stairCar || []).map(r => one(r, '🪜 계단')), ...(d.elevCar || []).map(r => one(r, '🛗 엘리베이터'))].filter(x => x.door);
    const seen = new Set(); return l.filter(x => { const k = x.door + x.fac; if (seen.has(k)) return false; seen.add(k); return true; });
  }
  /* 레일포털 환승 거리(m) → 걸리는 초 (1.1m/s + 계단·대기 30초) */
  function railTransfer(d, toLine) {
    const l = (d && d.transfer || []).filter(t => t.dist);
    const t = l.find(x => sameLine(x.line, toLine) || String(toLine).includes(x.line)) || (l.length === 1 ? l[0] : null);
    return t ? { sec: t.sec || Math.round(t.dist / 1.1) + 30, dist: t.dist, from: t.from, to: t.to } : null;
  }
  /* 역 정보 창 내용 — 칸 그림(빠른하차) · 환승 카드 · 출구 번호 배지(엘리베이터) · 화장실 목록 */
  const CARS = { '1호선': 10, '2호선': 10, '3호선': 10, '4호선': 10, '5호선': 8, '6호선': 8, '7호선': 8, '8호선': 6, '9호선': 6, '신분당선': 6, '수인분당선': 6, '공항철도': 6, '우이신설선': 2, '서해선': 4, '경강선': 4, '경춘선': 8, '경의중앙선': 8 };
  function stationInfoHtml(d, o = {}) {
    const seoul = d && d.src === 'seoul', kor = d && d.src === 'korail';
    if (!d || d.configured === false) return '<div class="si-empty">역 정보 인증키를 준비하고 있어요.</div>';
    if (d.notFound) return `<div class="si-empty">${seoul || kor ? '이 역은 등록된 편의 정보가 없어요.' : '레일포털에서 이 역을 찾지 못했어요.'}</div>`;
    const lc = o.color || '#3182f6';
    const sec = (ic, t, body, cnt) => body ? `<section class="si-sec"><h4><span class="si-ic">${ic}</span>${t}${cnt ? `<small>${cnt}</small>` : ''}</h4>${body}</section>` : '';
    // 빠른하차: 방면별로 열차 칸을 그리고, 계단·엘리베이터 가까운 문을 칸 위에 표시
    const doorRows = [...(d.stairCar || []).map(r => ({ ...r, t: /에스컬/.test(r.kind || '') ? 'esc' : 'stair' })), ...(d.elevCar || []).map(r => ({ ...r, t: 'elv' }))]
      .map(r => ({ car: parseInt(r.car) || 0, door: r.door, t: r.t, dir: String(r.kind || '').split('·').map(x => x.trim()).find(x => /방면/.test(x)) || (r.plf ? r.plf + '번 승강장' : '') })).filter(r => r.car);
    const byDir = new Map(); doorRows.forEach(r => (byDir.get(r.dir) || byDir.set(r.dir, []).get(r.dir)).push(r));
    const nCar = Math.max(CARS[o.line] || 0, ...doorRows.map(r => r.car), 4);
    const TN = { stair: '계단', esc: '에스컬레이터', elv: '엘리베이터' };
    const train = [...byDir].map(([dir, l]) => {
      const cars = Array.from({ length: nCar }, (_, k) => {
        const here = l.filter(r => r.car === k + 1), seen = new Set();
        const tags = here.filter(r => { const key = r.door + r.t; if (seen.has(key)) return false; seen.add(key); return true; });
        return `<div class="si-car${tags.length ? ' on' : ''}"><span class="si-cn">${k + 1}</span>${tags.map(r => `<span class="si-tag ${r.t}" title="${TN[r.t]}">${k + 1}-${esc(r.door)}</span>`).join('')}</div>`;
      }).join('');
      return `<div class="si-train">${dir ? `<div class="si-dir">${esc(dir)} <i>→</i></div>` : ''}<div class="si-cars">${cars}</div></div>`;
    }).join('');
    const kinds = [...new Set(doorRows.map(r => r.t))];
    const doorBody = train && `${train}<div class="si-legend">${kinds.map(t => `<span><i class="si-dot ${t}"></i>${TN[t]}</span>`).join('')}<span class="si-hint">숫자 = 호차-문</span></div>`;
    const tf = (d.transfer || []).map(t => { const m = Math.max(1, Math.round((t.sec || (t.dist || 0) / 1.1 + 30) / 60)); return `<div class="si-xf"><span class="mt-badge"${o.colorOf && o.colorOf(t.line) ? ` style="--lc:${esc(o.colorOf(t.line))}"` : ''}>${esc(t.line)}</span><div class="si-xfm"><b>${t.dist ? t.dist + 'm' : '환승'}</b>${t.dist ? `<span>걸어서 약 ${m}분</span>` : ''}${t.from || t.to ? `<small>${esc(t.from)}${t.to ? ' → ' + esc(t.to) : ''}</small>` : ''}</div></div>`; }).join('');
    const EVST = { S: '보수 중', T: '운행 중지', I: '점검 중', B: '공사 중' };
    const exitNo = e => { const m = String(e || '').match(/\d+/); return m ? m[0] : ''; };
    const ev = (d.elevator || []).slice().sort((a, b) => (parseInt(exitNo(a.exit)) || 99) - (parseInt(exitNo(b.exit)) || 99)).map(t => `<li class="si-row"><span class="si-exit${exitNo(t.exit) ? '' : ' in'}">${exitNo(t.exit) || '안'}</span><div>${t.from ? `<b>${esc(t.from)}${t.to ? ' <i>↔</i> ' + esc(t.to) : ''}</b>${t.loc ? `<small>${esc(t.loc)}</small>` : ''}` : `<b class="si-loc">${esc(t.loc || '엘리베이터')}</b>`}</div>${EVST[t.st] ? `<span class="si-st bad">${EVST[t.st]}</span>` : t.st ? '<span class="si-st ok">운행</span>' : ''}</li>`).join('');
    const toi = (d.toilet || []).map(t => `<li class="si-row"><span class="si-gate${/안/.test(t.gate || '') ? ' in' : ''}">${esc(t.gate || '위치')}</span><div><b>${esc([t.ground, t.floor].filter(Boolean).join(' ') || '역 안')}${t.exit ? ` · ${esc(t.exit)}번 출구 쪽` : ''}</b><small>${esc([t.sex, t.loc].filter(Boolean).join(' · '))}</small></div>${t.wc ? '<span class="si-st ok" title="휠체어 사용 가능">♿</span>' : ''}${t.diaper ? '<span class="si-st">기저귀대</span>' : ''}</li>`).join('');
    const gates = new Map(); (d.gate || []).forEach(g => { if (g.exit && g.fac) (gates.get(g.exit) || gates.set(g.exit, []).get(g.exit)).push(g.fac); });
    const gt = [...gates].sort((a, b) => (parseInt(a[0]) || 99) - (parseInt(b[0]) || 99)).map(([e, f]) => `<li class="si-row"><span class="si-exit">${esc(e)}</span><div><small>${esc([...new Set(f)].slice(0, 8).join(', '))}</small></div></li>`).join('');
    // 빠른 환승(코레일): 갈아탈 노선·방면별로 몇 호차 몇 번 문
    const xg = new Map(); (d.xferCar || []).forEach(r => { const k = r.to + '|' + (r.after || '') + '|' + (r.dir || ''); (xg.get(k) || xg.set(k, []).get(k)).push(r); });
    const xc = [...xg].map(([k, l]) => { const [to, after, dir] = k.split('|'), seen = new Set(); const ds = l.filter(r => { const z = r.car + '-' + r.door; if (seen.has(z)) return false; seen.add(z); return true; });
      return `<li class="si-row"><span class="mt-badge"${o.colorOf && o.colorOf(to) ? ` style="--lc:${esc(o.colorOf(to))}"` : ''}>${esc(to)}</span><div><b>${after ? esc(after) + ' 방면으로' : esc(to) + ' 갈아타기'}</b><small>${dir ? esc(dir) + '행 열차에서' : '이 열차에서'}</small></div><span class="si-doors">${ds.map(r => `<span class="si-tag">${esc(r.car)}-${esc(r.door)}</span>`).join('')}</span></li>`; }).join('');
    const NM = { transfer: '환승정보', stairCar: '인접 계단 차량번호', elevCar: '인접 승강기 차량번호', toilet: '화장실', elevator: '엘리베이터', gate: '출구정보' };
    const html = sec('🚪', '빠른하차', doorBody)
      + sec('🔁', '환승', tf && `<div class="si-xfs">${tf}</div>`)
      + sec('⚡', '빠른 환승', xc && `<ul class="si-list">${xc}</ul><div class="si-legend"><span class="si-hint">숫자 = 호차-문</span></div>`)
      + sec('🛗', '엘리베이터', ev && `<ul class="si-list">${ev}</ul>`, (d.elevator || []).length + '대')
      + sec('🚻', '화장실', toi && `<ul class="si-list">${toi}</ul>`)
      + sec('🚶', '출구별 주요 시설', gt && `<ul class="si-list">${gt}</ul>`);
    return `<div class="si" style="--lc:${esc(lc)}">${html || '<div class="si-empty">이 역은 등록된 편의 정보가 없어요.</div>'}`
      + (d.missing && d.missing.length ? `<div class="hint">레일포털에서 아직 활용신청하지 않은 정보: ${d.missing.map(m => NM[m] || m).join(', ')}</div>` : '')
      + `<div class="si-credit">자료 · ${seoul ? '서울 열린데이터광장(서울교통공사)' + (d.xferCar && d.xferCar.length ? ' · 국가철도공단' : '') : kor ? '국가철도공단(공공데이터포털)' : '레일포털(국가철도공단 철도산업정보센터)' + (d.elevator && d.elevator.length || d.xferCar && d.xferCar.length ? ' · 국가철도공단' : '')}</div></div>`;
  }
  async function openStationInfo(lines_, st) {
    st = kkey(st);
    const W = window.Common && window.Common.openWin; if (!W) return;
    let Ls = []; try { Ls = await lines(); } catch (e) {}
    const col = l => (Ls.find(x => x.name === l) || {}).color || '#3182f6';
    const colorOf = n => { const k = String(n || '').replace(/\s/g, ''); const L = Ls.find(x => x.name === k || x.name === k + '호선' || x.name === k + '선' || (k.length > 1 && x.name.startsWith(k))); return L && L.color; };
    const w = W({ title: `${st}역 정보`, width: 560, html: `<div class="si-head"><b>${esc(st)}</b>${lines_.map(l => `<span class="mt-badge" style="--lc:${esc(col(l))}">${esc(l)}</span>`).join('')}</div>`
      + lines_.map((l, i) => `<div class="ml-sinfo" data-i="${i}">${lines_.length > 1 ? `<h3 class="ml-sl"><span class="mt-badge" style="--lc:${esc(col(l))}">${esc(l)}</span></h3>` : ''}<div class="loading">역 정보 불러오는 중…</div></div>`).join('') });
    lines_.forEach((l, i) => railStation(l, st).then(d => { const el = w.el.querySelector(`.ml-sinfo[data-i="${i}"] .loading`); if (el) el.outerHTML = stationInfoHtml(d, { line: l, color: col(l), colorOf }); })
      .catch(e => { const el = w.el.querySelector(`.ml-sinfo[data-i="${i}"] .loading`); if (el) el.outerHTML = `<div class="msg err">${esc(e.message)}</div>`; }));
  }

  /* ---------- 막차 ---------- */
  /* line 의 from 역에서 next 쪽, alight 까지 가는 오늘 막차 출발 시각(ms). 서울교통공사 시간표 → 안 되면 레일포털 시각표 */
  async function lastTrain(lineName, from, next, alight) {
    const Ls = await lines(), L = Ls.find(l => l.name === lineName); if (!L) return null;
    from = norm(from); next = norm(next); alight = norm(alight || next);
    const D = dirOf(L, from, next); if (!D) return null;
    let rows = [];
    try { rows = await sch(from, wkNow()); } catch (e) {}
    let l = rows.filter(r => sameLine(r.line, L.name) && (r.dir === D.label || (D.loop && String(r.dir).startsWith(D.label))) && reaches(L, D, from, alight, r.to));
    const best = l.map(r => ({ ms: todayAt(r.dep || r.arr), to: r.to, no: r.no })).filter(r => r.ms).sort((a, b) => b.ms - a.ms)[0];
    if (best) return { ...best, src: '서울교통공사 시간표' };
    const RT = window.RailTime;
    if (RT) try {
      const now = RT.serviceNow(), T = await RT.load(L.name, now.day);
      if (T && T.st && T.tr) {
        const si = T.st.indexOf(from), ai = T.st.indexOf(alight); let top = null;
        if (si >= 0 && ai >= 0) Object.entries(T.tr).forEach(([no, tr]) => {
          const s = tr.s || []; let fi = -1, af = -1;
          for (let k = 0; k < s.length; k += 3) { if (s[k] === si) fi = k; if (s[k] === ai) af = k; }
          if (fi < 0 || af <= fi) return;
          const sec = s[fi + 2] ?? s[fi + 1]; if (sec != null && (!top || sec > top.sec)) top = { sec, no };
        });
        if (top) { const k = kst(); const day0 = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - 9 * 36e5 - (now.sec >= 864e2 ? 864e5 : 0); return { ms: day0 + top.sec * 1000, no: top.no, src: '열차 시각표' }; }
      }
    } catch (e) {}
    return null;
  }
  const lastTxt = lt => { if (!lt) return ''; const m = minsLeft(lt.ms); return m < 0 ? `막차 ${clock(lt.ms)} 떠났어요` : `막차 ${clock(lt.ms)} · <b class="${m <= 30 ? 'ml-red' : ''}">막차까지 ${m >= 60 ? Math.floor(m / 60) + '시간 ' : ''}${m % 60}분</b>`; };

  /* ---------- 즐겨찾기 ---------- */
  const favs = () => store.get(FAV, []);
  const favKey = f => f.t === 'st' ? `st:${f.line}:${f.st}` : `rt:${f.from}>${f.to}`;
  const isFav = f => favs().some(x => favKey(x) === favKey(f));
  function toggleFav(f) {
    const l = favs(), k = favKey(f), i = l.findIndex(x => favKey(x) === k);
    if (i >= 0) l.splice(i, 1); else l.unshift(f);
    store.set(FAV, l.slice(0, 20)); return i < 0;
  }

  /* 경로(여러 구간) 막차: 구간마다 막차 시각 - 출발역에서 그 구간 타는 곳까지 걸리는 시간(off초) 중 가장 이른 것 = 출발역에서 늦어도 떠나야 할 시각 */
  async function routeLast(legs) {
    const r = await Promise.all(legs.map(l => lastTrain(l.line, l.from, l.next, l.alight).catch(() => null)));
    let best = null;
    r.forEach((lt, i) => { if (!lt) return; const ms = lt.ms - (legs[i].off || 0) * 1000; if (!best || ms < best.ms) best = { ms, i, lt, leg: legs[i] }; });
    return best;
  }
  /* ---------- 막차 알리미 ---------- */
  // 알림 하나 = { label, legs:[{line, from, next, alight, off}], before(분) }
  const alarms = () => store.get(ALARM, []).filter(a => a && Array.isArray(a.legs));
  const alarmKey = a => a.legs.map(l => `${l.line}:${l.from}>${l.next}>${l.alight}`).join('|');
  const hasAlarm = a => alarms().some(x => alarmKey(x) === alarmKey(a));
  async function toggleAlarm(a) {
    const l = alarms(), i = l.findIndex(x => alarmKey(x) === alarmKey(a));
    if (i >= 0) { l.splice(i, 1); store.set(ALARM, l); return false; }
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} }
    l.push(Object.assign({ before: 15 }, a)); store.set(ALARM, l.slice(-10)); check(); return true;
  }
  const bellHtml = a => `<button type="button" class="ml-bell${hasAlarm(a) ? ' on' : ''}" data-alarm="${esc(JSON.stringify(a))}" title="막차 15분 전에 알림">${hasAlarm(a) ? '🔔 알림 켬' : '🔕 막차 알림'}</button>`;
  /* data-alarm 버튼 연결 */
  function bindBells(root) {
    root.querySelectorAll('[data-alarm]').forEach(b => b.onclick = async e => {
      e.preventDefault(); e.stopPropagation();
      const a = JSON.parse(b.dataset.alarm), on = await toggleAlarm(a);
      const denied = on && 'Notification' in window && Notification.permission === 'denied';
      toast(on ? `🔔 <b>${esc(a.label)}</b> 막차 15분 전에 알려 드려요.<br><small>${denied ? '브라우저 알림이 막혀 있어서 사이트 안 알림으로만 보여요.' : '사이트(탭)가 열려 있을 때 알려요.'}</small>` : '🔕 막차 알림을 껐어요.');
      const host = b.parentNode; b.outerHTML = bellHtml(a); bindBells(host);
    });
  }
  function toast(msg) {
    let t = document.getElementById('mlToast');
    if (!t) { t = document.createElement('div'); t.id = 'mlToast'; t.className = 'ml-toast'; t.setAttribute('role', 'alert'); document.body.appendChild(t); t.onclick = () => t.remove(); }
    t.innerHTML = msg; clearTimeout(t._h); t._h = setTimeout(() => t.remove(), 15000);
  }
  async function check() {
    const l = alarms(); if (!l.length) return;
    const today = window.RailTime ? window.RailTime.serviceNow().date : atStr().slice(0, 10);
    let changed = false;
    for (const a of l) {
      if (a.done === today) continue;
      let lt = null; try { lt = await routeLast(a.legs); } catch (e) {}
      if (!lt) continue;
      const m = minsLeft(lt.ms);
      if (m <= (a.before || 15) && m >= -2) {
        a.done = today; changed = true;
        const body = `${a.label}: ${a.legs[0].from}역에서 늦어도 ${clock(lt.ms)}에 타야 해요 (${Math.max(0, m)}분 남음${lt.i > 0 ? ` · ${lt.leg.from} ${lt.leg.line} 막차 ${clock(lt.lt.ms)}` : ''})`;
        toast(`🌙 <b>막차 알림</b><br>${esc(body)}`);
        try { if ('Notification' in window && Notification.permission === 'granted') new Notification('🌙 덕질역 막차 알림', { body, icon: 'images/logo.png', tag: 'deokjil-last-' + alarmKey(a) }); } catch (e) {}
      }
    }
    if (changed) store.set(ALARM, l);
  }
  let alarmTimer = null;
  function startAlarms() { if (alarmTimer) return; alarmTimer = setInterval(() => { if (alarms().length) check(); }, 30e3); setTimeout(check, 3000); }

  /* ---------- 홈 알림판 ---------- */
  let homeTimer = null;
  async function busArr(s) {
    const reg = /^[si]:/.test(s.id) ? s.id[0] : 'g'; if (reg === 'g') return null;
    const p = { s: 'capital-bus/s', i: 'capital-bus/i' }[reg];
    const d = await fn(p, '/stations/' + encodeURIComponent(s.id.slice(2)) + '/arrivals', 25e3);
    return d.arrivals || [];
  }
  async function homeBoard(box) {
    if (homeTimer) { clearInterval(homeTimer); homeTimer = null; }
    if (!box) return;
    const draw = async () => {
      if (!document.body.contains(box)) { clearInterval(homeTimer); homeTimer = null; return; }
      const F = favs(), B = store.get(BUSFAV, { routes: [], stations: [] });
      const bs = (B.stations || []).slice(0, 4), br = (B.routes || []).slice(0, 6);
      if (!F.length && !bs.length && !br.length) {
        box.innerHTML = `<div class="sub-title"><span>⭐ 즐겨찾기 알림판</span></div><div class="panel raised ml-empty">자주 타는 역·길찾기 경로·버스 정류장을 ⭐로 담으면 여기서 다음 열차와 막차까지 남은 시간을 바로 볼 수 있어요. <a href="#/metro/map">🗺 노선도</a> · <a href="#/bus">🚌 버스</a></div>`;
        return;
      }
      const cards = await Promise.all([
        ...F.map(f => f.t === 'st' ? stCard(f) : rtCard(f)),
        ...bs.map(s => busCard(s)),
      ]);
      if (!document.body.contains(box)) return;
      box.innerHTML = `<div class="sub-title"><span>⭐ 즐겨찾기 알림판</span><small>${clock(Date.now())} 기준 · 30초마다 새로</small></div>
        <div class="ml-board">${cards.join('')}</div>
        ${br.length ? `<div class="ml-routes">${br.map(r => `<a class="btn sm" href="#/bus/route/${esc(r.id)}">🚌 ${esc(r.number)}</a>`).join('')}</div>` : ''}`;
      box.querySelectorAll('[data-rt]').forEach(a => a.addEventListener('click', () => { const f = F[+a.dataset.rt]; if (f && f.fromKey) store.set('deokjil_metro_route', { from: f.fromKey, to: f.toKey, go: true }); }));
      box.querySelectorAll('[data-unfav]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); const f = F[+b.dataset.unfav]; if (f) { toggleFav(f); draw(); } });
      bindBells(box);
    };
    const idx = f => favs().findIndex(x => favKey(x) === favKey(f));
    async function stCard(f) {
      const Ls = await lines().catch(() => []), L = Ls.find(l => l.name === f.line); if (!L) return '';
      const nb = [...graphOf(L).get(norm(f.st)) || []];
      const dirs = await Promise.all(nb.slice(0, 3).map(async n => {
        const [r, lt] = await Promise.all([nextTrains(L.name, f.st, n, n).catch(() => ({ list: [] })), lastTrain(L.name, f.st, n, n).catch(() => null)]);
        const a = { label: `${f.st} ${L.name} ${n} 방면`, legs: [{ line: L.name, from: f.st, next: n, alight: n, off: 0 }] };
        return `<div class="ml-dir"><small>${esc(n)} 방면</small> ${r.list.slice(0, 2).map(t => `<b>${esc(etaTxt(t.sec))}</b> <small>${esc(t.terminal)}행${t.last ? ' <span class="mt-last">막차</span>' : ''}</small>`).join(' · ') || '<small>정보 없음</small>'}
          ${lt ? `<div class="ml-last">${lastTxt(lt)} ${bellHtml(a)}</div>` : ''}</div>`;
      }));
      return `<a class="ml-card raised" href="#/metro/${encodeURIComponent(L.name)}" style="--lc:${esc(L.color)}"><div class="ml-h"><span class="mt-badge" style="--lc:${esc(L.color)}">${esc(L.name)}</span> <b>${esc(f.st)}</b><button type="button" class="ml-x" data-unfav="${idx(f)}" title="즐겨찾기 빼기">✕</button></div>${dirs.join('')}</a>`;
    }
    async function rtCard(f) {
      const legs = f.legs || [], g = legs[0]; let body = '<small>노선도에서 길찾기를 열어 보세요.</small>';
      if (g) {
        const [r, lt] = await Promise.all([nextTrains(g.line, g.from, g.next, g.alight).catch(() => ({ list: [] })), routeLast(legs).catch(() => null)]);
        const t = r.list[0], a = { label: `${f.from} → ${f.to}`, legs };
        body = `<div class="ml-dir"><small>${esc(g.line)} ${esc(g.next)} 방면</small> ${t ? `<b>${esc(etaTxt(t.sec))}</b> <small>${esc(t.terminal)}행</small>` : '<small>정보 없음</small>'}${legs.length > 1 ? ` <small>· 환승 ${legs.length - 1}번</small>` : ''}</div>
          ${lt ? `<div class="ml-last">${lastTxt(lt)}${lt.i > 0 ? ` <small>(${esc(lt.leg.from)} ${esc(lt.leg.line)} 막차 ${clock(lt.lt.ms)} 기준)</small>` : ''} ${bellHtml(a)}</div>` : ''}`;
      }
      return `<a class="ml-card raised" href="#/metro/map" data-rt="${idx(f)}"><div class="ml-h">🧭 <b>${esc(f.from)} → ${esc(f.to)}</b><button type="button" class="ml-x" data-unfav="${idx(f)}" title="즐겨찾기 빼기">✕</button></div>${body}</a>`;
    }
    async function busCard(s) {
      let rows = null, err = ''; try { rows = await busArr(s); } catch (e) { err = e.message; }
      const tm = v => !v ? '' : v.predictMinutes != null ? (v.predictMinutes === 0 ? '곧 도착' : v.predictMinutes + '분') : (v.message || '');
      const body = rows == null ? `<small>${err ? esc(err) : '경기 정류장은 노선을 눌러 도착정보를 봐요.'}</small>` : rows.length ? rows.slice(0, 4).map(a => `<div class="ml-dir"><b class="ml-bus">${esc(a.number)}</b> ${a.first ? `<b>${esc(tm(a.first))}</b>` : `<small>${esc(a.message || '도착 예정 없음')}</small>`}${a.second ? ` <small>· 다음 ${esc(tm(a.second))}</small>` : ''}</div>`).join('') : '<small>도착 예정 버스가 없어요.</small>';
      return `<a class="ml-card raised" href="#/bus/station/${esc(s.id)}?n=${encodeURIComponent(s.name)}"><div class="ml-h">🚏 <b>${esc(s.name)}</b></div>${body}</a>`;
    }
    box.innerHTML = '<div class="sub-title"><span>⭐ 즐겨찾기 알림판</span></div><div class="loading">⏳ 불러오는 중…</div>';
    await draw();
    homeTimer = setInterval(() => { if (!document.hidden) draw(); }, 30e3);
  }

  window.MetroLive = { CARS, norm, lines, graphOf, dist, dirOf, arrivals, positions, plusPath, exits, sch, railStation, railDoors, railTransfer, xferDoors, stationInfoHtml, openStationInfo, etaOf, nextTrains, etaTxt, doorsFor, doorHtml, lastTrain, routeLast, lastTxt, bellHtml, bindBells, clock, atStr, todayAt, minsLeft,
    favs, isFav, toggleFav, alarms, hasAlarm, toggleAlarm, toast, check, startAlarms, homeBoard };
  startAlarms();
})();
