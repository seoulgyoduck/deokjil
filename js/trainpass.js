/* ==========================================================
   trainpass.js — 덕질호 승차권 (#/train, #/train/닉네임)
   덕질역 회원 모두가 한 열차에 타요. 가입한 순서대로 자리가 자동으로 정해지고,
   회원은 빈자리를 골라 옮기거나 승무원 역할을 고를 수 있어요.
   데이터: js/api_more.js trainPassengers/trainPick · 서버 규칙: v33_train_seats.sql
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common || {};
  const esc = K.esc || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const $ = (s, r) => (r || document).querySelector(s);
  let X = null;

  const ROWS = 15, COLS = ['A', 'B', 'C', 'D'], PER = ROWS * COLS.length, MIN_CARS = 8, MAX_CARS = 40;
  const SEALED = { car: 9, seat: '9D' };
  const TRAIN_NO = '덕질 101';
  const ROLE_ICON = { '기관사': '🧑‍✈️', '부기관사': '🎛️', '차장': '🚩', '객실승무원': '🛎️', '검표원': '🎫', '홍보실장': '📣', '관제사': '📡', '정비사': '🔧', '매점 카트': '🍙', '철도 사진가': '📷', '꼬마 기관사': '🚂' };
  const ROLE_NOTE = { '기관사': '열차를 몰아요', '부기관사': '기관사 옆자리', '차장': '문 닫고 출발 신호', '객실승무원': '객실 안내', '검표원': '승차권 확인', '홍보실장': '덕질호 자랑',
    '관제사': '운행 지켜보기', '정비사': '차량 점검', '매점 카트': '간식 판매', '철도 사진가': '출사 담당', '꼬마 기관사': '견습 중' };
  const ROLES = () => (A.TRAIN_ROLES || ['']).filter(Boolean);

  let S = null;                 // { members, seats, list, bySeat, byId, byNick, cars }
  let ui = { tab: 'train', car: 1, focus: null, pickMode: false };

  const toast = t => { const el = document.createElement('div'); el.className = 'cm-toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2200); };
  const me = () => (A.me && A.me()) || null;
  const isMem = () => !!(A.isMember && A.isMember());
  const key = (car, seat) => car + '-' + seat;
  const nickHtml = (n, id) => window.Community && window.Community.nickHtml ? window.Community.nickHtml(n, id, { noTitle: true }) : esc(n);
  const kst = iso => { const d = new Date(new Date(iso || Date.now()).getTime() + 9 * 36e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; };
  const p2 = n => String(n).padStart(2, '0');

  /* ---------- 자리 계산 ---------- */
  const seatOrder = n => { const out = []; for (let c = 1; c <= n; c++) for (let r = 1; r <= ROWS; r++) for (const L of COLS) if (!(c === SEALED.car && r + L === SEALED.seat)) out.push({ car: c, seat: r + L }); return out; };

  function assign(members, seats) {
    const pick = new Map(), taken = new Set(), crew = new Map(), ids = new Set(members.map(m => m.id));
    seats.forEach(s => {
      if (!ids.has(s.userId)) return;
      if (s.role) crew.set(s.userId, s.role);
      if (s.car != null && s.seat && !taken.has(key(s.car, s.seat))) { pick.set(s.userId, { car: s.car, seat: s.seat }); taken.add(key(s.car, s.seat)); }
    });
    const order = seatOrder(MAX_CARS);
    let over = members.length;
    const list = members.map((m, i) => {
      let at = pick.get(m.id), chosen = !!at;
      if (!at) {
        at = order[i];
        if (taken.has(key(at.car, at.seat))) { while (over < order.length && taken.has(key(order[over].car, order[over].seat))) over++; at = order[over++]; }
        taken.add(key(at.car, at.seat));
      }
      return Object.assign({}, m, { no: i + 1, car: at.car, seat: at.seat, chosen, role: crew.get(m.id) || '' });
    });
    const maxCar = list.reduce((a, p) => Math.max(a, p.car), 0);
    const cars = Math.min(MAX_CARS, Math.max(MIN_CARS, maxCar, Math.ceil((members.length + 20) / PER)));
    const bySeat = new Map(list.map(p => [key(p.car, p.seat), p]));
    return { list, bySeat, byId: new Map(list.map(p => [p.id, p])), cars };
  }

  async function load() {
    const d = await A.trainPassengers();
    S = Object.assign({ members: d.members, seats: d.seats, ready: d.ready !== false }, assign(d.members, d.seats));
    if (window.Community && window.Community.loadProfiles) { try { await window.Community.loadProfiles(); } catch (e) {} }
  }
  const findNick = q => { q = String(q || '').trim().toLowerCase().replace(/^@/, ''); if (!q) return null; return S.list.find(p => p.nick.toLowerCase() === q) || S.list.find(p => p.nick.toLowerCase().includes(q)) || null; };
  const mine = () => { const m = me(); return m && S ? S.byId.get(m.id) : null; };

  /* ---------- 그리기 ---------- */
  function seatClass(car, seat) {
    const p = S.bySeat.get(key(car, seat)), my = mine();
    const c = ['tp-s'];
    if (car === SEALED.car && seat === SEALED.seat) c.push('sealed');
    else if (!p) c.push('vac');
    if (/[AD]$/.test(seat)) c.push('win');
    if (p && p.role) c.push('crew');
    if (p && p.chosen) c.push('chosen');
    if (my && p && p.id === my.id) c.push('me');
    if (ui.focus && p && p.id === ui.focus) c.push('focus');
    return c.join(' ');
  }

  function stripHtml() {
    let h = `<div class="tp-loco" data-roster title="승무원 명단"><span class="tp-nose"></span><b>덕질호</b><small>${esc(TRAIN_NO)}</small></div>`;
    for (let c = 1; c <= S.cars; c++) {
      let g = '';
      for (const L of COLS) { for (let r = 1; r <= ROWS; r++) g += `<i class="${seatClass(c, r + L)}"></i>`; if (L === 'B') g += '<i class="tp-aisle"></i>'; }
      const n = S.list.filter(p => p.car === c).length;
      h += `<button type="button" class="tp-car${c === ui.car ? ' on' : ''}" data-car="${c}"><span class="tp-cn">${c}호차 <small>${n}명</small></span><span class="tp-grid">${g}</span></button>`;
    }
    return h;
  }

  function carHtml(c) {
    const my = mine();
    let rows = '';
    for (let r = 1; r <= ROWS; r++) {
      const cell = L => {
        const seat = r + L, p = S.bySeat.get(key(c, seat));
        if (c === SEALED.car && seat === SEALED.seat) return `<button type="button" class="${seatClass(c, seat)}" data-seat="${seat}" title="봉인된 자리"><em>${seat}</em><span>🌌 봉인</span></button>`;
        return `<button type="button" class="${seatClass(c, seat)}" data-seat="${seat}"><em>${seat}</em><span>${p ? (p.role ? ROLE_ICON[p.role] + ' ' : '') + esc(p.nick) : ui.pickMode ? '여기 앉기' : '빈자리'}</span></button>`;
      };
      rows += `<div class="tp-row"><b class="tp-rn">${r}</b>${cell('A')}${cell('B')}<span class="tp-aisle2"></span>${cell('C')}${cell('D')}</div>`;
    }
    const pickBar = ui.pickMode ? `<div class="tp-pickbar">🪑 옮길 빈자리를 누르세요 <button type="button" class="btn sm" data-pickoff>그만</button></div>` : '';
    return `<div class="tp-cartop"><button type="button" class="btn sm" data-prev ${c <= 1 ? 'disabled' : ''}>◀</button>
      <b>${c}호차</b> <small>${c === 1 ? '기관차 쪽' : c === S.cars ? '맨 뒤 칸' : ''}</small>
      <button type="button" class="btn sm" data-next ${c >= S.cars ? 'disabled' : ''}>▶</button>
      ${my && my.car !== c ? `<button type="button" class="btn sm" data-mycar>내 칸(${my.car}호차)</button>` : ''}</div>
      ${pickBar}<div class="tp-head"><span></span><span>A 창가</span><span>B</span><span></span><span>C</span><span>D 창가</span></div><div class="tp-cabin">${rows}</div>`;
  }

  function ticketHtml(p) {
    if (!p) return `<div class="tp-ticket blank"><p>🎫 닉네임을 찾거나 좌석을 누르면 승차권이 나와요.</p></div>`;
    const t = kst(p.joined), my = mine();
    const no = String(p.no).padStart(5, '0');
    return `<div class="tp-ticket print" data-uid="${esc(p.id)}">
      <div class="tp-th"><span>승차권</span><b>DEOKJIL RAIL</b></div>
      <div class="tp-tb">
        <div class="tp-date">${t.y}년 ${t.m}월 ${t.d}일 <small>(가입일)</small></div>
        <div class="tp-ride"><div><b>덕질역</b><small>${p2(t.h)}:${p2(t.mi)} 출발</small></div><span class="tp-arrow">▶</span><div><b>성덕역</b><small>도착 예정 없음</small></div></div>
        <div class="tp-info">
          <div><small>열차</small><b>${esc(TRAIN_NO)}</b></div>
          <div><small>호차</small><b>${p.car}</b></div>
          <div><small>좌석</small><b>${esc(p.seat)}</b></div>
          <div><small>구분</small><b>${/[AD]$/.test(p.seat) ? '창가' : '통로'}</b></div>
        </div>
        <div class="tp-who">${nickHtml(p.nick, p.id)} ${p.role ? `<span class="tp-role">${ROLE_ICON[p.role] || ''} ${esc(p.role)}</span>` : '<span class="tp-role pax">승객</span>'}
          ${p.chosen ? '<span class="tp-tag">직접 고른 자리</span>' : '<span class="tp-tag auto">자동 배정</span>'}</div>
        <div class="tp-fare"><span>운임</span><b>0원</b><small>평생 무임 덕질 정기권</small></div>
      </div>
      <div class="tp-tf"><span>No. ${no}</span><span class="tp-bar" aria-hidden="true">${barcode(p.id + no)}</span><span>${p.no}번째 승객</span></div>
      <div class="tp-acts"><a class="btn sm" href="#/user/${encodeURIComponent(p.nick)}">👤 프로필</a>
        <button type="button" class="btn sm" data-copy="${esc(p.nick)}">🔗 승차권 주소</button>
        ${my && my.id === p.id && isMem() ? '<button type="button" class="btn sm primary" data-pick>🪑 자리 옮기기</button>' : ''}</div>
    </div>`;
  }
  function barcode(s) { let h = 7, out = ''; for (let i = 0; i < 46; i++) { h = (h * 31 + s.charCodeAt(i % s.length)) >>> 0; out += `<i style="width:${1 + (h % 3)}px"></i>`; } return out; }

  function rosterHtml() {
    const crew = S.list.filter(p => p.role);
    const groups = ROLES().map(r => ({ r, ps: crew.filter(p => p.role === r) })).filter(g => g.ps.length);
    const staff = S.list.filter(p => p.siteRole === 'admin');
    return `<div class="tp-roster">
      ${staff.length ? `<section><h3>👑 운행 본부 <small>덕질역 운영진</small></h3><div class="tp-chips">${staff.map(chip).join('')}</div></section>` : ''}
      ${groups.length ? groups.map(g => `<section><h3>${ROLE_ICON[g.r]} ${esc(g.r)} <small>${esc(ROLE_NOTE[g.r] || '')} · ${g.ps.length}명</small></h3><div class="tp-chips">${g.ps.map(chip).join('')}</div></section>`).join('')
        : '<p class="muted">아직 승무원이 없어요. ✨ 내 자리 탭에서 역할을 골라 첫 승무원이 되어 보세요!</p>'}
      <section><h3>🧳 승객 <small>${S.list.length - crew.length}명</small></h3><p class="muted">역할을 고르지 않은 회원은 모두 승객이에요.</p></section></div>`;
  }
  const chip = p => `<button type="button" class="tp-chip" data-find="${esc(p.nick)}">${esc(p.nick)} <small>${p.car}-${esc(p.seat)}</small></button>`;

  function myHtml() {
    const m = me(), p = mine();
    if (!m || !isMem()) return `<div class="panel raised tp-my"><p>🔒 로그인한 회원만 자리와 역할을 고를 수 있어요. 회원이 되면 덕질호에 자동으로 탑승해요!</p>
      <p><button type="button" class="btn primary" data-login>🔑 로그인</button></p></div>`;
    if (!p) return `<div class="panel raised tp-my"><p>잠시 뒤 다시 열어 주세요. 명단에 아직 없어요.</p></div>`;
    return `<div class="panel raised tp-my">
      <p>지금 자리: <b>${p.car}호차 ${esc(p.seat)}</b> ${p.chosen ? '(직접 고름)' : '(가입 순서 자동 배정)'}</p>
      <label class="tp-lab">승무원 역할
        <select id="tpRole"><option value="">승객 (역할 없음)</option>${ROLES().map(r => `<option value="${esc(r)}"${p.role === r ? ' selected' : ''}>${ROLE_ICON[r]} ${esc(r)} — ${esc(ROLE_NOTE[r] || '')}</option>`).join('')}</select></label>
      <p class="tp-btns"><button type="button" class="btn primary" data-saverole>역할 저장</button>
        <button type="button" class="btn" data-pick>🪑 자리 옮기기</button>
        ${p.chosen ? '<button type="button" class="btn" data-auto>↩ 자동 자리로 돌아가기</button>' : ''}</p>
      <p class="muted">자동 자리는 가입 순서로 정해져서, 다른 회원이 자리를 고르면 바뀔 수 있어요. 직접 고른 자리는 그대로예요.</p></div>`;
  }

  /* ---------- 화면 ---------- */
  async function view(nick) {
    X.setAddr('덕질호 승차권', '덕질호 승차권');
    X.content.innerHTML = '<p class="muted" style="padding:20px">🚄 덕질호 승객 명단을 불러오는 중…</p>';
    try { await load(); } catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const target = nick ? findNick((() => { try { return decodeURIComponent(nick); } catch (e) { return nick; } })()) : null, my = mine();
    const f = target || my;
    ui.focus = f ? f.id : null; ui.car = f ? f.car : 1; ui.pickMode = false;
    if (nick && !target) toast('그 닉네임의 승객을 못 찾았어요.');
    render(f);
  }

  function render(ticketOf) {
    const total = S.list.length, crew = S.list.filter(p => p.role).length;
    X.content.innerHTML = `
      <div class="tp-wrap">
        <div class="tp-hero"><div><h2 class="tp-title">🚄 덕질호 승차권</h2>
          <p>덕질역 회원 <b>${total.toLocaleString('ko-KR')}</b>명이 한 열차에 타고 있어요. 가입한 순서대로 자리가 정해지고, 빈자리로 옮기거나 승무원이 될 수 있어요.</p></div>
          <div class="tp-stat"><span><b>${S.cars}</b>량</span><span><b>${crew}</b>승무원</span><span><b>${S.cars * PER - 1 - total}</b>빈자리</span></div></div>
        ${S.ready ? '' : '<p class="notice">자리 고르기는 아직 준비 중이에요. (v33_train_seats.sql)</p>'}
        <form class="tp-find" id="tpFind"><input id="tpQ" placeholder="@닉네임으로 내 자리 찾기" autocomplete="off" maxlength="30"><button class="btn primary">🔍 찾기</button></form>
        <div class="tp-tabs">${[['train', '🚄 열차'], ['roster', '👥 승무원 명단'], ['my', '✨ 내 자리']].map(([k, t]) => `<button type="button" class="chip${ui.tab === k ? ' on' : ''}" data-tab="${k}">${t}</button>`).join('')}</div>
        <div id="tpBody"></div>
        <div class="tp-legend"><span><i class="tp-s me"></i>내 자리</span><span><i class="tp-s focus"></i>찾은 자리</span><span><i class="tp-s crew"></i>승무원</span><span><i class="tp-s win"></i>창가</span><span><i class="tp-s vac"></i>빈자리</span><span><i class="tp-s sealed"></i>봉인 (9호차 9D)</span></div>
      </div>`;
    $('#tpFind').onsubmit = e => {
      e.preventDefault(); const p = findNick($('#tpQ').value);
      if (!p) { toast('그 닉네임의 승객이 없어요.'); return; }
      focusOn(p);
    };
    X.content.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => { ui.tab = b.dataset.tab; X.content.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b)); body(currentTicket()); }; });
    body(ticketOf);
  }
  const currentTicket = () => ui.focus ? S.byId.get(ui.focus) : mine();

  function focusOn(p) {
    ui.focus = p.id; ui.car = p.car; ui.tab = 'train';
    X.content.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === 'train'));
    history.replaceState(null, '', '#/train/' + encodeURIComponent(p.nick));
    body(p);
  }

  function body(ticketOf) {
    if (ticketOf === undefined) ticketOf = currentTicket();
    const B = $('#tpBody'); if (!B) return;
    if (ui.tab === 'roster') { B.innerHTML = rosterHtml(); bindBody(B); return; }
    if (ui.tab === 'my') { B.innerHTML = myHtml(); bindBody(B); return; }
    B.innerHTML = `<div class="tp-strip" id="tpStrip">${stripHtml()}</div>
      <div class="tp-main"><div class="tp-detail" id="tpCar">${carHtml(ui.car)}</div><div class="tp-side" id="tpTicket">${ticketHtml(ticketOf)}</div></div>`;
    bindBody(B);
    const on = $('.tp-car.on', B); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function redrawCar() { const el = $('#tpCar'); if (el) { el.innerHTML = carHtml(ui.car); bindBody(el); } $('#tpStrip') && ($('#tpStrip').innerHTML = stripHtml(), bindBody($('#tpStrip'))); const on = $('.tp-car.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  function showTicket(p) { const el = $('#tpTicket'); if (el) { el.innerHTML = ticketHtml(p); bindBody(el); if (innerWidth < 760) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }

  async function pickSeat(car, seat) {
    const p = mine();
    try { await A.trainPick(car, seat, p ? p.role : ''); } catch (e) { toast(e.message); return; }
    toast(car == null ? '자동 자리로 돌아갔어요.' : `${car}호차 ${seat}(으)로 옮겼어요! 🎉`);
    await load(); ui.pickMode = false; const n = mine(); if (n) { ui.focus = n.id; ui.car = n.car; }
    body(n);
  }

  function bindBody(R) {
    R.querySelectorAll('[data-car]').forEach(b => { b.onclick = () => { ui.car = +b.dataset.car; redrawCar(); }; });
    R.querySelectorAll('[data-roster]').forEach(b => { b.onclick = () => { ui.tab = 'roster'; X.content.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === 'roster')); body(); }; });
    const nav = (sel, d) => R.querySelectorAll(sel).forEach(b => { b.onclick = () => { ui.car = Math.min(S.cars, Math.max(1, ui.car + d)); redrawCar(); }; });
    nav('[data-prev]', -1); nav('[data-next]', 1);
    R.querySelectorAll('[data-mycar]').forEach(b => { b.onclick = () => { const p = mine(); if (p) { ui.car = p.car; ui.focus = p.id; redrawCar(); showTicket(p); } }; });
    R.querySelectorAll('[data-pickoff]').forEach(b => { b.onclick = () => { ui.pickMode = false; redrawCar(); }; });
    R.querySelectorAll('[data-seat]').forEach(b => {
      b.onclick = async () => {
        const seat = b.dataset.seat, p = S.bySeat.get(key(ui.car, seat));
        if (ui.car === SEALED.car && seat === SEALED.seat) { toast('🌌 9호차 9D — 은하로 떠난 승객의 자리예요. 아무도 앉을 수 없어요.'); return; }
        if (p) { ui.focus = p.id; redrawCar(); showTicket(p); return; }
        if (!ui.pickMode) { toast(isMem() ? '빈자리예요. 🪑 자리 옮기기를 누른 뒤 고르면 앉을 수 있어요.' : '빈자리예요. 회원이 되면 앉을 수 있어요!'); return; }
        if (!confirm(`${ui.car}호차 ${seat}(으)로 옮길까요?`)) return;
        await pickSeat(ui.car, seat);
      };
    });
    R.querySelectorAll('[data-pick]').forEach(b => {
      b.onclick = () => {
        if (!isMem()) { toast('로그인한 회원만 자리를 고를 수 있어요.'); return; }
        ui.tab = 'train'; ui.pickMode = true; X.content.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === 'train'));
        if (!$('#tpCar')) body(mine()); else redrawCar();
        const el = $('#tpCar'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    });
    R.querySelectorAll('[data-find]').forEach(b => { b.onclick = () => { const p = findNick(b.dataset.find); if (p) focusOn(p); }; });
    R.querySelectorAll('[data-copy]').forEach(b => {
      b.onclick = () => { const u = location.origin + location.pathname + '#/train/' + encodeURIComponent(b.dataset.copy); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('승차권 주소를 복사했어요.'), () => prompt('주소를 복사하세요', u)); };
    });
    R.querySelectorAll('[data-saverole]').forEach(b => {
      b.onclick = async () => {
        const role = $('#tpRole').value;
        try { await A.trainPick(null, '', role, true); } catch (e) { toast(e.message); return; }
        toast(role ? `${ROLE_ICON[role]} ${role}(으)로 탑승해요!` : '승객으로 돌아갔어요.'); await load(); body();
      };
    });
    R.querySelectorAll('[data-auto]').forEach(b => { b.onclick = () => { if (confirm('직접 고른 자리를 비우고 가입 순서 자동 자리로 돌아갈까요?')) pickSeat(null, ''); }; });
    R.querySelectorAll('[data-login]').forEach(b => { b.onclick = () => window.Member && window.Member.open('login'); });
  }

  window.TrainPass = { init: ctx => { X = ctx; }, view, _assign: assign };
})();
