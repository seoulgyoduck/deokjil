/* ==========================================================
   api_community.js — 커뮤니티 기능 데이터 (window.API 에 더해요)
   프로필 · 포인트 · 등급 · 출석 · 상점 · 알림 · 쪽지 · 스크랩 · 차단 · 신고 · 문의 · 운영진 도구
   로컬 데모 모드(localStorage)와 Supabase 모드(v22_community.sql) 양쪽을 같은 모양으로 제공해요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, C = window.SITE_CONFIG;
  if (!A || !A._x) return;
  const X = A._x;
  const GRADES = C.grades || [];
  const gradeOf = pts => { let g = GRADES[0] || { lv: 1, name: '', icon: '' }; GRADES.forEach(x => { if ((pts || 0) >= x.min) g = x; }); return g; };
  const nextGrade = pts => GRADES.find(x => x.min > (pts || 0)) || null;
  const kstDay = (d = new Date()) => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 10);
  const needLogin = () => { const me = X.me(); if (!me || !A.isMember()) throw new Error('로그인한 회원만 할 수 있어요.'); return me; };
  const BIO_MAX = 3000, AVATAR_MAX = 200000;
  const okAvatar = u => /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(u) && u.length <= AVATAR_MAX;
  const common = { gradeOf, nextGrade, grades: () => GRADES };

  /* ====================== 로컬 데모 ====================== */
  function local() {
    const db = () => { const d = X.db(); ['notifs', 'dms', 'bookmarks', 'blocks', 'reports', 'inquiries', 'checkins', 'pointLog', 'inventory'].forEach(k => { d[k] = d[k] || []; }); return d; };
    const user = id => X.userById(id);
    const me = () => X.me();
    const refreshMe = () => { const u = user(me().id); if (u) X.setMe(u); };
    const nid = () => X.uid();
    function addPoints(uid, delta, reason, ref) {
      const u = user(uid); if (!u || !delta) return;
      u.points = Math.max(0, (u.points || 0) + delta);
      if (reason !== 'shop') u.exp = Math.max(0, (u.exp || 0) + delta);
      db().pointLog.push({ userId: uid, delta, reason, ref: ref || '', created: new Date().toISOString() });
      if (me() && me().id === uid) refreshMe();
    }
    const todayCount = (uid, reason) => db().pointLog.filter(x => x.userId === uid && x.reason === reason && x.delta > 0 && kstDay(new Date(x.created)) === kstDay()).length;
    function notify(uid, kind, actor, text, link) {
      if (!uid || (me() && uid === me().id)) return;
      const u = user(uid); if (!u) return;
      if (u.notifPrefs && u.notifPrefs[kind] === false) return;
      db().notifs.push({ id: nid(), userId: uid, kind, actor: actor || '', text: String(text || '').slice(0, 120), link: link || '', read: false, created: new Date().toISOString() });
    }
    const susp = () => { const u = me() && user(me().id); if (u && u.suspendedUntil && new Date(u.suspendedUntil) > new Date()) throw new Error('이용이 정지된 계정이에요.'); };
    const act = () => { needLogin(); susp(); return me(); };

    /* 글·댓글에 포인트·알림 붙이기 */
    const _save = A.savePost, _add = A.addComment;
    A.savePost = async d => {
      const m = act();
      if ((C.boards.find(b => b.id === d.board) || {}).staff && !(m.role === 'admin' || m.role === 'author')) throw new Error('운영진만 글을 쓸 수 있는 게시판이에요.');
      if (!d.id && X.isBad(d.title + ' ' + d.body) && m.role === 'user') throw new Error('쓸 수 없는 표현이 들어 있어요. 고쳐서 다시 올려 주세요.');
      if (d.id) { const p = X.db().posts.find(x => x.id === d.id); if (!p || (m.role !== 'admin' && p.authorId !== m.id)) throw new Error('내 글만 고칠 수 있어요.'); }
      if (m.role === 'user') { d.pinned = false; d.publishAt = null; }
      const r = await _save(d);
      if (!d.id) {
        const p = X.db().posts.find(x => x.id === r.id); if (p) { p.authorId = m.id; p.author = m.nick; }
        if (todayCount(m.id, 'post') < 5) addPoints(m.id, 10, 'post', r.id);
        X.save();
      }
      return r;
    };
    A.addComment = async (target, parentId, body) => {
      const m = act();
      const c = await _add(target, parentId, body);
      if (todayCount(m.id, 'comment') < 20) addPoints(m.id, 2, 'comment', c.id);
      const link = target === 'guestbook' ? '#/guestbook' : '#/post/' + target;
      let parUser = null;
      if (c.parentId) { const par = X.db().comments.find(x => x.id === c.parentId); parUser = par && par.userId; notify(parUser, 'reply', m.nick, c.body, link); }
      const p = X.db().posts.find(x => x.id === target);
      if (p && p.authorId && p.authorId !== parUser) notify(p.authorId, 'comment', m.nick, `「${p.title.slice(0, 30)}」 ${c.body}`, link);
      X.save(); return c;
    };

    return Object.assign(common, {
      async profileMap() {
        const m = new Map(); X.db().users.forEach(u => m.set(u.id, { id: u.id, nick: u.nick, role: u.role, points: u.points || 0, exp: u.exp || 0, title: u.title || '', nameColor: u.nameColor || '' })); return m;
      },
      async getProfile(nick) {
        const u = X.db().users.find(x => x.nick && x.nick.toLowerCase() === String(nick || '').toLowerCase()); if (!u) return null;
        return { id: u.id, nick: u.nick, role: u.role, points: u.points || 0, exp: u.exp || 0, title: u.title || '', nameColor: u.nameColor || '', avatar: u.avatar || '', bio: u.bio || '',
          joined: u.created, suspendedUntil: u.suspendedUntil || null,
          stats: { posts: X.db().posts.filter(p => p.authorId === u.id).length, comments: X.db().comments.filter(c => c.userId === u.id && c.status === 'ok').length, checkins: db().checkins.filter(c => c.userId === u.id).length } };
      },
      async saveBio(text) { const m = needLogin(); text = String(text || ''); if (text.length > BIO_MAX) throw new Error(`자기소개는 ${BIO_MAX}자까지 쓸 수 있어요.`); user(m.id).bio = text; X.save(); },
      async saveAvatar(url) { const m = needLogin(); if (!okAvatar(url)) throw new Error('사진 형식이 올바르지 않거나 너무 커요.'); user(m.id).avatar = url; X.save(); refreshMe(); },
      async clearAvatar(uid) { const m = needLogin(); const u = user(uid || m.id); if (u.id !== m.id && m.role !== 'admin') throw new Error('권한이 없어요.'); u.avatar = ''; X.save(); refreshMe(); },
      async clearBio(uid) { const m = needLogin(); if (m.role !== 'admin') throw new Error('권한이 없어요.'); user(uid).bio = ''; X.save(); },
      async pointLog(limit = 30) { const m = needLogin(); return db().pointLog.filter(x => x.userId === m.id).slice(-limit).reverse(); },

      async checkInStatus() {
        const m = needLogin(); const rows = db().checkins.filter(x => x.userId === m.id).sort((a, b) => a.day < b.day ? -1 : 1);
        const today = kstDay(), yest = kstDay(new Date(Date.now() - 864e5)), last = rows[rows.length - 1];
        return { done: !!last && last.day === today, streak: last && (last.day === today || last.day === yest) ? last.streak : 0, days: rows.map(x => x.day) };
      },
      async checkIn() {
        const m = act(); const st = await this.checkInStatus();
        if (st.done) { const r = db().checkins.find(x => x.userId === m.id && x.day === kstDay()); return { already: true, streak: r.streak, points: r.points }; }
        const s = st.streak + 1, pts = 5 + Math.min(s - 1, 5) + (s % 7 === 0 ? 20 : 0);
        db().checkins.push({ userId: m.id, day: kstDay(), streak: s, points: pts }); addPoints(m.id, pts, 'checkin', kstDay()); X.save();
        return { already: false, streak: s, points: pts };
      },

      async listShop() {
        const m = me(), mine = new Set(m ? db().inventory.filter(x => x.userId === m.id).map(x => x.itemId) : []);
        const u = m && user(m.id);
        return { points: u ? u.points || 0 : 0, items: (C.shopItems || []).map(it => ({ ...it, owned: mine.has(it.id), equipped: !!u && ((it.kind === 'title' && u.title === it.value) || (it.kind === 'color' && u.nameColor === it.value)) })) };
      },
      async buyItem(id) {
        const m = act(), it = (C.shopItems || []).find(x => x.id === id); if (!it) throw new Error('판매하지 않는 물건이에요.');
        if (db().inventory.some(x => x.userId === m.id && x.itemId === id)) throw new Error('이미 가지고 있어요.');
        if ((user(m.id).points || 0) < it.price) throw new Error(`포인트가 모자라요. (${it.price} P 필요)`);
        db().inventory.push({ userId: m.id, itemId: id }); addPoints(m.id, -it.price, 'shop', id); X.save();
      },
      async equipItem(id) {
        const m = act(), it = (C.shopItems || []).find(x => x.id === id);
        if (!it || !db().inventory.some(x => x.userId === m.id && x.itemId === id)) throw new Error('가지고 있지 않은 물건이에요.');
        if (it.kind === 'title') user(m.id).title = it.value; else user(m.id).nameColor = it.value; X.save(); refreshMe();
      },
      async clearTitle(what) { const m = needLogin(); if (what === 'color') user(m.id).nameColor = ''; else user(m.id).title = ''; X.save(); refreshMe(); },

      async notifList() { const m = needLogin(); return db().notifs.filter(n => n.userId === m.id).slice(-100).reverse(); },
      async notifRead(id) { const m = needLogin(); db().notifs.forEach(n => { if (n.userId === m.id && (!id || n.id === id)) n.read = true; }); X.save(); },
      async notifClear() { const m = needLogin(); X.db().notifs = db().notifs.filter(n => n.userId !== m.id); X.save(); },
      async notifPrefsGet() { const m = me(); const def = { comment: true, reply: true, dm: true, inquiry: true, market: true }; return Object.assign(def, (m && user(m.id).notifPrefs) || {}); },
      async notifPrefsSet(p) { const m = needLogin(); user(m.id).notifPrefs = p; X.save(); },
      async unreadCounts() {
        const m = me(); if (!m) return { notif: 0, dm: 0 };
        return { notif: db().notifs.filter(n => n.userId === m.id && !n.read && n.kind !== 'dm').length, dm: db().dms.filter(d => d.toId === m.id && !d.readAt && !d.delTo).length };
      },

      async dmSend(toNick, body) {
        const m = act(); body = String(body || '').trim();
        const t = X.db().users.find(u => u.nick && u.nick.toLowerCase() === String(toNick || '').trim().toLowerCase());
        if (!t) throw new Error('그런 닉네임의 회원이 없어요.');
        if (t.id === m.id) throw new Error('나에게는 쪽지를 보낼 수 없어요.');
        if (!body) throw new Error('내용을 입력해 주세요.');
        if (body.length > 1000) throw new Error('쪽지는 1000자까지 보낼 수 있어요.');
        if (db().blocks.some(b => b.userId === t.id && b.blockedId === m.id)) throw new Error('이 회원에게는 쪽지를 보낼 수 없어요.');
        db().dms.push({ id: nid(), fromId: m.id, toId: t.id, fromNick: m.nick, toNick: t.nick, body, readAt: null, delFrom: false, delTo: false, created: new Date().toISOString() });
        notify(t.id, 'dm', m.nick, body, '#/messages/' + m.nick); X.save();
      },
      async dmAll() {
        const m = needLogin();
        return db().dms.filter(d => (d.fromId === m.id && !d.delFrom) || (d.toId === m.id && !d.delTo)).map(d => ({ ...d, mine: d.fromId === m.id, other: d.fromId === m.id ? d.toNick : d.fromNick, otherId: d.fromId === m.id ? d.toId : d.fromId }));
      },
      async dmRead(otherId) { const m = needLogin(); db().dms.forEach(d => { if (d.toId === m.id && d.fromId === otherId && !d.readAt) d.readAt = new Date().toISOString(); }); db().notifs.forEach(n => { if (n.userId === m.id && n.kind === 'dm') n.read = true; }); X.save(); },
      async dmDelete(id) { const m = needLogin(); const d = db().dms.find(x => x.id === id); if (!d) return; if (d.fromId === m.id) d.delFrom = true; if (d.toId === m.id) d.delTo = true; X.save(); },

      async bookmarkIds() { const m = needLogin(); return db().bookmarks.filter(b => b.userId === m.id).map(b => b.postId).reverse(); },
      async toggleBookmark(id) {
        const m = needLogin(); const i = db().bookmarks.findIndex(b => b.userId === m.id && b.postId === id);
        if (i >= 0) { db().bookmarks.splice(i, 1); X.save(); return false; }
        db().bookmarks.push({ userId: m.id, postId: id }); X.save(); return true;
      },

      async blockList() { const m = me(); return m ? db().blocks.filter(b => b.userId === m.id).map(b => b.blockedId) : []; },
      async blockedProfiles() { const ids = await this.blockList(); return ids.map(id => ({ id, nick: (user(id) || {}).nick || '(탈퇴)' })); },
      async blockAdd(id) { const m = needLogin(); if (id === m.id) throw new Error('나 자신은 차단할 수 없어요.'); if (!db().blocks.some(b => b.userId === m.id && b.blockedId === id)) db().blocks.push({ userId: m.id, blockedId: id }); X.save(); },
      async blockDel(id) { const m = needLogin(); X.db().blocks = db().blocks.filter(b => !(b.userId === m.id && b.blockedId === id)); X.save(); },

      async contentReport(kind, id, reason, note) {
        const m = act();
        if (db().reports.some(r => r.kind === kind && r.targetId === id && r.reporterId === m.id)) throw new Error('이미 신고했어요. 운영진이 확인할 거예요.');
        db().reports.push({ id: nid(), kind, targetId: id, reporterId: m.id, reporter: m.nick, reason, note: note || '', done: false, created: new Date().toISOString() }); X.save();
      },
      async contentReports(all) { needLogin(); return db().reports.filter(r => all || !r.done).slice().reverse(); },
      async reportDone(kind, id) { needLogin(); db().reports.forEach(r => { if (r.kind === kind && r.targetId === id) r.done = true; }); X.save(); },

      async inqSubmit(d) {
        const m = needLogin(); const title = String(d.title || '').trim(), body = String(d.body || '').trim();
        if (!title || title.length > 60) throw new Error('제목은 1~60자로 써 주세요.');
        if (!body || body.length > 3000) throw new Error('내용은 1~3000자로 써 주세요.');
        db().inquiries.push({ id: nid(), userId: m.id, nick: m.nick, category: d.category || '문의', title, body, reply: '', status: 'open', created: new Date().toISOString(), replied: null }); X.save();
      },
      async inqMine() { const m = needLogin(); return db().inquiries.filter(q => q.userId === m.id).slice().reverse(); },
      async inqAll() { needLogin(); return db().inquiries.slice().reverse(); },
      async inqReply(id, d) {
        const q = db().inquiries.find(x => x.id === id); if (!q) return;
        if (d.reply != null) { q.reply = String(d.reply).trim(); q.replied = new Date().toISOString(); if (q.status === 'open') q.status = 'answered'; notify(q.userId, 'inquiry', '운영진', `문의 「${q.title.slice(0, 30)}」에 답변이 달렸어요.`, '#/inquiry'); }
        if (d.status) q.status = d.status; X.save();
      },
      async inqDelete(id) { X.db().inquiries = db().inquiries.filter(q => q.id !== id); X.save(); },

      async setSuspension(uid, days, reason) {
        const u = user(uid); if (!u) return; if (u.role !== 'user') throw new Error('운영진은 정지할 수 없어요.');
        u.suspendedUntil = days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null; u.suspendReason = days > 0 ? reason || '' : '';
        if (days > 0) notify(uid, 'system', '운영진', `이용이 ${days}일 정지됐어요. 이유: ${reason || ''}`, '#/me'); X.save();
      },
      async adjustPoints(uid, delta, reason) { addPoints(uid, delta, 'staff', reason); notify(uid, 'system', '운영진', `포인트 ${delta > 0 ? '+' : ''}${delta}P: ${reason || ''}`, '#/me'); X.save(); },
      async memberList() { return X.db().users.map(u => ({ id: u.id, nick: u.nick, role: u.role, points: u.points || 0, exp: u.exp || 0, suspendedUntil: u.suspendedUntil || null, suspendReason: u.suspendReason || '', created: u.created })); }
    });
  }

  /* ====================== Supabase ====================== */
  function supa() {
    const sb = X.sb, must = X.must;
    const me = () => X.me();
    const err = e => { const m = (e && e.message) || ''; if (/relation .* does not exist|schema cache|function .* does not exist/i.test(m)) return new Error('커뮤니티 기능이 아직 준비되지 않았어요. (v22_community.sql 실행 필요)'); return new Error(X.authMsg(m)); };
    const ok = r => { if (r.error) throw err(r.error); return r.data; };
    const PCOLS = 'id,nick,role,points,exp,title,name_color';

    return Object.assign(common, {
      async profileMap() {
        const r = await sb.from('profiles').select(PCOLS);
        const m = new Map(); (r.data || []).forEach(x => m.set(x.id, { id: x.id, nick: x.nick, role: x.role, points: x.points || 0, exp: x.exp || 0, title: x.title || '', nameColor: x.name_color || '' })); return m;
      },
      async getProfile(nick) {
        const p = ok(await sb.from('profiles').select(PCOLS + ',avatar,bio,created_at,suspended_until').ilike('nick', String(nick || '').replace(/[%_\\]/g, '\\$&')).maybeSingle());
        if (!p) return null;
        let stats = { posts: 0, comments: 0, checkins: 0 };
        try { stats = ok(await sb.rpc('member_stats', { uid: p.id })) || stats; } catch (e) {}
        return { id: p.id, nick: p.nick, role: p.role, points: p.points || 0, exp: p.exp || 0, title: p.title || '', nameColor: p.name_color || '', avatar: p.avatar || '', bio: p.bio || '', joined: p.created_at, suspendedUntil: p.suspended_until, stats };
      },
      async saveBio(text) { const m = needLogin(); text = String(text || ''); if (text.length > BIO_MAX) throw new Error(`자기소개는 ${BIO_MAX}자까지 쓸 수 있어요.`); ok(await sb.from('profiles').update({ bio: text }).eq('id', m.id)); },
      async saveAvatar(url) { const m = needLogin(); if (!okAvatar(url)) throw new Error('사진 형식이 올바르지 않거나 너무 커요.'); ok(await sb.from('profiles').update({ avatar: url }).eq('id', m.id)); await X.loadMe(); },
      async clearAvatar(uid) { const m = needLogin(); ok(await sb.from('profiles').update({ avatar: '' }).eq('id', uid || m.id)); await X.loadMe(); },
      async clearBio(uid) { needLogin(); ok(await sb.from('profiles').update({ bio: '' }).eq('id', uid)); },
      async pointLog(limit = 30) {
        const m = needLogin();
        return ok(await sb.from('point_log').select('delta,reason,ref,created_at').eq('user_id', m.id).order('created_at', { ascending: false }).limit(limit)).map(x => ({ delta: x.delta, reason: x.reason, ref: x.ref, created: x.created_at }));
      },

      async checkInStatus() {
        const m = needLogin(); const today = kstDay(), yest = kstDay(new Date(Date.now() - 864e5)), first = today.slice(0, 8) + '01';
        const rows = ok(await sb.from('checkins').select('day,streak').eq('user_id', m.id).gte('day', yest < first ? yest : first).order('day', { ascending: true }));
        const last = rows[rows.length - 1];
        return { done: !!last && last.day === today, streak: last && (last.day === today || last.day === yest) ? last.streak : 0, days: rows.map(x => x.day) };
      },
      async checkIn() { needLogin(); const d = ok(await sb.rpc('check_in')); await X.loadMe(); return { already: !!d.already, streak: d.streak || 1, points: d.points || 0 }; },

      async listShop() {
        const m = me();
        const [s, inv] = await Promise.all([sb.from('shop_items').select('*').order('sort'), m ? sb.from('inventory').select('item_id').eq('user_id', m.id) : Promise.resolve({ data: [] })]);
        const mine = new Set((inv.data || []).map(x => x.item_id));
        return { points: m ? m.points || 0 : 0, items: ok(s).filter(r => r.active || mine.has(r.id)).map(r => ({ id: r.id, kind: r.kind, name: r.name, desc: r.description, value: r.value, price: r.price, owned: mine.has(r.id),
          equipped: !!m && ((r.kind === 'title' && m.title === r.value) || (r.kind === 'color' && m.nameColor === r.value)) })) };
      },
      async buyItem(id) { needLogin(); ok(await sb.rpc('buy_item', { item: id })); await X.loadMe(); },
      async equipItem(id) { needLogin(); ok(await sb.rpc('equip_item', { item: id })); await X.loadMe(); },
      async clearTitle(what) { needLogin(); ok(await sb.rpc('clear_title', { what: what || 'title' })); await X.loadMe(); },

      async notifList() {
        const m = needLogin();
        return ok(await sb.from('notifications').select('*').eq('user_id', m.id).order('id', { ascending: false }).limit(100))
          .map(n => ({ id: n.id, kind: n.kind, actor: n.actor_nick, text: n.text, link: n.link, read: n.read, created: n.created_at }));
      },
      async notifRead(id) { const m = needLogin(); let q = sb.from('notifications').update({ read: true }).eq('user_id', m.id).eq('read', false); if (id) q = q.eq('id', id); ok(await q); },
      async notifClear() { const m = needLogin(); ok(await sb.from('notifications').delete().eq('user_id', m.id)); },
      async notifPrefsGet() {
        const def = { comment: true, reply: true, dm: true, inquiry: true, market: true }; const m = me(); if (!m) return def;
        const r = await sb.from('profiles').select('notif_prefs').eq('id', m.id).maybeSingle(); return Object.assign(def, (r.data && r.data.notif_prefs) || {});
      },
      async notifPrefsSet(p) { const m = needLogin(); ok(await sb.from('profiles').update({ notif_prefs: p || {} }).eq('id', m.id)); },
      async unreadCounts() {
        const m = me(); if (!m) return { notif: 0, dm: 0 };
        const [a, b] = await Promise.all([
          sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', m.id).eq('read', false).neq('kind', 'dm'),
          sb.from('dms').select('id', { count: 'exact', head: true }).eq('to_id', m.id).is('read_at', null).eq('del_to', false)]);
        return { notif: a.count || 0, dm: b.count || 0 };
      },

      async dmSend(toNick, body) { needLogin(); ok(await sb.rpc('dm_send', { to_nick: String(toNick || '').trim(), body: String(body || '') })); },
      async dmAll() {
        const m = needLogin();
        return ok(await sb.from('dms').select('*').or(`from_id.eq.${m.id},to_id.eq.${m.id}`).order('id', { ascending: true }).limit(1000))
          .map(d => ({ id: d.id, fromId: d.from_id, toId: d.to_id, fromNick: d.from_nick, toNick: d.to_nick, body: d.body, readAt: d.read_at, created: d.created_at,
            mine: d.from_id === m.id, other: d.from_id === m.id ? d.to_nick : d.from_nick, otherId: d.from_id === m.id ? d.to_id : d.from_id }));
      },
      async dmRead(otherId) {
        const m = needLogin(); if (!otherId) return;
        ok(await sb.rpc('dm_read', { other: otherId }));
        await sb.from('notifications').update({ read: true }).eq('user_id', m.id).eq('kind', 'dm').eq('read', false);
      },
      async dmDelete(id) { needLogin(); ok(await sb.rpc('dm_delete', { p_id: id })); },

      async bookmarkIds() { const m = needLogin(); return ok(await sb.from('bookmarks').select('post_id').eq('user_id', m.id).order('created_at', { ascending: false })).map(x => x.post_id); },
      async toggleBookmark(id) {
        const m = needLogin(); id = String(id);
        const ex = ok(await sb.from('bookmarks').select('post_id').eq('user_id', m.id).eq('post_id', id));
        if (ex.length) { ok(await sb.from('bookmarks').delete().eq('user_id', m.id).eq('post_id', id)); return false; }
        ok(await sb.from('bookmarks').insert({ user_id: m.id, post_id: id })); return true;
      },

      async blockList() { const m = me(); if (!m) return []; const r = await sb.from('blocks').select('blocked_id').eq('user_id', m.id); return (r.data || []).map(x => x.blocked_id); },
      async blockedProfiles() {
        const ids = await this.blockList(); if (!ids.length) return [];
        const r = await sb.from('profiles').select('id,nick').in('id', ids); const nm = new Map((r.data || []).map(x => [x.id, x.nick]));
        return ids.map(id => ({ id, nick: nm.get(id) || '(탈퇴)' }));
      },
      async blockAdd(id) { const m = needLogin(); if (id === m.id) throw new Error('나 자신은 차단할 수 없어요.'); const r = await sb.from('blocks').insert({ user_id: m.id, blocked_id: id }); if (r.error && !/duplicate/i.test(r.error.message)) throw err(r.error); },
      async blockDel(id) { const m = needLogin(); ok(await sb.from('blocks').delete().eq('user_id', m.id).eq('blocked_id', id)); },

      async contentReport(kind, id, reason, note) { needLogin(); ok(await sb.rpc('content_report', { p_kind: kind, p_id: String(id), p_reason: reason, p_note: note || '' })); },
      async contentReports(all) {
        let q = sb.from('content_reports').select('*').order('created_at', { ascending: false }).limit(300); if (!all) q = q.eq('done', false);
        return ok(await q).map(r => ({ id: r.id, kind: r.kind, targetId: r.target_id, reporter: r.reporter_nick, reason: r.reason, note: r.note, done: r.done, created: r.created_at }));
      },
      async reportDone(kind, id) { ok(await sb.from('content_reports').update({ done: true }).eq('kind', kind).eq('target_id', String(id))); },

      async inqSubmit(d) { const m = needLogin(); ok(await sb.from('inquiries').insert({ user_id: m.id, category: d.category || '문의', title: String(d.title || ''), body: String(d.body || '') })); },
      async inqMine() { const m = needLogin(); return ok(await sb.from('inquiries').select('*').eq('user_id', m.id).order('created_at', { ascending: false })).map(inqOut); },
      async inqAll() { return ok(await sb.from('inquiries').select('*').order('created_at', { ascending: false }).limit(300)).map(inqOut); },
      async inqReply(id, d) { const patch = {}; if (d.reply != null) patch.reply = String(d.reply).trim(); if (d.status) patch.status = d.status; ok(await sb.from('inquiries').update(patch).eq('id', id)); },
      async inqDelete(id) { ok(await sb.from('inquiries').delete().eq('id', id)); },

      async setSuspension(uid, days, reason) { ok(await sb.rpc('set_suspension', { p_uid: uid, p_days: days | 0, p_reason: reason || '' })); },
      async adjustPoints(uid, delta, reason) { ok(await sb.rpc('staff_adjust_points', { p_uid: uid, p_delta: delta | 0, p_reason: reason || '' })); },
      async memberList() {
        return ok(await sb.from('profiles').select('id,nick,role,points,exp,suspended_until,suspend_reason,created_at').order('created_at', { ascending: false }))
          .map(u => ({ id: u.id, nick: u.nick, role: u.role, points: u.points || 0, exp: u.exp || 0, suspendedUntil: u.suspended_until, suspendReason: u.suspend_reason || '', created: u.created_at }));
      }
    });
    function inqOut(q) { return { id: q.id, userId: q.user_id, nick: q.nick, category: q.category, title: q.title, body: q.body, reply: q.reply, status: q.status, created: q.created_at, replied: q.replied_at }; }
  }

  Object.assign(A, A.mode === 'supabase' ? supa() : local());

  /* 내 정보(포인트·칭호) 다시 읽기 */
  A.refresh = async () => { if (A.mode === 'supabase') await X.loadMe(); else { const m = X.me(); const u = m && X.userById(m.id); if (u) X.setMe(u); } return A.me(); };

  /* 차단한 회원의 글·댓글은 목록에서 빼요 (운영진 화면은 opt.all 로 모두) */
  const _lp = A.listPosts, _lc = A.listComments;
  A.listPosts = async opt => {
    const [l, bl] = await Promise.all([_lp.call(A, opt), A.blockList().catch(() => [])]);
    if (!bl.length || (opt && opt.all)) return l;
    const s = new Set(bl); return l.filter(p => !s.has(p.authorId));
  };
  A.listComments = async target => {
    const [l, bl] = await Promise.all([_lc.call(A, target), A.blockList().catch(() => [])]);
    if (!bl.length) return l;
    const s = new Set(bl); return l.filter(c => !s.has(c.userId));
  };
})();
