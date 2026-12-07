/* ==========================================================
   exam.js — 🎓 덕력 검정 시험 (#/exam)
   · 3급 → 2급 → 1급. 급마다 10문제·10분, 합격선 3급 7 · 2급 8 · 1급 9개. 하루 급마다 3번.
   · 처음 합격하면 3급 +20P · 2급 +40P · 1급 +80P, 닉네임 옆에 자격 배지(Exam.badge, Community.nickHtml 이 붙여요).
   · 정답은 서버에만 있고 채점도 서버(exam_submit)가 해요. 문제는 운영진 센터 #/exam 에서 관리.
   데이터: api_qa.js (서버 v38_exam.sql)
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, fmtDate, alertBox, confirmBox } = K;
  const LV = { 3: { name: '3급', sub: '입문 · 노선 색·버스 종류·기본 상식', icon: '🥉' }, 2: { name: '2급', sub: '중급 · 철도 역사·버스 번호 체계·차량', icon: '🥈' }, 1: { name: '1급', sub: '고급 · 개통 연도·기술·궤간·전기 방식', icon: '🥇' } };
  let X = null, certs = new Map(), certsAt = 0, run = null;
  const R = () => A.examRules || { PASS: { 3: 7, 2: 8, 1: 9 }, REWARD: { 3: 20, 2: 40, 1: 80 }, PER: 10, LIMIT: 600, DAILY: 3 };
  const nick = (n, id) => window.Community ? window.Community.nickHtml(n, id, { noTitle: true }) : esc(n);

  /* ---------- 자격 배지 ---------- */
  async function loadCerts(force) {
    if (!A.examCerts || (!force && Date.now() - certsAt < 5 * 60e3)) return certs;
    certsAt = Date.now();
    try { certs = new Map((await A.examCerts()).map(c => [c.userId, c])); } catch (e) { /* v38 전이면 배지 없이 */ }
    return certs;
  }
  function badge(id) {
    const c = id && certs.get(id); if (!c) return '';
    return ` <span class="ex-badge l${c.lv}" title="덕력 검정 ${c.lv}급 합격">🎓${c.lv}급</span>`;
  }

  /* ---------- 첫 화면 ---------- */
  async function view() {
    stopRun();
    X.setAddr('', '덕력 검정');
    X.content.innerHTML = '<div class="loading">⏳ 시험장 여는 중…</div>';
    let my, holders;
    try { [my, holders] = await Promise.all([A.examMy(), loadCerts(true).then(m => [...m.values()])]); }
    catch (e) { X.content.innerHTML = X.errBox(e); return; }
    const r = R(), cert = my.cert, logged = !!A.me() && A.isMember();
    const passed = lv => cert && cert['l' + lv];
    const open = lv => lv === 3 || (cert && cert.lv <= lv + 1);
    const card = lv => {
      const L = LV[lv], used = (my.today || {})[lv] || 0, cnt = my.guest ? r.PER : (my.counts || {})[lv] || 0;
      const st = passed(lv) ? `<span class="ex-st ok">✅ 합격 · ${fmtDate(passed(lv)).slice(0, 10)}</span>`
        : open(lv) ? '<span class="ex-st">응시 가능</span>' : `<span class="ex-st lock">🔒 ${lv + 1}급 합격 뒤에 열려요</span>`;
      const can = logged && open(lv) && used < r.DAILY && cnt >= r.PER;
      return `<div class="ex-card raised l${lv}${passed(lv) ? ' done' : ''}${open(lv) ? '' : ' locked'}">
        <div class="ex-ch"><span class="ex-ic">${L.icon}</span><div><b>덕력 검정 ${L.name}</b><small>${L.sub}</small></div></div>
        ${st}
        <ul class="ex-rule"><li>${r.PER}문제 · ${r.LIMIT / 60}분 · <b>${r.PASS[lv]}개</b> 이상 맞히면 합격</li>
          <li>처음 합격 <b>+${r.REWARD[lv]}P</b> · 닉네임 옆 <span class="ex-badge l${lv}">🎓${lv}급</span></li>
          <li>오늘 ${logged ? `<b>${Math.max(0, r.DAILY - used)}</b>/${r.DAILY}번 남음` : `하루 ${r.DAILY}번`}${cnt < r.PER ? ` · <span class="ex-warn">문제 준비 중 (${cnt}/${r.PER})</span>` : ''}</li></ul>
        <button type="button" class="btn${can ? ' primary' : ''}" data-start="${lv}"${can ? '' : ' disabled'}>${passed(lv) ? '🔁 다시 보기' : '✏ 시험 보기'}</button></div>`;
    };
    const byLv = lv => holders.filter(h => h.lv === lv);
    X.content.innerHTML = `
      <div class="ex-hero"><div><h2 class="page-title" style="margin:0">🎓 덕력 검정 시험</h2>
        <p>버스·철도 덕력을 시험으로 인증해요. 3급부터 차례로 합격하면 닉네임 옆에 자격 배지가 붙어요.</p></div>
        ${cert ? `<div class="ex-mine"><small>내 자격</small><span class="ex-badge big l${cert.lv}">🎓 ${cert.lv}급</span></div>` : ''}</div>
      ${logged ? '' : `<div class="msg info">🔒 시험은 로그인한 회원만 볼 수 있어요. <button class="btn primary sm" type="button" data-login>🔑 로그인</button></div>`}
      <div class="ex-cards">${[3, 2, 1].map(card).join('')}</div>
      ${my.recent && my.recent.length ? `<div class="sub-title"><span>🧾 내 최근 기록</span></div>
        <table class="tbl"><thead><tr><th>날짜</th><th>급</th><th>점수</th><th>결과</th></tr></thead><tbody>${my.recent.map(x => `<tr><td class="c">${fmtDate(x.started)}</td><td class="c">${x.lv}급</td><td class="c">${x.score}/${x.total}</td><td class="c">${x.passed ? '<b class="ex-ok">합격</b>' : '불합격'}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="sub-title"><span>🏅 합격자 명단</span><span class="hint">${holders.length}명</span></div>
      <div class="ex-hall">${[1, 2, 3].map(lv => `<div class="ex-hl raised"><b>${LV[lv].icon} ${lv}급</b> <small>${byLv(lv).length}명</small>
        <div class="ex-names">${byLv(lv).slice(0, 60).map(h => nick(h.nick, h.userId)).join(' ') || '<span class="hint">아직 없어요. 첫 합격자가 되어 보세요!</span>'}</div></div>`).join('')}</div>`;
    const lg = X.content.querySelector('[data-login]'); if (lg) lg.onclick = () => window.Member.open('login');
    X.content.querySelectorAll('[data-start]').forEach(b => b.onclick = () => start(+b.dataset.start, b));
  }

  /* ---------- 시험 ---------- */
  function stopRun() { if (run) { clearInterval(run.timer); window.removeEventListener('beforeunload', run.leave); run = null; } }
  async function start(lv, btn) {
    const r = R();
    if (!(await confirmBox(`덕력 검정 ${lv}급 시험을 시작할까요?\n${r.PER}문제 · ${r.LIMIT / 60}분 · ${r.PASS[lv]}개 이상 합격\n시작하면 오늘 응시 횟수에 들어가요.`, `🎓 ${lv}급 시험`, '시작', '취소'))) return;
    btn.disabled = true;
    let t;
    try { t = await A.examStart(lv); } catch (e) { btn.disabled = false; return alertBox(e.message || String(e), '시험', '⚠️'); }
    stopRun();
    const ans = new Array(t.questions.length).fill(null), end = Date.now() + (t.limit || r.LIMIT) * 1000;
    run = { id: t.id, leave: e => { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', run.leave);
    X.setAddr('', `덕력 검정 ${lv}급`);
    X.content.innerHTML = `
      <div class="ex-run">
        <div class="ex-top raised"><b>🎓 ${lv}급 시험</b><span class="ex-prog"><span id="exDone">0</span>/${t.questions.length} 풀었어요</span><span class="ex-time" id="exTime" aria-live="off"></span>
          <button type="button" class="btn primary sm" id="exSend">제출</button></div>
        <ol class="ex-qs">${t.questions.map((q, i) => `<li class="ex-q raised" data-i="${i}"><p class="ex-qt"><b>Q${i + 1}.</b> ${esc(q.q)}</p>
          <div class="ex-opts" role="radiogroup" aria-label="Q${i + 1} 보기">${q.opts.map((o, j) => `<label class="ex-opt"><input type="radio" name="q${i}" value="${j}"><span><i>${'①②③④⑤'[j]}</i> ${esc(o)}</span></label>`).join('')}</div></li>`).join('')}</ol>
        <div class="row" style="justify-content:center;margin:14px 0"><button type="button" class="btn primary" id="exSend2">📝 답안 제출</button></div>
      </div>`;
    const box = X.content.querySelector('.ex-run');
    box.addEventListener('change', e => {
      const q = e.target.closest('.ex-q'); if (!q) return;
      ans[+q.dataset.i] = +e.target.value; q.classList.add('on');
      box.querySelector('#exDone').textContent = ans.filter(x => x != null).length;
    });
    let sending = false;
    const send = async auto => {
      if (sending || !run) return;
      const left = ans.filter(x => x == null).length;
      if (!auto && left && !(await confirmBox(`아직 ${left}문제를 안 풀었어요. 그래도 낼까요?`, '제출', '제출', '더 풀기'))) return;
      sending = true; box.querySelectorAll('#exSend,#exSend2').forEach(b => { b.disabled = true; });
      try { const res = await A.examSubmit(t.id, ans); stopRun(); result(lv, res); }
      catch (e) { sending = false; box.querySelectorAll('#exSend,#exSend2').forEach(b => { b.disabled = false; }); alertBox(e.message || String(e), '제출', '⚠️'); }
    };
    box.querySelector('#exSend').onclick = () => send(false);
    box.querySelector('#exSend2').onclick = () => send(false);
    const tick = () => {
      if (!run || !document.body.contains(box)) { stopRun(); return; }   // 다른 화면으로 가면 멈춰요
      const s = Math.max(0, Math.round((end - Date.now()) / 1000)), el = box.querySelector('#exTime');
      el.textContent = `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; el.classList.toggle('warn', s <= 60);
      if (s <= 0) { clearInterval(run.timer); alertBox('시간이 다 됐어요. 지금까지 푼 답으로 제출해요.', '시간 끝', '⏱'); send(true); }
    };
    run.timer = setInterval(tick, 500); tick();
  }

  /* ---------- 결과 ---------- */
  async function result(lv, res) {
    if (res.passed) { await loadCerts(true); if (X.refreshUser) X.refreshUser(); }
    const r = R();
    X.content.innerHTML = `
      <div class="ex-res raised ${res.passed ? 'pass' : 'fail'}">
        <div class="ex-big">${res.passed ? '🎉' : '📚'}</div>
        <h2>${lv}급 ${res.passed ? '합격!' : '불합격'}</h2>
        <p class="ex-score"><b>${res.score}</b> / ${res.total} <small>(합격선 ${res.need || r.PASS[lv]}개)</small></p>
        ${res.late ? '<p class="ex-warn">⏱ 제한 시간을 넘겨서 합격으로 치지 않았어요.</p>' : ''}
        ${res.passed ? `<p>닉네임 옆에 <span class="ex-badge l${lv}">🎓${lv}급</span> 배지가 붙어요.${res.reward ? ` 처음 합격 보상 <b>+${res.reward}P</b>!` : ''}</p>${lv > 1 ? `<p class="hint">이제 ${lv - 1}급에 도전할 수 있어요.</p>` : '<p class="hint">최고 등급 1급 덕후 인증! 🏆</p>'}` : '<p class="hint">해설을 읽고 다시 도전해 보세요.</p>'}
        <div class="row" style="justify-content:center;gap:8px;margin-top:10px"><button type="button" class="btn primary" data-home>🎓 시험장으로</button></div>
      </div>
      <div class="sub-title"><span>📖 채점 · 해설</span></div>
      <ol class="ex-qs">${(res.review || []).map((q, i) => { const ok = q.pick != null && +q.pick === q.ans; return `<li class="ex-q raised ${ok ? 'right' : 'wrong'}">
        <p class="ex-qt"><b>${ok ? '⭕' : '❌'} Q${i + 1}.</b> ${esc(q.q)}</p>
        <div class="ex-opts">${q.opts.map((o, j) => `<div class="ex-opt r${j === q.ans ? ' ans' : ''}${q.pick != null && j === +q.pick && j !== q.ans ? ' bad' : ''}"><span><i>${'①②③④⑤'[j]}</i> ${esc(o)}${j === q.ans ? ' <b>정답</b>' : q.pick != null && j === +q.pick ? ' <small>내 답</small>' : ''}</span></div>`).join('')}</div>
        ${q.explain ? `<p class="ex-ex">💡 ${esc(q.explain)}</p>` : ''}${q.pick == null ? '<p class="ex-warn">안 푼 문제예요.</p>' : ''}</li>`; }).join('')}</ol>`;
    // 이미 #/exam 주소라 링크로는 화면이 안 바뀌어요. 버튼으로 첫 화면을 다시 그려요.
    X.content.insertAdjacentHTML('beforeend', '<div class="row" style="justify-content:center;margin:14px 0"><button type="button" class="btn primary" data-home>🎓 시험장으로</button></div>');
    X.content.querySelectorAll('[data-home]').forEach(b => b.onclick = () => { view(); window.scrollTo(0, 0); });
    X.content.scrollTop = 0; window.scrollTo(0, 0);
  }

  window.Exam = { init(x) { X = x; }, view, loadCerts, badge };
})();
