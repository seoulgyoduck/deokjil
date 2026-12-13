/* ==========================================================
   admin_community.js — 관리자 센터의 커뮤니티 관리
   🚨 신고(#/reports) · 📮 문의(#/inquiries) · 🛒 장터(#/market) · 회원 화면의 포인트 조정·이용 정지
   admin.js 가 AdminCommunity.view(이름, main) 로 불러요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, C = window.SITE_CONFIG, K = window.Common;
  const { esc, fmtDate, fmtShort, openWin, alertBox, confirmBox, askText } = K;
  const KIND = { post: '📝 글', comment: '💬 댓글', user: '👤 회원', market: '🛒 장터', formation: '🚇 편성제보', stamp: '🚉 스탬프' };
  const busy = async (b, fn) => { b.disabled = true; try { await fn(); } finally { b.disabled = false; } };
  const fail = e => alertBox(e.message || e, '오류', '⚠️');

  /* ---------- 신고 ---------- */
  async function viewReports(main, all) {
    const [reps, posts, users] = await Promise.all([A.contentReports(all), A.listPosts({ all: true }), A.memberList().catch(() => [])]);
    const groups = new Map();
    reps.forEach(r => { const k = r.kind + ':' + r.targetId; if (!groups.has(k)) groups.set(k, { kind: r.kind, id: r.targetId, done: r.done, list: [] }); groups.get(k).list.push(r); });
    const target = g => {
      if (g.kind === 'post') { const p = posts.find(x => String(x.id) === String(g.id)); return p ? `<a href="main.html#/post/${esc(p.id)}" target="_blank" rel="noopener">${esc(p.title)}</a> <small>(${esc(p.author)})</small>` : '<small>(지워진 글)</small>'; }
      if (g.kind === 'user') { const u = users.find(x => x.id === g.id); return u ? `<a href="main.html#/user/${encodeURIComponent(u.nick)}" target="_blank" rel="noopener">${esc(u.nick)}</a>` : '<small>(탈퇴한 회원)</small>'; }
      if (g.kind === 'stamp') { const u = users.find(x => x.id === g.id); return `<small>스탬프 도장판</small> ${u ? `<a href="main.html#/stamp/u/${encodeURIComponent(u.nick)}" target="_blank" rel="noopener">${esc(u.nick)}</a> · ` : ''}<a href="#/stamps/${esc(g.id)}">🚉 기록 보기</a>`; }
      if (g.kind === 'formation') return `<small>편성제보 #${esc(g.id)}</small> <a href="main.html#/metro" target="_blank" rel="noopener">지하철 실시간</a>`;
      if (g.kind === 'market') return `<a href="main.html#/market/${esc(g.id)}" target="_blank" rel="noopener">판매글 보기</a>`;
      return `<small>댓글 #${esc(String(g.id).slice(0, 8))}</small> <a href="#/comments/all">댓글 관리에서 찾기</a>`;
    };
    const list = [...groups.values()];
    main.innerHTML = `<h2 class="page-title">🚨 신고 ${all ? '(전체)' : '(처리 전)'}</h2>
      <p><a class="btn sm" href="#/reports${all ? '' : '/all'}">${all ? '처리 전만 보기' : '처리한 것도 보기'}</a></p>
      ${list.length ? list.map(g => `<div class="panel raised" data-k="${esc(g.kind)}" data-id="${esc(g.id)}">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>${KIND[g.kind] || g.kind} · ${target(g)}</b><span class="badge">${g.list.length}건</span></div>
        <ul style="margin:6px 0 8px 18px">${g.list.map(r => `<li><b>${esc(r.reason)}</b>${r.note ? ' — ' + esc(r.note) : ''} <small>(${esc(r.reporter)} · ${fmtDate(r.created)})</small></li>`).join('')}</ul>
        ${g.done ? '<small>✅ 처리함</small>' : `<div class="row" style="flex-wrap:wrap">${g.kind === 'post' ? '<button class="btn sm danger" type="button" data-a="delpost">글 삭제</button>' : ''}${g.kind === 'comment' ? '<button class="btn sm danger" type="button" data-a="delcmt">댓글 삭제</button>' : ''}${g.kind === 'market' ? '<button class="btn sm danger" type="button" data-a="delmk">판매글 삭제</button>' : ''}${g.kind === 'formation' ? '<button class="btn sm danger" type="button" data-a="delfm">제보 삭제</button>' : ''}
          <button class="btn sm" type="button" data-a="done">✓ 처리함 (그대로 두기)</button></div>`}</div>`).join('') : '<div class="empty">들어온 신고가 없어요. 🎉</div>'}`;
    main.querySelectorAll('[data-a]').forEach(b => b.onclick = () => busy(b, async () => {
      const box = b.closest('[data-k]'), k = box.dataset.k, id = box.dataset.id, a = b.dataset.a;
      try {
        if (a === 'delpost') { if (!(await confirmBox('신고된 글을 삭제할까요?', '글 삭제', '삭제', '취소'))) return; await A.deletePost(id); }
        if (a === 'delcmt') { if (!(await confirmBox('신고된 댓글을 삭제할까요?', '댓글 삭제', '삭제', '취소'))) return; await A.deleteComment(id); }
        if (a === 'delfm') { if (!(await confirmBox('신고된 편성제보를 지울까요?', '제보 삭제', '삭제', '취소'))) return; await A.formationDelete(isNaN(+id) ? id : +id); }
        if (a === 'delmk') { const n = await askText('판매글 삭제', '사유 (판매자에게 알림으로 가요)'); if (n === null) return; await A.marketStaff(id, 'remove', n); }
        await A.reportDone(k, id); viewReports(main, all);
      } catch (e) { fail(e); }
    }));
  }

  /* ---------- 문의 ---------- */
  async function viewInquiries(main) {
    const list = await A.inqAll();
    const ST = { open: '⏳ 대기', answered: '✅ 답변함', closed: '📁 닫음' };
    main.innerHTML = `<h2 class="page-title">📮 문의·건의 (${list.filter(q => q.status === 'open').length} 대기)</h2>
      ${list.length ? list.map(q => `<form class="panel raised" data-id="${esc(q.id)}">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>[${esc(q.category)}] ${esc(q.title)}</b><small>${ST[q.status] || q.status} · ${esc(q.nick)} · ${fmtDate(q.created)}</small></div>
        <div style="white-space:pre-wrap;margin:6px 0">${esc(q.body)}</div>
        <textarea class="input" name="reply" rows="3" maxlength="3000" placeholder="답변 (보내면 회원에게 알림이 가요)">${esc(q.reply || '')}</textarea>
        <div class="row" style="margin-top:6px;flex-wrap:wrap"><button class="btn sm primary" type="submit">💬 답변 보내기</button><button class="btn sm" type="button" data-close>${q.status === 'closed' ? '다시 열기' : '닫기'}</button><button class="btn sm danger" type="button" data-del>삭제</button></div></form>`).join('') : '<div class="empty">들어온 문의가 없어요.</div>'}`;
    main.querySelectorAll('form[data-id]').forEach(f => {
      const id = isNaN(+f.dataset.id) ? f.dataset.id : +f.dataset.id, q = list.find(x => String(x.id) === f.dataset.id);
      f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => { try { await A.inqReply(id, { reply: f.reply.value }); viewInquiries(main); } catch (x) { fail(x); } }); };
      f.querySelector('[data-close]').onclick = async () => { try { await A.inqReply(id, { status: q.status === 'closed' ? (q.reply ? 'answered' : 'open') : 'closed' }); viewInquiries(main); } catch (x) { fail(x); } };
      f.querySelector('[data-del]').onclick = async () => { if (await confirmBox('이 문의를 지울까요?', '삭제', '삭제', '취소')) { try { await A.inqDelete(id); viewInquiries(main); } catch (x) { fail(x); } } };
    });
  }

  /* ---------- 장터 ---------- */
  async function viewMarket(main) {
    const [items, bans] = await Promise.all([A.marketAdminList(), A.marketBans()]);
    const ST = (C.market || {}).status || {};
    const flagged = items.filter(i => i.reports || i.status === 'hidden');
    const row = i => `<tr><td><a href="main.html#/market/${esc(i.id)}" target="_blank" rel="noopener">${esc(i.title)}</a></td><td class="c">${esc(i.seller)}</td><td class="c">${esc(ST[i.status] || i.status)}</td><td class="c">${i.reports || 0}</td>
      <td class="c">${['hidden', 'removed'].includes(i.status) ? `<button class="btn sm" type="button" data-r="${esc(i.id)}">다시 열기</button>` : `<button class="btn sm danger" type="button" data-x="${esc(i.id)}">삭제</button>`}</td></tr>`;
    const table = l => l.length ? `<table class="tbl"><thead><tr><th>제목</th><th style="width:90px">판매자</th><th style="width:80px">상태</th><th style="width:50px">신고</th><th style="width:90px"></th></tr></thead><tbody>${l.map(row).join('')}</tbody></table>` : '<div class="empty">없어요.</div>';
    main.innerHTML = `<h2 class="page-title">🛒 중고거래 장터 관리</h2>
      <div class="sub-title"><span>🚨 신고됐거나 숨겨진 글 (${flagged.length})</span></div>${table(flagged)}
      <div class="sub-title"><span>⛔ 새 글 금지 중인 회원 (${bans.length})</span></div>
      ${bans.length ? bans.map(b => `<div class="panel raised row" style="justify-content:space-between"><span><b>${esc(b.nick)}</b> · ${fmtShort(b.until)}까지 · ${esc(b.reason)}</span><button class="btn sm" type="button" data-unban="${esc(b.userId)}">풀어 주기</button></div>`).join('') : '<div class="empty">없어요.</div>'}
      <div class="sub-title"><span>📋 전체 판매글 (${items.length})</span></div>${table(items)}`;
    main.querySelectorAll('[data-r]').forEach(b => b.onclick = () => busy(b, async () => { try { await A.marketStaff(b.dataset.r, 'restore', ''); viewMarket(main); } catch (e) { fail(e); } }));
    main.querySelectorAll('[data-x]').forEach(b => b.onclick = () => busy(b, async () => { const n = await askText('판매글 삭제', '사유 (판매자에게 알림으로 가요)'); if (n === null) return; try { await A.marketStaff(b.dataset.x, 'remove', n); viewMarket(main); } catch (e) { fail(e); } }));
    main.querySelectorAll('[data-unban]').forEach(b => b.onclick = () => busy(b, async () => { try { await A.marketUnban(b.dataset.unban); viewMarket(main); } catch (e) { fail(e); } }));
  }

  /* ---------- 회원 화면에 붙는 포인트·정지 ---------- */
  async function decorateMembers(main) {
    let list = []; try { list = await A.memberList(); } catch (e) { return; }
    const by = new Map(list.map(u => [u.nick, u]));
    const table = main.querySelector('.tbl'); if (!table) return;
    const hr = table.querySelector('thead tr'); hr.insertAdjacentHTML('beforeend', '<th>포인트</th><th>관리</th>');
    table.querySelectorAll('tbody tr').forEach(tr => {
      const nick = tr.querySelector('td b').textContent.replace(/^[👑✍]\s*/, '').trim(), u = by.get(nick);
      const susp = u && u.suspendedUntil && new Date(u.suspendedUntil) > new Date();
      tr.insertAdjacentHTML('beforeend', u ? `<td class="c">${(u.points || 0).toLocaleString()}<br><small>누적 ${(u.exp || 0).toLocaleString()}</small></td>
        <td class="c">${susp ? `<small style="color:#e5484d">⛔ ${fmtShort(u.suspendedUntil)}까지</small><br>` : ''}${u.role === 'user' ? `<button class="btn sm" type="button" data-mg="${esc(u.id)}">관리</button>` : ''}</td>` : '<td></td><td></td>');
    });
    table.querySelectorAll('[data-mg]').forEach(b => b.onclick = () => manage(list.find(u => u.id === b.dataset.mg), () => window.dispatchEvent(new Event('hashchange'))));
  }
  function manage(u, done) {
    const susp = u.suspendedUntil && new Date(u.suspendedUntil) > new Date();
    const w = openWin({ title: '👤 ' + u.nick + ' 관리', width: 380, html: `<div style="padding:14px">
      <form class="mb-form" id="mgP"><b>💰 포인트 조정</b> <small>(지금 ${u.points} P)</small>
        <div class="row"><input class="input" name="d" type="number" placeholder="+50 또는 -50" style="width:120px" required><input class="input" name="r" maxlength="100" placeholder="이유 (회원에게 알림)" required></div>
        <button class="btn sm primary" type="submit">적용</button></form>
      <hr>
      <form class="mb-form" id="mgS"><b>⛔ 이용 정지</b> ${susp ? `<small>(지금 ${fmtDate(u.suspendedUntil)}까지 · ${esc(u.suspendReason)})</small>` : ''}
        <div class="row"><select class="input" name="days" style="width:auto">${[1, 3, 7, 30, 365].map(d => `<option value="${d}">${d}일</option>`).join('')}</select><input class="input" name="r" maxlength="200" placeholder="이유 (회원에게 알림)" required></div>
        <div class="row"><button class="btn sm danger" type="submit">정지</button>${susp ? '<button class="btn sm" type="button" data-lift>정지 풀기</button>' : ''}</div></form>
      <div class="dlg-btns"><button class="btn" type="button" data-x>닫기</button></div></div>` });
    const el = w.el;
    el.querySelector('[data-x]').onclick = () => w.close();
    el.querySelector('#mgP').onsubmit = e => { e.preventDefault(); const f = e.target; busy(f.querySelector('[type=submit]'), async () => { try { await A.adjustPoints(u.id, parseInt(f.d.value, 10) || 0, f.r.value); w.close(); done(); } catch (x) { fail(x); } }); };
    el.querySelector('#mgS').onsubmit = e => { e.preventDefault(); const f = e.target; busy(f.querySelector('[type=submit]'), async () => { try { await A.setSuspension(u.id, +f.days.value, f.r.value); w.close(); done(); } catch (x) { fail(x); } }); };
    const lift = el.querySelector('[data-lift]'); if (lift) lift.onclick = async () => { try { await A.setSuspension(u.id, 0, ''); w.close(); done(); } catch (x) { fail(x); } };
  }

  async function counts() {
    const r = { reports: 0, inquiries: 0 };
    try { r.reports = new Set((await A.contentReports(false)).map(x => x.kind + x.targetId)).size; } catch (e) {}
    try { r.inquiries = (await A.inqAll()).filter(q => q.status === 'open').length; } catch (e) {}
    return r;
  }

  async function view(p, main, a) {
    if (p === 'reports') return viewReports(main, a === 'all');
    if (p === 'inquiries') return viewInquiries(main);
    if (p === 'market') return viewMarket(main);
  }
  window.AdminCommunity = { view, decorateMembers, counts, handles: p => ['reports', 'inquiries', 'market'].includes(p) };
})();
