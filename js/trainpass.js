/* ==========================================================
   trainpass.js — 덕질호 승차권 (#/train, #/train/닉네임)
   승차권 자동발매기(열차 조회 → 좌석 선택 → 결제(가짜) → 발권) → 개찰구에 찍기 → 탑승.
   열차 안 좌석표에는 승차권을 산 회원만 나와요(탑승 전/탑승 완료).
   데이터: js/api_more.js trainPassengers/trainBuy/trainBoard/trainRefund/trainRole
   서버 규칙: v33_train_seats.sql + v34_train_tickets.sql
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common || {};
  const esc = K.esc || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  let X = null;

  const ROWS = 15, COLS = ['A', 'B', 'C', 'D'], PER = ROWS * COLS.length, MIN_CARS = 8;
  const FIRST = 2;                                   // 1~2호차 특실
  const SEALED = { car: 9, seat: '9D' };
  const TRAIN_NO = '덕질 101', TRAIN_KIND = 'KTX-덕';
  const DESTS = () => A.TRAIN_DESTS || ['성덕역'];
  const DEST_INFO = { '성덕역': [99, 59800, '종착 · 덕질의 끝'], '입덕역': [12, 8400, '처음 덕질을 시작하는 곳'], '덕업일치역': [64, 47500, '취미가 직업이 되는 곳'],
    '굿즈역': [25, 23700, '지갑 조심'], '출사역': [41, 31800, '카메라 챙기세요'], '정모역': [7, 12300, '덕후들 모이는 곳'] };
  const ROLE_ICON = { '기관사': '🧑‍✈️', '부기관사': '🎛️', '차장': '🚩', '객실승무원': '🛎️', '검표원': '🎫', '홍보실장': '📣', '관제사': '📡', '정비사': '🔧', '매점 카트': '🍙', '철도 사진가': '📷', '꼬마 기관사': '🚂' };
  const ROLE_NOTE = { '기관사': '열차를 몰아요', '부기관사': '기관사 옆자리', '차장': '문 닫고 출발 신호', '객실승무원': '객실 안내', '검표원': '승차권 확인', '홍보실장': '덕질호 자랑',
    '관제사': '운행 지켜보기', '정비사': '차량 점검', '매점 카트': '간식 판매', '철도 사진가': '출사 담당', '꼬마 기관사': '견습 중' };
  const ROLES = () => (A.TRAIN_ROLES || ['']).filter(Boolean);
  const PAYS = [['dpay', '💳', '덕질페이'], ['stamp', '📮', '출석 도장 카드'], ['gift', '🎁', '덕력 상품권']];

  let S = null;
  let ui = { tab: 'kiosk', car: 3, focus: null };
  let K1 = null;                                     // 발매기 진행 상태

  const toast = t => { const el = document.createElement('div'); el.className = 'cm-toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2400); };
  const me = () => (A.me && A.me()) || null;
  const isMem = () => !!(A.isMember && A.isMember());
  const key = (car, seat) => car + '-' + seat;
  const isFirst = car => car <= FIRST;
  const clsName = car => isFirst(car) ? '특실' : '일반실';
  const nickHtml = (n, id) => window.Community && window.Community.nickHtml ? window.Community.nickHtml(n, id, { noTitle: true }) : esc(n);
  const kst = iso => { const d = new Date(new Date(iso || Date.now()).getTime() + 9 * 36e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), w: '일월화수목금토'[d.getUTCDay()] }; };
  const p2 = n => String(n).padStart(2, '0');
  const won = n => Number(n).toLocaleString('ko-KR') + '원';
  const fareOf = (dest, car) => { const b = (DEST_INFO[dest] || DEST_INFO['성덕역'])[1]; return isFirst(car) ? Math.round(b * 1.4 / 100) * 100 : b; };
  const hm = (iso, addMin) => { const t = kst(new Date(new Date(iso).getTime() + (addMin || 0) * 6e4).toISOString()); return p2(t.h) + ':' + p2(t.mi); };
  const nextDep = () => { const t = Date.now(), step = 10 * 6e4; return new Date(Math.ceil((t + 3 * 6e4) / step) * step).toISOString(); };

  /* ---------- 자료 ---------- */
  async function load() {
    const d = await A.trainPassengers();
    const byUser = new Map(d.members.map(m => [m.id, m]));
    const crew = new Map(), list = [];
    (d.roles || []).forEach(r => { if (byUser.has(r.userId) && r.role) crew.set(r.userId, r.role); });
    (d.tickets || []).forEach(t => {
      const m = byUser.get(t.userId); if (!m) return;
      list.push(Object.assign({}, m, { tid: t.id, car: t.car, seat: t.seat, dest: t.dest, ticketNo: t.ticketNo, fare: t.fare || 0, paid: t.paid, boarded: t.boarded, role: crew.get(t.userId) || '' }));
    });
    const byId = new Map(); list.forEach(p => { if (!byId.has(p.id)) byId.set(p.id, []); byId.get(p.id).push(p); });
    const byTid = new Map(list.map(p => [String(p.tid), p]));
    const bySeat = new Map(); list.forEach(p => { if (!bySeat.has(key(p.car, p.seat))) bySeat.set(key(p.car, p.seat), p); });
    const maxCar = list.reduce((a, p) => Math.max(a, p.car), 0);
    S = { members: d.members, list, bySeat, byId, byTid, crew, byUser, ready: d.ready !== false,
      cars: Math.min(40, Math.max(MIN_CARS, maxCar, Math.ceil(list.length / PER) + 3)), riders: byId.size };
    if (window.Community && window.Community.loadProfiles) { try { await window.Community.loadProfiles(); } catch (e) {} }
  }
  const myTickets = () => { const m = me(); return m && S ? S.byId.get(m.id) || [] : []; };
  const mine = () => myTickets()[0] || null;
  const isMine = p => { const m = me(); return !!(m && p && p.id === m.id); };
  const tk = tid => (tid == null || !S) ? null : S.byTid.get(String(tid)) || null;
  const nextPrice = () => (A.trainPrice || (() => 0))(myTickets().length + 1);
  const myPoints = () => (me() || {}).points || 0;
  const myRole = () => { const m = me(); return m && S ? S.crew.get(m.id) || '' : ''; };
  const findNick = q => { q = String(q || '').trim().toLowerCase().replace(/^@/, ''); if (!q) return null; return S.list.find(p => p.nick.toLowerCase() === q) || S.list.find(p => p.nick.toLowerCase().includes(q)) || null; };
  const freeIn = (from, to) => { let n = 0; for (let c = from; c <= to; c++) for (let r = 1; r <= ROWS; r++) for (const L of COLS) if (!S.bySeat.has(key(c, r + L)) && !(c === SEALED.car && r + L === SEALED.seat)) n++; return n; };

  /* ---------- 공용: 승차권 그림 ---------- */
  function barcode(s) { let h = 7, out = ''; for (let i = 0; i < 46; i++) { h = (h * 31 + s.charCodeAt(i % s.length)) >>> 0; out += `<i style="width:${1 + (h % 3)}px"></i>`; } return out; }
  function ticketHtml(p, opt) {
    opt = opt || {};
    if (!p) return `<div class="tp-ticket blank"><p>🎫 좌석을 누르거나 닉네임을 찾으면 승차권이 나와요.</p></div>`;
    const t = kst(p.paid), info = DEST_INFO[p.dest] || DEST_INFO['성덕역'], own = isMine(p);
    const no = String(p.ticketNo || 0).padStart(6, '0');
    return `<div class="tp-ticket${opt.print ? ' print' : ''}${p.boarded ? ' punched' : ''}">
      <div class="tp-th"><span>승차권</span><b>DEOKJIL RAIL</b></div>
      <div class="tp-tb">
        <div class="tp-date">${t.y}년 ${t.m}월 ${t.d}일 (${t.w})</div>
        <div class="tp-ride"><div><b>덕질역</b><small>${hm(p.paid)} 출발</small></div><span class="tp-arrow">▶</span><div><b>${esc(p.dest)}</b><small>${hm(p.paid, info[0])} 도착</small></div></div>
        <div class="tp-info">
          <div><small>열차</small><b>${esc(TRAIN_NO)}</b></div>
          <div><small>호차</small><b>${p.car}</b></div>
          <div><small>좌석</small><b>${esc(p.seat)}</b></div>
          <div><small>객실</small><b>${clsName(p.car)}</b></div>
        </div>
        <div class="tp-who">${nickHtml(p.nick, p.id)} ${p.role ? `<span class="tp-role">${ROLE_ICON[p.role] || ''} ${esc(p.role)}</span>` : '<span class="tp-role pax">어른 1명</span>'}
          ${p.boarded ? `<span class="tp-stamp">개찰<small>${hm(p.boarded)}</small></span>` : '<span class="tp-stamp wait">개찰 전</span>'}</div>
        <div class="tp-fare"><span>운임</span><s>${won(fareOf(p.dest, p.car))}</s><b>${p.fare ? p.fare + 'P' : '0원'}</b><small>${p.fare ? '덕질 포인트 결제' : '첫 좌석 무료'}</small></div>
      </div>
      <div class="tp-tf"><span>No. ${no}</span><span class="tp-bar" aria-hidden="true">${barcode(String(p.tid) + no)}</span><span>${p.boarded ? '탑승 완료' : '미개찰'}</span></div>
      ${opt.noActs ? '' : `<div class="tp-acts"><a class="btn sm" href="#/user/${encodeURIComponent(p.nick)}">👤 프로필</a>
        <button type="button" class="btn sm" data-copy="${esc(p.nick)}">🔗 승차권 주소</button>
        ${own && !p.boarded ? `<button type="button" class="btn sm primary" data-gate="${esc(p.tid)}">🚪 개찰구로</button>` : ''}
        ${own ? `<button type="button" class="btn sm" data-refund="${esc(p.tid)}">↩ 반환</button>` : ''}</div>`}
    </div>`;
  }

  /* ---------- 화면 뼈대 ---------- */
  async function view(nick) {
    X.setAddr('덕질호 승차권', '덕질호 승차권');
    X.content.innerHTML = '<p class="muted" style="padding:20px">🚄 덕질호 운행 정보를 불러오는 중…</p>';
    try { await load(); } catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const my = mine();
    let who = null;
    if (nick) { try { nick = decodeURIComponent(nick); } catch (e) {} who = findNick(nick); if (!who) toast('그 닉네임으로 산 승차권이 없어요.'); }
    K1 = { step: 1, dest: '', car: 0, seat: '', pay: 'dpay', listed: false };
    const wait = myTickets().find(t => !t.boarded);
    if (who) { ui.tab = 'train'; ui.focus = who.tid; ui.car = who.car; }
    else if (my) { ui.tab = wait ? 'gate' : 'train'; ui.gate = wait ? wait.tid : null; ui.focus = (wait || my).tid; ui.car = (wait || my).car; }
    else { ui.tab = 'kiosk'; ui.focus = null; ui.car = FIRST + 1; }
    shell();
  }

  function shell() {
    const boarded = S.list.filter(p => p.boarded).length;
    X.content.innerHTML = `
      <div class="tp-wrap">
        <div class="tp-hero"><div><h2 class="tp-title">🚄 덕질호 승차권</h2>
          <p>발매기에서 승차권을 사고, 개찰구에 찍고, 덕질호에 타세요! 운임은 회원 할인으로 언제나 0원이에요.</p></div>
          <div class="tp-stat"><span><b>${S.riders}</b>승객</span><span><b>${S.list.length}</b>좌석 발권</span><span><b>${boarded}</b>탑승</span><span><b>${freeIn(1, S.cars)}</b>남은 좌석</span></div></div>
        ${S.ready ? '' : '<p class="notice">발매기가 아직 준비 중이에요. (v33·v34 SQL)</p>'}
        <div class="tp-tabs">${[['kiosk', '🎫 승차권 발매'], ['gate', '🚪 개찰구'], ['train', '🚄 열차 안'], ['roster', '👥 승무원']].map(([k, t]) => `<button type="button" class="chip${ui.tab === k ? ' on' : ''}" data-tab="${k}">${t}</button>`).join('')}</div>
        <div id="tpBody"></div>
      </div>`;
    $$('[data-tab]', X.content).forEach(b => { b.onclick = () => go(b.dataset.tab); });
    body();
  }
  function go(tab) {
    ui.tab = tab; $$('[data-tab]', X.content).forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    if (tab !== 'train' && /^#\/train\/./.test(location.hash)) history.replaceState(null, '', '#/train');
    body();
  }
  function body() {
    const B = $('#tpBody'); if (!B) return;
    if (ui.tab === 'kiosk') kiosk(B);
    else if (ui.tab === 'gate') gate(B);
    else if (ui.tab === 'roster') { B.innerHTML = rosterHtml(); bindCommon(B); bindRoster(B); }
    else train(B);
  }

  /* ====================== 1. 승차권 발매기 ====================== */
  const STEPS = ['열차 조회', '좌석 선택', '결제', '발권'];
  function kiosk(B) {
    const t = kst(), my = mine();
    B.innerHTML = `<div class="tk">
      <div class="tk-top"><b>🚄 덕질호 승차권 자동발매기</b><span>${t.y}.${p2(t.m)}.${p2(t.d)}(${t.w}) <b id="tkClock">${p2(t.h)}:${p2(t.mi)}</b></span></div>
      <ol class="tk-steps">${STEPS.map((s, i) => `<li class="${i + 1 === K1.step ? 'on' : i + 1 < K1.step ? 'done' : ''}"><i>${i + 1}</i>${s}</li>`).join('')}</ol>
      <div class="tk-screen" id="tkScreen"></div>
    </div>`;
    const sc = $('#tkScreen', B);
    if (K1.step === 1) stepSearch(sc, my);
    else if (K1.step === 2) stepSeat(sc);
    else if (K1.step === 3) stepPay(sc);
    else stepIssued(sc);
  }
  const setStep = n => { K1.step = n; body(); const k = $('.tk'); if (k) k.scrollIntoView({ block: 'start', behavior: 'smooth' }); };

  function feeBox() {
    const mt = myTickets(), price = nextPrice();
    if (!isMem()) return '<div class="tk-have">🎫 첫 좌석은 무료! 2번째 10P · 3번째 15P · 4번째부터 30P. 로그인하면 살 수 있어요.</div>';
    return `<div class="tk-have">${mt.length ? `🎫 내 승차권 <b>${mt.length}장</b> (탑승 ${mt.filter(t => t.boarded).length}) ` : '🎫 아직 승차권이 없어요. '}
      <span>${mt.some(t => !t.boarded) ? '<button type="button" class="btn sm" data-go="gate">🚪 개찰구로</button>' : ''}${mt.length ? ' <button type="button" class="btn sm" data-go="train">🚄 내 좌석</button>' : ''}</span>
      <small>다음 좌석 요금: <b>${price ? price + 'P' : '무료'}</b> · 가진 포인트 ${myPoints()}P · 첫 좌석 무료, 2번째 10P, 3번째 15P, 4번째부터 30P</small></div>`;
  }
  function stepSearch(sc, my) {
    const t = kst();
    const dep = nextDep();
    sc.innerHTML = `
      ${feeBox()}
      <div class="tk-form">
        <div class="tk-od"><div class="tk-st"><small>출발역</small><b>덕질역</b></div><span class="tk-to">➜</span><div class="tk-st${K1.dest ? '' : ' empty'}"><small>도착역</small><b>${esc(K1.dest || '선택')}</b></div></div>
        <div class="tk-dests">${DESTS().map(d => `<button type="button" class="tk-key${K1.dest === d ? ' on' : ''}" data-dest="${esc(d)}"><b>${esc(d)}</b><small>${esc((DEST_INFO[d] || [])[2] || '')}</small></button>`).join('')}</div>
        <div class="tk-row"><span><small>승차일</small><b>${t.m}월 ${t.d}일 (${t.w})</b></span><span><small>인원</small><b>어른 1명</b></span><span><small>열차 종류</small><b>${TRAIN_KIND}</b></span></div>
        <button type="button" class="tk-big" data-search ${K1.dest ? '' : 'disabled'}>🔍 열차 조회하기</button>
      </div>
      ${K1.listed && K1.dest ? `<table class="tk-list"><thead><tr><th>열차</th><th>출발</th><th>도착</th><th>특실</th><th>일반실</th></tr></thead><tbody>
        <tr><td><b>${TRAIN_KIND}</b><br><small>${esc(TRAIN_NO)}</small></td><td><b>${hm(dep)}</b><br><small>덕질역</small></td><td><b>${hm(dep, DEST_INFO[K1.dest][0])}</b><br><small>${esc(K1.dest)}</small></td>
          <td>${seatBtn('first', freeIn(1, FIRST), fareOf(K1.dest, 1))}</td><td>${seatBtn('std', freeIn(FIRST + 1, S.cars), fareOf(K1.dest, FIRST + 1))}</td></tr></tbody></table>
        <p class="tk-note">덕질호는 하루 종일 같은 열차가 다녀요. 운임은 결제할 때 회원 할인으로 0원이 돼요.</p>` : ''}`;
    $$('[data-dest]', sc).forEach(b => { b.onclick = () => { K1.dest = b.dataset.dest; K1.listed = false; stepSearch(sc, my); }; });
    const s = $('[data-search]', sc); if (s) s.onclick = () => { K1.listed = true; stepSearch(sc, my); };
    $$('[data-cls]', sc).forEach(b => { b.onclick = () => { K1.cls = b.dataset.cls; K1.car = K1.cls === 'first' ? 1 : FIRST + 1; K1.seat = ''; setStep(2); }; });
    bindCommon(sc);
  }
  const seatBtn = (cls, free, fare) => free ? `<button type="button" class="tk-cls" data-cls="${cls}"><b>예매</b><small>${won(fare)}</small><small>${free}석 남음</small></button>` : '<span class="tk-sold">매진</span>';

  function stepSeat(sc) {
    const from = K1.cls === 'first' ? 1 : FIRST + 1, to = K1.cls === 'first' ? FIRST : S.cars;
    let tabs = ''; for (let c = from; c <= to; c++) tabs += `<button type="button" class="tk-car${c === K1.car ? ' on' : ''}" data-kcar="${c}">${c}호차<small>${freeIn(c, c)}석</small></button>`;
    let rows = '';
    for (let r = 1; r <= ROWS; r++) {
      const cell = L => {
        const seat = r + L, taken = S.bySeat.has(key(K1.car, seat)), sealed = K1.car === SEALED.car && seat === SEALED.seat;
        const c = ['tk-seat', /[AD]$/.test(seat) ? 'win' : '', taken || sealed ? 'taken' : '', sealed ? 'sealed' : '', K1.seat === seat ? 'pick' : ''].join(' ');
        return `<button type="button" class="${c}" data-kseat="${seat}" ${taken || sealed ? 'disabled' : ''} aria-label="${seat}">${sealed ? '🌌' : seat}</button>`;
      };
      rows += `<div class="tk-srow"><b>${r}</b>${cell('A')}${cell('B')}<span></span>${cell('C')}${cell('D')}</div>`;
    }
    sc.innerHTML = `
      <div class="tk-sum">덕질역 ➜ <b>${esc(K1.dest)}</b> · ${TRAIN_KIND} · <b>${K1.cls === 'first' ? '특실' : '일반실'}</b></div>
      <div class="tk-cars">${tabs}</div>
      <div class="tk-map"><div class="tk-front">▲ 기관차 방향</div>
        <div class="tk-srow head"><b></b><span>A 창측</span><span>B 내측</span><span></span><span>C 내측</span><span>D 창측</span></div>${rows}</div>
      <div class="tk-legend"><span><i class="tk-seat"></i>선택 가능</span><span><i class="tk-seat pick"></i>선택한 좌석</span><span><i class="tk-seat taken"></i>판매됨</span></div>
      <div class="tk-btns"><button type="button" class="tk-big ghost" data-back>◀ 이전</button>
        <button type="button" class="tk-big" data-next ${K1.seat ? '' : 'disabled'}>${K1.seat ? `${K1.car}호차 ${K1.seat} 선택 완료 ▶` : '좌석을 골라 주세요'}</button></div>`;
    $$('[data-kcar]', sc).forEach(b => { b.onclick = () => { K1.car = +b.dataset.kcar; K1.seat = ''; stepSeat(sc); }; });
    $$('[data-kseat]', sc).forEach(b => { b.onclick = () => { K1.seat = b.dataset.kseat; stepSeat(sc); }; });
    $('[data-back]', sc).onclick = () => setStep(1);
    $('[data-next]', sc).onclick = () => { if (K1.seat) setStep(3); };
  }

  function stepPay(sc) {
    const fare = fareOf(K1.dest, K1.car), dep = nextDep(), n = myTickets().length + 1, price = nextPrice(), pts = myPoints(), short = isMem() && pts < price;
    sc.innerHTML = `
      <div class="tk-pay">
        <table class="tk-bill"><tbody>
          <tr><th>열차</th><td>${TRAIN_KIND} ${esc(TRAIN_NO)}</td></tr>
          <tr><th>구간</th><td>덕질역 ${hm(dep)} ➜ ${esc(K1.dest)} ${hm(dep, DEST_INFO[K1.dest][0])}</td></tr>
          <tr><th>좌석</th><td>${K1.car}호차 ${esc(K1.seat)} (${clsName(K1.car)} · ${/[AD]$/.test(K1.seat) ? '창측' : '내측'})</td></tr>
          <tr><th>운임</th><td>${won(fare)}</td></tr>
          <tr><th>할인</th><td class="minus">− ${won(fare)} <small>덕질 회원 100%</small></td></tr>
          <tr><th>좌석 요금</th><td>${price ? `<b>${price}P</b>` : '<b>무료</b>'} <small>${n}번째 좌석</small></td></tr>
          <tr class="total"><th>결제</th><td>${price ? price + 'P' : '0원'}</td></tr>
        </tbody></table>
        <div class="tk-pays">${price ? `<p>결제 수단</p><div class="tk-key on"><b>🪙 덕질 포인트</b><small>가진 포인트 ${pts}P → 결제 후 ${Math.max(0, pts - price)}P</small></div>
          ${short ? `<p class="tk-warn">포인트가 ${price - pts}P 모자라요. 글·댓글·출석으로 모을 수 있어요.</p>` : ''}`
          : `<p>결제 수단</p>${PAYS.map(([k, ic, nm]) => `<button type="button" class="tk-key${K1.pay === k ? ' on' : ''}" data-pay="${k}"><b>${ic} ${nm}</b></button>`).join('')}`}
          <small class="tk-note">🎭 실제 돈은 나가지 않아요. 첫 좌석은 무료, 2번째 10P · 3번째 15P · 4번째부터 30P (지금 가진 승차권 수 기준, 반환해도 포인트는 안 돌려줘요).</small></div>
      </div>
      ${isMem() ? '' : '<p class="tk-warn">🔒 승차권은 로그인한 회원만 살 수 있어요.</p>'}
      <div class="tk-btns"><button type="button" class="tk-big ghost" data-back>◀ 좌석 다시 고르기</button>
        <button type="button" class="tk-big pay" data-paynow ${short ? 'disabled' : ''}>${!isMem() ? '🔑 로그인하고 결제' : price ? `🪙 ${price}P 결제하기` : '💳 0원 결제하기'}</button></div>`;
    $$('[data-pay]', sc).forEach(b => { b.onclick = () => { K1.pay = b.dataset.pay; stepPay(sc); }; });
    $('[data-back]', sc).onclick = () => setStep(2);
    $('[data-paynow]', sc).onclick = async () => {
      if (!isMem()) { if (window.Member) window.Member.open('login'); return; }
      if (price && !confirm(`${price}P를 써서 ${K1.car}호차 ${K1.seat} 승차권을 살까요?`)) return;
      const ov = document.createElement('div'); ov.className = 'tk-proc';
      ov.innerHTML = `<div><span class="tk-spin"></span><b>${price ? '덕질 포인트' : (PAYS.find(p => p[0] === K1.pay) || PAYS[0])[2]} 결제 중…</b><small>카드를 빼지 마세요 (가짜예요)</small></div>`;
      sc.appendChild(ov);
      await new Promise(r => setTimeout(r, 1300));
      let bought; try { bought = await A.trainBuy(K1.car, K1.seat, K1.dest); }
      catch (e) { ov.remove(); toast(e.message); await load(); if (/좌석|다른 승객/.test(e.message)) { K1.seat = ''; setStep(2); } return; }
      await load(); ui.focus = bought.id; ui.gate = bought.id; ui.car = K1.car; if (X.refreshUser) try { X.refreshUser(); } catch (e) {} setStep(4);
    };
  }

  function stepIssued(sc) {
    const p = tk(ui.focus) || mine();
    sc.innerHTML = `<div class="tk-issued">
      <p class="tk-done">✅ 결제가 끝났어요. 승차권을 받아 가세요!</p>
      <div class="tk-slot"><div class="tk-slotmouth"></div><div class="tk-out">${ticketHtml(p, { print: true, noActs: true })}</div></div>
      <div class="tk-btns"><button type="button" class="tk-big ghost" data-again>처음으로</button><button type="button" class="tk-big ghost" data-again>➕ 좌석 더 사기</button><button type="button" class="tk-big" data-gate="${esc(p.tid)}">🚪 개찰구로 ▶</button></div></div>`;
    $$('[data-again]', sc).forEach(b => { b.onclick = () => { K1 = { step: 1, dest: '', car: 0, seat: '', pay: 'dpay', listed: false }; body(); }; });
    bindCommon(sc);
  }

  /* ====================== 2. 개찰구 ====================== */
  function gate(B) {
    const all = myTickets(), waits = all.filter(t => !t.boarded);
    let p = tk(ui.gate); if (!p || !isMine(p)) p = waits[0] || all[0] || null;
    const pick = all.length > 1 ? `<div class="gt-pick">${all.map(t => `<button type="button" class="tp-chip${t === p ? ' on' : ''}" data-gsel="${esc(t.tid)}">${t.boarded ? '✅' : '🎫'} ${t.car}-${esc(t.seat)}</button>`).join('')}</div>` : '';
    if (!p) {
      B.innerHTML = `<div class="gt"><div class="gt-scene">${gateArt(false)}</div>
        <div class="gt-msg"><p>🎫 승차권이 없어요. 발매기에서 먼저 사 주세요.</p><button type="button" class="tk-big" data-go="kiosk">승차권 사러 가기 ▶</button></div></div>`;
      bindCommon(B); return;
    }
    B.innerHTML = `<div class="gt">
      <div class="gt-scene${p.boarded ? ' open' : ''}" id="gtScene">${gateArt(p.boarded)}</div>
      <div class="gt-msg" id="gtMsg">${pick}${p.boarded
        ? `<p>✅ ${hm(p.boarded)}에 개찰했어요. <b>${p.car}호차 ${esc(p.seat)}</b>에 앉아 있어요.</p>${waits.length ? `<button type="button" class="tk-big" data-gsel="${esc(waits[0].tid)}">🎫 다음 승차권 찍기 (${waits.length}장 남음)</button>` : '<button type="button" class="tk-big" data-go="train">🚄 열차 안 보기 ▶</button>'}`
        : `<p>승차권을 <b>개찰구 단말기(🟦)</b>에 끌어다 찍거나 아래 버튼을 누르세요.</p><button type="button" class="tk-big" data-tap>🎫 승차권 찍기</button>`}</div>
      <div class="gt-hand${p.boarded ? ' used' : ''}" id="gtTicket">${ticketHtml(p, { noActs: true })}</div>
    </div>`;
    bindCommon(B);
    $$('[data-gsel]', B).forEach(b => { b.onclick = () => { ui.gate = b.dataset.gsel; gate(B); }; });
    if (p.boarded) return;
    const tkEl = $('#gtTicket', B), reader = $('.gt-reader', B);
    $('[data-tap]', B).onclick = () => tap();
    // 끌어다 찍기
    let drag = null;
    tkEl.onpointerdown = e => { if (e.button) return; drag = { x: e.clientX, y: e.clientY }; tkEl.setPointerCapture(e.pointerId); tkEl.classList.add('drag'); };
    tkEl.onpointermove = e => {
      if (!drag) return; tkEl.style.transform = `translate(${e.clientX - drag.x}px,${e.clientY - drag.y}px) rotate(-4deg)`;
      const r = reader.getBoundingClientRect(); reader.classList.toggle('near', e.clientX > r.left - 30 && e.clientX < r.right + 30 && e.clientY > r.top - 30 && e.clientY < r.bottom + 30);
    };
    tkEl.onpointerup = () => { if (!drag) return; drag = null; tkEl.classList.remove('drag'); const hit = reader.classList.contains('near'); reader.classList.remove('near'); tkEl.style.transform = ''; if (hit) tap(); };
    let busy = false;
    async function tap() {
      if (busy) return; busy = true;
      tkEl.classList.add('tapping'); reader.classList.add('read');
      try { await A.trainBoard(p.tid); } catch (e) { reader.classList.remove('read'); reader.classList.add('bad'); beep(false); toast(e.message); busy = false; tkEl.classList.remove('tapping'); return; }
      beep(true);
      const sc = $('#gtScene', B); sc.innerHTML = gateArt(true); sc.classList.add('open');
      await load(); const n = tk(p.tid); const left = myTickets().filter(t => !t.boarded);
      $('#gtMsg', B).innerHTML = `<p class="gt-ok">삑! 🎉 탑승을 환영합니다. <b>${n.car}호차 ${esc(n.seat)}</b>로 가세요.</p>${left.length ? `<button type="button" class="tk-big" data-gsel="${esc(left[0].tid)}">🎫 다음 승차권 찍기 (${left.length}장 남음)</button>` : ''}`; $$('[data-gsel]', B).forEach(b => { b.onclick = () => { ui.gate = b.dataset.gsel; gate(B); }; });
      tkEl.innerHTML = ticketHtml(n, { noActs: true }); tkEl.classList.add('used');
      if (!left.length) setTimeout(() => { if (ui.tab === 'gate') { ui.focus = n.tid; ui.car = n.car; go('train'); } }, 1800);
    }
  }
  function gateArt(open) {
    return `<svg class="gt-svg" viewBox="0 0 400 190" aria-hidden="true">
      <rect x="0" y="170" width="400" height="20" class="gt-floor"/>
      <rect x="20" y="60" width="70" height="110" rx="8" class="gt-body"/><rect x="310" y="60" width="70" height="110" rx="8" class="gt-body"/>
      <rect x="160" y="60" width="80" height="110" rx="8" class="gt-body"/>
      <g class="gt-flap l"><rect x="90" y="95" width="70" height="26" rx="6"/></g><g class="gt-flap r"><rect x="240" y="95" width="70" height="26" rx="6"/></g>
      <g class="gt-reader"><rect x="172" y="70" width="56" height="34" rx="6"/><text x="200" y="92" text-anchor="middle">찍는 곳</text></g>
      <circle cx="200" cy="125" r="7" class="gt-lamp"/>
      <text x="200" y="155" text-anchor="middle" class="gt-arrow">${open ? '➜ 통과' : '⛔'}</text>
      <text x="55" y="50" text-anchor="middle" class="gt-sign">덕질역</text><text x="345" y="50" text-anchor="middle" class="gt-sign">타는 곳</text>
    </svg>`;
  }
  function beep(ok) {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const ac = new C();
      const o = ac.createOscillator(), g = ac.createGain(); o.connect(g); g.connect(ac.destination);
      o.frequency.value = ok ? 1760 : 220; o.type = ok ? 'sine' : 'square'; g.gain.value = .08;
      o.start(); o.stop(ac.currentTime + (ok ? .12 : .35)); setTimeout(() => ac.close(), 600);
    } catch (e) {}
  }

  /* ====================== 3. 열차 안 ====================== */
  function seatClass(car, seat) {
    const p = S.bySeat.get(key(car, seat)), c = ['tp-s'];
    if (car === SEALED.car && seat === SEALED.seat) c.push('sealed');
    else if (!p) c.push('vac');
    else if (!p.boarded) c.push('wait');
    if (/[AD]$/.test(seat)) c.push('win');
    if (p && p.role) c.push('crew');
    if (ui.focus != null && p && String(p.tid) === String(ui.focus)) c.push('focus');
    if (isMine(p)) c.push('me');
    return c.join(' ');
  }
  function stripHtml() {
    let h = `<div class="tp-loco" data-go="roster" title="승무원"><span class="tp-nose"></span><b>덕질호</b><small>${esc(TRAIN_NO)}</small></div>`;
    for (let c = 1; c <= S.cars; c++) {
      let g = '';
      for (const L of COLS) { for (let r = 1; r <= ROWS; r++) g += `<i class="${seatClass(c, r + L)}"></i>`; if (L === 'B') g += '<i class="tp-aisle"></i>'; }
      const n = S.list.filter(p => p.car === c).length;
      h += `<button type="button" class="tp-car${c === ui.car ? ' on' : ''}${isFirst(c) ? ' first' : ''}" data-car="${c}"><span class="tp-cn">${c}호차${isFirst(c) ? ' ✦' : ''} <small>${n}명</small></span><span class="tp-grid">${g}</span></button>`;
    }
    return h;
  }
  function carHtml(c) {
    const my = mine();
    let rows = '';
    for (let r = 1; r <= ROWS; r++) {
      const cell = L => {
        const seat = r + L, p = S.bySeat.get(key(c, seat));
        if (c === SEALED.car && seat === SEALED.seat) return `<button type="button" class="${seatClass(c, seat)}" data-seat="${seat}"><em>${seat}</em><span>🌌 봉인</span></button>`;
        return `<button type="button" class="${seatClass(c, seat)}" data-seat="${seat}"><em>${seat}${p && !p.boarded ? ' 탑승 전' : ''}</em><span>${p ? (p.role ? ROLE_ICON[p.role] + ' ' : '') + esc(p.nick) : '빈자리'}</span></button>`;
      };
      rows += `<div class="tp-row"><b class="tp-rn">${r}</b>${cell('A')}${cell('B')}<span class="tp-aisle2"></span>${cell('C')}${cell('D')}</div>`;
    }
    return `<div class="tp-cartop"><button type="button" class="btn sm" data-prev ${c <= 1 ? 'disabled' : ''}>◀</button>
      <b>${c}호차</b> <small>${clsName(c)}${c === 1 ? ' · 기관차 쪽' : ''}</small>
      <button type="button" class="btn sm" data-next ${c >= S.cars ? 'disabled' : ''}>▶</button>
      ${my ? `<button type="button" class="btn sm" data-mycar>내 좌석${myTickets().length > 1 ? ` (${myTickets().length}장)` : `(${my.car}호차)`}</button>` : ''}</div>
      <div class="tp-head"><span></span><span>A 창가</span><span>B</span><span></span><span>C</span><span>D 창가</span></div><div class="tp-cabin">${rows}</div>`;
  }
  function train(B) {
    const f = tk(ui.focus) || mine();
    B.innerHTML = `
      <form class="tp-find" id="tpFind"><input id="tpQ" placeholder="@닉네임으로 승객 찾기" autocomplete="off" maxlength="30"><button class="btn primary">🔍 찾기</button></form>
      ${S.list.length ? '' : '<p class="notice">아직 아무도 승차권을 사지 않았어요. 첫 승객이 되어 보세요! <button type="button" class="btn sm" data-go="kiosk">🎫 승차권 사기</button></p>'}
      <div class="tp-strip" id="tpStrip">${stripHtml()}</div>
      <div class="tp-main"><div class="tp-detail" id="tpCar">${carHtml(ui.car)}</div><div class="tp-side" id="tpTicket">${ticketHtml(f)}</div></div>
      <div class="tp-legend"><span><i class="tp-s me"></i>내 자리</span><span><i class="tp-s focus"></i>찾은 승객</span><span><i class="tp-s"></i>탑승</span><span><i class="tp-s wait"></i>탑승 전(개찰 안 함)</span><span><i class="tp-s crew"></i>승무원</span><span><i class="tp-s vac"></i>빈자리</span>${S.cars >= SEALED.car ? '<span><i class="tp-s sealed"></i>봉인 (9호차 9D)</span>' : ''}</div>`;
    $('#tpFind', B).onsubmit = e => {
      e.preventDefault(); const p = findNick($('#tpQ', B).value);
      if (!p) { toast('그 닉네임으로 산 승차권이 없어요.'); return; }
      ui.focus = p.tid; ui.car = p.car; history.replaceState(null, '', '#/train/' + encodeURIComponent(p.nick)); train(B);
    };
    bindCommon(B); bindTrain(B);
    const on = $('.tp-car.on', B); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function redrawCar() {
    const el = $('#tpCar'), st = $('#tpStrip'); if (el) el.innerHTML = carHtml(ui.car); if (st) st.innerHTML = stripHtml();
    if (el) bindTrain(el.parentNode.parentNode); const on = $('.tp-car.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function showTicket(p) { const el = $('#tpTicket'); if (el) { el.innerHTML = ticketHtml(p); bindCommon(el); if (innerWidth < 760) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
  function bindTrain(R) {
    $$('[data-car]', R).forEach(b => { b.onclick = () => { ui.car = +b.dataset.car; redrawCar(); }; });
    $$('[data-prev]', R).forEach(b => { b.onclick = () => { ui.car = Math.max(1, ui.car - 1); redrawCar(); }; });
    $$('[data-next]', R).forEach(b => { b.onclick = () => { ui.car = Math.min(S.cars, ui.car + 1); redrawCar(); }; });
    $$('[data-mycar]', R).forEach(b => { b.onclick = () => { const mt = myTickets(), i = mt.findIndex(t => t.car === ui.car), p = mt[(i + 1) % mt.length] || mt[0]; if (p) { ui.car = p.car; ui.focus = p.tid; redrawCar(); showTicket(p); } }; });
    $$('[data-seat]', R).forEach(b => {
      b.onclick = () => {
        const seat = b.dataset.seat, p = S.bySeat.get(key(ui.car, seat));
        if (ui.car === SEALED.car && seat === SEALED.seat) { toast('🌌 9호차 9D — 은하로 떠난 승객의 자리예요. 아무도 앉을 수 없어요.'); return; }
        if (p) { ui.focus = p.tid; redrawCar(); showTicket(p); return; }
        toast('빈자리예요. 🎫 승차권 발매에서 이 좌석을 살 수 있어요.');
      };
    });
  }

  /* ====================== 4. 승무원 ====================== */
  function rosterHtml() {
    const all = [...S.crew.entries()].map(([id, r]) => Object.assign({}, S.byUser.get(id), { role: r })).filter(p => p.nick);
    const groups = ROLES().map(r => ({ r, ps: all.filter(p => p.role === r) })).filter(g => g.ps.length);
    const staff = S.members.filter(m => m.siteRole === 'admin');
    const mr = myRole();
    return `<div class="tp-roster">
      ${isMem() ? `<div class="panel raised tp-my"><b>내 승무원 역할</b>
        <label class="tp-lab"><select id="tpRole"><option value="">승객 (역할 없음)</option>${ROLES().map(r => `<option value="${esc(r)}"${mr === r ? ' selected' : ''}>${ROLE_ICON[r]} ${esc(r)} — ${esc(ROLE_NOTE[r] || '')}</option>`).join('')}</select></label>
        <button type="button" class="btn primary sm" data-saverole>역할 저장</button></div>` : ''}
      ${staff.length ? `<section><h3>👑 운행 본부 <small>덕질역 운영진</small></h3><div class="tp-chips">${staff.map(chip).join('')}</div></section>` : ''}
      ${groups.length ? groups.map(g => `<section><h3>${ROLE_ICON[g.r]} ${esc(g.r)} <small>${esc(ROLE_NOTE[g.r] || '')} · ${g.ps.length}명</small></h3><div class="tp-chips">${g.ps.map(chip).join('')}</div></section>`).join('')
        : '<p class="muted">아직 승무원이 없어요. 역할을 골라 첫 승무원이 되어 보세요!</p>'}
      <section><h3>🧳 승객 <small>${S.riders}명 · 좌석 ${S.list.length}개 · 탑승 ${S.list.filter(p => p.boarded).length}석</small></h3></section></div>`;
  }
  const chip = p => { const ts = S.byId.get(p.id) || []; return `<button type="button" class="tp-chip" data-find="${esc(p.nick)}">${esc(p.nick)} <small>${ts.length ? ts[0].car + '-' + esc(ts[0].seat) + (ts.length > 1 ? ` 외 ${ts.length - 1}` : '') : '승차권 없음'}</small></button>`; };
  function bindRoster(R) {
    $$('[data-find]', R).forEach(b => { b.onclick = () => { const p = findNick(b.dataset.find); if (!p) { toast('아직 승차권이 없는 회원이에요.'); return; } ui.focus = p.tid; ui.car = p.car; go('train'); }; });
    $$('[data-saverole]', R).forEach(b => {
      b.onclick = async () => {
        const role = $('#tpRole').value;
        try { await A.trainRole(role); } catch (e) { toast(e.message); return; }
        toast(role ? `${ROLE_ICON[role]} ${role}(으)로 근무해요!` : '승객으로 돌아갔어요.'); await load(); body();
      };
    });
  }

  /* ---------- 공용 버튼 ---------- */
  function bindCommon(R) {
    $$('[data-go]', R).forEach(b => { b.onclick = () => go(b.dataset.go); });
    $$('[data-gate]', R).forEach(b => { b.onclick = () => { ui.gate = b.dataset.gate; go('gate'); }; });
    $$('[data-copy]', R).forEach(b => {
      b.onclick = () => { const u = location.origin + location.pathname + '#/train/' + encodeURIComponent(b.dataset.copy); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('승차권 주소를 복사했어요.'), () => prompt('주소를 복사하세요', u)); };
    });
    $$('[data-refund]', R).forEach(b => {
      b.onclick = async () => {
        const t = tk(b.dataset.refund); if (!t) return;
        if (!confirm(`${t.car}호차 ${t.seat} 승차권을 반환할까요? 좌석이 비워지고, 쓴 포인트는 돌려받지 못해요.`)) return;
        try { await A.trainRefund(t.tid); } catch (e) { toast(e.message); return; }
        toast('반환했어요.'); await load(); ui.focus = null; ui.gate = null; body();
      };
    });
  }

  window.TrainPass = { init: ctx => { X = ctx; }, view };
})();
