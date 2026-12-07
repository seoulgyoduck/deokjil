/* ==========================================================
   qna.js — 질문 게시판(게시판 id 'qna') 채택 · 현상금 · 답변왕
   · 글쓰기: 질문 게시판을 고르면 💰 현상금(0~100P) 칸이 나와요. 저장한 뒤 API.qnaOpen 으로 걸어요(올릴 수만 있어요).
   · 게시판 목록: ✅해결 / 💰현상금 표시 + 위쪽에 🏆 답변왕 순위(30일·전체).
   · 글 보기: 질문쓴이에게 댓글마다 "✅ 채택" 버튼, 채택된 답변은 강조. 답변자 +10P(+현상금), 질문자 +3P.
   데이터: api_qa.js (서버 v37_qna.sql)
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, alertBox, confirmBox, openWin } = K;
  const BOARD = 'qna';
  const me = () => A.me();
  const nick = (n, id) => window.Community ? window.Community.nickHtml(n, id, { noTitle: true }) : esc(n);

  /* ---------- 글쓰기 ---------- */
  function writeField() {
    return `<div class="field qa-bounty" id="qaBountyF" hidden>
      <label for="qaB">💰 현상금 <small>(선택, 0~100P · 채택된 답변자에게 기본 +10P에 더해 줘요)</small></label>
      <div class="row" style="gap:8px;align-items:center"><input class="input" type="number" id="qaB" name="qaBounty" min="0" max="100" step="5" value="0" style="width:110px">
        <small class="hint" id="qaBNow">내 포인트에서 빠져요. 현상금은 올릴 수만 있고, 채택하지 않아도 돌려받지 않아요.</small></div></div>`;
  }
  function bindWrite(f, editId) {
    const box = f.querySelector('#qaBountyF'); if (!box) return;
    const sync = () => { box.hidden = f.board.value !== BOARD; };
    f.board.addEventListener('change', sync); sync();
    if (editId) A.qnaGet([editId]).then(([q]) => {
      if (!q) return;
      const inp = f.qaBounty; inp.value = q.bounty; inp.min = q.bounty;
      if (q.acceptedAt) { inp.disabled = true; f.querySelector('#qaBNow').textContent = '✅ 채택이 끝난 질문이에요.'; }
      else f.querySelector('#qaBNow').textContent = `지금 ${q.bounty}P 걸려 있어요. 올리면 차이만큼 빠져요.`;
    }).catch(() => {});
  }
  async function afterSave(saved, f) {
    if (!saved || !f.qaBounty || f.board.value !== BOARD || f.qaBounty.disabled) return;
    const b = Math.trunc(+f.qaBounty.value || 0); if (b <= 0) return;
    try {
      const [q] = await A.qnaGet([saved.id]);
      if (q && b <= q.bounty) return;
      await A.qnaOpen(saved.id, b);
    } catch (e) { await alertBox('질문은 올렸지만 현상금은 걸지 못했어요.\n' + (e.message || e), '현상금', '⚠️'); }
  }

  /* ---------- 답변왕 ---------- */
  const rankRows = (list, n) => list.slice(0, n).map((r, i) => `<li><span class="qa-rk r${i + 1}">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
      <span class="qa-rn">${nick(r.nick, r.userId)}</span><span class="qa-rs"><b>${r.accepted}</b>채택 · ${r.points}P</span></li>`).join('');
  async function rankPanel(host) {
    let days = 30;
    const draw = async () => {
      host.innerHTML = `<div class="qa-panel raised">
        <div class="qa-ph"><b>🏆 답변왕</b><span class="qa-tabs">${[[30, '30일'], [0, '전체']].map(([d, t]) => `<button type="button" class="chip${d === days ? ' on' : ''}" data-d="${d}">${t}</button>`).join('')}</span></div>
        <ol class="qa-rank"><li class="qa-empty">불러오는 중…</li></ol>
        <p class="qa-how">질문쓴이가 답변(댓글)을 <b>✅ 채택</b>하면 답변자 <b>+10P</b>(+현상금), 질문자 <b>+3P</b>. 질문에 💰현상금을 걸 수도 있어요.</p></div>`;
      host.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { days = +b.dataset.d; draw(); });
      let list = [];
      try { list = await A.qnaRanking(days); } catch (e) { host.querySelector('.qa-rank').innerHTML = `<li class="qa-empty">${esc(e.message)}</li>`; return; }
      host.querySelector('.qa-rank').innerHTML = list.length ? rankRows(list, 5) : '<li class="qa-empty">아직 채택된 답변이 없어요. 첫 답변왕이 되어 보세요!</li>';
      if (list.length > 5) {
        const more = document.createElement('button'); more.type = 'button'; more.className = 'btn sm qa-more'; more.textContent = `전체 순위 (${list.length}명)`;
        more.onclick = () => openWin({ title: `🏆 답변왕 ${days ? '최근 30일' : '전체'}`, width: 380, html: `<ol class="qa-rank" style="padding:10px 14px">${rankRows(list, 30)}</ol>` });
        host.querySelector('.qa-panel').appendChild(more);
      }
    };
    await draw();
  }

  /* ---------- 게시판 목록 ---------- */
  async function decorateBoard(id, content) {
    if (id !== BOARD) return;
    const head = content.querySelector('.page-title + .row');
    if (head) { const h = document.createElement('div'); h.id = 'qaRank'; head.after(h); rankPanel(h); }
    const links = [...content.querySelectorAll('td.t a[href^="#/post/"]')];
    const ids = links.map(a => decodeURIComponent(a.getAttribute('href').slice(7)));
    let qs = [];
    try { qs = await A.qnaGet(ids); } catch (e) { return; }
    const map = new Map(qs.map(q => [String(q.postId), q]));
    links.forEach((a, i) => {
      const q = map.get(ids[i]); if (!q) return;
      const t = document.createElement('span');
      t.className = 'qa-tag' + (q.acceptedAt ? ' ok' : ' bounty');
      t.textContent = q.acceptedAt ? '✅ 해결' : q.bounty ? `💰 ${q.bounty}P` : '';
      if (t.textContent) a.before(t);
    });
    links.forEach((a, i) => { if (!map.has(ids[i])) { const t = document.createElement('span'); t.className = 'qa-tag wait'; t.textContent = '❓'; t.title = '답변을 기다려요'; a.before(t); } });
  }

  /* ---------- 글 보기 ---------- */
  async function mountPost(p, box) {
    if (!p || p.board !== BOARD || !box) return;
    let q = null;
    try { [q] = await A.qnaGet([p.id]); } catch (e) { return; }
    const bar = document.createElement('div'); bar.className = 'qa-bar'; box.before(bar);
    const mine = () => !!me() && p.authorId === me().id;
    const drawBar = () => {
      if (q && q.acceptedAt) bar.innerHTML = `<div class="qa-st ok">✅ 해결된 질문 · ${nick(q.answerer, q.answererId)}님의 답변이 채택됐어요 <b>+${q.reward}P</b> <a href="#" data-goto>답변 보기 ↓</a></div>`;
      else bar.innerHTML = `<div class="qa-st">❓ 답변을 기다리는 질문${q && q.bounty ? ` · 💰 현상금 <b>${q.bounty}P</b>` : ''}
        <small>${mine() ? '마음에 드는 답변(댓글)에서 <b>✅ 채택</b>을 눌러 주세요. 답변자 +10P' + (q && q.bounty ? '+현상금' : '') + ', 나도 +3P!' : '답변이 채택되면 +' + (10 + (q ? q.bounty : 0)) + 'P를 받아요.'}</small>
        ${mine() ? '<button type="button" class="btn sm" data-bounty>💰 현상금 ' + (q && q.bounty ? '올리기' : '걸기') + '</button>' : ''}</div>`;
      const g = bar.querySelector('[data-goto]'); if (g) g.onclick = e => { e.preventDefault(); const c = box.querySelector('.cmt.qa-acc'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      const bb = bar.querySelector('[data-bounty]'); if (bb) bb.onclick = raise;
    };
    async function raise() {
      const cur = q ? q.bounty : 0;
      const v = await K.askText('💰 현상금', `얼마를 걸까요? (지금 ${cur}P · 최대 100P · 내 포인트 ${(me() || {}).points || 0}P)`, String(Math.min(100, cur + 10)));
      if (v == null) return;
      try { q = await A.qnaOpen(p.id, Math.trunc(+v)); drawBar(); decorate(); alertBox(`현상금 ${q.bounty}P를 걸었어요.`, '현상금', '💰'); }
      catch (e) { alertBox(e.message || String(e), '현상금', '⚠️'); }
    }
    const decorate = () => {
      box.querySelectorAll('.cmt:not(.qa-clone)').forEach(c => {
        const acc = !!(q && q.acceptedComment && c.dataset.id === String(q.acceptedComment));
        c.classList.toggle('qa-acc', acc);
        const old = c.querySelector('.qa-accb'); if (old) old.remove();
        if (acc) { const s = document.createElement('span'); s.className = 'qa-accb'; s.textContent = '✅ 채택된 답변'; c.querySelector('.cmt-h .date').after(s); }
        const btn = c.querySelector('[data-qa-acc]'); if (btn) btn.remove();
        if (mine() && !(q && q.acceptedAt) && c.dataset.uid && c.dataset.uid !== me().id) {
          const a = document.createElement('a'); a.dataset.qaAcc = '1'; a.setAttribute('role', 'button'); a.tabIndex = 0; a.className = 'qa-acca'; a.textContent = '✅ 채택';
          const acts = c.querySelector('.acts'); if (acts) acts.prepend(a);
        }
      });
      const first = box.querySelector('.cmt.qa-acc:not(.qa-clone)'), head = box.querySelector('.cmt-head');
      if (first && head && !box.querySelector('.qa-clone')) {   // 채택된 답변을 맨 위에 한 번 더
        const clone = first.cloneNode(true); clone.classList.add('qa-clone'); clone.classList.remove('reply'); clone.querySelectorAll('.acts').forEach(x => x.remove());
        head.after(clone);
      }
    };
    box.addEventListener('click', async e => {
      const a = e.target.closest('[data-qa-acc]'); if (!a) return;
      e.stopPropagation();
      const c = a.closest('.cmt');
      if (!(await confirmBox(`${c.dataset.nick}님의 답변을 채택할까요?\n채택은 한 번만, 되돌릴 수 없어요.`, '답변 채택', '✅ 채택', '취소'))) return;
      try {
        q = await A.qnaAccept(p.id, c.dataset.id); drawBar(); decorate();
        alertBox(`채택했어요! ${c.dataset.nick}님 +${q.reward}P, 나도 +3P 받았어요.`, '답변 채택', '✅');
      } catch (x) { alertBox(x.message || String(x), '채택', '⚠️'); }
    }, true);
    box.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-qa-acc]')) { e.preventDefault(); e.target.click(); } });
    new MutationObserver(() => decorate()).observe(box, { childList: true });
    drawBar(); decorate();
  }

  window.QnA = { writeField, bindWrite, afterSave, decorateBoard, mountPost };
})();
