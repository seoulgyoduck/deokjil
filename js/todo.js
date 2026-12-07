/* ==========================================================
   todo.js — ✅ 할 일 (#/todo)
   덕질역 계정마다 따로 저장되는 나만의 할 일 목록. 다른 사람은 볼 수 없어요(RLS: 내 것만).
   데이터: API.todoList / todoAdd([글…]) / todoSet(id, {done|text}) / todoDelete / todoClearDone (api_more.js, 서버 v39_todos.sql)
   예전 주소 /todo/ 는 여기로 넘어와요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, alertBox, confirmBox } = K;
  let X = null, list = [], filter = 'all';
  try { filter = localStorage.getItem('deokjil_todo_filter') || 'all'; } catch (e) {}

  const box = () => X.content;
  const $ = s => box().querySelector(s);
  const fail = e => { const m = $('#tdMsg'); if (m) m.textContent = '⚠ ' + (e.message || e); else alertBox(e.message || String(e), '오류', '⚠️'); };
  const clearMsg = () => { const m = $('#tdMsg'); if (m) m.textContent = ''; };

  function loginPanel() {
    box().innerHTML = `<h2 class="page-title">✅ 할 일</h2><div class="panel raised td-login">
      <p>🔒 할 일 목록은 로그인한 회원만 쓸 수 있어요.<br><small class="hint">덕질역 계정마다 따로 저장되고, 나만 볼 수 있어요.</small></p>
      <p><button class="btn primary" type="button" data-login>🔑 로그인</button> <button class="btn" type="button" data-signup>회원가입</button></p></div>`;
    const go = k => () => (A.pending && A.pending() ? window.Member.complete() : window.Member.open(k));
    box().querySelector('[data-login]').onclick = go('login');
    box().querySelector('[data-signup]').onclick = go('signup');
  }

  async function view() {
    X.setAddr('', '할 일');
    if (!A.me() || !A.isMember()) return loginPanel();
    box().innerHTML = '<div class="loading">⏳ 할 일 불러오는 중…</div>';
    try { list = await A.todoList(); } catch (e) { box().innerHTML = X.errBox(e); return; }
    shell(); draw();
  }

  function shell() {
    box().innerHTML = `
      <h2 class="page-title">✅ 할 일</h2>
      <div class="td-wrap">
        <div class="panel raised td-card">
          <div class="td-head"><span class="hint">덕질역 계정에 저장돼서 어느 기기에서든 이어서 볼 수 있어요. 나만 볼 수 있어요.</span></div>
          <div class="td-prog" id="tdProg" aria-hidden="true"><i></i></div>
          <form class="td-add" id="tdAdd" autocomplete="off">
            <label class="sr-only" for="tdIn">할 일</label>
            <input class="input" id="tdIn" maxlength="200" placeholder="할 일을 적고 Enter (여러 줄 붙여 넣기도 돼요)">
            <button class="btn primary" type="submit">➕ 추가</button>
          </form>
          <details class="td-bulk" id="tdBulk"><summary>📋 여러 줄로 한 번에 추가</summary>
            <textarea class="input" id="tdBulkIn" rows="5" placeholder="한 줄에 하나씩 적어 주세요&#10;예)&#10;- 1호선 출사 사진 정리&#10;- 버스 노선 글 쓰기&#10;- 덕력 검정 3급 공부"></textarea>
            <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn primary sm" type="button" id="tdBulkBtn">줄마다 할 일로 추가</button></div>
          </details>
          <div class="td-bar">
            <div class="td-chips" id="tdTabs" role="tablist"></div>
            <span class="td-count" id="tdCount"></span>
          </div>
          <ul class="td-list" id="tdList" aria-live="polite"></ul>
          <div class="td-foot"><small class="hint">두 번 누르거나 ✏ 로 고칠 수 있어요.</small><button class="btn sm" type="button" id="tdClear">🧹 끝난 일 지우기</button></div>
          <div class="err-line" id="tdMsg" role="alert"></div>
        </div>
      </div>`;
    const f = $('#tdAdd'), inp = $('#tdIn');
    f.onsubmit = async e => {
      e.preventDefault(); const v = inp.value.trim(); if (!v) { inp.focus(); return; }
      inp.value = ''; await add([v]); inp.focus();
    };
    inp.addEventListener('paste', e => {
      const t = (e.clipboardData || window.clipboardData).getData('text');
      if (/\r?\n/.test(t.trim())) { e.preventDefault(); add(t.split(/\r?\n/)); }
    });
    $('#tdBulkBtn').onclick = async () => { const ta = $('#tdBulkIn'); if (await add(ta.value.split(/\r?\n/))) { ta.value = ''; $('#tdBulk').open = false; } };
    $('#tdTabs').onclick = e => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      filter = b.dataset.f; try { localStorage.setItem('deokjil_todo_filter', filter); } catch (x) {}
      draw();
    };
    $('#tdClear').onclick = async () => {
      const n = list.filter(t => t.done).length; if (!n) return alertBox('끝난 일이 없어요.', '할 일', 'ℹ️');
      if (!(await confirmBox(`끝난 일 ${n}개를 지울까요?`, '끝난 일 지우기', '지우기', '취소'))) return;
      clearMsg();
      try { await A.todoClearDone(); list = list.filter(t => !t.done); draw(); } catch (e) { fail(e); }
    };
    const ul = $('#tdList');
    ul.addEventListener('change', async e => {
      const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
      const t = list.find(x => x.id === cb.closest('li').dataset.id); if (!t) return;
      clearMsg(); const was = t.done; t.done = cb.checked; draw();
      try { await A.todoSet(t.id, { done: t.done }); if (t.done && list.length && list.every(x => x.done)) cheer(); }
      catch (x) { t.done = was; draw(); fail(x); }
    });
    ul.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const li = b.closest('li'), t = list.find(x => x.id === li.dataset.id); if (!t) return;
      if (b.dataset.act === 'del') {
        clearMsg();
        try { await A.todoDelete(t.id); list = list.filter(x => x.id !== t.id); draw(); } catch (x) { fail(x); }
      } else if (b.dataset.act === 'edit') edit(li, t);
    });
    ul.addEventListener('dblclick', e => { const sp = e.target.closest('.td-text'); if (!sp) return; const li = sp.closest('li'); edit(li, list.find(x => x.id === li.dataset.id)); });
  }

  async function add(lines) {
    clearMsg();
    try {
      const n = await A.todoAdd(lines);
      list = await A.todoList();
      if (filter === 'done') filter = 'all';
      draw(); return n;
    } catch (e) { fail(e); return 0; }
  }

  function edit(li, t) {
    if (!t || li.querySelector('.td-edit')) return;
    const sp = li.querySelector('.td-text');
    const inp = document.createElement('input');
    inp.className = 'input td-edit'; inp.maxLength = 200; inp.value = t.text; inp.setAttribute('aria-label', '할 일 고치기');
    sp.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = async save => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (save && v && v !== t.text) {
        clearMsg(); const old = t.text; t.text = v;
        try { Object.assign(t, await A.todoSet(t.id, { text: v })); } catch (e) { t.text = old; fail(e); }
      }
      draw();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
  }

  function cheer() {
    const c = $('.td-card'); if (!c) return;
    c.classList.remove('td-yay'); void c.offsetWidth; c.classList.add('td-yay');
  }

  function draw() {
    const left = list.filter(t => !t.done).length, done = list.length - left;
    const shown = list.filter(t => filter === 'all' || (filter === 'done' ? t.done : !t.done))
      .sort((a, b) => (filter === 'all' ? a.done - b.done : 0) || new Date(b.created) - new Date(a.created));
    $('#tdTabs').innerHTML = [['all', '전체', list.length], ['todo', '진행 중', left], ['done', '끝남', done]]
      .map(([k, t, n]) => `<button type="button" role="tab" aria-selected="${filter === k}" class="chip${filter === k ? ' on' : ''}" data-f="${k}">${t} <b>${n}</b></button>`).join('');
    const pct = list.length ? Math.round(done / list.length * 100) : 0;
    $('#tdProg').firstElementChild.style.width = pct + '%';
    $('#tdCount').textContent = list.length ? `${pct}% 완료 · 남은 일 ${left}개` : '';
    $('#tdList').innerHTML = shown.length ? shown.map(t => `<li class="td-item${t.done ? ' done' : ''}" data-id="${esc(t.id)}">
        <label class="td-check"><input type="checkbox"${t.done ? ' checked' : ''} aria-label="${esc(t.text)} ${t.done ? '끝남' : '진행 중'}"><span class="td-box" aria-hidden="true"></span></label>
        <span class="td-text">${esc(t.text)}</span>
        <span class="td-acts"><button type="button" class="td-ib" data-act="edit" aria-label="고치기" title="고치기">✏</button><button type="button" class="td-ib" data-act="del" aria-label="지우기" title="지우기">✕</button></span></li>`).join('')
      : `<li class="td-empty">${filter === 'done' ? '아직 끝낸 일이 없어요.' : list.length ? '🎉 할 일을 모두 끝냈어요!' : '할 일이 없어요. 위 칸에 적어 보세요 <img class="emo" src="images/logo.png" alt="">'}</li>`;
    const cl = $('#tdClear'); if (cl) cl.disabled = !done;
  }

  window.Todo = { init(x) { X = x; }, view };
})();
