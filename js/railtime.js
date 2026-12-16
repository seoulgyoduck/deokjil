/* ==========================================================
   railtime.js — 열차 시각표 (서울 열린데이터광장 자료, 서버 함수 supabase/functions/rail 이 받아 DB 에 저장)
   실시간 지하철 화면(js/metro.js)이 씀:
   · 열차별 운행시각표 · 시각표로 계산한 지금 위치(예상) · 역 시간표(첫차·막차) · 다이어그램(시간-거리 그림) · 역 혼잡도
   시각표 자료: { st: [역 이름…](노선의 모든 역, data/metro-lines.json 순서), tr: { 열차번호: { x: 급행, s: [역번호, 도착초, 출발초, …] } } }
   초는 운행일 0시 기준이고 새벽 0~3시는 24시 넘긴 값(예: 0시 30분 = 88200)이에요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG;
  const esc = s => window.Common.esc(s);
  const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/역$/, '').replace(/\s+/g, '');
  const BASE = (fn = 'rail') => (C.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/' + fn;
  async function api(path, fn) {
    if (!C.supabaseUrl) throw new Error('시각표는 Supabase 서버를 연결해야 볼 수 있어요.');
    let r; try { r = await fetch(BASE(fn) + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('시각표 서버에 연결하지 못했어요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d) throw new Error(r.status === 404 ? '시각표 서버가 아직 준비되지 않았어요.' : '시각표를 불러오지 못했어요.');
    if (!d.ok) throw new Error(d.message || '시각표를 불러오지 못했어요.');
    return d;
  }

  /* ---------- 운행일 · 요일 코드 (7 토 · 8 평일 · 9 휴일) ---------- */
  // 공휴일(대체공휴일 포함). 해마다 더해 주세요.
  const HOLIDAYS = new Set(['2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-02', '2026-05-05', '2026-05-25', '2026-06-03', '2026-08-17', '2026-09-24', '2026-09-25', '2026-09-26', '2026-10-05', '2026-10-09', '2026-12-25',
    '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-05', '2027-05-13', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-04', '2027-10-11', '2027-12-27']);
  /* 지금(한국 시간) → 운행일 날짜, 요일 코드, 운행일 0시부터 흐른 초. 새벽 3시 전은 전날 운행이에요. */
  function serviceNow(t) {
    const k = new Date((t || Date.now()) + 9 * 36e5);
    let sec = k.getUTCHours() * 3600 + k.getUTCMinutes() * 60 + k.getUTCSeconds();
    if (sec < 3 * 3600) { k.setUTCDate(k.getUTCDate() - 1); sec += 24 * 3600; }
    const date = k.toISOString().slice(0, 10), wd = k.getUTCDay();
    return { date, sec, day: HOLIDAYS.has(date) || wd === 0 ? 9 : wd === 6 ? 7 : 8 };
  }
  const DAY_NAME = { 7: '토요일', 8: '평일', 9: '휴일' };
  const hm = sec => { if (sec == null || sec < 0) return ''; const m = Math.floor(sec / 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

  /* ---------- 불러오기 ---------- */
  const MEM = new Map();
  const lsKey = (line, day) => `deokjil_tt_${line}_${day}`;
  function lsGet(line, day) { try { return JSON.parse(localStorage.getItem(lsKey(line, day))); } catch (e) { return null; } }
  function lsSet(line, day, v) {
    const k = lsKey(line, day), s = JSON.stringify(v);
    try { localStorage.setItem(k, s); } catch (e) {
      try { Object.keys(localStorage).filter(x => x.startsWith('deokjil_tt_') && x !== k).forEach(x => localStorage.removeItem(x)); localStorage.setItem(k, s); } catch (e2) {}
    }
  }
  /* → { T(색인한 시각표) | null, building, error, builtAt } */
  async function load(line, day) {
    const k = line + '|' + day, m = MEM.get(k);
    if (m && m.T && Date.now() - m.got < 30 * 60e3) return m;
    const cached = lsGet(line, day);
    let out;
    try {
      const d = await api(`/timetable?line=${encodeURIComponent(line)}&day=${day}`);
      if (d.data) lsSet(line, day, { builtAt: d.builtAt, data: d.data });
      const data = d.data || (cached && cached.data);
      out = { T: data ? index(data) : null, building: !!d.building, error: d.error || '', configured: d.configured !== false, builtAt: d.builtAt || (cached && cached.builtAt), got: Date.now() };
    } catch (e) {
      out = { T: cached && cached.data ? index(cached.data) : null, building: false, error: e.message, configured: true, builtAt: cached && cached.builtAt, got: Date.now() - 25 * 60e3 };
    }
    MEM.set(k, out);
    return out;
  }

  /* ---------- 색인 ---------- */
  function index(data) {
    const names = data.st || [], trains = [], byNo = new Map(), byDigits = new Map();
    Object.entries(data.tr || {}).forEach(([no, t]) => {
      const stops = [];
      for (let k = 0; k + 2 < (t.s || []).length; k += 3) {
        const a = t.s[k + 1], d = t.s[k + 2];
        stops.push({ i: t.s[k], name: names[t.s[k]], a: a >= 0 ? a : d, d: d >= 0 ? d : a });
      }
      if (!stops.length) return;
      const tr = { no, x: !!t.x, stops, start: stops[0].d, end: stops[stops.length - 1].a, from: stops[0].name, term: stops[stops.length - 1].name };
      trains.push(tr); byNo.set(no, tr);
      const dg = no.replace(/\D/g, ''); if (dg) (byDigits.get(dg) || byDigits.set(dg, []).get(dg)).push(tr);
    });
    return { names, trains, byNo, byDigits, at: data.at, fail: data.fail || 0 };
  }
  /* 실시간 열차번호 → 시각표 열차 (번호가 "K1234"·"S1234"처럼 달라도 숫자로 맞춰 봐요) */
  function find(T, no) {
    if (!T || !no) return null;
    no = String(no);
    if (T.byNo.has(no)) return T.byNo.get(no);
    const dg = no.replace(/\D/g, ''); if (!dg) return null;
    const l = T.byDigits.get(dg) || T.byDigits.get(dg.replace(/^0+/, '')) || [];
    if (l.length) return l[0];
    for (const [k, v] of T.byDigits) if (k.length > dg.length && k.endsWith(dg)) return v[0];
    return null;
  }

  /* 운영사(K 코레일 차 / S 서울교통공사 차): 열린데이터광장 시각표 열차번호에 붙은 글자로 알아요.
     1호선 "K1902"·"S902", 3호선 "3002K"(글자 없으면 S), 4호선 "K4302"(글자 없으면 S). 1·3·4호선만, 숫자가 같은 열차가 K·S 둘 다면 모름 */
  const OP_LINES = { '1호선': '', '3호선': 'S', '4호선': 'S' };
  // 1·3·4호선 말고도 레일포털 시각표 번호에 글자가 붙어 있으면(수인분당 "K6544" 등) 그 글자를 써요
  const opOfTr = (line, tr) => !tr ? '' : /K/i.test(tr.no) ? 'K' : /S/i.test(tr.no) ? 'S' : (OP_LINES[line] || '');
  function opOf(T, line, no) {
    if (!T || !no) return '';
    const one = tr => opOfTr(line, tr);
    no = String(no);
    if (/[KS]/i.test(no)) { const u = no.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1'); if (T.byNo.has(u)) return one(T.byNo.get(u)); }
    const dg = no.replace(/\D/g, ''); if (!dg) return '';
    const l = T.byDigits.get(dg) || T.byDigits.get(dg.replace(/^0+/, '')) || [];
    const ops = new Set(l.map(one).filter(Boolean));
    return ops.size === 1 ? [...ops][0] : '';
  }

  /* 진행 방향: 두 역이 같이 있는 갈래에서 번호가 작아지면 상행(앞쪽) */
  function dirOf(L, tr) {
    let low = 0, high = 0;
    for (let k = 1; k < tr.stops.length; k++) {
      const p = tr.stops[k - 1].name, q = tr.stops[k].name;
      for (const sg of L.segments) {
        const a = sg.stations.indexOf(p), b = sg.stations.indexOf(q);
        if (a >= 0 && b >= 0) { if (b < a) low++; else if (b > a) high++; break; }
      }
    }
    return low >= high ? '상행' : '하행';
  }
  /* 지금 위치(예상): 실시간 위치와 같은 모양 { trainNo, station, terminal, direction, state, express, est } */
  function positions(T, L, sec) {
    if (!T) return [];
    const out = [];
    T.trains.forEach(tr => {
      if (sec < tr.start - 60 || sec > tr.end + 30) return;
      const S = tr.stops; let station = '', state = '';
      if (sec <= S[0].d) { station = S[0].name; state = '출발 대기'; }
      else if (sec >= S[S.length - 1].a) { station = S[S.length - 1].name; state = '도착'; }
      else for (let k = 0; k < S.length; k++) {
        if (sec >= S[k].a && sec <= S[k].d) { station = S[k].name; state = '도착'; break; }
        if (k + 1 < S.length && sec > S[k].d && sec < S[k + 1].a) {
          if (sec - S[k].d < S[k + 1].a - sec) { station = S[k].name; state = '출발'; } else { station = S[k + 1].name; state = '진입'; }
          break;
        }
      }
      if (!station) return;
      tr.dir = tr.dir || dirOf(L, tr);
      out.push({ trainNo: tr.no, station, terminal: tr.term, direction: tr.dir, state, express: tr.x, lastTrain: false, est: true });
    });
    // 방향·종착역별 마지막 열차 = 막차
    const lastOf = new Map();
    T.trains.forEach(tr => { tr.dir = tr.dir || dirOf(L, tr); const k = tr.dir + '|' + tr.term; const o = lastOf.get(k); if (!o || tr.start > o.start) lastOf.set(k, tr); });
    const lastSet = new Set([...lastOf.values()].map(t => t.no));
    out.forEach(p => { p.lastTrain = lastSet.has(p.trainNo); });
    return out;
  }
  /* 역 시간표: 이 역을 떠나는 열차(종착은 빼요) → [{ tr, t, dir }] 시간 순 */
  function board(T, L, station) {
    if (!T) return [];
    const out = [];
    T.trains.forEach(tr => {
      const k = tr.stops.findIndex(x => x.name === station);
      if (k < 0 || k === tr.stops.length - 1) return;
      tr.dir = tr.dir || dirOf(L, tr);
      out.push({ tr, t: tr.stops[k].d, dir: tr.dir });
    });
    return out.sort((a, b) => a.t - b.t);
  }

  /* ---------- 지연 계산 ----------
     실시간 위치(역 + 도착/출발 + 받은 시각)를 같은 열차의 시각표와 비교해요.
     도착·진입 → 그 역 도착 시각, 출발 → 그 역 출발 시각과 비교. 전역 출발은 앞 역 출발 시각.
     → { min: 지연 분(+늦음 −빠름), stop, tr } | null */
  const recvSec = (tr, fallback) => {
    const m = String(tr.received || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return fallback;
    let x = +m[1] * 3600 + +m[2] * 60 + +(m[3] || 0);
    if (x < 3 * 3600) x += 24 * 3600;
    return Math.abs(x - fallback) < 3 * 3600 ? x : fallback;
  };
  /* 실시간 열차 하나 → 시각표 열차. 숫자가 같은 열차가 여럿이면(1호선 K60·S60, 4호선 4302·K4302 등)
     지금 그 역을 지나야 하는 시각이 가장 가깝고 행선이 맞는 것을 골라요 */
  function expAt(tr, live, at) {
    const S = tr.stops, k = S.findIndex(x => x.name === live.station);
    if (k < 0) return null;
    let exp;
    if (live.state === '출발') exp = S[k].d;
    else if (live.state === '전역 출발') exp = k > 0 ? S[k - 1].d : S[k].a - 120;
    else if (live.state === '진입') exp = S[k].a - 30;
    else exp = S[k].a;
    return { k, exp, gap: Math.abs(at - exp) };
  }
  function cands(T, no) {
    no = String(no || ''); if (!T || !no) return [];
    const out = new Set(), u = no.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1');
    if (T.byNo.has(no)) out.add(T.byNo.get(no));
    if (T.byNo.has(u)) out.add(T.byNo.get(u));
    const dg = no.replace(/\D/g, '');
    if (dg) (T.byDigits.get(dg) || []).concat(T.byDigits.get(dg.replace(/^0+/, '')) || []).forEach(x => out.add(x));
    return [...out];
  }
  function matchLive(T, live, whenSec) {
    const at = recvSec(live, whenSec), term = norm(live.terminal || '');
    let best = null;
    for (const tr of cands(T, live.trainNo)) {
      const e = expAt(tr, live, at); if (!e) continue;
      const score = e.gap + (term && norm(tr.term) !== term ? 1800 : 0);     // 행선이 다르면 30분 벌점
      if (!best || score < best.score) best = { tr, e, score, at };
    }
    return best;
  }
  function delayOf(T, live, whenSec) {
    const m = matchLive(T, live, whenSec); if (!m) return null;
    const min = Math.round((m.at - m.e.exp) / 60);
    if (Math.abs(min) > 90) return null;                     // 다른 회차를 잘못 짝지은 것
    return { min, stop: m.tr.stops[m.e.k], tr: m.tr };
  }
  /* 노선 전체: 실시간 열차마다 지연 → { list: [{ live, d }], avg, late(3분 이상) } */
  function delays(T, liveTrains, whenSec) {
    const list = [];
    (liveTrains || []).forEach(live => { const d = delayOf(T, live, whenSec); if (d) list.push({ live, d }); });
    const avg = list.length ? list.reduce((a, x) => a + Math.max(0, x.d.min), 0) / list.length : 0;
    return { list, avg, late: list.filter(x => x.d.min >= 3).sort((a, b) => b.d.min - a.d.min) };
  }
  const delayText = m => m >= 1 ? `${m}분 지연` : m <= -1 ? `${-m}분 빠름` : '정시';
  const delayCls = m => m >= 5 ? 'd5' : m >= 2 ? 'd2' : m <= -2 ? 'early' : 'ok';
  const delayHtml = m => `<i class="rt-delay ${delayCls(m)}">${m >= 1 ? '+' + m + '분' : m <= -1 ? m + '분' : '정시'}</i>`;

  /* ---------- 그리기 ---------- */
  const tag = tr => `${tr.x ? '<span class="mt-exp">급행</span> ' : ''}`;
  /* 열차 창에 넣는 운행시각표 */
  function trainHtml(T, no, delayMin) {
    const tr = find(T, no);
    if (!tr) return '<div class="empty">시각표에서 이 열차를 찾지 못했어요. (임시 열차이거나 번호가 달라요)</div>';
    const now = serviceNow().sec, dl = delayMin && delayMin > 0 ? delayMin * 60 : 0;
    let curK = tr.stops.findIndex(s => now <= s.d + dl);
    return `<div class="rt-trhead">${tag(tr)}<b>${esc(tr.from)} → ${esc(tr.term)}</b> <small>${hm(tr.start)} ~ ${hm(tr.end)} · ${tr.stops.length}개 역${tr.no !== String(no) ? ` · 시각표 번호 ${esc(tr.no)}` : ''}</small></div>
      <ol class="rt-stops${dl ? ' dl' : ''}">${tr.stops.map((s, k) => `<li class="${s.d + dl < now ? 'past' : ''}${k === curK ? ' cur' : ''}"><span>${esc(s.name)}</span><span class="rt-t">${k === 0 ? '' : hm(s.a)}${k > 0 && k < tr.stops.length - 1 && s.d - s.a >= 60 ? ` <small>(${Math.round((s.d - s.a) / 60)}분 정차)</small>` : ''}</span><span class="rt-t">${k === tr.stops.length - 1 ? '종착' : hm(s.d)}</span>${dl ? `<span class="rt-t rt-exp">${s.d + dl >= now ? '→ ' + hm((k === tr.stops.length - 1 ? s.a : s.d) + dl) : ''}</span>` : ''}</li>`).join('')}</ol>
      ${dl ? `<div class="hint">→ 는 지금 지연(${delayMin}분)이 그대로 이어질 때의 예상 시각이에요.</div>` : ''}`;
  }
  /* 다음 열차 몇 개 (도착정보 칸 아래) */
  function nextHtml(T, L, station, dirs, n, dmap) {
    const dOf = no => (dmap && dmap.get(no)) || 0;
    const now = serviceNow().sec, b = board(T, L, station).filter(x => x.t + Math.max(0, dOf(x.tr.no)) * 60 >= now - 30);
    return dirs.map((d, i) => { const l = b.filter(x => x.dir === (i === 0 ? '상행' : '하행')).slice(0, n || 2);
      return `<div class="rt-next"><small>${i === 0 ? '◀' : '▶'} ${esc(d)}</small> ${l.length ? l.map(x => `<button type="button" class="rt-dep" data-train="${esc(x.tr.no)}">${hm(x.t)} ${tag(x.tr)}${esc(x.tr.term)}행${dmap && dmap.has(x.tr.no) ? ' ' + delayHtml(dOf(x.tr.no)) : ''}</button>`).join('') : '<small>오늘 남은 열차 없음</small>'}</div>`; }).join('');
  }
  /* 역 시간표 창 내용: 방향마다 시간대별 출발 시각 + 첫차·막차 */
  function stationHtml(T, L, station, dirs) {
    const b = board(T, L, station), now = serviceNow().sec;
    const col = (label, key) => {
      const l = b.filter(x => x.dir === key);
      if (!l.length) return `<div class="rt-col"><h4>${esc(label)}</h4><div class="empty">열차가 없어요.</div></div>`;
      const hours = new Map(); l.forEach(x => { const h = Math.floor(x.t / 3600); (hours.get(h) || hours.set(h, []).get(h)).push(x); });
      const nextT = (l.find(x => x.t >= now) || {}).t;
      return `<div class="rt-col"><h4>${esc(label)}</h4><div class="rt-fl"><span>첫차 <b>${hm(l[0].t)}</b> ${esc(l[0].tr.term)}</span><span>막차 <b>${hm(l[l.length - 1].t)}</b> ${esc(l[l.length - 1].tr.term)}</span></div>
        <table class="rt-grid"><tbody>${[...hours].map(([h, xs]) => `<tr${Math.floor(now / 3600) === h ? ' class="now"' : ''}><th>${String(h % 24).padStart(2, '0')}</th><td>${xs.map(x => `<button type="button" class="rt-min${x.tr.x ? ' x' : ''}${x.t === nextT ? ' next' : ''}${x.t < now ? ' past' : ''}" data-train="${esc(x.tr.no)}" title="${esc(x.tr.no)} · ${esc(x.tr.term)}행${x.tr.x ? ' · 급행' : ''}">${String(Math.floor(x.t / 60) % 60).padStart(2, '0')}<small>${esc(x.tr.term)}</small></button>`).join('')}</td></tr>`).join('')}</tbody></table></div>`;
    };
    return `<div class="rt-cols">${col(dirs[0], '상행')}${col(dirs[1], '하행')}</div><div class="hint">빨간 숫자는 급행 · 굵은 칸은 다음 열차예요. 숫자를 누르면 그 열차 시각표가 나와요.</div>`;
  }
  /* 혼잡도 (서울교통공사 역만): 받은 줄을 승강장별로 */
  /* 열린데이터광장(subwConfusion) 모양: [{dow 평일/토요일/일요일, dir 상선/하선/내선/외선, t:[[hhmm, %]…]}] — 30분 단위 막대 */
  function congestionSeoulHtml(rows) {
    const now = serviceNow(), want = now.day === 7 ? '토요일' : now.day === 9 ? '일요일' : '평일';
    const k = new Date(Date.now() + 9 * 36e5), cur = String(k.getUTCHours()).padStart(2, '0') + (k.getUTCMinutes() < 30 ? '00' : '30');
    const DIR = { 상선: '상행', 하선: '하행', 내선: '내선순환', 외선: '외선순환' };
    const col = v => v >= 150 ? '#e5484d' : v >= 100 ? '#f5a524' : v >= 60 ? '#3e9b4f' : '#4c8bf5';
    const chart = r => {
      const t = r.t.filter(x => x[1] > 0 || x[0] < '2330'), nowV = (t.find(x => x[0] === cur) || [])[1];
      return `<div class="rt-cong"><b>${esc(DIR[r.dir] || r.dir)}</b>${nowV != null ? ` <small>지금(${cur.slice(0, 2)}:${cur.slice(2)}) <b style="color:${col(nowV)}">${nowV}%</b></small>` : ''}
        <div style="display:flex;align-items:flex-end;gap:1px;height:64px;margin:4px 0 2px">${t.map(([h, v]) => `<i title="${h.slice(0, 2)}:${h.slice(2)} ${v}%" style="flex:1;min-width:2px;height:${Math.max(2, Math.min(100, v / 1.6))}%;background:${col(v)};${h === cur ? 'outline:2px solid var(--text,#222);' : ''}opacity:${h === cur ? 1 : .8}"></i>`).join('')}</div>
        <div style="display:flex;justify-content:space-between;font-size:11px;opacity:.7">${['05:30', '09:00', '12:00', '15:00', '18:00', '21:00', '00:30'].map(x => `<span>${x}</span>`).join('')}</div></div>`;
    };
    const byDow = d => rows.filter(r => r.dow === d);
    const today = byDow(want).length ? want : rows[0].dow;
    const others = [...new Set(rows.map(r => r.dow))].filter(d => d !== today);
    return `<div class="hint">${esc(today)} 기준 · 이 역에서 떠나는 열차의 혼잡도(30분 단위)</div>${byDow(today).map(chart).join('')}`
      + others.map(d => `<details><summary>${esc(d)}</summary>${byDow(d).map(chart).join('')}</details>`).join('')
      + '<div class="hint">혼잡도 = 탄 사람 ÷ 정원(한 칸 160명) × 100. 100% 넘으면 서서 가기 빠듯해요.</div><div class="gb-credit">자료 — 서울 열린데이터광장(서울교통공사 지하철 혼잡도)</div>';
  }
  function congestionHtml(rows) {
    if (!rows || !rows.length) return '<div class="empty">이 역은 혼잡도 자료가 없어요. (서울교통공사 1~8호선 역만 있어요)</div>';
    if (rows[0].t) return congestionSeoulHtml(rows);
    const g = new Map(); rows.forEach(r => { const k = String(r.plfNo || ''); (g.get(k) || g.set(k, []).get(k)).push(r); });
    const lbl = k => k === '1' ? '상행(내선)' : k === '2' ? '하행(외선)' : (k ? k + '번 승강장' : '승강장');
    const when = r => String(r.msmtDttm || '');
    return [...g].map(([k, l]) => {
      l.sort((a, b) => when(a).localeCompare(when(b)));
      return `<div class="rt-cong"><b>${esc(lbl(k))}</b>${l.map(r => { const v = Math.max(0, Math.min(250, parseFloat(r.stinLofa) || 0));
        return `<div class="rt-cbar"><small>${esc(when(r).replace(/^(\d{4})(\d{2})(\d{2})/, '$1.$2.$3 ').trim() || (r.stinFlorDvNm || ''))}</small><span><i style="width:${Math.min(100, v / 2)}%;background:${v >= 150 ? '#e5484d' : v >= 100 ? '#f5a524' : v >= 60 ? '#3e9b4f' : '#4c8bf5'}"></i></span><b>${esc(String(r.stinLofa ?? '-'))}%</b></div>`; }).join('')}</div>`;
    }).join('') + '<div class="hint">혼잡도 = 실제 탄 사람 ÷ 기준 인원(한 칸 160명) × 100. 평일 기준, 분기마다 재요.</div>';
  }
  /* 다이어그램: 갈래마다 가로 = 시간, 세로 = 역. from~to 초 */
  function diagramHtml(T, L, from, to) {
    const now = serviceNow().sec, PX = 6 / 60, ROW = 20, LEFT = 74, W = Math.round((to - from) * PX);
    return L.segments.map((sg, si) => {
      const pos = new Map(sg.stations.map((n, i) => [n, i])), H = sg.stations.length * ROW + 24;
      const x = t => LEFT + (t - from) * PX, y = i => 18 + i * ROW;
      let grid = '';
      for (let t = Math.ceil(from / 600) * 600; t <= to; t += 600) grid += `<line x1="${x(t)}" y1="10" x2="${x(t)}" y2="${H - 4}" class="${t % 3600 ? 'g10' : 'g60'}"/>${t % 1800 ? '' : `<text x="${x(t) + 2}" y="10" class="tl">${hm(t)}</text>`}`;
      const rows = sg.stations.map((n, i) => `<line x1="${LEFT}" y1="${y(i)}" x2="${LEFT + W}" y2="${y(i)}" class="gs"/><text x="${LEFT - 4}" y="${y(i) + 4}" class="sn">${esc(n)}</text>`).join('');
      let paths = '';
      T.trains.forEach(tr => {
        if (tr.end < from || tr.start > to) return;
        let d = '', prev = null, prevT = 0, label = null;
        tr.stops.forEach(s => {
          const i = pos.get(s.name);
          if (i === undefined || (prev !== null && Math.abs(s.a - prevT) > 3600)) prev = null;   // 다른 갈래로 갔거나 시각이 튀면 끊어요
          prevT = s.d;
          if (i === undefined) return;
          const p1 = `${x(s.a).toFixed(1)},${y(i)}`, p2 = `${x(s.d).toFixed(1)},${y(i)}`;
          d += (prev === null ? 'M' : 'L') + p1 + (s.d !== s.a ? 'L' + p2 : '');
          if (!label && s.d >= from) label = [x(Math.max(s.d, from)), y(i)];
          prev = i;
        });
        if (!d || !/L/.test(d)) return;
        paths += `<g class="rt-tr${tr.x ? ' x' : ''}" data-train="${esc(tr.no)}"><path d="${d}"/><path class="hit" d="${d}"/>${label ? `<text x="${label[0] + 2}" y="${label[1] - 3}">${esc(tr.no)}</text>` : ''}<title>${esc(tr.no)} ${esc(tr.from)}→${esc(tr.term)}${tr.x ? ' 급행' : ''}</title></g>`;
      });
      const nowL = now >= from && now <= to ? `<line x1="${x(now)}" y1="10" x2="${x(now)}" y2="${H - 4}" class="now"/>` : '';
      return `${sg.name ? `<div class="mt-seg">${esc(sg.name)}</div>` : ''}<div class="rt-dia" data-seg="${si}"><svg width="${LEFT + W + 10}" height="${H}" style="--lc:${esc(L.color)}">${grid}${rows}${paths}${nowL}</svg></div>`;
    }).join('');
  }

  window.RailTime = { api, load, index, find, opOf, opOfTr, matchLive, positions, board, serviceNow, hm, DAY_NAME, trainHtml, delayOf, delays, delayText, delayHtml, nextHtml, stationHtml, congestionHtml, diagramHtml,
    // 혼잡도: 서울 열린데이터광장(station-info). 레일포털 키가 되면 api('/congestion…')로 바꿀 수 있어요
    congestion: (line, st) => api(`/congestion?line=${encodeURIComponent(line)}&station=${encodeURIComponent(st)}`, 'station-info') };
})();
