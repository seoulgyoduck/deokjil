/* ==========================================================
   admin_exam.js — 운영진 센터 > 🎓 덕력 검정 (#/exam)
   문제 보기·찾기·급 거르기, 추가·고치기·끄기(시험에서 빼기)·지우기, 여러 문제 한꺼번에 넣기(글 형식·JSON), 내보내기.
   데이터: API.examQList / examQSave / examQDelete / examQImport (api_qa.js, 서버 v38_exam.sql)
   한 급에 켜진 문제가 10개 넘게 있어야 그 급 시험이 열려요(시험마다 10개를 섞어 뽑아요).
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, alertBox, confirmBox, openWin } = K;
  const f = { lv: '', q: '', off: false };
  const NUM = '①②③④⑤';
  const fail = e => alertBox(e.message || String(e), '오류', '⚠️');
  if (!document.getElementById('aeCss')) {   // 운영진 센터는 community.css 를 안 불러서 여기서 넣어요
    const st = document.createElement('style'); st.id = 'aeCss';
    st.textContent = '.ae-tbl td{vertical-align:top}.ae-q{font-weight:700}.ae-o{font-size:12px;color:var(--ink2);display:flex;flex-wrap:wrap;gap:2px 10px}.ae-ans{color:#1a7f43;font-weight:700}.ae-x{font-size:12px;color:var(--ink2);margin-top:2px}.ae-off{opacity:.55}.ae-orow{gap:6px;margin-bottom:4px;align-items:center}';
    document.head.appendChild(st);
  }

  /* 글 형식: 빈 줄로 문제를 나눠요.
     [3] 문제          ← 급(1~3)
     - 보기            ← 틀린 보기
     * 보기            ← 정답 보기
     > 해설            ← (선택) */
  function parseText(txt) {
    const out = [];
    String(txt || '').replace(/\r/g, '').split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).forEach((b, n) => {
      const q = { lv: 0, q: '', opts: [], ans: -1, explain: '' };
      b.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => {
        let m;
        if ((m = l.match(/^\[(\d)\]\s*(.+)$/))) { q.lv = +m[1]; q.q = m[2]; }
        else if ((m = l.match(/^([-*])\s*(.+)$/))) { if (m[1] === '*') q.ans = q.opts.length; q.opts.push(m[2]); }
        else if ((m = l.match(/^>\s*(.+)$/))) q.explain += (q.explain ? ' ' : '') + m[1];
        else if (!q.q) q.q = l;
      });
      if (!q.lv || !q.q || q.opts.length < 2 || q.ans < 0) throw new Error(`${n + 1}번째 문제 모양을 확인해 주세요. ([급] 문제, - 보기, * 정답 보기)`);
      out.push(q);
    });
    return out;
  }
  const toText = list => list.map(q => `[${q.lv}] ${q.q}\n${q.opts.map((o, j) => (j === q.ans ? '* ' : '- ') + o).join('\n')}${q.explain ? '\n> ' + q.explain : ''}`).join('\n\n');

  async function view(main) {
    let list;
    try { list = await A.examQList(); } catch (e) { main.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
    const on = lv => list.filter(q => q.lv === lv && q.active !== false).length;
    const low = f.q.trim().toLowerCase();
    const shown = list.filter(q => (!f.lv || q.lv === +f.lv) && (!f.off || q.active === false)
      && (!low || (q.q + ' ' + q.opts.join(' ') + ' ' + (q.explain || '')).toLowerCase().includes(low)))
      .sort((a, b) => b.lv - a.lv || a.id - b.id);
    main.innerHTML = `
      <h2 class="page-title">🎓 덕력 검정</h2>
      <p class="hint">한 급에 켜진 문제가 <b>10개 이상</b> 있어야 그 급 시험이 열려요. 시험마다 10문제를 섞어 뽑고, 정답·해설은 회원이 제출한 뒤에만 보여요. <a href="main.html#/exam" target="_blank" rel="noopener">사이트에서 보기 ↗</a></p>
      <div class="cards">${[3, 2, 1].map(lv => `<div class="card raised"><div class="n"${on(lv) < 10 ? ' style="color:#e5484d"' : ''}>${on(lv)}</div><div class="l">${lv}급 켜진 문제</div></div>`).join('')}
        <div class="card raised"><div class="n">${list.length}</div><div class="l">전체 문제</div></div></div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin:10px 0">
        <button class="btn primary sm" type="button" id="aeNew">➕ 문제 추가</button>
        <button class="btn sm" type="button" id="aeBulk">📋 여러 문제 넣기</button>
        <button class="btn sm" type="button" id="aeExport">📤 내보내기</button>
        <span style="flex:1"></span>
        <select class="input" id="aeLv" style="width:auto"><option value="">모든 급</option>${[3, 2, 1].map(l => `<option value="${l}"${String(l) === f.lv ? ' selected' : ''}>${l}급</option>`).join('')}</select>
        <label class="check"><input type="checkbox" id="aeOff"${f.off ? ' checked' : ''}> 꺼진 문제만</label>
        <input class="input" id="aeQ" placeholder="문제·보기 찾기" value="${esc(f.q)}" style="width:180px"></div>
      <table class="tbl ae-tbl"><thead><tr><th style="width:44px">급</th><th>문제 · 보기</th><th style="width:60px">상태</th><th style="width:120px"></th></tr></thead><tbody>
      ${shown.map(q => `<tr data-id="${q.id}"${q.active === false ? ' class="ae-off"' : ''}><td class="c"><b>${q.lv}급</b></td>
        <td><div class="ae-q">${esc(q.q)}</div><div class="ae-o">${q.opts.map((o, j) => `<span${j === q.ans ? ' class="ae-ans"' : ''}>${NUM[j]} ${esc(o)}</span>`).join(' ')}</div>${q.explain ? `<div class="ae-x">💡 ${esc(q.explain)}</div>` : ''}</td>
        <td class="c">${q.active === false ? '꺼짐' : '켜짐'}</td>
        <td class="c"><button class="btn sm" type="button" data-ed>✏ 고치기</button> <button class="btn sm" type="button" data-tg>${q.active === false ? '켜기' : '끄기'}</button> <button class="btn sm" type="button" data-del>🗑</button></td></tr>`).join('') || '<tr><td colspan="4" class="c">문제가 없어요.</td></tr>'}
      </tbody></table>`;
    const re = () => view(main);
    main.querySelector('#aeLv').onchange = e => { f.lv = e.target.value; re(); };
    main.querySelector('#aeOff').onchange = e => { f.off = e.target.checked; re(); };
    let tm; main.querySelector('#aeQ').oninput = e => { clearTimeout(tm); tm = setTimeout(() => { f.q = e.target.value; re().then(() => { const i = main.querySelector('#aeQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
    main.querySelector('#aeNew').onclick = () => editor(null, re);
    main.querySelector('#aeBulk').onclick = () => bulk(re);
    main.querySelector('#aeExport').onclick = () => {
      const w = openWin({ title: '📤 문제 내보내기', width: 620, html: `<div style="padding:12px"><p class="hint">글 형식이에요. 그대로 복사해 두었다가 "여러 문제 넣기"로 다시 넣을 수 있어요.</p><textarea class="input" style="width:100%;min-height:360px;font-family:monospace;font-size:12px" readonly>${esc(toText(shown))}</textarea></div>` });
      w.el.querySelector('textarea').select();
    };
    main.querySelector('tbody').addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      const q = list.find(x => String(x.id) === b.closest('tr').dataset.id); if (!q) return;
      try {
        if (b.hasAttribute('data-ed')) return editor(q, re);
        if (b.hasAttribute('data-tg')) { await A.examQSave(Object.assign({}, q, { active: q.active === false })); return re(); }
        if (b.hasAttribute('data-del')) {
          if (!(await confirmBox(`이 문제를 지울까요?\n「${q.q.slice(0, 40)}」\n지난 시험 기록에 쓰인 문제라면 지우기보다 "끄기"를 권해요.`, '문제 지우기', '지우기', '취소'))) return;
          await A.examQDelete(q.id); re();
        }
      } catch (x) { fail(x); }
    });
  }

  function editor(q, done) {
    q = q || { lv: +f.lv || 3, q: '', opts: ['', '', '', ''], ans: 0, explain: '', active: true };
    const opts = q.opts.concat(['', '', '', '', '']).slice(0, 5);
    const w = openWin({ title: q.id ? '✏ 문제 고치기' : '➕ 문제 추가', width: 520, html: `<form class="mb-form" style="padding:14px">
      <div class="field"><label for="ae-lv">급</label><select class="input" id="ae-lv" name="lv">${[3, 2, 1].map(l => `<option value="${l}"${l === q.lv ? ' selected' : ''}>${l}급</option>`).join('')}</select></div>
      <div class="field"><label for="ae-q">문제</label><textarea class="input" id="ae-q" name="q" maxlength="300" rows="2" required>${esc(q.q)}</textarea></div>
      <div class="field"><label>보기 <small>(2~5개, 정답에 ● 표시 · 빈 칸은 빼요)</small></label>
        ${opts.map((o, j) => `<div class="row ae-orow"><label class="check" title="정답"><input type="radio" name="ans" value="${j}"${j === q.ans ? ' checked' : ''}> ${NUM[j]}</label><input class="input" name="o${j}" maxlength="80" value="${esc(o)}" style="flex:1"></div>`).join('')}</div>
      <div class="field"><label for="ae-x">해설 <small>(제출 뒤 보여 줘요)</small></label><textarea class="input" id="ae-x" name="explain" maxlength="300" rows="2">${esc(q.explain || '')}</textarea></div>
      <label class="check"><input type="checkbox" name="active"${q.active !== false ? ' checked' : ''}> 시험에 내기 (켜짐)</label>
      <div class="err-line" role="alert"></div>
      <div class="dlg-btns"><button class="btn primary" type="submit">💾 저장</button><button class="btn" type="button" data-x>취소</button></div></form>` });
    const fm = w.el.querySelector('form');
    fm.querySelector('[data-x]').onclick = () => w.close();
    fm.onsubmit = async e => {
      e.preventDefault();
      // 빈 보기를 빼면서 정답 번호도 같이 옮겨요
      const raw = [0, 1, 2, 3, 4].map(j => fm['o' + j].value.trim()), pick = +((fm.querySelector('[name=ans]:checked') || {}).value ?? -1);
      if (!raw[pick]) { fm.querySelector('.err-line').textContent = '⚠ 정답 보기를 고르고 내용을 적어 주세요.'; return; }
      const kept = raw.map((o, j) => [o, j]).filter(([o]) => o);
      const d = { id: q.id, lv: +fm.lv.value, q: fm.q.value, opts: kept.map(([o]) => o), ans: kept.findIndex(([, j]) => j === pick), explain: fm.explain.value, active: fm.active.checked };
      const btn = fm.querySelector('[type=submit]'); btn.disabled = true;
      try { await A.examQSave(d); w.close(); done(); } catch (x) { fm.querySelector('.err-line').textContent = '⚠ ' + x.message; btn.disabled = false; }
    };
    fm.q.focus();
  }

  function bulk(done) {
    const ex = '[3] 서울 지하철 2호선의 노선 색은?\n- 주황\n- 파랑\n* 초록\n- 보라\n> 2호선은 초록색이에요.\n\n[2] SRT의 서울 쪽 출발역은?\n- 서울역\n* 수서역\n- 용산역';
    const w = openWin({ title: '📋 여러 문제 넣기', width: 620, html: `<div style="padding:14px">
      <p class="hint">빈 줄로 문제를 나눠요. <code>[급] 문제</code> · <code>- 보기</code> · <code>* 정답 보기</code> · <code>&gt; 해설</code>(선택). JSON 배열 <code>[{lv,q,opts,ans,explain}]</code>도 돼요.</p>
      <textarea class="input" id="aeBT" style="width:100%;min-height:300px;font-family:monospace;font-size:12px" placeholder="${esc(ex)}"></textarea>
      <div class="err-line" role="alert"></div>
      <div class="dlg-btns"><button class="btn" type="button" id="aeBP">👁 미리 확인</button><button class="btn primary" type="button" id="aeBG">넣기</button><button class="btn" type="button" data-x>취소</button></div></div>` });
    const ta = w.el.querySelector('#aeBT'), err = w.el.querySelector('.err-line');
    const parse = () => { const t = ta.value.trim(); if (!t) throw new Error('내용을 붙여 넣어 주세요.'); if (/^\s*\[\s*\{/.test(t)) { const j = JSON.parse(t); if (!Array.isArray(j)) throw new Error('JSON 배열이어야 해요.'); return j; } return parseText(t); };
    w.el.querySelector('[data-x]').onclick = () => w.close();
    w.el.querySelector('#aeBP').onclick = () => { try { const l = parse(); err.textContent = `✅ ${l.length}문제 (3급 ${l.filter(q => q.lv == 3).length} · 2급 ${l.filter(q => q.lv == 2).length} · 1급 ${l.filter(q => q.lv == 1).length})`; } catch (e) { err.textContent = '⚠ ' + e.message; } };
    w.el.querySelector('#aeBG').onclick = async e => {
      const b = e.currentTarget; b.disabled = true;
      try { const l = parse(); const n = await A.examQImport(l); w.close(); await alertBox(`${n}문제를 넣었어요.`, '완료', '✅'); done(); }
      catch (x) { err.textContent = '⚠ ' + x.message; b.disabled = false; }
    };
  }

  window.AdminExam = { view, handles: p => p === 'exam', parseText };
})();
