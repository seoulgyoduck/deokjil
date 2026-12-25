/* ==========================================================
   api_more.js — 덕질 장터 · 나의 노선도 데이터 (window.API 에 더해요)
   로컬 데모 모드(localStorage)와 Supabase 모드(v23_market_mymap.sql) 양쪽을 같은 모양으로 제공해요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, C = window.SITE_CONFIG;
  if (!A || !A._x) return;
  const X = A._x;
  const me = () => X.me();
  const needLogin = () => { const m = me(); if (!m || !A.isMember()) throw new Error('로그인한 회원만 할 수 있어요.'); return m; };
  const M = () => C.market || {};
  const LIVE = ['selling', 'reserved', 'sold'];
  const cardNo = v => String(v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const kstDay = d => new Date((d ? d.getTime() : Date.now()) + 9 * 36e5).toISOString().slice(0, 10);
  const fmOut = r => ({ id: r.id, line: r.line, trainNo: r.train_no ?? r.trainNo, formation: r.formation, carType: r.car_type ?? r.carType ?? '', station: r.station || '', note: r.note || '',
    reporterId: r.reporter_id ?? r.reporterId, reporter: r.reporter_nick ?? r.reporter ?? '', day: r.day, created: r.created_at ?? r.created });
  // 제보 날짜: 오늘~7일 전 (v53)
  const fmDay = day => { const t = kstDay(); if (!day) return t; const lo = kstDay(new Date(Date.now() - 7 * 864e5)); if (day > t || day < lo) throw new Error('제보할 수 있는 날짜는 오늘부터 7일 전까지예요.'); return day; };
  // 검색: { formation, trainNo, line, from, to } — 편성은 앞 글자(D·W 등)·대소문자 없이 맞춰요
  const fmKey = s => String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/편성$/, '');
  const fmMatch = (f, q) => (!q.line || f.line === q.line) && (!q.from || f.day >= q.from) && (!q.to || f.day <= q.to)
    && (!q.formation || fmKey(f.formation).replace(/^[A-Z](?=\d{3}$)/, '') === fmKey(q.formation).replace(/^[A-Z](?=\d{3}$)/, '') || fmKey(f.formation) === fmKey(q.formation))
    && (!q.trainNo || String(f.trainNo).replace(/^[A-Z]*0*/i, '') === String(q.trainNo).replace(/^[A-Z]*0*/i, ''));
  function checkFormation(d) {
    if (!/^[0-9A-Za-z]{2,8}$/.test(String(d.trainNo || ''))) throw new Error('열차번호를 확인해 주세요.');
    if (!/^[0-9A-Za-z가-힣 _-]{1,16}$/.test(String(d.formation || '').trim())) throw new Error('편성 번호는 16자 이내로 적어 주세요. (예: 451, 3x48)');
    if (String(d.note || '').length > 100) throw new Error('메모는 100자까지 쓸 수 있어요.');
  }

  /* 덕질호 승차권 (v33 역할 train_seats + v35 승차권 train_tickets) */
  const TRAIN_ROLES = ['', '기관사', '부기관사', '차장', '객실승무원', '검표원', '홍보실장', '관제사', '정비사', '매점 카트', '철도 사진가', '꼬마 기관사'];
  const TRAIN_DESTS = ['성덕역', '입덕역', '덕업일치역', '굿즈역', '출사역', '정모역'];
  function checkTicket(car, seat, dest) {
    if (!TRAIN_DESTS.includes(dest)) throw new Error('도착역을 골라 주세요.');
    if (!(car >= 1 && car <= 40) || !/^([1-9]|1[0-5])[A-D]$/.test(seat)) throw new Error('좌석을 확인해 주세요.');
    if (car === 8 && seat === '9D') throw new Error('8호차 9D는 봉인된 자리예요. 🌌');
  }
  const ticketOut = x => ({ id: x.id, userId: x.user_id ?? x.userId, car: x.car, seat: x.seat, dest: x.dest || '성덕역', ticketNo: x.ticket_no ?? x.ticketNo ?? null,
    fare: x.fare || 0, paid: x.paid_at ?? x.paid ?? null, boarded: x.boarded_at ?? x.boarded ?? null });
  const trainPrice = n => n <= 1 ? 0 : n === 2 ? 10 : n === 3 ? 15 : 30;     // v35 train_ticket_price 와 같게

  /* 할 일 (v39_todos.sql) */
  const TODO_MAX = 200, TODO_LIMIT = 500;
  const todoClean = list => (list || []).map(x => String(x || '').replace(/^\s*(?:[-*•□☐✓✔]|\[[ xX]?\]|\d+[.)])\s*/, '').trim().slice(0, TODO_MAX)).filter(Boolean);
  const todoOut = t => ({ id: t.id, text: t.text, done: !!t.done, created: t.created_at ?? t.created });

  function marketCheck(d) {
    const v = {
      title: String(d.title || '').trim(), category: d.category, price: Math.trunc(Number(d.price)), cond: d.cond, method: d.method,
      region: String(d.region || '').trim(), body: String(d.body || '').trim(), images: (d.images || []).slice(0, M().maxImages || 4)
    };
    if (v.title.length < 2 || v.title.length > 60) throw new Error('제목은 2~60자로 써 주세요.');
    if (!(M().categories || []).some(c => c.id === v.category)) throw new Error('종류를 골라 주세요.');
    if (!Number.isFinite(v.price) || v.price < 0 || v.price > 99999999) throw new Error('가격을 숫자로 적어 주세요. (나눔은 0)');
    if (v.body.length < 5 || v.body.length > 2000) throw new Error('설명은 5~2000자로 써 주세요.');
    if (/01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|\d{3,6}-\d{2,6}-\d{4,8}/i.test(v.title + ' ' + v.body)) throw new Error('전화번호·계좌번호·이메일은 쓸 수 없어요. 연락은 쪽지로 받아 주세요.');
    return v;
  }
  function cleanTrip(d) {
    d = d || {};
    const date = String(d.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date).getTime())) throw new Error('날짜를 확인해 주세요.');
    if (new Date(date).getTime() > Date.now() + 2 * 864e5) throw new Error('미래 날짜는 기록할 수 없어요.');
    const legs = Array.isArray(d.legs) ? d.legs : [];
    if (!legs.length) throw new Error('구간을 하나 이상 적어 주세요.');
    if (legs.length > 8) throw new Error('구간은 8개(환승 7번)까지 적을 수 있어요.');
    return {
      date, note: String(d.note || '').trim().slice(0, 60),
      legs: legs.map((l, i) => {
        const mode = ['line', 'train', 'bus'].includes(l && l.mode) ? l.mode : '';
        const ref = String((l && l.ref) || '').trim().slice(0, 40), label = String((l && l.label) || '').trim().slice(0, 40);
        const from = String((l && l.from) || '').trim().slice(0, 20), to = String((l && l.to) || '').trim().slice(0, 20);
        if (!mode || !ref || !label) throw new Error(`${i + 1}번째 구간의 노선(교통수단)을 골라 주세요.`);
        if (!from || !to) throw new Error(`${i + 1}번째 구간의 출발과 도착을 적어 주세요.`);
        return { mode, ref, label, from, to };
      })
    };
  }

  /* ====================== 로컬 데모 ====================== */
  function local() {
    const db = () => { const d = X.db(); ['market', 'marketReviews', 'marketReports', 'routeMarks', 'trips', 'formations', 'trainSeats', 'trainTickets'].forEach(k => { d[k] = d[k] || []; }); return d; };
    const user = id => X.userById(id);
    const row = i => { const m = me(); return Object.assign({}, i, { mine: !!m && i.sellerId === m.id, isBuyer: !!m && i.buyerId === m.id }); };
    return {
      async marketList(o) {
        o = o || {}; const low = String(o.q || '').toLowerCase();
        return db().market.filter(i => LIVE.includes(i.status) && (!o.category || i.category === o.category) && (!o.onlySale || i.status !== 'sold') && (!low || (i.title + ' ' + i.body).toLowerCase().includes(low)))
          .sort((a, b) => new Date(b.bumped) - new Date(a.bumped)).map(row);
      },
      async marketGet(id, count) {
        const i = db().market.find(x => x.id === id); if (!i) return null;
        const m = me(); if (!LIVE.includes(i.status) && !(m && (i.sellerId === m.id || m.role === 'admin'))) return null;
        if (count && LIVE.includes(i.status)) { i.views = (i.views || 0) + 1; X.save(); }
        return row(i);
      },
      async marketMine() { const m = me(); if (!m) return []; return db().market.filter(i => i.sellerId === m.id && i.status !== 'removed').reverse().map(row); },
      async marketPost(d) {
        const m = needLogin(); if (!d.agree) throw new Error('금지 품목·안전 수칙을 확인해 주세요.'); const v = marketCheck(d);
        const now = new Date().toISOString();
        const it = Object.assign(v, { id: X.uid(), sellerId: m.id, seller: m.nick, status: 'selling', views: 0, created: now, bumped: now, buyerId: null, buyer: '' });
        db().market.push(it); X.save(); return { id: it.id };
      },
      async marketEdit(id, d) { const m = needLogin(); const i = db().market.find(x => x.id === id && x.sellerId === m.id); if (!i) throw new Error('고칠 수 없는 글이에요.'); Object.assign(i, marketCheck(d), { updated: new Date().toISOString() }); X.save(); },
      async marketSetStatus(id, status, buyer) {
        const m = needLogin(); const i = db().market.find(x => x.id === id && x.sellerId === m.id); if (!i) throw new Error('바꿀 수 없는 글이에요.');
        let b = null; if (status === 'sold' && buyer) { b = X.db().users.find(u => u.nick && u.nick.toLowerCase() === buyer.toLowerCase()); if (!b) throw new Error('그런 닉네임의 회원이 없어요. 모르면 비워 두세요.'); }
        Object.assign(i, { status, buyerId: b ? b.id : null, buyer: b ? b.nick : '' }); X.save();
      },
      async marketBump(id) { const m = needLogin(); const i = db().market.find(x => x.id === id && x.sellerId === m.id); if (!i) return; if (Date.now() - new Date(i.bumped) < 864e5) throw new Error('끌어올리기는 하루에 한 번만 할 수 있어요.'); i.bumped = new Date().toISOString(); X.save(); },
      async marketDelete(id) { const m = needLogin(); const i = db().market.find(x => x.id === id && (x.sellerId === m.id || m.role === 'admin')); if (i) { i.status = 'removed'; X.save(); } },
      async marketReport(id, reason, note) {
        const m = needLogin(); if (db().marketReports.some(r => r.itemId === id && r.reporterId === m.id)) throw new Error('이미 신고했어요.');
        db().marketReports.push({ itemId: id, reporterId: m.id, reporter: m.nick, reason, note: note || '', dismissed: false, created: new Date().toISOString() });
        const n = db().marketReports.filter(r => r.itemId === id && !r.dismissed).length; const i = db().market.find(x => x.id === id);
        if (n >= (M().reportHide || 3) && i) { i.status = 'hidden'; i.hiddenWhy = '신고 누적'; } X.save(); return { count: n };
      },
      async marketReview(id, rating, body) {
        const m = needLogin(); const i = db().market.find(x => x.id === id);
        if (!i || i.status !== 'sold' || i.buyerId !== m.id) throw new Error('이 거래의 구매자만 후기를 남길 수 있어요.');
        if (db().marketReviews.some(r => r.itemId === id && r.reviewerId === m.id)) throw new Error('이미 후기를 남겼어요.');
        db().marketReviews.push({ id: X.uid(), itemId: id, sellerId: i.sellerId, reviewerId: m.id, reviewer: m.nick, rating: +rating, body: String(body || '').slice(0, 100), created: new Date().toISOString() }); X.save();
      },
      async marketReviews(nick) {
        const u = X.db().users.find(x => x.nick === nick); if (!u) return [];
        return db().marketReviews.filter(r => r.sellerId === u.id).reverse().map(r => Object.assign({}, r, { title: (db().market.find(i => i.id === r.itemId) || {}).title || '' }));
      },
      async marketSellerStats(nick) {
        const u = X.db().users.find(x => x.nick === nick); if (!u) return { sold: 0, good: 0, ok: 0, bad: 0 };
        const rv = db().marketReviews.filter(r => r.sellerId === u.id);
        return { sold: db().market.filter(i => i.sellerId === u.id && i.status === 'sold').length, good: rv.filter(r => r.rating === 3).length, ok: rv.filter(r => r.rating === 2).length, bad: rv.filter(r => r.rating === 1).length };
      },
      async marketMyReview(id) { const m = me(); return !!m && db().marketReviews.some(r => r.itemId === id && r.reviewerId === m.id); },
      async marketBan() { return null; },
      async marketAdminList() { return db().market.slice().reverse().map(i => Object.assign(row(i), { reports: db().marketReports.filter(r => r.itemId === i.id && !r.dismissed).length })); },
      async marketReports(id) { return db().marketReports.filter(r => r.itemId === id); },
      async marketStaff(id, action, note) {
        const i = db().market.find(x => x.id === id); if (!i) return;
        if (action === 'restore') { i.status = 'selling'; i.hiddenWhy = ''; db().marketReports.forEach(r => { if (r.itemId === id) r.dismissed = true; }); }
        else { i.status = 'removed'; i.hiddenWhy = note || ''; } X.save();
      },
      async marketBans() { return []; },
      async marketUnban() {},

      async routeMarks() { const m = needLogin(); return db().routeMarks.filter(r => r.userId === m.id); },
      async routeMarkSet(kind, key, label, status, note) {
        const m = needLogin(); key = String(key || '').trim().toLowerCase().slice(0, 40); label = String(label || '').trim().slice(0, 40);
        if (!key || !label) throw new Error('이름을 적어 주세요.');
        const r = db().routeMarks.find(x => x.userId === m.id && x.kind === kind && x.key === key);
        const v = { userId: m.id, kind, key, label, status: status === 'done' ? 'done' : 'ridden', note: String(note || '').trim().slice(0, 60), created: new Date().toISOString() };
        if (r) Object.assign(r, v); else db().routeMarks.push(v); X.save();
      },
      async routeMarkDel(kind, key) { const m = needLogin(); X.db().routeMarks = db().routeMarks.filter(r => !(r.userId === m.id && r.kind === kind && r.key === String(key).toLowerCase())); X.save(); },
      async trips() { const m = needLogin(); return db().trips.filter(t => t.userId === m.id).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created)); },
      async cardSave(c) {
        needLogin(); const d = db(); d.cardReads = d.cardReads || {}; const k = cardNo(c.id); if (k.length < 8) throw new Error('카드 번호가 이상해요.');
        const o = d.cardReads[k]; if (!o || o.at <= c.at) d.cardReads[k] = { k: c.k, name: c.name || '', bal: c.bal, hist: c.hist || [], at: c.at || Date.now(), by: me().id }; X.save();
      },
      async cardLookup(no) { needLogin(); const k = cardNo(no); if (k.length < 8) throw new Error('카드 번호를 끝까지 적어 주세요.'); const o = (db().cardReads || {})[k]; return o ? Object.assign({}, o, { id: k, mine: o.by === me().id }) : null; },
      async cardForget(no) { needLogin(); const d = db(); if (d.cardReads) delete d.cardReads[cardNo(no)]; X.save(); },
      async todoList() { const m = needLogin(); return (db().todos || []).filter(t => t.userId === m.id).sort((a, b) => new Date(b.created) - new Date(a.created)).map(todoOut); },
      async todoAdd(texts) {
        const m = needLogin(), rows = todoClean(texts); if (!rows.length) throw new Error('할 일을 적어 주세요.');
        const d = db(); d.todos = d.todos || [];
        if (d.todos.filter(t => t.userId === m.id).length + rows.length > TODO_LIMIT) throw new Error(`할 일은 ${TODO_LIMIT}개까지 둘 수 있어요. 끝난 일을 지워 주세요.`);
        const now = Date.now(); rows.forEach((text, i) => d.todos.push({ id: X.uid(), userId: m.id, text, done: false, created: new Date(now + rows.length - i).toISOString() })); X.save(); return rows.length;
      },
      async todoSet(id, v) {
        const m = needLogin(), t = (db().todos || []).find(x => x.id === id && x.userId === m.id); if (!t) throw new Error('할 일을 찾을 수 없어요.');
        if ('done' in v) t.done = !!v.done;
        if ('text' in v) { const x = todoClean([v.text])[0]; if (!x) throw new Error('내용을 적어 주세요.'); t.text = x; }
        X.save(); return todoOut(t);
      },
      async todoDelete(id) { const m = needLogin(); const d = db(); d.todos = (d.todos || []).filter(t => !(t.id === id && t.userId === m.id)); X.save(); },
      async todoClearDone() { const m = needLogin(); const d = db(); d.todos = (d.todos || []).filter(t => !(t.userId === m.id && t.done)); X.save(); },
      async tripAdd(d) { const m = needLogin(); const t = Object.assign(cleanTrip(d), { id: X.uid(), userId: m.id, created: new Date().toISOString() }); db().trips.push(t); X.save(); return t; },
      async tripDel(id) { const m = needLogin(); X.db().trips = db().trips.filter(t => !(t.userId === m.id && t.id === id)); X.save(); },

      async formationToday(line) { return db().formations.filter(f => f.line === line && f.day === kstDay()).slice().reverse().map(fmOut); },
      async formationHistory(line, formation) { return db().formations.filter(f => f.line === line && f.formation === formation).slice(-30).reverse().map(fmOut); },
      async formationDay(line, day) { return db().formations.filter(f => f.line === line && f.day === day).slice().reverse().map(fmOut); },
      async formationSearch(q) { return db().formations.filter(f => fmMatch(f, q)).slice(-300).reverse().map(fmOut); },
      async formationRecent(n) { return db().formations.slice(-(n || 50)).reverse().map(fmOut); },
      async formationReport(d) {
        const m = needLogin(); checkFormation(d);
        if (db().formations.some(f => f.reporterId === m.id && f.line === d.line && f.trainNo === d.trainNo && f.day === fmDay(d.day) && Date.now() - new Date(f.created) < 30 * 60e3)) throw new Error('이 열차는 조금 전에 제보했어요. 30분 뒤에 다시 할 수 있어요.');
        const r = { id: X.uid(), line: d.line, trainNo: String(d.trainNo), formation: String(d.formation).trim(), carType: String(d.carType || '').trim(), station: d.station || '', note: String(d.note || '').trim(), reporterId: m.id, reporter: m.nick, day: fmDay(d.day), created: new Date().toISOString() };
        db().formations.push(r);
        const D = X.db(); D.pointLog = D.pointLog || [];
        if (D.pointLog.filter(x => x.userId === m.id && x.reason === 'formation' && kstDay(new Date(x.created)) === kstDay()).length < 10) {
          const u = X.userById(m.id);
          if (u) { u.points = (u.points || 0) + 3; u.exp = (u.exp || 0) + 3; D.pointLog.push({ userId: m.id, delta: 3, reason: 'formation', ref: r.id, created: new Date().toISOString() }); X.setMe(u); }
        }
        X.save(); return fmOut(r);
      },
      async trainPassengers() {
        const members = X.db().users.filter(u => u.nick && (u.verified || u.role === 'admin' || u.role === 'author'))
          .map(u => ({ id: u.id, nick: u.nick, joined: u.created || '', siteRole: u.role })).sort((a, b) => String(a.joined).localeCompare(String(b.joined)));
        return { members, tickets: db().trainTickets.map(ticketOut), roles: db().trainSeats.filter(r => r.role).map(r => ({ userId: r.userId, role: r.role })) };
      },
      async trainBuy(car, seat, dest) {
        const m = needLogin(); seat = String(seat || '').trim().toUpperCase(); car = +car; checkTicket(car, seat, dest);
        const T = db().trainTickets, n = T.filter(x => x.userId === m.id).length + 1;
        if (n > 20) throw new Error('승차권은 한 사람에 20장까지 살 수 있어요.');
        if (T.some(x => x.car === car && x.seat === seat)) throw new Error('방금 다른 승객이 산 좌석이에요. 다른 좌석을 골라 주세요.');
        const price = trainPrice(n), u = X.userById(m.id);
        if ((u.points || 0) < price) throw new Error(`포인트가 모자라요. (${n}좌석째 요금 ${price}P, 가진 포인트 ${u.points || 0}P)`);
        const D = X.db(); D.trainTicketNo = (D.trainTicketNo || 1000) + 1;
        const r = { id: X.uid(), userId: m.id, car, seat, dest, ticketNo: D.trainTicketNo, fare: price, paid: new Date().toISOString(), boarded: null }; T.push(r);
        if (price) { u.points -= price; D.pointLog = D.pointLog || []; D.pointLog.push({ userId: m.id, delta: -price, reason: 'shop', ref: 'train:' + r.ticketNo, created: r.paid }); X.setMe(u); }
        X.save(); return ticketOut(r);
      },
      async trainBoard(id) {
        const m = needLogin(); const r = db().trainTickets.find(x => x.userId === m.id && x.id === id);
        if (!r) throw new Error('승차권을 찾을 수 없어요.');
        r.boarded = r.boarded || new Date().toISOString(); X.save(); return ticketOut(r);
      },
      async trainRefund(id) { const m = needLogin(); X.db().trainTickets = db().trainTickets.filter(x => !(x.userId === m.id && x.id === id)); X.save(); },
      async trainAdmin(action, o) {
        const m = needLogin(); if (m.role !== 'admin') throw new Error('운영진만 할 수 있어요.'); o = o || {};
        const D = X.db(), T = db().trainTickets, back = t => { if (o.giveBack && t.fare) { const u = X.userById(t.userId); if (u) u.points = (u.points || 0) + t.fare; } };
        const t = o.id != null ? T.find(x => x.id === o.id) : null;
        if (['board', 'unboard', 'move', 'refund'].includes(action) && !t) throw new Error('승차권을 찾을 수 없어요.');
        let n = 0;
        if (action === 'board') { t.boarded = t.boarded || new Date().toISOString(); n = 1; }
        else if (action === 'unboard') { t.boarded = null; n = 1; }
        else if (action === 'move') {
          const car = +o.car, seat = String(o.seat || '').trim().toUpperCase();
          if (!(car >= 1 && car <= 40) || !/^([1-9]|1[0-5])[A-D]$/.test(seat)) throw new Error('좌석을 확인해 주세요. (예: 5호차 12C)');
          if (car === 8 && seat === '9D') throw new Error('8호차 9D는 봉인된 자리예요.');
          if (T.some(x => x.car === car && x.seat === seat && x !== t)) throw new Error('그 좌석엔 이미 승객이 있어요.');
          t.car = car; t.seat = seat; n = 1;
        } else if (action === 'refund') { back(t); D.trainTickets = T.filter(x => x !== t); n = 1; }
        else if (action === 'refund_waiting') { const w = T.filter(x => !x.boarded); w.forEach(back); D.trainTickets = T.filter(x => x.boarded); n = w.length; }
        else if (action === 'reset_all') { T.forEach(back); n = T.length; D.trainTickets = []; }
        else if (action === 'clear_role') { const r = db().trainSeats.find(x => x.userId === o.uid); if (r) { r.role = ''; n = 1; } }
        else throw new Error('모르는 작업이에요.');
        X.save(); return n;
      },
      async trainRole(role) {
        const m = needLogin(); if (!TRAIN_ROLES.includes(role || '')) throw new Error('고를 수 없는 역할이에요.');
        let r = db().trainSeats.find(x => x.userId === m.id); if (!r) { r = { userId: m.id }; db().trainSeats.push(r); }
        r.role = role || ''; X.save();
      },
      async formationDelete(id) { const m = needLogin(); X.db().formations = db().formations.filter(f => !(f.id === id && (f.reporterId === m.id || m.role === 'admin'))); X.save(); }
    };
  }

  /* ====================== Supabase ====================== */
  function supa() {
    const sb = X.sb;
    const err = e => { const m = (e && e.message) || ''; if (/relation .* does not exist|schema cache|function .* does not exist/i.test(m)) return new Error('이 기능은 아직 준비되지 않았어요. (v23_market_mymap.sql 실행 필요)'); return new Error(X.authMsg(m)); };
    const ok = r => { if (r.error) throw err(r.error); return r.data; };
    const row = x => { const m = me(); return { id: x.id, sellerId: x.seller_id, seller: x.seller_nick, title: x.title, category: x.category, price: x.price, cond: x.cond, method: x.method, region: x.region, body: x.body, images: x.images || [],
      status: x.status, buyer: x.buyer_nick, hiddenWhy: x.hidden_why, views: x.views || 0, created: x.created_at, bumped: x.bumped_at, mine: !!m && x.seller_id === m.id, isBuyer: !!m && x.buyer_id === m.id }; };
    const one = d => Array.isArray(d) ? d[0] : d;
    const trainRpc = async (fn, args) => {
      const r = await sb.rpc(fn, args);
      if (r.error) { if (/function .* does not exist|schema cache/i.test(r.error.message)) throw new Error('덕질호 발매기가 아직 준비되지 않았어요. (v35_train_multi.sql 실행 필요)'); throw err(r.error); }
      return r.data;
    };
    return {
      async marketList(o) {
        o = o || {};
        let q = sb.from('market_items').select('*').in('status', LIVE).order('bumped_at', { ascending: false }).limit(300);
        if (o.category) q = q.eq('category', o.category);
        if (o.onlySale) q = q.neq('status', 'sold');
        const low = String(o.q || '').trim().toLowerCase();
        return ok(await q).map(row).filter(i => !low || (i.title + ' ' + i.body).toLowerCase().includes(low));
      },
      async marketGet(id, count) {
        const d = ok(await sb.from('market_items').select('*').eq('id', id).maybeSingle()); if (!d) return null;
        if (count && LIVE.includes(d.status)) { const seen = (() => { try { return JSON.parse(sessionStorage.getItem('deokjil_mk_seen') || '[]'); } catch (e) { return []; } })();
          if (!seen.includes(id)) { await sb.rpc('market_view', { p_id: id }); d.views = (d.views || 0) + 1; seen.push(id); try { sessionStorage.setItem('deokjil_mk_seen', JSON.stringify(seen)); } catch (e) {} } }
        return row(d);
      },
      async marketMine() { const m = me(); if (!m) return []; return ok(await sb.from('market_items').select('*').eq('seller_id', m.id).neq('status', 'removed').order('created_at', { ascending: false }).limit(100)).map(row); },
      async marketPost(d) {
        needLogin(); const v = marketCheck(d);
        const id = ok(await sb.rpc('market_post', { p_title: v.title, p_cat: v.category, p_price: v.price, p_cond: v.cond, p_method: v.method, p_region: v.region, p_body: v.body, p_images: v.images, p_agree: !!d.agree }));
        return { id };
      },
      async marketEdit(id, d) { const v = marketCheck(d); ok(await sb.rpc('market_edit', { p_id: id, p_title: v.title, p_cat: v.category, p_price: v.price, p_cond: v.cond, p_method: v.method, p_region: v.region, p_body: v.body, p_images: v.images })); },
      async marketSetStatus(id, status, buyer) { ok(await sb.rpc('market_set_status', { p_id: id, p_status: status, p_buyer: String(buyer || '').trim() })); },
      async marketBump(id) { ok(await sb.rpc('market_bump', { p_id: id })); },
      async marketDelete(id) { ok(await sb.rpc('market_delete', { p_id: id })); },
      async marketReport(id, reason, note) { return ok(await sb.rpc('market_report', { p_id: id, p_reason: reason, p_note: String(note || '') })); },
      async marketReview(id, rating, body) { ok(await sb.rpc('market_review', { p_id: id, p_rating: +rating, p_body: String(body || '').trim() })); },
      async marketReviews(nick) {
        const p = await sb.from('profiles').select('id').ilike('nick', String(nick || '').trim()).maybeSingle(); if (!p.data) return [];
        const rows = ok(await sb.from('market_reviews').select('*').eq('seller_id', p.data.id).order('created_at', { ascending: false }).limit(50));
        const ids = [...new Set(rows.map(r => r.item_id))], tt = {};
        if (ids.length) { const it = await sb.from('market_items').select('id,title').in('id', ids); (it.data || []).forEach(x => { tt[x.id] = x.title; }); }
        return rows.map(r => ({ id: r.id, itemId: r.item_id, title: tt[r.item_id] || '', reviewer: r.reviewer_nick, rating: r.rating, body: r.body, created: r.created_at }));
      },
      async marketSellerStats(nick) { const r = await sb.rpc('market_seller_stats', { p_nick: String(nick || '').trim() }); return r.error || !r.data ? { sold: 0, good: 0, ok: 0, bad: 0 } : r.data; },
      async marketMyReview(id) { const m = me(); if (!m) return false; const r = await sb.from('market_reviews').select('id').eq('item_id', id).eq('reviewer_id', m.id).maybeSingle(); return !!r.data; },
      async marketBan() { const m = me(); if (!m) return null; const r = await sb.from('market_bans').select('until').eq('user_id', m.id).gt('until', new Date().toISOString()).maybeSingle(); return r.data ? r.data.until : null; },
      async marketAdminList() {
        const items = ok(await sb.from('market_items').select('*').order('created_at', { ascending: false }).limit(300));
        const rp = await sb.from('market_reports').select('item_id,dismissed').limit(2000), cnt = {};
        (rp.data || []).forEach(r => { if (!r.dismissed) cnt[r.item_id] = (cnt[r.item_id] || 0) + 1; });
        return items.map(x => Object.assign(row(x), { reports: cnt[x.id] || 0 }));
      },
      async marketReports(id) {
        const rows = ok(await sb.from('market_reports').select('*').eq('item_id', id).order('created_at', { ascending: false })), ids = [...new Set(rows.map(r => r.reporter_id))], nm = {};
        if (ids.length) ok(await sb.from('profiles').select('id,nick').in('id', ids)).forEach(p => { nm[p.id] = p.nick; });
        return rows.map(r => ({ reporter: nm[r.reporter_id] || '(탈퇴)', reason: r.reason, note: r.note, dismissed: r.dismissed, created: r.created_at }));
      },
      async marketStaff(id, action, note) { ok(await sb.rpc('market_staff', { p_id: id, p_action: action, p_note: String(note || '') })); },
      async marketBans() {
        const rows = ok(await sb.from('market_bans').select('*').gt('until', new Date().toISOString())), ids = rows.map(r => r.user_id), nm = {};
        if (ids.length) ok(await sb.from('profiles').select('id,nick').in('id', ids)).forEach(p => { nm[p.id] = p.nick; });
        return rows.map(r => ({ userId: r.user_id, nick: nm[r.user_id] || '(탈퇴)', until: r.until, reason: r.reason }));
      },
      async marketUnban(uid) { ok(await sb.rpc('market_unban', { p_uid: uid })); },

      async routeMarks() {
        const m = needLogin();
        return ok(await sb.from('route_marks').select('*').eq('user_id', m.id).order('created_at', { ascending: true }).limit(500))
          .map(x => ({ kind: x.kind, key: x.key, label: x.label, status: x.status, note: x.note, created: x.created_at }));
      },
      async routeMarkSet(kind, key, label, status, note) {
        const m = needLogin(); key = String(key || '').trim().toLowerCase().slice(0, 40); label = String(label || '').trim().slice(0, 40);
        if (!key || !label) throw new Error('이름을 적어 주세요.');
        ok(await sb.from('route_marks').upsert({ user_id: m.id, kind, key, label, status: status === 'done' ? 'done' : 'ridden', note: String(note || '').trim().slice(0, 60) }, { onConflict: 'user_id,kind,key' }));
      },
      async routeMarkDel(kind, key) { const m = needLogin(); ok(await sb.from('route_marks').delete().eq('user_id', m.id).eq('kind', kind).eq('key', String(key).toLowerCase())); },
      async trips() {
        const m = needLogin();
        return ok(await sb.from('route_trips').select('*').eq('user_id', m.id).order('trip_date', { ascending: false }).order('created_at', { ascending: false }).limit(300))
          .map(x => ({ id: x.id, date: x.trip_date, legs: x.legs, note: x.note, created: x.created_at }));
      },
      async tripAdd(d) {
        const m = needLogin(); const t = cleanTrip(d);
        const r = ok(await sb.from('route_trips').insert({ user_id: m.id, trip_date: t.date, legs: t.legs, note: t.note }).select().single());
        return { id: r.id, date: r.trip_date, legs: r.legs, note: r.note, created: r.created_at };
      },
      async tripDel(id) { const m = needLogin(); ok(await sb.from('route_trips').delete().eq('user_id', m.id).eq('id', id)); },

      async formationToday(line) {
        const r = await sb.from('formation_reports').select('*').eq('line', line).eq('day', kstDay()).order('created_at', { ascending: false }).limit(500);
        if (r.error) { if (/formation_reports|schema cache|relation/i.test(r.error.message)) return []; throw err(r.error); }
        return r.data.map(fmOut);
      },
      async formationHistory(line, formation) { return ok(await sb.from('formation_reports').select('*').eq('line', line).eq('formation', formation).order('created_at', { ascending: false }).limit(30)).map(fmOut); },
      async formationDay(line, day) {
        const r = await sb.from('formation_reports').select('*').eq('line', line).eq('day', day).order('created_at', { ascending: false }).limit(1000);
        if (r.error) { if (/formation_reports|schema cache|relation/i.test(r.error.message)) return []; throw err(r.error); }
        return r.data.map(fmOut);
      },
      async formationSearch(q) {
        let b = sb.from('formation_reports').select('*');
        if (q.line) b = b.eq('line', q.line);
        if (q.from) b = b.gte('day', q.from);
        if (q.to) b = b.lte('day', q.to);
        if (q.formation) { const k = fmKey(q.formation), d = k.replace(/^[A-Z](?=\d{3}$)/, ''); b = b.ilike('formation', '%' + d.replace(/[%_]/g, '') + '%'); }
        if (q.trainNo) { const d = String(q.trainNo).replace(/^[A-Z]*0*/i, '').replace(/[%_]/g, ''); b = b.ilike('train_no', '%' + d); }
        const r = ok(await b.order('created_at', { ascending: false }).limit(500)).map(fmOut);
        return r.filter(f => fmMatch(f, q));
      },
      async formationRecent(n) { return ok(await sb.from('formation_reports').select('*').order('created_at', { ascending: false }).limit(n || 50)).map(fmOut); },
      async formationReport(d) {
        needLogin(); checkFormation(d);
        const r = ok(await sb.rpc('report_formation', { p_line: d.line, p_train_no: String(d.trainNo), p_formation: String(d.formation).trim(), p_car_type: String(d.carType || ''), p_station: String(d.station || ''), p_note: String(d.note || ''), ...(d.day ? { p_day: fmDay(d.day) } : {}) }));
        return fmOut(Array.isArray(r) ? r[0] : r);
      },
      async trainPassengers() {
        const [p, t, r] = await Promise.all([sb.from('profiles').select('id,nick,role,created_at,verified').not('nick', 'is', null).order('created_at', { ascending: true }).limit(20000),
          sb.from('train_tickets').select('*').order('id').limit(20000), sb.from('train_seats').select('user_id,role').neq('role', '').limit(20000)]);
        if (p.error) throw err(p.error);
        const members = p.data.filter(x => x.verified || x.role === 'admin' || x.role === 'author').map(x => ({ id: x.id, nick: x.nick, joined: x.created_at, siteRole: x.role }));
        return { members, tickets: t.error ? [] : t.data.map(ticketOut), roles: r.error ? [] : r.data.map(x => ({ userId: x.user_id, role: x.role })), ready: !t.error };
      },
      async trainBuy(car, seat, dest) {
        needLogin(); seat = String(seat || '').trim().toUpperCase(); car = +car; checkTicket(car, seat, dest);
        const r = ticketOut(one(await trainRpc('buy_train_ticket', { p_car: car, p_seat: seat, p_dest: dest })));
        try { await X.loadMe(); } catch (e) {}
        return r;
      },
      async trainBoard(id) { needLogin(); return ticketOut(one(await trainRpc('board_train', { p_id: id }))); },
      async trainRefund(id) { needLogin(); await trainRpc('refund_train_ticket', { p_id: id }); },
      async trainAdmin(action, o) {
        needLogin(); o = o || {};
        const r = await sb.rpc('train_admin', { p_action: action, p_id: o.id ?? null, p_car: o.car ?? null, p_seat: o.seat ?? null, p_give_back: !!o.giveBack, p_uid: o.uid ?? null });
        if (r.error) { if (/function .* does not exist|schema cache/i.test(r.error.message)) throw new Error('v36_train_admin.sql 을 먼저 실행해 주세요.'); throw err(r.error); }
        return r.data;
      },
      async trainRole(role) { needLogin(); if (!TRAIN_ROLES.includes(role || '')) throw new Error('고를 수 없는 역할이에요.'); await trainRpc('set_train_role', { p_role: role || '' }); },
      async formationDelete(id) { needLogin(); ok(await sb.from('formation_reports').delete().eq('id', id)); },
      async cardSave(c) { needLogin(); ok(await sb.rpc('card_save', { p_no: cardNo(c.id), p_kind: c.k, p_name: c.name || '', p_bal: Math.round(c.bal), p_hist: (c.hist || []).slice(0, 20), p_at: new Date(c.at || Date.now()).toISOString() })); },
      async cardLookup(no) {
        needLogin(); const k = cardNo(no); if (k.length < 8) throw new Error('카드 번호를 끝까지 적어 주세요.');
        const r = await sb.rpc('card_lookup', { p_no: k });
        if (r.error) { if (/function .* does not exist|schema cache/i.test(r.error.message)) throw new Error('v58_card_balance.sql 을 먼저 실행해 주세요.'); throw err(r.error); }
        const o = (r.data || [])[0]; return o ? { k: o.kind, name: o.name, bal: o.bal, hist: o.hist || [], at: new Date(o.read_at).getTime(), id: k, mine: !!o.mine } : null;
      },
      async cardForget(no) { needLogin(); ok(await sb.rpc('card_forget', { p_no: cardNo(no) })); },
      async todoList() { needLogin(); return ok(await sb.from('todos').select('*').order('created_at', { ascending: false }).limit(TODO_LIMIT)).map(todoOut); },
      async todoAdd(texts) {
        needLogin(); const rows = todoClean(texts); if (!rows.length) throw new Error('할 일을 적어 주세요.');
        const now = Date.now(); ok(await sb.from('todos').insert(rows.map((text, i) => ({ text, created_at: new Date(now + rows.length - i).toISOString() })))); return rows.length;
      },
      async todoSet(id, v) {
        needLogin(); const u = {};
        if ('done' in v) u.done = !!v.done;
        if ('text' in v) { const x = todoClean([v.text])[0]; if (!x) throw new Error('내용을 적어 주세요.'); u.text = x; }
        return todoOut(ok(await sb.from('todos').update(u).eq('id', id).select().single()));
      },
      async todoDelete(id) { needLogin(); ok(await sb.from('todos').delete().eq('id', id)); },
      async todoClearDone() { needLogin(); const m = me(); ok(await sb.from('todos').delete().eq('done', true).eq('user_id', m.id)); }
    };
  }

  Object.assign(A, A.mode === 'supabase' ? supa() : local());
  A.TRAIN_ROLES = TRAIN_ROLES; A.TRAIN_DESTS = TRAIN_DESTS; A.trainPrice = trainPrice;
})();
