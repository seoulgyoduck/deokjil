/* ==========================================================
   api_qa.js — 질문 게시판 채택(v37_qna.sql) · 덕력 검정 시험(v38_exam.sql) 데이터 (window.API 에 더해요)
   로컬 데모 모드(localStorage)와 Supabase 모드를 같은 모양으로 제공해요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API;
  if (!A || !A._x) return;
  const X = A._x;
  const me = () => X.me();
  const needLogin = () => { const m = me(); if (!m || !A.isMember()) throw new Error('로그인한 회원만 할 수 있어요.'); return m; };
  const kstDay = d => new Date((d ? new Date(d).getTime() : Date.now()) + 9 * 36e5).toISOString().slice(0, 10);
  const PASS = { 3: 7, 2: 8, 1: 9 }, REWARD = { 3: 20, 2: 40, 1: 80 }, PER = 10, LIMIT = 600, DAILY = 3;
  const qnaOut = r => r && ({ postId: r.post_id ?? r.postId, askerId: r.asker_id ?? r.askerId, bounty: r.bounty || 0, acceptedComment: r.accepted_comment ?? r.acceptedComment ?? null,
    answererId: r.answerer_id ?? r.answererId ?? null, answerer: r.answerer_nick ?? r.answerer ?? '', reward: r.reward || 0, acceptedAt: r.accepted_at ?? r.acceptedAt ?? null });
  const certOut = r => r && ({ userId: r.user_id ?? r.userId, nick: r.nick || '', lv: r.lv, l3: r.l3_at ?? r.l3 ?? null, l2: r.l2_at ?? r.l2 ?? null, l1: r.l1_at ?? r.l1 ?? null });
  function cleanQ(d) {
    const opts = (d.opts || []).map(o => String(o || '').trim()).filter(Boolean);
    const v = { lv: +d.lv, q: String(d.q || '').trim(), opts, ans: +d.ans, explain: String(d.explain || '').trim(), active: d.active !== false };
    if (![1, 2, 3].includes(v.lv)) throw new Error('급(1~3)을 골라 주세요.');
    if (v.q.length < 2 || v.q.length > 300) throw new Error('문제는 2~300자로 써 주세요.');
    if (opts.length < 2 || opts.length > 5) throw new Error('보기는 2~5개로 적어 주세요.');
    if (!(v.ans >= 0 && v.ans < opts.length)) throw new Error('정답 번호를 확인해 주세요.');
    return v;
  }

  /* ====================== 로컬 데모 ====================== */
  function local() {
    const db = () => { const d = X.db(); ['qna', 'examQ', 'examAtt', 'examCerts', 'pointLog', 'notifs'].forEach(k => { d[k] = d[k] || []; }); return d; };
    function addPoints(uid, delta, reason, ref) {
      const u = X.userById(uid); if (!u || !delta) return;
      u.points = Math.max(0, (u.points || 0) + delta);
      if (reason !== 'shop') u.exp = Math.max(0, (u.exp || 0) + delta);
      db().pointLog.push({ userId: uid, delta, reason, ref: ref || '', created: new Date().toISOString() });
      if (me() && me().id === uid) X.setMe(u);
    }
    function notify(uid, kind, actor, text, link) {
      if (!uid || (me() && uid === me().id)) return;
      db().notifs.push({ id: X.uid(), userId: uid, kind, actor: actor || '', text: String(text || '').slice(0, 120), link: link || '', read: false, created: new Date().toISOString() });
    }
    const act = () => { const m = needLogin(); const u = X.userById(m.id); if (u && u.suspendedUntil && new Date(u.suspendedUntil) > new Date()) throw new Error('이용이 정지된 계정이에요.'); return u || m; };
    const qPost = id => { const p = X.db().posts.find(x => x.id === id); if (!p || p.board !== 'qna') throw new Error('질문 게시판 글이 아니에요.'); return p; };
    let seeding = null;
    const bank = async () => {
      if (db().examQ.length || db().examSeeded) return db().examQ;
      if (!seeding) seeding = fetch('data/exam-questions.json').then(r => r.json()).then(j => {
        if (!db().examQ.length) { let n = 1; db().examQ = (j.questions || []).map(q => Object.assign({ id: n++, active: true, explain: '' }, q)); db().examSeeded = true; X.save(); }
      }).catch(() => {});
      await seeding; return db().examQ;
    };
    return {
      async qnaGet(ids) { const s = new Set((ids || []).map(String)); return db().qna.filter(q => s.has(String(q.postId))).map(qnaOut); },
      async qnaOpen(postId, bounty) {
        const m = act(), p = qPost(postId), b = Math.trunc(+bounty || 0);
        if (p.authorId !== m.id) throw new Error('질문을 쓴 사람만 현상금을 걸 수 있어요.');
        if (b < 0 || b > 100) throw new Error('현상금은 0~100P 사이로 걸어 주세요.');
        let q = db().qna.find(x => x.postId === postId);
        if (q && q.acceptedAt) throw new Error('이미 채택이 끝난 질문이에요.');
        if (q && b < q.bounty) throw new Error(`현상금은 올릴 수만 있어요. (지금 ${q.bounty}P)`);
        const diff = b - (q ? q.bounty : 0);
        if ((m.points || 0) < diff) throw new Error(`포인트가 모자라요. (필요 ${diff}P, 가진 포인트 ${m.points || 0}P)`);
        if (!q) { q = { postId, askerId: m.id, bounty: 0, reward: 0, created: new Date().toISOString() }; db().qna.push(q); }
        q.bounty = b; if (diff > 0) addPoints(m.id, -diff, 'shop', 'qna:' + postId); X.save(); return qnaOut(q);
      },
      async qnaAccept(postId, commentId) {
        const m = act(), p = qPost(postId);
        if (p.authorId !== m.id) throw new Error('질문을 쓴 사람만 채택할 수 있어요.');
        let q = db().qna.find(x => x.postId === postId);
        if (!q) { q = { postId, askerId: m.id, bounty: 0, reward: 0, created: new Date().toISOString() }; db().qna.push(q); }
        if (q.acceptedAt) throw new Error('이미 채택한 질문이에요.');
        const c = X.db().comments.find(x => x.id === commentId && x.target === postId);
        if (!c || c.status !== 'ok') throw new Error('채택할 답변을 찾을 수 없어요.');
        if (!c.userId) throw new Error('회원 답변만 채택할 수 있어요.');
        if (c.userId === m.id) throw new Error('내 댓글은 채택할 수 없어요.');
        const give = 10 + q.bounty;
        Object.assign(q, { acceptedComment: c.id, answererId: c.userId, answerer: c.nick, reward: give, acceptedAt: new Date().toISOString() });
        addPoints(c.userId, give, 'qna', 'qna:' + postId); addPoints(m.id, 3, 'qna', 'qna-ask:' + postId);
        notify(c.userId, 'qna', p.author, `「${String(p.title).slice(0, 40)}」 질문에서 내 답변이 채택됐어요! +${give}P`, '#/post/' + postId);
        X.save(); return qnaOut(q);
      },
      async qnaRanking(days) {
        const since = days > 0 ? Date.now() - days * 864e5 : 0, map = new Map();
        db().qna.filter(q => q.answererId && new Date(q.acceptedAt).getTime() > since).forEach(q => {
          const r = map.get(q.answererId) || { userId: q.answererId, nick: (X.userById(q.answererId) || {}).nick || q.answerer, accepted: 0, points: 0 };
          r.accepted++; r.points += q.reward; map.set(q.answererId, r);
        });
        return [...map.values()].sort((a, b) => b.accepted - a.accepted || b.points - a.points).slice(0, 30);
      },

      async examCerts() { return db().examCerts.map(c => certOut(Object.assign({ nick: (X.userById(c.userId) || {}).nick || '' }, c))).filter(c => c.nick); },
      async examMy() {
        const m = me(); const Q = await bank(); const counts = {}; Q.filter(q => q.active).forEach(q => { counts[q.lv] = (counts[q.lv] || 0) + 1; });
        if (!m) return { cert: null, today: {}, recent: [], counts };
        const mine = db().examAtt.filter(a => a.userId === m.id), today = {};
        mine.filter(a => kstDay(a.started) === kstDay()).forEach(a => { today[a.lv] = (today[a.lv] || 0) + 1; });
        return { cert: certOut(db().examCerts.find(c => c.userId === m.id)), today, counts,
          recent: mine.filter(a => a.finished).slice(-10).reverse().map(a => ({ lv: a.lv, score: a.score, total: a.total, passed: a.passed, started: a.started })) };
      },
      async examStart(lv) {
        const m = act(); lv = +lv; if (![1, 2, 3].includes(lv)) throw new Error('급을 골라 주세요.');
        const c = db().examCerts.find(x => x.userId === m.id);
        if (lv < 3 && (!c || c.lv > lv + 1)) throw new Error(`${lv + 1}급에 먼저 합격해야 볼 수 있어요.`);
        const n = db().examAtt.filter(a => a.userId === m.id && a.lv === lv && kstDay(a.started) === kstDay()).length;
        if (n >= DAILY) throw new Error(`${lv}급 시험은 하루 ${DAILY}번까지 볼 수 있어요. 내일 다시 도전해 주세요!`);
        const pool = (await bank()).filter(q => q.lv === lv && q.active).sort(() => Math.random() - 0.5).slice(0, PER);
        if (pool.length < PER) throw new Error(`아직 ${lv}급 문제가 모자라요. 운영진이 문제를 더 넣으면 열려요.`);
        const a = { id: X.uid(), userId: m.id, lv, qids: pool.map(q => q.id), started: new Date().toISOString() };
        db().examAtt.push(a); X.save();
        return { id: a.id, lv, limit: LIMIT, left: DAILY - 1 - n, questions: pool.map(q => ({ id: q.id, q: q.q, opts: q.opts })) };
      },
      async examSubmit(id, answers) {
        const m = act(), a = db().examAtt.find(x => x.id === id && x.userId === m.id);
        if (!a) throw new Error('시험을 찾을 수 없어요.'); if (a.finished) throw new Error('이미 제출한 시험이에요.');
        const Q = await bank(), qs = a.qids.map(i => Q.find(q => q.id === i)).filter(Boolean);
        const score = qs.filter((q, i) => answers[i] != null && +answers[i] === q.ans).length, need = PASS[a.lv];
        const late = Date.now() > new Date(a.started).getTime() + (LIMIT + 60) * 1000, passed = score >= need && !late;
        Object.assign(a, { finished: new Date().toISOString(), score, total: qs.length, passed });
        let reward = 0, first = false;
        if (passed) {
          let c = db().examCerts.find(x => x.userId === m.id);
          if (!c) { c = { userId: m.id, lv: a.lv }; db().examCerts.push(c); }
          first = !c['l' + a.lv]; if (first) c['l' + a.lv] = a.finished; c.lv = Math.min(c.lv, a.lv);
          if (first) { reward = REWARD[a.lv]; addPoints(m.id, reward, 'exam', 'exam:' + a.lv); }
        }
        X.save();
        return { score, total: qs.length, need, passed, late, reward, first, review: qs.map((q, i) => ({ id: q.id, q: q.q, opts: q.opts, ans: q.ans, pick: answers[i] ?? null, explain: q.explain })) };
      },
      /* 운영진: 문제 관리 */
      async examQList() { const m = me(); if (!m || m.role !== 'admin') throw new Error('운영진만 볼 수 있어요.'); return (await bank()).slice(); },
      async examQSave(d) {
        const m = me(); if (!m || m.role !== 'admin') throw new Error('운영진만 고칠 수 있어요.'); const v = cleanQ(d); await bank();
        if (d.id) { const q = db().examQ.find(x => x.id === d.id); if (!q) throw new Error('문제를 찾을 수 없어요.'); Object.assign(q, v); X.save(); return q; }
        const q = Object.assign({ id: db().examQ.reduce((a, x) => Math.max(a, x.id), 0) + 1, created: new Date().toISOString() }, v); db().examQ.push(q); X.save(); return q;
      },
      async examQDelete(id) { const m = me(); if (!m || m.role !== 'admin') throw new Error('운영진만 지울 수 있어요.'); db().examQ = db().examQ.filter(x => x.id !== id); X.save(); },
      async examQImport(list) { let n = 0; for (const d of list) { await this.examQSave(Object.assign({}, d, { id: undefined })); n++; } return n; }
    };
  }

  /* ====================== Supabase ====================== */
  function supa() {
    const sb = X.sb;
    const err = (e, file) => { const m = (e && e.message) || ''; if (/relation .* does not exist|schema cache|function .* does not exist/i.test(m)) return new Error(`이 기능은 아직 준비되지 않았어요. (${file} 실행 필요)`); return new Error(X.authMsg(m)); };
    const okQ = r => { if (r.error) throw err(r.error, 'v37_qna.sql'); return r.data; };
    const okE = r => { if (r.error) throw err(r.error, 'v38_exam.sql'); return r.data; };
    const one = d => Array.isArray(d) ? d[0] : d;
    return {
      async qnaGet(ids) { ids = (ids || []).filter(Boolean); if (!ids.length) return []; return okQ(await sb.from('qna').select('*').in('post_id', ids.slice(0, 200))).map(qnaOut); },
      async qnaOpen(postId, bounty) { needLogin(); const r = qnaOut(one(okQ(await sb.rpc('qna_open', { p_post: postId, p_bounty: Math.trunc(+bounty || 0) })))); await X.loadMe(); return r; },
      async qnaAccept(postId, commentId) { needLogin(); const r = qnaOut(one(okQ(await sb.rpc('qna_accept', { p_post: postId, p_comment: commentId })))); await X.loadMe(); return r; },
      async qnaRanking(days) { return okQ(await sb.rpc('qna_ranking', { p_days: days || 0 })).map(r => ({ userId: r.user_id, nick: r.nick, accepted: r.accepted, points: r.points })); },

      async examCerts() { return okE(await sb.rpc('exam_holders')).map(certOut); },
      async examMy() {
        if (!me()) { const c = {}; return { cert: null, today: {}, recent: [], counts: c, guest: true }; }
        const d = okE(await sb.rpc('exam_my')) || {};
        return { cert: certOut(d.cert), today: d.today || {}, counts: d.counts || {}, recent: (d.recent || []).map(r => ({ lv: r.lv, score: r.score, total: r.total, passed: r.passed, started: r.started_at })) };
      },
      async examStart(lv) { needLogin(); return okE(await sb.rpc('exam_start', { p_lv: +lv })); },
      async examSubmit(id, answers) { needLogin(); const r = okE(await sb.rpc('exam_submit', { p_id: id, p_answers: answers.map(x => x == null ? null : +x) })); if (r && r.reward) await X.loadMe(); return r; },
      async examQList() { return okE(await sb.from('exam_questions').select('*').order('lv', { ascending: false }).order('id')); },
      async examQSave(d) {
        const v = cleanQ(d);
        if (d.id) return okE(await sb.from('exam_questions').update(v).eq('id', d.id).select().single());
        return okE(await sb.from('exam_questions').insert(v).select().single());
      },
      async examQDelete(id) { okE(await sb.from('exam_questions').delete().eq('id', id)); },
      async examQImport(list) { const rows = list.map(cleanQ); for (let i = 0; i < rows.length; i += 100) okE(await sb.from('exam_questions').insert(rows.slice(i, i + 100))); return rows.length; }
    };
  }

  Object.assign(A, A.mode === 'supabase' ? supa() : local());
  A.examRules = { PASS, REWARD, PER, LIMIT, DAILY };
})();
