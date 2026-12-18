/* ==========================================================
   formation.js — 🚃 편성정보 (#/formation, tabriz.kr 방식)
   · 편성 명부: data/train-images.json 범위(운영진 센터 🖼️ 편성 그림에서 고친 값 먼저)를 펼친 목록
   · 운용 사슬: 시각표(RailTime)에서 종점에 도착한 열차를 같은 역에서 곧 출발하는 열차와 이어 "한 편성이 하루 동안 타는 열차들"을 만듦
       - 되돌아 가는 열차(다음 역 = 방금 지나온 역)는 2분 30초~1시간 뒤, 그대로 이어 가는 열차(2호선 성수 한 바퀴 등)는 10분 안
       - 운영사(K·S)가 같은 열차끼리만, 도착 순서대로 가장 먼저 출발하는 열차와 짝지음
       - 그래도 남은 도착(러시 뒤 입고)은 같은 역에서 나중에 처음 나가는 열차(다음 러시 출고)와 들어간 순서대로 이음(15분~12시간, 약한 연결 🅿️ — 제보는 같은 러시 안 것을 먼저 따름)
   · 하루 배정: 제보(formation_reports) 하나가 그 운용 사슬 전체를 채움(가장 가까운 제보를 따름, 화면엔 "추정")
   화면: 🔎 검색(편성번호·열차번호·날짜) · ✍️ 제보(오늘~7일 전, v53) · 🕘 최근 등록 · 📋 편성표(노선별 명부·오늘 운행)
   실시간 지하철(js/metro.js)도 Formation.infer 로 제보 없는 열차의 편성을 채움
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, alertBox } = K;
  const RT = () => window.RailTime, TI = () => window.TrainImages;
  let X = null, LINES = null, timer = 0;
  const LS = 'deokjil_fm_line';
  const store = { get: (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const nd = no => String(no || '').replace(/^([A-Za-z]*)0+(?=\d)/, '$1');
  const kstDay = (ms) => new Date((ms || Date.now()) + 9 * 36e5).toISOString().slice(0, 10);
  const dayOf = date => RT() ? RT().serviceNow(Date.parse(date + 'T12:00:00+09:00')).day : 8;
  const hm = s => RT() ? RT().hm(s) : '';

  /* ---------- 편성 번호 맞추기 ---------- */
  // 서울교통공사식 "D451"·"W401" → 451, 코레일 "341b35" → 341B35
  const canon = s => { const u = String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/편성$/, ''); const m = u.match(/^[A-Z]{1,2}(\d{3})$/); return m ? m[1] : u; };

  /* ---------- 운용 사슬 ---------- */
  const DUTY = new WeakMap();
  function duties(T, line) {
    if (!T) return { list: [], byNo: new Map() };
    const c = DUTY.get(T); if (c) return c;
    const op = tr => (RT() ? RT().opOfTr(line, tr) : '') || '';
    const trips = T.trains.filter(t => t.stops.length >= 2 && t.end > t.start);
    const byFrom = new Map();
    trips.forEach(t => { (byFrom.get(t.from) || byFrom.set(t.from, []).get(t.from)).push(t); });
    byFrom.forEach(l => l.sort((a, b) => a.start - b.start));
    const next = new Map(), prev = new Map();
    trips.slice().sort((a, b) => a.end - b.end).forEach(a => {
      const l = byFrom.get(a.term); if (!l) return;
      const back = a.stops[a.stops.length - 2].name, oa = op(a);
      for (const b of l) {
        const g = b.start - a.end; if (g < 0) continue; if (g > 3600) break;
        if (b === a || prev.has(b) || op(b) !== oa) continue;
        const rev = b.stops[1].name === back;
        if (rev ? g < 150 : g > 600) continue;
        next.set(a, b); prev.set(b, a); break;
      }
    });
    // 2단계 — 입고·출고: 러시가 끝나면 종점(차량기지 옆)에서 들어가고 다음 러시에 같은 역에서 다시 나옴.
    // 아직 이어지지 않은 도착(입고)을 같은 역에서 나중에 처음 출발하는(출고) 열차와 들어간 순서대로 이음(12시간 안, 약한 연결)
    const weak = new Set(), heads = new Map();
    trips.forEach(t => { if (!prev.has(t)) (heads.get(t.from) || heads.set(t.from, []).get(t.from)).push(t); });
    heads.forEach(l => l.sort((a, b) => a.start - b.start));
    trips.filter(a => !next.has(a)).sort((a, b) => a.end - b.end).forEach(a => {
      const l = heads.get(a.term); if (!l) return;
      const oa = op(a);
      for (const b of l) {
        const g = b.start - a.end; if (g < 900) continue; if (g > 12 * 3600) break;
        if (prev.has(b) || op(b) !== oa) continue;
        next.set(a, b); prev.set(b, a); weak.add(b); break;
      }
    });
    const list = [], byNo = new Map();
    trips.slice().sort((a, b) => a.start - b.start).forEach(t => {
      if (prev.has(t)) return;
      const ch = []; let x = t; while (x && ch.length < 80) { ch.push(x); x = next.get(x); }
      const id = list.length; list.push(ch); ch.forEach((y, i) => byNo.set(y.no, { id, i }));
    });
    const r = { list, byNo, weak }; DUTY.set(T, r); return r;
  }
  const ttOf = (T, no) => (T && RT() ? RT().find(T, no) : null);
  function chainOf(T, line, no) { const t = ttOf(T, no); if (!t) return null; const D = duties(T, line), p = D.byNo.get(t.no); return p ? { list: D.list[p.id], at: p.i, tt: t, weak: D.weak } : null; }

  /* 제보 → 열차마다 편성 { formation, carType, count, est, via } (시각표 열차번호 기준) */
  const INF = new WeakMap();
  function best(list) {
    const cnt = {}; list.forEach(f => { const k = canon(f.formation); cnt[k] = (cnt[k] || 0) + 1; });
    const k = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0], f = list.find(x => canon(x.formation) === k);
    return { formation: f.formation, key: k, count: cnt[k], carType: (list.find(x => canon(x.formation) === k && x.carType) || {}).carType || '' };
  }
  function infer(line, T, reports, tag) {
    const empty = { get: () => null, byFm: new Map(), map: new Map() };
    if (!T || !RT()) return empty;
    reports = reports || [];
    const sig = (tag || '') + reports.length + '|' + (reports[0] ? reports[0].id : '') + '|' + (reports[reports.length - 1] ? reports[reports.length - 1].id : '') + '|' + line;
    const c = INF.get(T); if (c && c.sig === sig) return c.r;
    const D = duties(T, line), per = new Map();
    reports.forEach(f => { const t = ttOf(T, f.trainNo); if (t) (per.get(t.no) || per.set(t.no, []).get(t.no)).push(f); });
    const marks = new Map();
    per.forEach((l, no) => { const p = D.byNo.get(no); if (!p) return; (marks.get(p.id) || marks.set(p.id, []).get(p.id)).push({ i: p.i, no, b: best(l) }); });
    const map = new Map(), byFm = new Map();
    marks.forEach((ms, id) => { const ch = D.list[id], seg = []; let s = 0;
      ch.forEach((t, i) => { if (i && D.weak && D.weak.has(t)) s++; seg.push(s); });
      // 거리 = 입고·출고를 넘는 수 ×1000 + 열차 수 (같은 러시 안의 제보를 먼저 따름)
      const dist = (x, i) => Math.abs(seg[x.i] - seg[i]) * 1000 + Math.abs(x.i - i);
      ch.forEach((t, i) => {
      let m = null; ms.forEach(x => { const a = dist(x, i), b = m ? dist(m, i) : 0; if (!m || a < b || (a === b && x.i < i)) m = x; });
      const v = { ...m.b, est: m.i !== i, via: m.no, depot: seg[m.i] !== seg[i], tt: t };
      map.set(t.no, v); (byFm.get(m.b.key) || byFm.set(m.b.key, []).get(m.b.key)).push(v);
    }); });
    byFm.forEach(l => l.sort((a, b) => a.tt.start - b.tt.start));
    const r = { get: no => { const t = ttOf(T, no); return t ? map.get(t.no) || null : null; }, byFm, map };
    INF.set(T, { sig, r }); return r;
  }

  /* 지난 기록: 같은 요일 종류(평일·토·휴일)면 시각표·운용이 같으니, 지난 제보를 오늘 운용에 얹어 "아마 이 편성"으로 씀
     · 운용마다 가장 최근 날짜의 제보만, 한 편성은 가장 최근에 나온 운용 하나에만, 오늘 이미 제보된 편성은 뺌 */
  function pastInfer(line, T, past, today, date) {
    if (!T || !RT() || !past || !past.length) return infer(line, null, []);
    const D = duties(T, line), day = dayOf(date || RT().serviceNow().date);
    const used = new Set((today || []).map(f => canon(f.formation)));
    const rows = past.filter(f => f.day && f.day < (date || kstDay()) && dayOf(f.day) === day && !used.has(canon(f.formation)))
      .map(f => { const t = ttOf(T, f.trainNo), p = t && D.byNo.get(t.no); return p ? { f, id: p.id } : null; }).filter(Boolean)
      .sort((a, b) => (b.f.day > a.f.day ? 1 : b.f.day < a.f.day ? -1 : 0));
    const dutyDay = new Map(), fmDuty = new Map(), pick = [];
    rows.forEach(({ f, id }) => {
      const k = canon(f.formation);
      if (!dutyDay.has(id)) dutyDay.set(id, f.day);
      if (dutyDay.get(id) !== f.day) return;
      if (fmDuty.has(k) && fmDuty.get(k) !== id) return;
      fmDuty.set(k, id); pick.push(f);
    });
    const r = infer(line, T, pick, 'old:'), dayBy = new Map(pick.map(f => [canon(f.formation), f.day]));
    r.map.forEach(v => { if (!v.old) { v.old = dayBy.get(v.key) || ''; v.est = true; } });
    return r;
  }
  /* 제보가 하나도 없을 때: 운용 번호(첫 출발 순서) + 명부에서 그 운영사의 차종이 하나뿐이면 그 차종 */
  function dutyOf(line, T, no) {
    const t = ttOf(T, no); if (!t) return null;
    const D = duties(T, line), p = D.byNo.get(t.no); if (!p) return null;
    const op = (RT() ? RT().opOfTr(line, t) : '') || '';
    let ro = roster(line); if (op && ro.some(r => r.op)) ro = ro.filter(r => !r.op || r.op === op);
    const types = [...new Set(ro.map(r => r.type).filter(Boolean))];
    return { duty: p.id + 1, duties: D.list.length, at: p.i + 1, len: D.list[p.id].length, type: types.length === 1 ? types[0] : '', sample: types.length === 1 ? ro[0].no : '', est: true };
  }
  /* 한 번에: 오늘 제보 → 같은 운용 추정 → 지난 같은 요일 기록 → 운용 번호·차종 */
  function estimate(line, T, today, past, date) {
    const a = infer(line, T, today || []), b = pastInfer(line, T, past, today, date);
    return { get: no => a.get(no) || b.get(no) || (T ? dutyOf(line, T, no) : null) };
  }

  /* ---------- 편성 명부 ---------- */
  function roster(line) {
    if (!TI()) return [];
    const L = TI().lineData(line), seen = new Map();
    (L.list || []).forEach(x => String(x.ranges || '').split(/[,，\n]+/).map(s => s.trim()).filter(Boolean).forEach(tok => {
      const [a, b] = tok.split(/\s*[~～∼]\s*/), ma = String(a).match(/^(.*?)(\d+)$/), mb = String(b || a).match(/^(.*?)(\d+)$/);
      if (!ma || !mb) return;
      const pre = ma[1].toUpperCase().replace(/\s/g, ''), w = ma[2].length; let i = +ma[2]; const j = +mb[2];
      if (j < i || j - i > 300) return;
      for (; i <= j; i++) { const k = canon(pre + String(i).padStart(w, '0')); if (!seen.has(k)) seen.set(k, { no: k, type: x.type || '', image: x.image || '', op: x.op || '' }); }
    }));
    return [...seen.values()].sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));
  }
  const imgOf = (line, f) => { const im = TI() ? TI().imageFor(line, f.carType || '', f.formation || f.no) : null; return im || { src: 'images/logo.png', type: '', logo: true }; };

  /* ---------- 공용 ---------- */
  async function lines() {
    if (LINES) return LINES;
    try { const r = await fetch('data/metro-lines.json'); LINES = (await r.json()).lines.map(l => ({ name: l.name, color: l.color })); } catch (e) { LINES = []; }
    return LINES;
  }
  const colorOf = n => ((LINES || []).find(l => l.name === n) || {}).color || '#888';
  const badge = n => `<span class="fo-ln" style="--lc:${esc(colorOf(n))}">${esc(n)}</span>`;
  const lineOpts = (sel, all) => (all ? `<option value="">전체 노선</option>` : '') + (LINES || []).map(l => `<option${l.name === sel ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
  const ttCache = new Map();
  async function tt(line, date) {
    if (!RT()) return null;
    const d = dayOf(date), k = line + '|' + d;
    if (!ttCache.has(k)) ttCache.set(k, RT().load(line, d).then(x => x && x.T).catch(() => null));
    return ttCache.get(k);
  }
  const fmtT = iso => { try { return new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const tripTxt = t => `${esc(t.from)} ${hm(t.start)} → ${esc(t.term)} ${hm(t.end)}`;
  // 운용 사슬 그리기: 제보한 열차는 굵게, 지금 달리는 열차는 표시
  function chainHtml(list, reported, date, weak) {
    const now = RT() && date === RT().serviceNow().date ? RT().serviceNow().sec : -1;
    const gapTxt = s => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : m + '분'; };
    return `<ol class="fo-chain">${list.map((t, i) => { const on = now >= t.start && now <= t.end, rep = reported.has(t.no);
      const dep = i && weak && weak.has(t) ? `<li class="fo-depot">🅿️ ${esc(t.from)}에서 입고 → 출고 (${gapTxt(t.start - list[i - 1].end)} 쉼, 이어 붙인 건 추정)</li>` : '';
      return `${dep}<li class="${rep ? 'rep' : ''}${on ? ' on' : ''}"><b>${esc(nd(t.no))}</b>${t.x ? '<i class="fo-x">급</i>' : ''} <small>${tripTxt(t)}</small>${rep ? ' <em>제보</em>' : ''}${on ? ' <em class="on">운행 중</em>' : ''}</li>`; }).join('')}</ol>`;
  }

  /* ---------- 화면 ---------- */
  const TABS = [['', '🔎 검색'], ['report', '✍️ 제보'], ['recent', '🕘 최근 등록'], ['roster', '📋 편성표']];
  function shell(tab) {
    X.content.innerHTML = `<h2 class="page-title">🚃 편성정보</h2>
      <p class="hint">한 번만 제보해도 시각표로 이은 <b>운용</b>(그 편성이 하루 동안 이어 타는 열차들) 전체에 편성이 채워져요. 실시간 지하철 화면에도 함께 보여요.</p>
      <div class="fo-tabs">${TABS.map(([k, n]) => `<a class="btn sm${k === tab ? ' primary' : ''}" href="#/formation${k ? '/' + k : ''}">${n}</a>`).join('')}</div>
      <div id="foBody"><div class="loading">⏳</div></div>`;
    return X.content.querySelector('#foBody');
  }
  async function view(tab, arg) {
    clearInterval(timer); timer = 0;
    X.setAddr('', '편성정보');
    tab = ['report', 'recent', 'roster'].includes(tab) ? tab : '';
    const body = shell(tab);
    await Promise.all([lines(), TI() ? TI().load() : null]);
    if (tab === 'report') return report(body, arg);
    if (tab === 'recent') return recent(body);
    if (tab === 'roster') return rosterView(body, arg);
    return search(body, arg);
  }

  /* 🔎 검색 */
  function search(body, arg) {
    const q0 = {}; try { new URLSearchParams(String(arg || '')).forEach((v, k) => { q0[k] = v; }); } catch (e) {}
    const line0 = q0.line != null ? q0.line : store.get(LS, '');
    body.innerHTML = `<form class="panel raised fo-form" id="foQ">
      <div class="fo-grid"><label>편성번호<input class="input" name="fm" placeholder="예: 341B35, 451" value="${esc(q0.fm || '')}"></label>
      <label>열차번호<input class="input" name="no" placeholder="예: 2371, K4672" value="${esc(q0.no || '')}"></label>
      <label>노선<select class="input" name="line">${lineOpts(line0, true)}</select></label>
      <label>언제<select class="input" name="when"><option value="today">오늘</option><option value="7">최근 7일</option><option value="30">최근 30일</option><option value="all">전체 기간</option><option value="day">날짜 고르기</option></select></label>
      <label class="fo-day" hidden>날짜<input class="input" type="date" name="day" value="${esc(q0.day || kstDay())}" max="${kstDay()}"></label></div>
      <div class="row"><button class="btn primary" type="submit">찾기</button><small class="hint">열차번호는 노선을 고르면 제보가 없어도 같은 운용의 제보로 편성을 알려 줘요.</small></div></form>
      <div id="foRes"></div>`;
    const f = body.querySelector('#foQ'), res = body.querySelector('#foRes');
    f.when.value = q0.when || (q0.day ? 'day' : 'today');
    const dayBox = f.querySelector('.fo-day'), syncDay = () => { dayBox.hidden = f.when.value !== 'day'; };
    f.when.onchange = syncDay; syncDay();
    f.onsubmit = async e => {
      e.preventDefault();
      const fm = f.fm.value.trim(), no = f.no.value.trim(), line = f.line.value, when = f.when.value;
      if (line) store.set(LS, line);
      const today = kstDay(), ago = n => kstDay(Date.now() - n * 864e5);
      const range = when === 'today' ? [today, today] : when === 'day' ? [f.day.value, f.day.value] : when === 'all' ? ['', ''] : [ago(+when), today];
      if (!fm && !no && !line) { res.innerHTML = '<div class="msg info">편성번호·열차번호 가운데 하나를 넣거나 노선을 골라 주세요.</div>'; return; }
      res.innerHTML = '<div class="loading">⏳ 찾는 중…</div>';
      try {
        const rows = await A.formationSearch({ formation: fm, trainNo: no, line, from: range[0], to: range[1] });
        res.innerHTML = await resultsHtml(rows, { fm, no, line, range });
      } catch (er) { res.innerHTML = `<div class="msg err">⚠ ${esc(er.message)}</div>`; }
    };
    if (q0.fm || q0.no || q0.line) f.requestSubmit ? f.requestSubmit() : f.onsubmit(new Event('submit'));
  }
  async function resultsHtml(rows, q) {
    let out = '';
    // 열차번호 + 노선 + 하루: 제보가 없어도 같은 운용으로 추정
    if (q.no && q.line && q.range[0] && q.range[0] === q.range[1]) {
      const date = q.range[0], T = await tt(q.line, date);
      if (T) {
        const day = await A.formationDay(q.line, date).catch(() => []);
        const past = await A.formationSearch({ line: q.line, from: kstDay(Date.parse(date + 'T12:00:00+09:00') - 28 * 864e5), to: kstDay(Date.parse(date + 'T12:00:00+09:00') - 864e5) }).catch(() => []);
        const ch = chainOf(T, q.line, q.no), ev = estimate(q.line, T, day, past, date).get(q.no), inf = ev && ev.formation ? ev : null;
        if (ch) {
          const rep = new Set(day.map(f => (ttOf(T, f.trainNo) || {}).no).filter(Boolean));
          const im = inf ? imgOf(q.line, inf) : null;
          out += `<div class="panel raised fo-card">
            <div class="fo-hd">${badge(q.line)} <b>${esc(nd(ch.tt.no))}</b>번 열차 · ${esc(date)} ${esc(RT().DAY_NAME[dayOf(date)])} 시각표</div>
            ${inf ? `<div class="fo-who">${im && !im.logo ? `<img src="${esc(im.src)}" alt="">` : ''}<div><b class="fo-no">${esc(inf.formation)}</b>편성 ${inf.est ? `<span class="fo-est" title="${esc(nd(inf.via))}번 열차 제보로 운용을 이어 추정${inf.depot ? ' (입고·출고를 넘어 이어서 덜 확실)' : ''}${inf.old ? ' — 그날 제보가 없어 같은 요일 종류의 지난 기록을 씀, 편성은 날마다 바뀔 수 있음' : ''}">${inf.old ? `지난 기록 ${esc(inf.old.slice(5).replace('-', '/'))} · ` : ''}${inf.depot ? '약한 ' : ''}추정 · ${esc(nd(inf.via))}번 제보</span>` : `<span class="fo-ok">제보 ${inf.count}명</span>`}${im && im.type ? `<br><small>${esc(im.type)}</small>` : ''}</div></div>`
              : `<div class="msg info">🚃 <b>운용 ${ev ? ev.duty : ''}</b>${ev && ev.duties ? ` <small>(${ev.duties}개 운용 중)</small>` : ''}${ev && ev.type ? ` · 차종 <b>${esc(ev.type)}</b>` : ''} — 이 운용은 아직 편성 기록이 없어요. <a href="#/formation/report/${encodeURIComponent(new URLSearchParams({ line: q.line, no: q.no, day: date }).toString())}">✍️ 제보하기</a></div>`}
            <div class="sub-title"><span>같은 운용 (${ch.list.length}개 열차)</span></div>${chainHtml(ch.list, rep, date, ch.weak)}</div>`;
        } else out += `<div class="msg info">${esc(q.line)} ${esc(RT().DAY_NAME[dayOf(date)])} 시각표에서 ${esc(q.no)}번 열차를 찾지 못했어요.</div>`;
      }
    }
    if (!rows.length) return out + (out ? '' : '<div class="empty">제보 기록이 없어요.</div>');
    // 날짜·노선·편성으로 묶기
    const g = new Map();
    rows.forEach(f => { const k = f.day + '|' + f.line + '|' + canon(f.formation); (g.get(k) || g.set(k, []).get(k)).push(f); });
    const parts = await Promise.all([...g.values()].slice(0, 40).map(async l => {
      const f0 = l[0], T = await tt(f0.line, f0.day), im = imgOf(f0.line, f0);
      const nos = [...new Set(l.map(f => f.trainNo))];
      let chains = '';
      if (T) {
        const seen = new Set(), rep = new Set(nos.map(n => (ttOf(T, n) || {}).no).filter(Boolean));
        nos.forEach(n => { const c = chainOf(T, f0.line, n); if (c && !seen.has(c.list[0].no)) { seen.add(c.list[0].no); chains += chainHtml(c.list, rep, f0.day, c.weak); } });
      }
      return `<div class="panel raised fo-card">
        <div class="fo-hd">${badge(f0.line)} ${esc(f0.day)} <a href="#/formation/search/${encodeURIComponent(new URLSearchParams({ fm: canon(f0.formation), line: f0.line, when: 'all' }).toString())}">기록 전체</a></div>
        <div class="fo-who">${!im.logo ? `<img src="${esc(im.src)}" alt="">` : ''}<div><b class="fo-no">${esc(f0.formation)}</b>편성${im.type ? `<br><small>${esc(im.type)}</small>` : ''}</div></div>
        <div class="fo-reps">${l.map(f => `<span><b>${esc(nd(f.trainNo))}</b> <small>${esc(f.reporter)} · ${fmtT(f.created)}</small></span>`).join('')}</div>
        ${chains ? `<details${g.size <= 3 ? ' open' : ''}><summary>운용 (시각표로 이은 열차)</summary>${chains}</details>` : ''}</div>`;
    }));
    return out + `<div class="hint">제보 ${rows.length}건${g.size > 40 ? ' · 앞의 40묶음만 보여요' : ''}</div>` + parts.join('');
  }

  /* ✍️ 제보 */
  async function report(body, arg) {
    const q0 = {}; try { new URLSearchParams(decodeURIComponent(String(arg || ''))).forEach((v, k) => { q0[k] = v; }); } catch (e) {}
    if (!A.me() || !A.isMember()) {
      body.innerHTML = `<div class="panel raised"><p>🔒 편성 제보는 로그인한 회원만 할 수 있어요. (제보마다 +3P, 하루 10번)</p><p><button class="btn primary" type="button" data-login>🔑 로그인</button></p></div>`;
      body.querySelector('[data-login]').onclick = () => (A.pending && A.pending() ? window.Member.complete() : window.Member.open('login'));
      return;
    }
    const line0 = q0.line || store.get(LS, '2호선'), lo = kstDay(Date.now() - 7 * 864e5);
    body.innerHTML = `<form class="panel raised fo-form" id="foR">
      <div class="fo-grid"><label>날짜<input class="input" type="date" name="day" value="${esc(q0.day || kstDay())}" min="${lo}" max="${kstDay()}" required></label>
      <label>노선<select class="input" name="line">${lineOpts(line0, false)}</select></label>
      <label>열차번호<input class="input" name="no" placeholder="예: 2371, K4672" value="${esc(q0.no || '')}" required maxlength="8"></label>
      <label>편성번호<input class="input" name="fm" list="foDl" placeholder="예: 451, 341B35" value="${esc(q0.fm || '')}" required maxlength="16"></label></div>
      <datalist id="foDl"></datalist>
      <label class="fo-note">메모 (선택)<input class="input" name="note" maxlength="100" placeholder="예: 랩핑 열차, 신조차"></label>
      <div id="foPrev" class="fo-prev"></div>
      <div class="row"><button class="btn primary" type="submit">제보하기 (+3P)</button><span id="foMsg" class="hint"></span></div></form>
      <div id="foChain"></div>`;
    const f = body.querySelector('#foR'), dl = body.querySelector('#foDl'), prev = body.querySelector('#foPrev'), chBox = body.querySelector('#foChain');
    let R = [];
    const fillRoster = () => { R = roster(f.line.value); dl.innerHTML = R.map(r => `<option value="${esc(r.no)}">${esc(r.type)}</option>`).join(''); };
    const showPrev = () => {
      const k = canon(f.fm.value), r = R.find(x => x.no === k), im = f.fm.value.trim() ? imgOf(f.line.value, { formation: f.fm.value, carType: r ? r.type : '' }) : null;
      prev.innerHTML = im ? `${!im.logo ? `<img src="${esc(im.src)}" alt="">` : ''}<span><b>${esc(f.fm.value.trim())}</b>편성 ${r ? `<small>${esc(r.type)}</small>` : R.length ? '<small class="fo-warn">명부에 없는 번호예요 — 맞는지 한 번 더 봐 주세요.</small>' : ''}</span>` : '';
    };
    let seq = 0;
    const showChain = async () => {
      const no = f.no.value.trim(), my = ++seq; if (!no) { chBox.innerHTML = ''; return; }
      chBox.innerHTML = '<div class="loading">⏳ 시각표에서 운용 찾는 중…</div>';
      const T = await tt(f.line.value, f.day.value); if (my !== seq) return;
      const ch = T && chainOf(T, f.line.value, no);
      if (!ch) { chBox.innerHTML = T ? `<div class="msg info">시각표에서 ${esc(no)}번 열차를 찾지 못했어요. 그래도 제보할 수 있어요.</div>` : ''; return; }
      const day = await A.formationDay(f.line.value, f.day.value).catch(() => []); if (my !== seq) return;
      const inf = infer(f.line.value, T, day).get(no), rep = new Set(day.map(x => (ttOf(T, x.trainNo) || {}).no).filter(Boolean));
      chBox.innerHTML = `<div class="panel raised fo-card"><div class="fo-hd">이 제보로 함께 채워지는 열차 (${ch.list.length}개)</div>
        ${inf ? `<div class="hint">지금은 <b>${esc(inf.formation)}</b>편성으로 ${inf.est ? `추정돼 있어요 (${esc(nd(inf.via))}번 제보).` : `${inf.count}명이 제보했어요.`}</div>` : ''}
        ${chainHtml(ch.list, rep, f.day.value, ch.weak)}</div>`;
    };
    fillRoster(); showPrev(); showChain();
    f.line.onchange = () => { store.set(LS, f.line.value); fillRoster(); showPrev(); showChain(); };
    f.fm.oninput = showPrev;
    let tm = 0; f.no.oninput = () => { clearTimeout(tm); tm = setTimeout(showChain, 400); };
    f.day.onchange = showChain;
    f.onsubmit = async e => {
      e.preventDefault();
      const msg = body.querySelector('#foMsg'), r = R.find(x => x.no === canon(f.fm.value));
      msg.textContent = '보내는 중…';
      try {
        await A.formationReport({ line: f.line.value, trainNo: f.no.value.trim().toUpperCase(), formation: f.fm.value.trim().toUpperCase(), carType: r ? r.type : '', station: '', note: f.note.value, day: f.day.value });
        if (A.refresh) A.refresh().catch(() => {});
        msg.textContent = '';
        alertBox(`${f.day.value} ${f.no.value.trim()}번 열차를 ${f.fm.value.trim()}편성으로 제보했어요. +3P`, '편성제보', '🚃');
        f.no.value = ''; f.note.value = ''; showChain();
      } catch (er) { msg.textContent = '⚠ ' + er.message; }
    };
  }

  /* 🕘 최근 등록 (15초마다) */
  async function recent(body) {
    const draw = async () => {
      if (!document.body.contains(body)) { clearInterval(timer); timer = 0; return; }
      try {
        const l = await A.formationRecent(60);
        body.innerHTML = l.length ? `<div class="panel raised"><table class="fo-tbl"><thead><tr><th>날짜</th><th>노선</th><th>열차</th><th>편성</th><th>제보</th></tr></thead><tbody>
          ${l.map(f => { const im = imgOf(f.line, f); return `<tr><td>${esc(String(f.day).slice(5))}</td><td>${badge(f.line)}</td><td><a href="#/formation/search/${encodeURIComponent(new URLSearchParams({ no: f.trainNo, line: f.line, day: f.day, when: 'day' }).toString())}"><b>${esc(nd(f.trainNo))}</b></a></td>
            <td>${!im.logo ? `<img class="fo-ico" src="${esc(im.src)}" alt="">` : ''}<a href="#/formation/search/${encodeURIComponent(new URLSearchParams({ fm: canon(f.formation), line: f.line, when: 'all' }).toString())}">${esc(f.formation)}</a></td>
            <td><small>${esc(f.reporter)} · ${fmtT(f.created)}</small></td></tr>`; }).join('')}</tbody></table></div><div class="hint">15초마다 새로 불러와요.</div>` : '<div class="empty">아직 제보가 없어요.</div>';
      } catch (e) { body.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    };
    await draw(); timer = setInterval(draw, 15000);
  }

  /* 📋 편성표: 노선 명부 + 오늘 운행(제보·운용 추정) + 최근 기록 */
  async function rosterView(body, arg) {
    const line = decodeURIComponent(arg || '') || store.get(LS, '2호선');
    store.set(LS, line);
    body.innerHTML = `<div class="fo-lines">${(LINES || []).map(l => `<a class="fo-ln${l.name === line ? ' on' : ''}" style="--lc:${esc(l.color)}" href="#/formation/roster/${encodeURIComponent(l.name)}">${esc(l.name)}</a>`).join('')}</div><div id="foRo"><div class="loading">⏳</div></div>`;
    const box = body.querySelector('#foRo'), today = kstDay();
    const [T, rows] = await Promise.all([tt(line, today), A.formationSearch({ line, from: kstDay(Date.now() - 30 * 864e5), to: today }).catch(() => [])]);
    const todayRows = rows.filter(f => f.day === today), inf = infer(line, T, todayRows);
    const R = roster(line), last = new Map();
    rows.forEach(f => { const k = canon(f.formation); if (!last.has(k)) last.set(k, f); });
    // 명부에 없는 제보 편성도 보여 줌
    last.forEach((f, k) => { if (!R.find(r => r.no === k)) R.push({ no: k, type: f.carType || '', extra: true }); });
    const now = RT() ? RT().serviceNow().sec : 0;
    R.sort((a, b) => inf.byFm.has(b.no) - inf.byFm.has(a.no));   // 오늘 운용이 알려진 편성 먼저
    const on = R.filter(r => inf.byFm.has(r.no)).length;
    box.innerHTML = !R.length ? '<div class="empty">이 노선은 편성 명부가 아직 없어요. 제보가 쌓이면 여기에 보여요.</div>'
      : `<div class="hint">명부 ${R.length}편성 · 오늘 운용이 알려진 편성 ${on} · 최근 30일 제보 ${rows.length}건${T ? '' : ' · 시각표가 없어 운용 추정은 못 해요'}</div>
      <div class="fo-roster">${R.map(r => {
        const l = inf.byFm.get(r.no), f = last.get(r.no), im = imgOf(line, { formation: r.no, carType: r.type });
        const cur = l && l.find(v => now >= v.tt.start && now <= v.tt.end);
        const st = l ? `<span class="fo-today${cur ? ' on' : ''}">${cur ? `🟢 ${esc(nd(cur.tt.no))} 운행 중` : `오늘 ${esc(nd(l[0].tt.no))}${l.length > 1 ? ` 외 ${l.length - 1}` : ''}`}</span>` : f ? `<small>최근 ${esc(String(f.day).slice(5))} · ${esc(nd(f.trainNo))}</small>` : '<small class="fo-none">기록 없음</small>';
        return `<a class="fo-rc${l ? ' live' : ''}${r.extra ? ' extra' : ''}" href="#/formation/search/${encodeURIComponent(new URLSearchParams({ fm: r.no, line, when: '30' }).toString())}" title="${esc(r.type)}">
          <img src="${esc(im.src)}" alt=""><b>${esc(r.no)}</b>${st}</a>`; }).join('')}</div>`;
  }

  window.Formation = {
    init(x) { X = x; }, view, duties, chainOf, infer, pastInfer, dutyOf, estimate, roster, canon,
    stop() { clearInterval(timer); timer = 0; }
  };
})();
