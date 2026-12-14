/* 운영진 센터 — 🔑 인증키 (운영자만): 함수 비밀값·금고에 넣어 둔 외부 API 인증키 보기 · 복사
   서버 supabase/functions/keys: 목록은 가린 값만, 전체 값은 비밀번호를 서버에서 다시 확인한 뒤 키 하나씩 */
(function () {
  'use strict';
  const A = window.API, { esc, alertBox } = window.Common;
  const C = window.SITE_CONFIG || {};
  async function call(body) {
    const token = A.accessToken ? await A.accessToken() : null;
    if (!token || !C.supabaseUrl) throw new Error('로그인한 운영자만 쓸 수 있어요. (로컬 데모에선 안 돼요)');
    const r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/keys', { method: 'POST', headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.message || ('서버 오류 ' + r.status));
    return j;
  }
  function askPw() {
    return new Promise(res => {
      let done = false;
      const w = window.Common.openWin({ title: '🔒 비밀번호 확인', width: 320, onClose: () => { if (!done) res(null); },
        html: `<form class="dlg-body" style="display:block" autocomplete="off"><p>인증키 전체를 보려면 비밀번호를 한 번 더 입력해 주세요.</p>
          <div class="field"><input class="input" name="pw" type="password" autocomplete="current-password" required></div>
          <div class="row" style="justify-content:flex-end"><button class="btn primary" type="submit">확인</button></div></form>` });
      const f = w.el.querySelector('form'); f.pw.focus();
      f.onsubmit = e => { e.preventDefault(); done = true; const v = f.pw.value; w.close(); res(v); };
    });
  }
  let pwCache = null, pwAt = 0;     // 5분 동안은 다시 묻지 않음 (이 탭 메모리에만)
  async function view(main) {
    main.innerHTML = `<h2 class="page-title">🔑 인증키</h2><div class="loading">⏳ 불러오는 중…</div>`;
    const { list } = await call({ action: 'list' });
    main.innerHTML = `<h2 class="page-title">🔑 인증키</h2>
      <div class="msg info">Supabase 함수 비밀값·DB 금고에 넣어 둔 <b>외부 API 인증키</b>예요. 운영자만 볼 수 있고, 전체 값은 비밀번호를 다시 확인한 뒤 보여 줘요.<br>
        키를 바꾸려면 Supabase 대시보드 → Edge Functions → Secrets 에서 고쳐요. 화면을 닫으면 값은 남지 않아요.</div>
      <table class="table"><thead><tr><th>키</th><th>값</th><th></th></tr></thead><tbody>
      ${list.map(k => `<tr data-k="${esc(k.name)}"><td><b>${esc(k.label)}</b><br><small class="hint">${esc(k.name)}${k.src ? ' · ' + esc(k.src) : ''}</small></td>
        <td><code class="kv" style="word-break:break-all">${k.set ? esc(k.masked) : '<span class="hint">(없음)</span>'}</code></td>
        <td style="white-space:nowrap">${k.set ? '<button type="button" class="btn sm" data-show>👁 보기</button> <button type="button" class="btn sm" data-copy hidden>📋 복사</button>' : ''}</td></tr>`).join('')}
      </tbody></table>`;
    main.querySelectorAll('[data-show]').forEach(b => b.onclick = async () => {
      const tr = b.closest('tr'), name = tr.dataset.k, kv = tr.querySelector('.kv');
      if (b.dataset.open) { kv.textContent = list.find(x => x.name === name).masked; delete b.dataset.open; b.textContent = '👁 보기'; tr.querySelector('[data-copy]').hidden = true; return; }
      let pw = pwCache && Date.now() - pwAt < 5 * 60e3 ? pwCache : await askPw();
      if (!pw) return;
      try {
        const j = await call({ action: 'reveal', name, pw });
        pwCache = pw; pwAt = Date.now();
        kv.textContent = j.value; b.dataset.open = '1'; b.textContent = '🙈 가리기';
        const cp = tr.querySelector('[data-copy]'); cp.hidden = false;
        cp.onclick = async () => { try { await navigator.clipboard.writeText(j.value); cp.textContent = '✅ 복사됨'; setTimeout(() => cp.textContent = '📋 복사', 1500); } catch (e) { alertBox('복사하지 못했어요. 값을 길게 눌러 복사해 주세요.', '복사', '⚠️'); } };
        setTimeout(() => { if (b.dataset.open) b.click(); }, 60e3);     // 1분 뒤 다시 가림
      } catch (e) { pwCache = null; alertBox(e.message, '인증키', '⚠️'); }
    });
  }
  window.AdminKeys = { handles: p => p === 'keys', view };
})();
