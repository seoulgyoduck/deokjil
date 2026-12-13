/* ==========================================================
   api_stamp.js — 🚉 역 스탬프 랠리 데이터 (v50_stamp.sql, window.API 에 더해요)
   로컬 데모 모드(localStorage)와 Supabase 모드를 같은 모양으로 제공해요.
   규칙(서버와 같게): 역 300m 안(좌표 어림 역 800m) + 위치 오차(최대 150m 더함), 오차 500m 넘으면 거절,
   바로 전 도장에서 시속 300km 넘으면 거절, 하루 20역·한 시간 8역, 새 역 +3P, 완주 보너스 max(30, 역 수×3)P.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API;
  if (!A || !A._x) return;
  const X = A._x;
  const me = () => X.me();
  const needLogin = () => { const m = me(); if (!m || !A.isMember()) throw new Error('로그인한 회원만 할 수 있어요.'); return m; };
  const RULES = { R: 300, R_APPROX: 800, ACC_MAX: 500, ACC_ADD: 150, SPEED: 300, DAY: 20, HOUR: 8, PT: 3 };
  const meters = (a1, o1, a2, o2) => { const r = Math.PI / 180, dl = (a2 - a1) * r, dn = (o2 - o1) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dn / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
  let ST = null;
  const stations = () => ST || (ST = fetch('data/stamp-stations.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('역 목록을 불러오지 못했어요.'); return r.json(); })
    .then(d => d.stations).catch(e => { ST = null; throw e; }));
  function nearOf(list, lat, lng, acc) {
    return list.filter(s => Math.abs(s.lat - lat) < 0.05 && Math.abs(s.lng - lng) < 0.06)
      .map(s => { const d = Math.round(meters(lat, lng, s.lat, s.lng)); return { id: s.id, name: s.name, lines: s.lines, dist: d, ok: d <= (s.approx ? RULES.R_APPROX : RULES.R) + Math.min(Math.max(acc, 0), RULES.ACC_ADD) }; })
      .sort((a, b) => a.dist - b.dist).slice(0, 5);
  }
  const kst0 = () => { const n = new Date(Date.now() + 9 * 36e5); n.setUTCHours(0, 0, 0, 0); return n.getTime() - 9 * 36e5; };

  /* ====================== 로컬 데모 ====================== */
  function local() {
    const db = () => { const d = X.db(); ['stampVisits', 'stampBadges', 'stampBans', 'pointLog', 'notifs'].forEach(k => { d[k] = d[k] || []; }); return d; };
    const isAdm = () => { const m = me(); return !!m && m.role === 'admin'; };
    const needAdm = () => { if (!isAdm()) throw new Error('운영진만 할 수 있어요.'); };
    function addPoints(uid, delta, reason, ref) {
      const u = X.userById(uid); if (!u || !delta) return;
      u.points = Math.max(0, (u.points || 0) + delta); u.exp = Math.max(0, (u.exp || 0) + delta);
      db().pointLog.push({ userId: uid, delta, reason, ref: ref || '', created: new Date().toISOString() });
      if (me() && me().id === uid) X.setMe(u);
    }
    const notify = (uid, text) => db().notifs.push({ id: X.uid(), userId: uid, kind: 'system', actor: '운영진', text, link: '#/stamp', read: false, created: new Date().toISOString() });
    const act = () => { const m = needLogin(); const u = X.userById(m.id); if (u && u.suspendedUntil && new Date(u.suspendedUntil) > new Date()) throw new Error('이용이 정지된 계정이에요.');
      if (db().stampBans.some(b => b.userId === m.id)) throw new Error('스탬프 랠리를 이용할 수 없는 계정이에요. 문의 게시판으로 알려 주세요.'); return m; };
    const nickOf = id => (X.userById(id) || {}).nick || '';
    const lineTotal = async l => (await stations()).filter(s => s.lines.includes(l)).length;
    const lineMine = async (uid, l) => { const L = await stations(), set = new Set(L.filter(s => s.lines.includes(l)).map(s => s.id)); return db().stampVisits.filter(v => v.userId === uid && set.has(v.station)).length; };
    return {
      async stampTake(lat, lng, acc, station) {
        const m = act();
        if (!(lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132)) throw new Error('위치를 확인하지 못했어요.');
        if (acc == null || acc > RULES.ACC_MAX) return { ok: false, why: 'acc', msg: `위치 오차가 너무 커요(${Math.round(acc)}m). 출구 근처나 지상에서 다시 해 주세요.` };
        const near = nearOf(await stations(), lat, lng, acc), okList = near.filter(x => x.ok);
        const st = okList.find(x => !station || x.id === station);
        if (!st) return { ok: false, why: 'far', near, msg: near.length ? `가장 가까운 역은 ${near[0].name}역(${near[0].dist}m)이에요. 역 300m 안에서 찍어 주세요.` : '근처에 스탬프 랠리 역이 없어요. (수도권 전철역만 있어요)' };
        if (!station && okList.length > 1) return { ok: false, why: 'choose', near, msg: '어느 역에서 찍을까요?' };
        const V = db().stampVisits, mine = V.filter(v => v.userId === m.id);
        if (mine.some(v => v.station === st.id)) return { ok: true, already: true, station: st.id, name: st.name, lines: st.lines };
        if (mine.filter(v => new Date(v.at).getTime() >= kst0()).length >= RULES.DAY) throw new Error('오늘은 20역까지 찍을 수 있어요. 내일 또 만나요!');
        if (mine.filter(v => Date.now() - new Date(v.at).getTime() < 36e5).length >= RULES.HOUR) throw new Error('한 시간에 8역까지 찍을 수 있어요. 조금 뒤에 다시 해 주세요.');
        const last = mine.slice().sort((a, b) => new Date(b.at) - new Date(a.at))[0];
        if (last) {
          const ls = (await stations()).find(s => s.id === last.station);
          const h = Math.max((Date.now() - new Date(last.at).getTime()) / 36e5, 1 / 60);
          if (ls && meters(ls.lat, ls.lng, lat, lng) / 1000 / h > RULES.SPEED) throw new Error(`바로 전 도장(${ls.name}역)에서 너무 빨리 왔어요. 조금 뒤에 다시 해 주세요.`);
        }
        const flag = acc < 1 || (Math.round(lat * 1e4) / 1e4 === lat && Math.round(lng * 1e4) / 1e4 === lng) ? 'suspect' : '';
        const seq = V.filter(v => v.station === st.id).length + 1, at = new Date().toISOString();
        V.push({ userId: m.id, station: st.id, at, seq, dist: st.dist, acc: Math.round(acc), flag });
        addPoints(m.id, RULES.PT, 'stamp', 'stamp:' + st.id);
        const completed = [];
        for (const l of st.lines) if (await lineMine(m.id, l) >= await lineTotal(l)) completed.push(l);
        X.save();
        return { ok: true, station: st.id, name: st.name, lines: st.lines, seq, at, points: RULES.PT, completed };
      },
      async stampMy() {
        const m = me(); if (!m) return { visits: [], badges: [], today: 0, guest: true };
        const mine = db().stampVisits.filter(v => v.userId === m.id);
        return { visits: mine.map(v => ({ station: v.station, at: v.at, seq: v.seq })), badges: db().stampBadges.filter(b => b.userId === m.id).map(b => ({ line: b.line, status: b.status, note: b.note || '', reward: b.reward || 0, at: b.at, decided: b.decided || null })),
          today: mine.filter(v => new Date(v.at).getTime() >= kst0()).length, banned: db().stampBans.some(b => b.userId === m.id) };
      },
      async stampOf(nick) {
        const u = (X.db().users || []).find(x => x.nick === nick); if (!u) return null;
        return { userId: u.id, nick: u.nick, visits: db().stampVisits.filter(v => v.userId === u.id).map(v => ({ station: v.station, at: v.at.slice(0, 10), seq: v.seq })),
          badges: db().stampBadges.filter(b => b.userId === u.id && b.status === 'ok').map(b => ({ line: b.line, status: 'ok' })) };
      },
      async stampRanking() {
        const map = new Map(), m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
        const banned = new Set(db().stampBans.map(b => b.userId));
        db().stampVisits.forEach(v => { if (banned.has(v.userId)) return; const r = map.get(v.userId) || { userId: v.userId, nick: nickOf(v.userId), stations: 0, month: 0, lines: 0 }; r.stations++; if (new Date(v.at) >= m0) r.month++; map.set(v.userId, r); });
        map.forEach(r => { r.lines = db().stampBadges.filter(b => b.userId === r.userId && b.status === 'ok').length; });
        return [...map.values()].filter(r => r.nick).sort((a, b) => b.stations - a.stations || b.month - a.month).slice(0, 100);
      },
      async stampHolders() { const map = new Map(); db().stampBadges.filter(b => b.status === 'ok').forEach(b => { (map.get(b.userId) || map.set(b.userId, []).get(b.userId)).push(b.line); }); return [...map].map(([userId, lines]) => ({ userId, lines })); },
      async stampClaim(line, photo, lat, lng, acc) {
        const m = act(), tot = await lineTotal(line); if (!tot) throw new Error('없는 노선이에요.');
        const mine = await lineMine(m.id, line); if (mine < tot) throw new Error(`${line}의 역을 아직 다 찍지 않았어요. (${mine}/${tot})`);
        const B = db().stampBadges, b = B.find(x => x.userId === m.id && x.line === line);
        if (b && (b.status === 'ok' || b.status === 'pending')) throw new Error('이미 신청했어요.');
        if (!photo) throw new Error('사진을 다시 올려 주세요.');
        if (acc == null || acc > RULES.ACC_MAX) throw new Error('위치 오차가 너무 커요. 지상이나 출구 근처에서 다시 해 주세요.');
        const st = nearOf(await stations(), lat, lng, acc).find(x => x.ok && x.lines.includes(line));
        if (!st) throw new Error(`${line} 역 근처에서 신청해 주세요. (열차가 들어오는 모습을 그 자리에서 찍어요)`);
        const row = { userId: m.id, line, status: 'pending', photo, station: st.id, dist: st.dist, at: new Date().toISOString(), note: '', reward: 0, decided: null };
        if (b) Object.assign(b, row); else B.push(row); X.save(); return { ok: true, station: st.id };
      },
      async stampAdmin() {
        needAdm(); const d = db(), nk = r => Object.assign({ nick: nickOf(r.userId) }, r);
        return { claims: d.stampBadges.map(nk).sort((a, b) => (b.status === 'pending') - (a.status === 'pending') || new Date(b.at) - new Date(a.at)),
          suspect: d.stampVisits.filter(v => v.flag).map(nk).reverse().slice(0, 200), recent: d.stampVisits.map(nk).reverse().slice(0, 100),
          bans: d.stampBans.map(nk), stats: { visits: d.stampVisits.length, people: new Set(d.stampVisits.map(v => v.userId)).size, today: d.stampVisits.filter(v => new Date(v.at).getTime() >= kst0()).length } };
      },
      async stampAdminUser(uid) { needAdm(); return db().stampVisits.filter(v => v.userId === uid).slice().sort((a, b) => new Date(a.at) - new Date(b.at)).map(v => ({ station: v.station, at: v.at, dist: v.dist, acc: v.acc, flag: v.flag })); },
      async stampReview(uid, line, ok, note) {
        needAdm(); const b = db().stampBadges.find(x => x.userId === uid && x.line === line);
        if (!b) throw new Error('신청을 찾을 수 없어요.'); if (b.status === 'ok') throw new Error('이미 승인했어요.');
        const give = ok ? Math.max(30, (await lineTotal(line)) * 3) : 0;
        if (give) addPoints(uid, give, 'stamp', 'stamp-line:' + line);
        Object.assign(b, { status: ok ? 'ok' : 'no', note: String(note || '').slice(0, 200), reward: give, decided: new Date().toISOString() });
        notify(uid, ok ? `🚉 ${line} 완주 배지를 받았어요! +${give}P` : `🚉 ${line} 완주 신청이 반려됐어요. ${note || ''}`); X.save(); return { ok: true, reward: give };
      },
      async stampWipe(uid, station, ban, reason) {
        needAdm(); const d = db();
        if (station) { const n = d.stampVisits.length; d.stampVisits = d.stampVisits.filter(v => !(v.userId === uid && v.station === station)); if (d.stampVisits.length < n) addPoints(uid, -RULES.PT, 'stamp', 'stamp-del:' + station); X.save(); return { ok: true, removed: n - d.stampVisits.length }; }
        const back = d.pointLog.filter(p => p.userId === uid && p.reason === 'stamp').reduce((a, p) => a + p.delta, 0);
        const n = d.stampVisits.filter(v => v.userId === uid).length;
        d.stampVisits = d.stampVisits.filter(v => v.userId !== uid); d.stampBadges = d.stampBadges.filter(b => b.userId !== uid);
        if (back > 0) addPoints(uid, -back, 'stamp', 'stamp-wipe');
        if (ban) { d.stampBans = d.stampBans.filter(b => b.userId !== uid); d.stampBans.push({ userId: uid, reason: String(reason || '').slice(0, 200), at: new Date().toISOString() }); }
        notify(uid, `🚉 스탬프 랠리 기록이 운영진 확인으로 지워졌어요. ${reason || ''}`); X.save(); return { ok: true, removed: n, points: back };
      },
      async stampUnban(uid) { needAdm(); db().stampBans = db().stampBans.filter(b => b.userId !== uid); X.save(); }
    };
  }

  /* ====================== Supabase ====================== */
  function supa() {
    const sb = X.sb;
    const ok = r => { if (r.error) { const m = r.error.message || ''; if (/does not exist|schema cache/i.test(m)) throw new Error('스탬프 랠리가 아직 준비되지 않았어요. (v50_stamp.sql 실행 필요)'); throw new Error(X.authMsg(m)); } return r.data; };
    const vOut = v => ({ userId: v.userId, nick: v.nick || '', station: v.station, at: v.at, dist: v.dist, acc: v.acc, flag: v.flag || '' });
    return {
      async stampTake(lat, lng, acc, station) { needLogin(); const r = ok(await sb.rpc('stamp_take', { p_lat: lat, p_lng: lng, p_acc: acc, p_station: station || null })); if (r && r.ok && !r.already) await X.loadMe(); return r; },
      async stampMy() { if (!me()) return { visits: [], badges: [], today: 0, guest: true }; return ok(await sb.rpc('stamp_my')) || { visits: [], badges: [], today: 0 }; },
      async stampOf(nick) { return ok(await sb.rpc('stamp_of', { p_nick: nick })); },
      async stampRanking() { return (ok(await sb.rpc('stamp_ranking')) || []).map(r => ({ userId: r.user_id, nick: r.nick, stations: r.stations, month: r.month, lines: r.lines })); },
      async stampHolders() { return (ok(await sb.rpc('stamp_holders')) || []).map(r => ({ userId: r.user_id, lines: r.lines || [] })); },
      async stampClaim(line, photo, lat, lng, acc) { needLogin(); return ok(await sb.rpc('stamp_claim', { p_line: line, p_photo: photo, p_lat: lat, p_lng: lng, p_acc: acc })); },
      async stampAdmin() { const d = ok(await sb.rpc('stamp_admin')) || {}; d.suspect = (d.suspect || []).map(vOut); d.recent = (d.recent || []).map(vOut); return d; },
      async stampAdminUser(uid) { return ok(await sb.rpc('stamp_admin_user', { p_uid: uid })) || []; },
      async stampReview(uid, line, yes, note) { return ok(await sb.rpc('stamp_review', { p_uid: uid, p_line: line, p_ok: !!yes, p_note: note || '' })); },
      async stampWipe(uid, station, ban, reason) { return ok(await sb.rpc('stamp_wipe', { p_uid: uid, p_station: station || null, p_ban: !!ban, p_reason: reason || '' })); },
      async stampUnban(uid) { ok(await sb.rpc('stamp_unban', { p_uid: uid })); }
    };
  }

  Object.assign(A, A.mode === 'supabase' ? supa() : local());
  A.stampRules = RULES; A.stampStations = stations; A.stampNear = (list, lat, lng, acc) => nearOf(list, lat, lng, acc);
})();
