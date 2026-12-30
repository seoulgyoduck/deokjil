/* ==========================================================
   member.js — 회원 가입·로그인·내 정보
   · 이메일 가입: 이메일·닉네임(중복확인)·비밀번호·확인·개인정보 동의 → 메일 인증번호
   · Google·GitHub·Discord: 처음엔 그 이메일로 가입 양식 + 인증번호, 다음부턴 바로 로그인
   · 이메일로 가입한 뒤 내 정보에서 Google·GitHub·Discord 연동
   ========================================================== */
(function () {
  'use strict';
  const A = window.API;
  const { esc, openWin, alertBox, confirmBox } = window.Common;

  const G_SVG = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
  const GH_SVG = '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
  const DC_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.1.246.198.373.292a.077.077 0 0 1-.007.128 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.331c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.332-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.332-.946 2.418-2.157 2.418z"/></svg>';
  const WK = window.WikiLogin && window.WikiLogin.CLIENT ? window.WikiLogin : null;
  const PROV = { google: ['Google', G_SVG], github: ['GitHub', GH_SVG], discord: ['Discord', DC_SVG], wikipedia: ['위키백과', WK ? WK.ICON : ''] };
  const ON = ['google', 'github', 'discord'].concat(WK ? ['wikipedia'] : []); // 버튼으로 보여 줄 로그인 (Supabase에서 켠 것만, 위키백과는 js/wikilogin.js CLIENT가 있을 때)

  const CONSENT = `<details class="mb-terms"><summary>개인정보 수집·이용 안내 보기</summary>
    <ul><li><b>수집 항목</b>: 이메일 주소, 비밀번호(복원할 수 없게 암호화해서 저장)</li>
    <li><b>수집 목적</b>: 회원 확인과 로그인, 가입·비밀번호 찾기 인증 메일 보내기</li>
    <li><b>보관 기간</b>: 회원 탈퇴 때까지 (탈퇴하면 바로 지워요)</li>
    <li>Google·GitHub·Discord로 가입하면 그 계정이 알려 주는 이메일과 이름·프로필 사진 주소가, 위키백과로 가입하면 위키백과 사용자 이름이 함께 저장될 수 있어요.</li>
    <li>닉네임은 댓글·랭킹·사진에 공개돼요.</li>
    <li>동의하지 않으면 가입할 수 없어요. 가입하지 않아도 글 읽기·댓글·공감은 할 수 있어요.</li>
    <li><a href="privacy.html" target="_blank" rel="noopener">개인정보처리방침 전체 보기</a></li></ul></details>`;

  // Supabase에서 아직 안 켠 로그인(예: Discord)은 버튼을 숨김 (/auth/v1/settings 의 external)
  (function hideOff() {
    const C = window.SITE_CONFIG || {}; if (!C.supabaseUrl || !window.fetch) return;
    fetch(C.supabaseUrl.replace(/\/$/, '') + '/auth/v1/settings', { headers: { apikey: C.supabaseAnonKey } }).then(r => r.ok ? r.json() : null).then(j => {
      const off = ON.filter(p => j && j.external && j.external[p] === false); if (!off.length) return;
      const st = document.createElement('style'); st.textContent = off.map(p => `[data-oauth="${p}"],[data-link="${p}"],.mb-link-${p}`).join(',') + '{display:none!important}'; document.head.append(st);
    }).catch(() => { });
  })();
  const oauthBtns = verb => `<div class="mb-oauth">${ON.map(p => `<button class="btn mb-${p}" type="button" data-oauth="${p}">${PROV[p][1]}<span>${PROV[p][0]}로 ${verb}</span></button>`).join('')}</div>`;
  const pwFields = `<div class="field"><label for="mb-pw">비밀번호 <small>(6글자 이상)</small></label><input id="mb-pw" class="input" type="password" name="pw" autocomplete="new-password" minlength="6" maxlength="72" required></div>
    <div class="field"><label for="mb-pw2">비밀번호 확인</label><input id="mb-pw2" class="input" type="password" name="pw2" autocomplete="new-password" required></div>`;
  const nickField = `<div class="field"><label for="mb-nick">닉네임 <small>(한글·영문·숫자·_ 2~10글자)</small></label>
    <div class="mb-row"><input id="mb-nick" class="input" name="nick" maxlength="10" autocomplete="nickname" required><button class="btn" type="button" data-checknick>중복확인</button></div>
    <div class="mb-note" data-nicknote></div></div>`;
  const agreeField = `<label class="mb-agree"><input type="checkbox" name="agree"> <span>개인정보(이메일·비밀번호) 수집·이용에 동의해요 <b>(필수)</b></span></label>${CONSENT}`;

  /* 닉네임 중복확인: 확인한 닉네임을 기억해 두고, 바뀌면 다시 확인하게 해요 */
  function bindNick(f) {
    let checked = '';
    const note = f.querySelector('[data-nicknote]');
    const set = (t, ok) => { note.textContent = t; note.className = 'mb-note' + (ok === true ? ' ok' : ok === false ? ' bad' : ''); };
    f.nick.addEventListener('input', () => { if (f.nick.value.trim() !== checked) { checked = ''; set(''); } });
    f.querySelector('[data-checknick]').onclick = async () => {
      const n = f.nick.value.trim(); set('확인하는 중…');
      try { await A.checkNick(n); checked = n; set('✓ 쓸 수 있는 닉네임이에요.', true); }
      catch (e) { checked = ''; set('✕ ' + e.message, false); }
    };
    return () => { if (!checked || checked !== f.nick.value.trim()) throw new Error('닉네임 중복확인을 해 주세요.'); };
  }
  function checkPw(f) {
    if (f.pw.value.length < 6) throw new Error('비밀번호는 6글자 이상이어야 해요.');
    if (f.pw.value !== f.pw2.value) throw new Error('비밀번호 확인이 달라요.');
    if (!f.agree.checked) throw new Error('개인정보 수집·이용에 동의해야 가입할 수 있어요.');
  }
  async function busy(btn, fn) { btn.disabled = true; try { return await fn(); } finally { btn.disabled = false; } }
  const done = async (text) => { await alertBox(text, '덕질역', '🎉'); location.reload(); };

  /* 인증번호 입력 단계 (같은 창 안에서 화면만 바꿔요) */
  function codeStep(w, { email, kind, demoCode, intro, sendError }) {
    const box = w.el.querySelector('.mb-body');
    box.innerHTML = `<form class="mb-form" autocomplete="off">
      <p class="mb-lead">📮 <b>${esc(email)}</b>(으)로 ${sendError ? '인증번호를 보내려 했는데 메일이 나가지 않았어요.<br>아래 "인증번호 다시 받기"를 눌러 주세요.' : '인증번호를 보냈어요.<br>' + esc(intro || '메일에 적힌 숫자를 입력하면 가입이 끝나요.')}</p>
      ${demoCode ? `<div class="msg info">데모 모드라 메일 대신 여기 보여 줘요: <b>${esc(demoCode)}</b></div>` : ''}
      <div class="field"><label for="mb-code">인증번호</label><input id="mb-code" class="input mb-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></div>
      <div class="mb-note">메일이 안 보이면 스팸함도 확인해 주세요. 인증번호는 1시간 동안 쓸 수 있어요.</div>
      <div class="err-line" role="alert"></div>
      <div class="dlg-btns"><button class="btn primary" type="submit">확인</button><button class="btn" type="button" data-resend>인증번호 다시 받기</button></div></form>`;
    const f = box.querySelector('form'), err = f.querySelector('.err-line');
    if (sendError) err.textContent = '⚠ ' + sendError;
    f.code.focus();
    f.querySelector('[data-resend]').onclick = e => busy(e.currentTarget, async () => {
      err.textContent = '';
      try { const r = await A.sendCode(email, kind); err.textContent = '✓ 다시 보냈어요.' + (r && r.demoCode ? ` (데모: ${r.demoCode})` : ''); }
      catch (x) { err.textContent = '⚠ ' + x.message; }
    });
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
      err.textContent = '';
      try { const me = await A.verifyCode(email, f.code.value, kind); w.close(); await done(`가입이 끝났어요! ${me && me.nick ? me.nick + '님, ' : ''}환영해요.\n이제 댓글·랭킹에 닉네임이 표시되고, 출사 사진도 올릴 수 있어요.`); }
      catch (x) { err.textContent = '⚠ ' + x.message; }
    }); };
  }

  /* ---------- 로그인 · 회원가입 창 ---------- */
  function open(tab) {
    const w = openWin({ title: '덕질역 회원', width: 400, html: `<div class="tabs"><button class="tab" type="button" data-m="login">로그인</button><button class="tab" type="button" data-m="signup">회원가입</button></div><div class="mb-body"></div>` });
    const box = w.el.querySelector('.mb-body');
    const bindOauth = () => box.querySelectorAll('[data-oauth]').forEach(b => b.onclick = () => busy(b, async () => {
      try { await A.oauth(b.dataset.oauth); } catch (x) { box.querySelector('.err-line').textContent = '⚠ ' + x.message; }
    }));
    function show(m) {
      w.el.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.m === m));
      if (m === 'login') {
        box.innerHTML = `${oauthBtns('로그인')}<div class="mb-or"><span>또는 이메일로</span></div>
          <form class="mb-form" autocomplete="on">
            <div class="field"><label for="mb-id">이메일 <small>(가입·Google·GitHub·Discord 이메일 또는 닉네임)</small></label><input id="mb-id" class="input" name="id" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="you@example.com" required></div>
            <div class="field"><label for="mb-lpw">비밀번호</label><input id="mb-lpw" class="input" type="password" name="pw" autocomplete="current-password" required></div>
            <div class="err-line" role="alert"></div>
            <div class="dlg-btns"><button class="btn primary" type="submit">로그인</button><button class="btn" type="button" data-forgot>비밀번호 찾기</button></div></form>`;
        const f = box.querySelector('form'), err = f.querySelector('.err-line');
        f.querySelector('[data-forgot]').onclick = () => forgot(w, f.id.value.trim());
        f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
          err.textContent = '';
          try { await A.loginEmail(f.id.value, f.pw.value); w.close(); location.reload(); }
          catch (x) {
            if (x.unconfirmed) {
              let r = null, se = null; try { r = await A.sendCode(x.unconfirmed, 'signup'); } catch (y) { se = y.message; }
              codeStep(w, { email: x.unconfirmed, kind: 'signup', demoCode: r && r.demoCode, sendError: se, intro: '아직 이메일 인증을 안 마쳤어요. 새로 보낸 인증번호를 입력해 주세요.' });
            } else err.textContent = '⚠ ' + x.message;
          }
        }); };
        f.id.focus();
      } else {
        box.innerHTML = `${oauthBtns('가입')}<div class="mb-or"><span>또는 이메일로 가입</span></div>
          <form class="mb-form" autocomplete="on">
            <div class="field"><label for="mb-email">이메일</label><input id="mb-email" class="input" type="email" name="email" autocomplete="email" placeholder="you@example.com" required></div>
            ${nickField}${pwFields}${agreeField}
            <div class="err-line" role="alert"></div>
            <div class="dlg-btns"><button class="btn primary" type="submit">가입하기</button></div></form>`;
        const f = box.querySelector('form'), err = f.querySelector('.err-line'), nickOk = bindNick(f);
        f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
          err.textContent = '';
          try {
            nickOk(); checkPw(f);
            const r = await A.signupEmail({ email: f.email.value, nick: f.nick.value, pw: f.pw.value });
            if (r.done) { w.close(); return done('가입이 끝났어요! 환영해요.'); }
            codeStep(w, r);
          } catch (x) { err.textContent = '⚠ ' + x.message; }
        }); };
        f.email.focus();
      }
      bindOauth();
    }
    w.el.querySelectorAll('.tab').forEach(t => t.onclick = () => show(t.dataset.m));
    show(tab === 'signup' ? 'signup' : 'login');
    return w;
  }

  /* ---------- 비밀번호 찾기 ---------- */
  function forgot(w, email) {
    w.el.querySelectorAll('.tab').forEach(t => t.classList.remove('on'));
    const box = w.el.querySelector('.mb-body');
    box.innerHTML = `<form class="mb-form"><p class="mb-lead">가입한 이메일로 인증번호를 보내 드려요.</p>
      <div class="field"><label for="mb-fe">이메일</label><input id="mb-fe" class="input" type="email" name="email" value="${esc(email && email.includes('@') ? email : '')}" required></div>
      <div class="err-line" role="alert"></div><div class="dlg-btns"><button class="btn primary" type="submit">인증번호 받기</button></div></form>`;
    const f = box.querySelector('form'), err = f.querySelector('.err-line'); f.email.focus();
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
      err.textContent = '';
      const em = f.email.value.trim();
      try {
        const r = await A.sendCode(em, 'login');
        box.innerHTML = `<form class="mb-form" autocomplete="off"><p class="mb-lead">📮 <b>${esc(em)}</b>(으)로 인증번호를 보냈어요.</p>
          ${r && r.demoCode ? `<div class="msg info">데모 모드 인증번호: <b>${esc(r.demoCode)}</b></div>` : ''}
          <div class="field"><label for="mb-code">인증번호</label><input id="mb-code" class="input mb-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></div>
          <div class="field"><label for="mb-pw">새 비밀번호 <small>(6글자 이상)</small></label><input id="mb-pw" class="input" type="password" name="pw" autocomplete="new-password" required></div>
          <div class="field"><label for="mb-pw2">새 비밀번호 확인</label><input id="mb-pw2" class="input" type="password" name="pw2" autocomplete="new-password" required></div>
          <div class="err-line" role="alert"></div><div class="dlg-btns"><button class="btn primary" type="submit">비밀번호 바꾸기</button></div></form>`;
        const g = box.querySelector('form'), er = g.querySelector('.err-line'); g.code.focus();
        g.onsubmit = ev => { ev.preventDefault(); busy(g.querySelector('[type=submit]'), async () => {
          er.textContent = '';
          try { if (g.pw.value !== g.pw2.value) throw new Error('새 비밀번호 확인이 달라요.'); await A.resetPassword(em, g.code.value, g.pw.value); w.close(); await done('비밀번호를 바꾸고 로그인했어요.'); }
          catch (x) { er.textContent = '⚠ ' + x.message; }
        }); };
      } catch (x) { err.textContent = '⚠ ' + x.message; }
    }); };
  }

  /* ---------- Google·GitHub로 처음 들어온 사람: 가입 마무리 ---------- */
  function complete() {
    const p = A.pending(); if (!p) return;
    const name = (PROV[p.provider] || [p.provider])[0];
    const w = openWin({ title: '가입 마무리', width: 400, html: '<div class="mb-body"></div>' });
    const box = w.el.querySelector('.mb-body');
    const cancel = async () => { if (await confirmBox('가입을 그만두고 로그아웃할까요?\n(나중에 다시 ' + name + '로 들어오면 이어서 할 수 있어요)', '가입 취소', '로그아웃', '계속하기')) { await A.logout(); location.reload(); } };
    if (p.nick && p.needEmail) {   /* 위키백과로 와서 닉네임은 정했고 진짜 이메일 인증만 남은 상태 */
      box.innerHTML = `<form class="mb-form"><p class="mb-lead"><b>${esc(p.nick)}</b>님, 이메일 인증만 남았어요.</p>
        <div class="field"><label for="mb-email">이메일</label><input id="mb-email" class="input" type="email" name="email" autocomplete="email" placeholder="you@example.com" required></div>
        <div class="err-line" role="alert"></div><div class="dlg-btns"><button class="btn primary" type="submit">인증번호 받기</button><button class="btn" type="button" data-cancel>로그아웃</button></div></form>`;
      const f = box.querySelector('form');
      f.querySelector('[data-cancel]').onclick = cancel;
      f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
        const em = f.email.value.trim().toLowerCase();
        try { if (/@deokjil\.site$/i.test(em)) throw new Error('이메일 주소를 확인해 주세요.'); await A.sendCode(em, 'change'); codeStep(w, { email: em, kind: 'change' }); }
        catch (x) { f.querySelector('.err-line').textContent = '⚠ ' + x.message; }
      }); };
      return;
    }
    if (p.nick) {   /* 닉네임까지 정했고 메일 인증만 남은 상태 */
      box.innerHTML = `<form class="mb-form"><p class="mb-lead"><b>${esc(p.nick)}</b>님, 이메일 인증만 남았어요.</p>
        <div class="err-line" role="alert"></div><div class="dlg-btns"><button class="btn primary" type="submit">${esc(p.email)}로 인증번호 받기</button><button class="btn" type="button" data-cancel>로그아웃</button></div></form>`;
      const f = box.querySelector('form');
      f.querySelector('[data-cancel]').onclick = cancel;
      f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
        try { await A.sendCode(p.email, 'login'); codeStep(w, { email: p.email, kind: 'login' }); }
        catch (x) { f.querySelector('.err-line').textContent = '⚠ ' + x.message; }
      }); };
      return;
    }
    box.innerHTML = `<form class="mb-form" autocomplete="on"><p class="mb-lead">${p.wiki ? `🌐 위키백과 <b>${esc(p.wiki)}</b>님, 반가워요!<br>` : ''}${esc(name)} 계정으로 처음 오셨네요!<br>몇 가지만 정하고 이메일 인증을 한 번 하면 가입이 끝나요.<br><small>다음부터는 ${esc(name)} 버튼만 누르면 바로 로그인돼요.</small></p>
      ${p.needEmail ? `<div class="field"><label for="mb-email">이메일 <small>(로그인·비밀번호 찾기에 써요. 인증번호를 보내 드려요)</small></label><input id="mb-email" class="input" type="email" name="email" autocomplete="email" placeholder="you@example.com" required></div>`
        : `<div class="field"><label for="mb-email">이메일 <small>(${esc(name)}에서 가져왔어요)</small></label><input id="mb-email" class="input" name="email" value="${esc(p.email)}" readonly></div>`}
      ${nickField}${pwFields}${agreeField}
      <div class="err-line" role="alert"></div>
      <div class="dlg-btns"><button class="btn primary" type="submit">가입하기</button><button class="btn" type="button" data-cancel>취소</button></div></form>`;
    const f = box.querySelector('form'), err = f.querySelector('.err-line'), nickOk = bindNick(f);
    f.querySelector('[data-cancel]').onclick = cancel;
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
      err.textContent = '';
      try { nickOk(); checkPw(f); codeStep(w, await A.completeSignup({ nick: f.nick.value, pw: f.pw.value, email: f.email.value })); }
      catch (x) { err.textContent = '⚠ ' + x.message; }
    }); };
    f.nick.focus();
  }

  /* 이메일 바꾸기 인증번호 단계. addr: 번호를 받은 주소, target: 바꿀 새 이메일 */
  function mailCode(form, addr, target, demoCode, old) {
    form.innerHTML = `<p class="mb-lead">📮 <b>${esc(addr)}</b>(으)로 인증번호를 보냈어요.${old ? '<br>보안을 위해 지금 이메일로 온 번호도 한 번 더 확인해요.' : ''}</p>
      ${demoCode ? `<div class="msg info">데모 모드 인증번호: <b>${esc(demoCode)}</b></div>` : ''}
      <div class="field"><label for="mb-mc">인증번호</label><input id="mb-mc" class="input mb-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></div>
      <div class="mb-note">메일이 안 보이면 스팸함도 확인해 주세요.</div>
      <div class="err-line" role="alert"></div>
      <div class="row"><button class="btn primary" type="submit">확인</button> <button class="btn" type="button" data-again>처음부터</button></div>`;
    const err = form.querySelector('.err-line'); form.code.focus();
    form.querySelector('[data-again]').onclick = () => location.reload();
    form.onsubmit = e => { e.preventDefault(); busy(form.querySelector('[type=submit]'), async () => {
      err.textContent = '';
      try {
        const r = await A.confirmEmailChange(addr, form.code.value, target);
        if (r.done) { await alertBox(`이메일을 ${target}(으)로 바꿨어요.\n이제 이 이메일로 로그인하고 비밀번호를 찾을 수 있어요.`, '완료', '✅'); location.reload(); return; }
        if (r.needOld && !/@deokjil\.site$/i.test(r.needOld)) return mailCode(form, r.needOld, target, null, true);
        err.textContent = '⚠ 이메일이 아직 안 바뀌었어요. 운영진에게 알려 주세요. (Supabase "Secure email change"를 꺼야 해요)';
      } catch (x) { err.textContent = '⚠ ' + x.message; }
    }); };
  }

  /* ---------- 내 정보 (#/me) ---------- */
  function page(el) {
    const me = A.me();
    if (!me || !A.isMember()) {
      el.innerHTML = `<h2 class="page-title">👤 내 정보</h2><div class="panel raised" style="text-align:center;padding:24px">
        <p>로그인하면 댓글·미니게임 랭킹에 내 닉네임이 표시되고, 사진 갤러리에 사진을 올릴 수 있어요.</p>
        <p style="margin-top:12px"><button class="btn primary" type="button" data-login>🔑 로그인</button> <button class="btn" type="button" data-signup>회원가입</button></p></div>`;
      el.querySelector('[data-login]').onclick = () => (A.pending() ? complete() : open('login'));
      el.querySelector('[data-signup]').onclick = () => (A.pending() ? complete() : open('signup'));
      return;
    }
    const acc = A.account() || { email: '', providers: [], linked: {} };
    const linked = acc.linked || {};
    const staff = me.role === 'admin' || me.role === 'author';
    // 로그인 이메일이 없으면(예전 닉네임 계정) 연동한 계정의 이메일을 참고로 보여 줘요
    const shownEmail = acc.email || (Object.values(linked)[0] ? Object.values(linked)[0] + ' (연동)' : '-');
    el.innerHTML = `<h2 class="page-title">👤 내 정보</h2>
      <div class="panel raised mb-info"><div><small>닉네임</small><b>${staff ? '👑 ' : ''}${esc(me.nick)}</b></div><div><small>이메일</small><b>${esc(shownEmail)}</b></div><div><small>구분</small><b>${me.role === 'admin' ? '운영진' : me.role === 'author' ? '글쓴이' : '회원'}</b></div></div>
      ${staff ? '<p><a class="btn" href="admin.html">🛠 관리자 센터</a></p>' : ''}
      ${me.suspendedUntil && new Date(me.suspendedUntil) > new Date() ? `<div class="msg err">⛔ 이용이 정지된 계정이에요. (${esc(new Date(me.suspendedUntil).toLocaleString('ko-KR'))}까지)${me.suspendReason ? '<br>이유: ' + esc(me.suspendReason) : ''}</div>` : ''}
      <div class="sub-title"><span>🚉 커뮤니티</span></div><div id="cmPanel"></div>
      <div class="sub-title"><span>🔗 로그인 연동</span></div>
      <div class="mb-links">${ON.map(p => `<div class="mb-link mb-link-${p}">${PROV[p][1]}<b>${PROV[p][0]}${linked[p] ? `<small class="mb-mail">${esc(linked[p])}</small>` : ''}</b>${acc.providers.includes(p) ? '<span class="mb-on">✓ 연결됨</span>' : `<button class="btn sm" type="button" data-link="${p}">연동하기</button>`}</div>`).join('')}</div>
      <div class="hint">연동하면 다음부터 그 버튼만 눌러서 로그인할 수 있어요.${acc.email ? ' 가입한 이메일과 같은 이메일의 계정은 처음 로그인할 때 자동으로 연결돼요.' : ''}</div>
      <div class="sub-title"><span>📧 이메일 바꾸기</span></div>
      <form class="mb-form mb-pwform" id="mbMail">
        <div class="hint">로그인·비밀번호 찾기에 쓰는 이메일이에요. 지금: <b>${esc(acc.email || '없음 (닉네임 계정)')}</b></div>
        <div class="field"><label for="mb-nm">새 이메일</label><input id="mb-nm" class="input" type="email" name="email" autocomplete="email" placeholder="you@example.com" required></div>
        <div class="err-line" role="alert"></div><button class="btn" type="submit">인증번호 받기</button></form>
      ${acc.email ? `<div class="sub-title"><span>🔑 비밀번호 바꾸기</span></div>
      <form class="mb-form mb-pwform" id="mbPw">${acc.hasPassword ? '<div class="field"><label for="mb-old">현재 비밀번호</label><input id="mb-old" class="input" type="password" name="old" autocomplete="current-password" required></div>' : ''}
        <div class="field"><label for="mb-pw">새 비밀번호 <small>(6글자 이상)</small></label><input id="mb-pw" class="input" type="password" name="pw" autocomplete="new-password" required></div>
        <div class="field"><label for="mb-pw2">새 비밀번호 확인</label><input id="mb-pw2" class="input" type="password" name="pw2" autocomplete="new-password" required></div>
        <div class="err-line" role="alert"></div><button class="btn" type="submit">비밀번호 바꾸기</button></form>` : ''}
      <div class="sub-title"><span>🚪 계정</span></div>
      <div class="row"><button class="btn" type="button" data-logout>로그아웃</button>${staff ? '' : ' <button class="btn danger" type="button" data-leave>회원 탈퇴</button>'}</div>`;
    if (window.Community) window.Community.mePanel(el.querySelector('#cmPanel'));
    el.querySelectorAll('[data-link]').forEach(b => b.onclick = () => busy(b, async () => { try { await A.linkProvider(b.dataset.link); } catch (x) { alertBox(x.message, '연동 실패', '⚠️'); } }));
    const mf = el.querySelector('#mbMail');
    mf.onsubmit = e => { e.preventDefault(); busy(mf.querySelector('[type=submit]'), async () => {
      const err = mf.querySelector('.err-line'); err.textContent = '';
      try { const r = await A.changeEmail(mf.email.value); mailCode(mf, r.email, r.email, r.demoCode); }
      catch (x) { err.textContent = '⚠ ' + x.message; }
    }); };
    const pf = el.querySelector('#mbPw');
    if (pf) pf.onsubmit = e => { e.preventDefault(); busy(pf.querySelector('[type=submit]'), async () => {
      const err = pf.querySelector('.err-line'); err.textContent = '';
      try { if (pf.pw.value !== pf.pw2.value) throw new Error('새 비밀번호 확인이 달라요.'); await A.changeMyPassword(pf.old ? pf.old.value : '', pf.pw.value); pf.reset(); alertBox('비밀번호를 바꿨어요.', '완료', '✅'); }
      catch (x) { err.textContent = '⚠ ' + x.message; }
    }); };
    el.querySelector('[data-logout]').onclick = async () => { await A.logout(); location.hash = '#/'; location.reload(); };
    const lv = el.querySelector('[data-leave]');
    if (lv) lv.onclick = async () => {
      if (!(await confirmBox('정말 탈퇴할까요?\n이메일·비밀번호, 댓글, 포인트·쪽지가 지워지고 되돌릴 수 없어요.\n(올린 사진은 운영진에게 삭제를 요청해 주세요)', '회원 탈퇴', '탈퇴하기', '취소'))) return;
      const delPosts = await confirmBox('내가 쓴 글도 지울까요?\n"남기기"를 고르면 글은 "탈퇴한 회원" 이름으로 남아요.', '쓴 글', '글도 지우기', '남기기');
      try { await A.deleteMe(delPosts); await alertBox('탈퇴했어요. 그동안 고마웠어요.', '회원 탈퇴', '👋'); location.hash = '#/'; location.reload(); }
      catch (x) { alertBox(x.message, '오류', '⚠️'); }
    };
  }

  window.Member = { open, complete, page };
})();
