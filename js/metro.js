/* ==========================================================
   metro.js — 수도권 전철 실시간 (#/metro, #/metro/노선이름)
   노선을 고르면 노선도 위에 지금 열차 위치(상행 왼쪽 · 하행 오른쪽)를 보여 주고, 역을 누르면 도착정보가 나와요.
   · "몇 분 후": 고른 역만 도착정보 키로 받아요. 못 받으면(키 없음·한도) 열차 위치로 계산한 "몇 정거장 전"을 보여 줘요.
   · 노선·역 순서: data/metro-lines.json (서버 함수도 같이 써요). 갈래는 segments 로 나뉘어 있어요.
   데이터: Supabase Edge Function metro (supabase/functions/metro) → 서울 열린데이터광장 실시간 지하철. 인증키는 서버에만 있어요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, { esc } = window.Common;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, timer = null, LINES = null, IMAGES = null;
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const LINE_KEY = 'deokjil_metro_line', ST_KEY = 'deokjil_metro_stations';
  const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/역$/, '').replace(/\s+/g, '');
  const BASE = () => (C.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/metro';
  async function api(path) {
    if (!C.supabaseUrl) throw new Error('실시간 정보는 Supabase 서버를 연결해야 볼 수 있어요.');
    let r; try { r = await fetch(BASE() + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('실시간 서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d) throw new Error(r.status === 404 ? '실시간 서버가 아직 준비되지 않았어요.' : '실시간 정보를 불러오지 못했어요.');
    if (!d.ok) throw new Error(d.message || '실시간 정보를 불러오지 못했어요.');
    return d;
  }
  async function loadLines() {
    if (LINES) return LINES;
    const r = await fetch('data/metro-lines.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('노선 자료를 불러오지 못했어요.');
    LINES = (await r.json()).lines;
    return LINES;
  }
  async function loadImages() {
    if (IMAGES) return IMAGES;
    try { const r = await fetch('data/train-images.json', { cache: 'no-cache' }); IMAGES = r.ok ? await r.json() : {}; } catch (e) { IMAGES = {}; }
    return IMAGES;
  }
  /* 차종 그림: data/train-images.json — lines[노선] = { base, list: [{ type, image, nums, maker, series, default, approx }] }
     편성 번호 읽기: "341B35"·"312B16" → 계열 341·312 + 번호 35·16 / "W401"·"D-451"·"4-51"·"451"·"51" → 제작사 글자 + 번호 451
     고르는 순서: 제보한 차종 → 계열+번호 → 제작사 글자까지 맞는 것 → 번호만 맞는 것(목록 위쪽 먼저) → default */
  function parseFm(fm, base) {
    const s = String(fm || '').toUpperCase().replace(/[\s×]/g, '').replace(/편성$/, '');
    let m = s.match(/^(3\d\d)[A-Z](\d{1,3})$/);
    if (m) return { series: m[1], num: +m[2] };
    m = s.match(/^([A-Z]{0,2})-?(\d)?[-X]?(\d{1,3})$/);
    if (!m) return null;
    let num = +((m[2] || '') + m[3]);
    if (base && num < 100) num += base;
    return { maker: m[1] || '', num };
  }
  const inNums = (nums, n) => (nums || []).some(r => { const [a, b] = String(r).split('-').map(Number); return n >= a && n <= (b || a); });
  function imageFor(line, carType, formation) {
    const L = ((IMAGES || {}).lines || {})[line] || {}, list = (Array.isArray(L) ? L : L.list || []).filter(x => x.image);
    const ct = String(carType || '').trim(), p = parseFm(formation, L.base);
    let hit = ct && (list.find(x => x.type === ct) || list.find(x => ct.length > 2 && (ct.includes(x.type) || x.type.includes(ct))));
    if (!hit && p && p.series) hit = list.find(x => x.series === p.series && inNums(x.nums, p.num));
    if (!hit && p && !p.series) {
      const plain = list.filter(x => !x.series && x.nums && inNums(x.nums, p.num));
      hit = (p.maker && plain.find(x => x.maker === p.maker)) || plain.find(x => !p.maker || !x.maker) || plain[0];
    }
    hit = hit || list.find(x => x.default) || list[0];
    return hit ? { src: hit.image, type: hit.type, approx: !!hit.approx } : null;
  }
  const typesOf = line => { const L = ((IMAGES || {}).lines || {})[line] || {}; return [...new Set((Array.isArray(L) ? L : L.list || []).map(x => x.type))]; };
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const mmss = sec => sec >= 60 ? `${Math.floor(sec / 60)}분${sec % 60 ? ' ' + (sec % 60) + '초' : ''} 후` : `${sec}초 후`;

  async function view(lineName) {
    let lines;
    try { [lines] = await Promise.all([loadLines(), loadImages()]); } catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const L = lines.find(l => l.name === lineName) || lines.find(l => l.name === store.get(LINE_KEY, '')) || lines.find(l => l.name === '수인분당선') || lines[0];
    store.set(LINE_KEY, L.name);
    const all = [...new Set(L.segments.flatMap(sg => sg.stations))];
    const saved = store.get(ST_KEY, {}), legacy = store.get('deokjil_metro_station', null);
    let cur = all.includes(saved[L.name]) ? saved[L.name] : (L.name === '수인분당선' && all.includes(legacy) ? legacy : all[Math.floor(all.length / 2)]);
    const [UP, DOWN] = L.dirs || ['상행', '하행'];
    X.setAddr('', L.name + ' 실시간');
    X.content.innerHTML = `<h2 class="page-title">🚇 수도권 전철 실시간</h2>
      <div class="mt-lines" role="tablist">${lines.map(l => `<a class="mt-chip${l.name === L.name ? ' on' : ''}" style="--lc:${esc(l.color)}" href="#/metro/${encodeURIComponent(l.name)}" role="tab" aria-selected="${l.name === L.name}">${esc(l.name)}</a>`).join('')}</div>
      <div id="mtStatus"></div>
      <form class="row mt-find" id="mtFind"><input class="input" name="q" list="mtList" placeholder="${esc(L.name)} 역 이름" maxlength="20"><datalist id="mtList">${all.map(s => `<option value="${esc(s)}">`).join('')}</datalist><button class="btn primary" type="submit">역 보기</button></form>
      <div id="mtArr" class="mt-arr panel raised"></div>
      <div class="sub-title"><span><span class="mt-badge" style="--lc:${esc(L.color)}">${esc(L.name)}</span> 지금 열차 위치</span><small id="mtUpd"></small></div>
      <div class="mt-legend"><span>◀ ${esc(UP)}</span><span>${esc(DOWN)} ▶</span></div>
      ${L.segments.map((sg, si) => `${sg.name ? `<div class="mt-seg">${esc(sg.name)}</div>` : ''}<ol class="mt-line" data-seg="${si}" style="--lc:${esc(L.color)}">${sg.stations.map(s => `<li data-st="${esc(s)}"><span class="mt-l"></span><button type="button" class="mt-name" data-go="${esc(s)}">${esc(s)}</button><span class="mt-r"></span></li>`).join('')}</ol>`).join('')}
      <div class="sub-title"><span>📋 오늘의 편성제보</span><small>열차를 누르면 제보할 수 있어요 · 제보 +3P</small></div>
      <div id="mtFm"></div>
      <div class="gb-credit">자료: 서울 열린데이터광장 실시간 지하철 정보 · 열차 위치는 역 기준이에요. 실제 운행과 조금 다를 수 있어요. · 편성은 회원 제보예요.${IMAGES && IMAGES.credit && IMAGES.credit.name ? ` · 열차 그림: <a href="${esc(IMAGES.credit.url || '#')}" target="_blank" rel="noopener">${esc(IMAGES.credit.name)}</a>` : ''}</div>`;
    $('#mtFind').onsubmit = e => { e.preventDefault(); const q = norm(e.target.q.value); const s = all.find(x => x === q) || all.find(x => x.includes(q)); if (s) pick(s, true); else alert(L.name + '에 없는 역이에요.'); };
    X.content.querySelectorAll('[data-go]').forEach(b => b.onclick = () => pick(b.dataset.go, false));
    api('/status').then(s => { if (!s.configured) $('#mtStatus').innerHTML = '<div class="msg info">🔧 실시간 지하철 서버의 인증키를 준비하고 있어요. 곧 이용할 수 있어요.</div>'; })
      .catch(e => { $('#mtStatus').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; });

    let first = true, last = null, mins = null, fms = [];
    /* 열차번호 → 오늘 가장 많이 제보된 편성 */
    function fmBest(no) {
      const l = fms.filter(f => f.trainNo === String(no)); if (!l.length) return null;
      const cnt = {}; l.forEach(f => { cnt[f.formation] = (cnt[f.formation] || 0) + 1; });
      const formation = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || 0)[0];
      return { formation, count: cnt[formation], carType: (l.find(f => f.formation === formation && f.carType) || {}).carType || '' };
    }
    const fmTag = no => { const b = fmBest(no); if (!b) return ''; const im = imageFor(L.name, b.carType, b.formation);
      return ` <span class="mt-fm">${im ? `<img class="mt-ico" src="${esc(im.src)}" alt="" title="${esc(im.type)}">` : ''}${esc(b.formation)}편성${b.count > 1 ? ' ×' + b.count : ''}</span>`; };
    async function loadFm() { try { fms = await window.API.formationToday(L.name); } catch (e) { fms = []; } drawFm(); }
    function drawFm() {
      const box = $('#mtFm'); if (!box) return;
      const nos = [...new Set(fms.map(f => f.trainNo))];
      box.innerHTML = nos.length ? `<div class="mt-fmlist">${nos.map(no => { const b = fmBest(no), lf = fms.find(f => f.trainNo === no);
        return `<button type="button" class="mt-fmrow" data-train="${esc(no)}"><b>${esc(no)}</b> <span class="mt-fm">${esc(b.formation)}편성</span>${b.carType ? ` <small>${esc(b.carType)}</small>` : ''}<small> · ${esc(lf.reporter)} ${new Date(lf.created).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}${b.count > 1 ? ` · ${b.count}명 같은 제보` : ''}</small></button>`; }).join('')}</div>`
        : '<div class="empty">오늘 제보된 편성이 없어요. 노선도나 도착정보의 열차를 눌러 첫 제보를 남겨 보세요!</div>';
      box.querySelectorAll('[data-train]').forEach(b => b.onclick = () => openTrain(b.dataset.train));
    }
    /* 열차 창: 오늘 이 열차의 편성 제보 · 그림 · 제보하기 */
    function openTrain(no) {
      const tr = (last && last.trains.find(t => t.trainNo === String(no))) || (mins && mins.arrivals.find(a => a.trainNo === String(no))) || {};
      const list = fms.filter(f => f.trainNo === String(no)), best = fmBest(no), img = imageFor(L.name, best && best.carType, best && best.formation);
      const me = window.API.me && window.API.me(), member = window.API.isMember && window.API.isMember();
      const types = typesOf(L.name);
      const w = window.Common.openWin({ title: `🚇 ${L.name} ${no}번 열차`, width: 420, html: `<div class="mt-trwin">
        ${img ? `<figure class="mt-img"><img src="${esc(img.src)}" alt="${esc(img.type)}" loading="lazy"><figcaption><b>${esc(img.type)}</b> <small class="mt-imgnote">${best ? (img.approx ? '(비슷한 그림)' : '') : '(제보 전 기본 그림)'}</small>${IMAGES.credit && IMAGES.credit.name ? `<br><small>그림 <a href="${esc(IMAGES.credit.url || '#')}" target="_blank" rel="noopener">${esc(IMAGES.credit.name)}</a></small>` : ''}</figcaption></figure>` : ''}
        <p>${tr.terminal ? `<b>${esc(tr.terminal)}행</b>` : ''}${tr.station ? ` · 지금 ${esc(tr.station)} ${esc(tr.state || '')}` : tr.at ? ` · 지금 ${esc(tr.at)}` : ''}${tr.express ? ' · <span class="mt-exp">급행</span>' : ''}</p>
        <div class="sub-title"><span>오늘 제보 ${list.length}</span></div>
        ${list.length ? list.map(f => `<div class="mt-fmitem"><b>${esc(f.formation)}편성</b>${f.carType ? ` <small>${esc(f.carType)}</small>` : ''}${f.station ? ` <small>@${esc(f.station)}</small>` : ''}${f.note ? `<div>${esc(f.note)}</div>` : ''}
          <small>${esc(f.reporter)} · ${new Date(f.created).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</small>
          ${me && (f.reporterId === me.id || me.role === 'admin') ? ` <a href="javascript:void 0" data-del="${esc(f.id)}">지우기</a>` : member ? ` <a href="javascript:void 0" data-rep="${esc(f.id)}">신고</a>` : ''}
          <a href="javascript:void 0" data-hist="${esc(f.formation)}">이 편성 기록</a></div>`).join('') : '<div class="empty">아직 제보가 없어요.</div>'}
        <div id="mtHist"></div>
        ${member ? `<form class="mb-form mt-fmform"><div class="sub-title"><span>✍ 편성 제보하기</span></div>
          <div class="row"><input class="input" name="formation" maxlength="16" placeholder="편성 번호 (예: D451, 341B35)" required>
          <input class="input" name="carType" maxlength="20" list="mtTypes" placeholder="차종 (선택)"><datalist id="mtTypes">${types.map(t => `<option value="${esc(t)}">`).join('')}</datalist></div>
          <input class="input" name="note" maxlength="100" placeholder="메모 (선택, 예: 랩핑 열차)">
          <div class="err-line" role="alert"></div><div class="dlg-btns"><button class="btn primary" type="submit">제보하기 (+3P)</button></div></form>`
          : '<p class="hint">🔒 로그인하면 편성을 제보할 수 있어요.</p>'}</div>` });
      const el = w.el;
      el.querySelectorAll('[data-del]').forEach(a => a.onclick = async () => { try { await window.API.formationDelete(isNaN(+a.dataset.del) ? a.dataset.del : +a.dataset.del); w.close(); await loadFm(); openTrain(no); } catch (e) { alert(e.message); } });
      el.querySelectorAll('[data-rep]').forEach(a => a.onclick = () => window.Community && window.Community.reportDialog('formation', a.dataset.rep, `${no}번 열차 편성 제보를 신고해요.`));
      el.querySelectorAll('[data-hist]').forEach(a => a.onclick = async () => {
        const h = el.querySelector('#mtHist'); h.innerHTML = '<div class="loading">⏳</div>';
        try { const l = await window.API.formationHistory(L.name, a.dataset.hist);
          h.innerHTML = `<div class="sub-title"><span>${esc(a.dataset.hist)}편성 최근 기록</span></div>` + l.map(f => `<div class="mt-fmitem"><small>${new Date(f.created).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small> <b>${esc(f.trainNo)}</b>번 열차 <small>${esc(f.reporter)}</small></div>`).join('');
        } catch (e) { h.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
      });
      const f = el.querySelector('.mt-fmform');
      if (f) { const fig = el.querySelector('.mt-img'), prev = () => { const p = imageFor(L.name, f.carType.value, f.formation.value); if (fig && p) { const im = fig.querySelector('img'); im.src = p.src; im.alt = p.type; fig.querySelector('figcaption b').textContent = p.type; const nt = fig.querySelector('.mt-imgnote'); if (nt) nt.textContent = p.approx ? '(비슷한 그림)' : (f.formation.value || f.carType.value) ? '' : nt.textContent; } };
        f.formation.oninput = prev; f.carType.oninput = prev; }
      if (f) f.onsubmit = async e => { e.preventDefault(); const btn = f.querySelector('[type=submit]'); btn.disabled = true;
        try { await window.API.formationReport({ line: L.name, trainNo: no, formation: f.formation.value, carType: f.carType.value, station: tr.station || tr.at || '', note: f.note.value });
          w.close(); await loadFm(); if (window.API.refresh) window.API.refresh().catch(() => {}); renderMarks(); drawArr(); window.Common.alertBox(`${no}번 열차를 ${f.formation.value.trim()}편성으로 제보했어요. +3P`, '편성제보', '🚇'); }
        catch (x) { f.querySelector('.err-line').textContent = '⚠ ' + x.message; btn.disabled = false; } };
    }
    function pick(s, scroll) {
      cur = s; const sv = store.get(ST_KEY, {}); sv[L.name] = s; store.set(ST_KEY, sv);
      X.content.querySelectorAll('.mt-line li').forEach(li => li.classList.toggle('on', li.dataset.st === s));
      if (scroll) { const li = X.content.querySelector(`.mt-line li[data-st="${CSS.escape(s)}"]`); if (li) li.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      mins = null; drawArr(); loadMin();
      if (!first) $('#mtArr').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      first = false;
    }
    /* "몇 정거장 전": 같은 갈래(segment) 안에서만 계산해요. 진행 방향은 종착역이 같은 갈래에 있으면 그쪽, 없으면 상행=앞쪽(0번) */
    function arrivalsAt(dirLabel) {
      if (!last) return [];
      const out = [];
      L.segments.forEach((sg, si) => {
        if (L.circle && si === 0) return;                         // 순환선 본선은 "몇 분 후" 도착정보로만 보여 줘요
        const i = sg.stations.indexOf(cur); if (i < 0) return;
        last.trains.forEach(tr => {
          const ti = sg.stations.indexOf(norm(tr.station)); if (ti < 0) return;
          const te = sg.stations.indexOf(norm(tr.terminal));
          const towardLow = te >= 0 && te !== ti ? te < ti : tr.direction === '상행';
          if (towardLow !== (dirLabel === UP)) return;
          const d = towardLow ? ti - i : i - ti;
          if (d < 0 || (te >= 0 && (towardLow ? te > i : te < i))) return;   // 이미 지나갔거나 이 역 전에 끝나는 열차
          if (d === 0 && tr.state === '출발') return;
          out.push({ tr, d });
        });
      });
      return out.sort((a, b) => a.d - b.d).slice(0, 3);
    }
    const msgOf = ({ tr, d }) => d === 0 ? (tr.state === '진입' ? '진입 중' : tr.state || '도착') : d === 1 ? `전역 ${tr.state || ''} (${tr.station})` : `${d}정거장 전 (${tr.station})`;
    async function loadMin() {
      const s = cur;
      try { const d = await api('/arrivals?line=' + encodeURIComponent(L.name) + '&station=' + encodeURIComponent(s)); if (cur === s) { mins = d; drawArr(); } }
      catch (e) { if (cur === s) { mins = null; drawArr(); } }   // 키가 없거나 한도를 다 쓰면 "몇 정거장 전"으로
    }
    function drawArr() {
      const box = $('#mtArr'); if (!box) return;
      const s = cur;
      const useMin = !!mins && mins.station === s && Date.now() - new Date(mins.fetchedAt) < 5 * 60e3;
      if (!last && !useMin) { box.innerHTML = `<div class="loading">⏳ ${esc(s)}역 도착정보 확인 중…</div>`; return; }
      let dirs, body;
      if (useMin) {
        const ds = [...new Set(mins.arrivals.map(a => a.direction).filter(Boolean))];
        dirs = !ds.length || ds.includes(UP) || ds.includes(DOWN) ? [UP, DOWN] : ds;
        body = dir => { const l = mins.arrivals.filter(a => a.direction === dir).sort((a, b) => (a.seconds ?? 1e9) - (b.seconds ?? 1e9)).slice(0, 3);
          return l.length ? l.map(a => `<div class="mt-a"${a.trainNo ? ` data-train="${esc(a.trainNo)}" role="button" tabindex="0"` : ''}><div><span class="mt-term">${esc(a.terminal || String(a.towards).split('행')[0])}행</span>${a.trainNo ? ` <small class="mt-no">${esc(a.trainNo)}</small>${fmTag(a.trainNo)}` : ''}${a.express ? ' <span class="mt-exp">급행</span>' : ''}${a.lastTrain ? ' <span class="mt-last">막차</span>' : ''}</div>
            <div class="mt-msg">${a.seconds ? esc(mmss(a.seconds)) : esc(a.message || a.state)}</div>${a.seconds && a.message ? `<small>${esc(a.message)}</small>` : a.at ? `<small>지금: ${esc(a.at)}</small>` : ''}</div>`).join('') : '<div class="empty">도착 예정 열차가 없어요.</div>'; };
      } else {
        dirs = [UP, DOWN];
        body = dir => { const l = arrivalsAt(dir);
          return l.length ? l.map(a => `<div class="mt-a" data-train="${esc(a.tr.trainNo)}" role="button" tabindex="0"><div><span class="mt-term">${esc(a.tr.terminal)}행</span> <small class="mt-no">${esc(a.tr.trainNo)}</small>${fmTag(a.tr.trainNo)}${a.tr.express ? ' <span class="mt-exp">급행</span>' : ''}${a.tr.lastTrain ? ' <span class="mt-last">막차</span>' : ''}</div><div class="mt-msg">${esc(msgOf(a))}</div></div>`).join('')
            : `<div class="empty">${L.circle ? '순환선은 노선도에서 열차 위치를 봐 주세요.' : '다가오는 열차가 없어요.'}</div>`; };
      }
      const when = useMin ? mins.fetchedAt : last.fetchedAt;
      box.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:wrap"><h3 style="margin:0">🚉 ${esc(s)}역 <small class="mt-badge" style="--lc:${esc(L.color)}">${esc(L.name)}</small></h3><small>${new Date(when).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} ${useMin ? '도착정보' : '위치'} 기준</small></div>
        ${!useMin && last && last.notice ? `<div class="hint">${esc(last.notice)}</div>` : ''}
        <div class="mt-dirs">${dirs.map((dir, i) => `<div class="mt-dir"><b>${i === 0 ? '◀ ' + esc(dir) : esc(dir) + ' ▶'}</b>${body(dir)}</div>`).join('')}</div>
        ${useMin ? '' : '<div class="hint">열차 위치로 계산한 "몇 정거장 전"이에요. 급행은 일부 역을 지나쳐요.</div>'}`;
      box.querySelectorAll('[data-train]').forEach(r => { r.onclick = () => openTrain(r.dataset.train); r.onkeydown = e => { if (e.key === 'Enter') openTrain(r.dataset.train); }; });
    }
    function renderMarks() {
      if (!last) return;
      const at = new Map(); last.trains.forEach(tr => { const k = norm(tr.station); (at.get(k) || at.set(k, []).get(k)).push(tr); });
      X.content.querySelectorAll('.mt-line li').forEach(li => {
        const list = at.get(li.dataset.st) || [];
        const mark = tr => `<button type="button" class="mt-train${tr.express ? ' exp' : ''}${tr.lastTrain ? ' last' : ''}" data-train="${esc(tr.trainNo)}" title="${esc(tr.trainNo)}번 열차 · ${esc(tr.terminal)}행 · ${esc(tr.state)}">🚇${tr.express ? '급' : ''} <b>${esc(tr.trainNo)}</b> <small>${esc(tr.terminal)}</small>${fmTag(tr.trainNo)}</button>`;
        li.querySelector('.mt-l').innerHTML = list.filter(x => x.direction === '상행').map(mark).join('');
        li.querySelector('.mt-r').innerHTML = list.filter(x => x.direction === '하행').map(mark).join('');
      });
      X.content.querySelectorAll('.mt-line .mt-train').forEach(b => b.onclick = () => openTrain(b.dataset.train));
    }
    async function loadPos() {
      try {
        const d = await api('/positions?line=' + encodeURIComponent(L.name));
        last = d;
        renderMarks();
        const u = $('#mtUpd'); if (u) u.textContent = `운행 ${d.trains.length}대 · ${new Date(d.fetchedAt).toLocaleTimeString('ko-KR')} 기준`;
        drawArr();
      } catch (e) { const u = $('#mtUpd'); if (u) u.textContent = '⚠ ' + e.message; const box = $('#mtArr'); if (box && !last && !mins) box.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    }
    pick(cur, false); loadFm().then(loadPos);
    timer = setInterval(() => { if (document.hidden || !$('.mt-line')) return; loadFm().then(loadPos); loadMin(); }, 60000);
  }
  window.addEventListener('hashchange', () => { if (!/^#\/metro/.test(location.hash)) stop(); });
  window.Metro = { init: ctx => { X = ctx; }, route: async a => { stop(); await view(a ? decodeURIComponent(a) : ''); } };
})();
