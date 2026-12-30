/* 덕질역·덕톡 공용 — 🌐 위키백과 계정으로 가입·로그인·연동 (window.WikiLogin)
   메타위키 OAuth 2.0 공개 클라이언트(PKCE). CLIENT가 비어 있으면 버튼을 안 보여 줌.
   start(mode, back): mode 'login'(가입·로그인) | 'link'(로그인한 계정에 잇기) | 'edit'(덕톡 위키 편집만)
   → 메타위키 허용 → talk/wikiauth.html이 토큰으로 바꿔 localStorage 'tk_wauth'(편집용)·'wm_done'(로그인용)에 넣고 back으로 돌아옴
   → 그 페이지가 finish(sb)로 서버 함수 wiki-login을 불러 로그인(1회용 magiclink 토큰)·연동을 마침. */
(() => {
  const CLIENT = ''; // ← 메타위키에 등록한 덕톡 OAuth 2.0 앱의 Client ID(비밀 아님)
  const OA = 'https://meta.wikimedia.org/w/rest.php/oauth2';
  const b64 = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff" stroke="#202122" stroke-width="1.4"/><text x="12" y="16.6" text-anchor="middle" font-family="Georgia,serif" font-size="13" font-weight="700" fill="#202122">W</text></svg>';

  async function start(mode, back) {
    if (!CLIENT) throw new Error('위키백과 로그인이 아직 준비 중이에요.');
    const v = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(16)));
    const ch = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
    localStorage.setItem('tk_wpkce', JSON.stringify({ v, state, client: CLIENT, mode: mode || 'login', back: back || (location.pathname + location.hash), at: Date.now() }));
    location.href = `${OA}/authorize?` + new URLSearchParams({ response_type: 'code', client_id: CLIENT, code_challenge: ch, code_challenge_method: 'S256', state });
  }

  /* 돌아온 페이지에서: 로그인·연동 마무리. 돌려줌 {mode, name, created} 또는 null. 실패하면 Error */
  async function finish(sb, cfg) {
    let d = null; try { d = JSON.parse(localStorage.getItem('wm_done') || 'null'); } catch (e) { }
    if (!d) return null;
    localStorage.removeItem('wm_done');
    if (Date.now() - (d.at || 0) > 10 * 60000) return null;
    const C = cfg || window.SITE_CONFIG || {};
    const s = (await sb.auth.getSession()).data.session;
    const r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/wiki-login', { method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + (d.mode === 'link' && s ? s.access_token : C.supabaseAnonKey) },
      body: JSON.stringify({ mode: d.mode, token: d.token }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.message || '위키백과로 로그인하지 못했어요.');
    if (d.mode === 'login') {
      if (s) await sb.auth.signOut({ scope: 'local' });
      const v = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' });
      if (v.error) throw new Error('로그인하지 못했어요: ' + v.error.message);
    } else await sb.auth.refreshSession();
    return { mode: d.mode, name: j.name, created: !!j.created };
  }
  async function unlink(sb, cfg) {
    const C = cfg || window.SITE_CONFIG || {}, s = (await sb.auth.getSession()).data.session; if (!s) throw new Error('로그인이 필요해요.');
    const r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/wiki-login', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ mode: 'unlink' }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.message || '끊지 못했어요.');
    await sb.auth.refreshSession();
  }
  window.WikiLogin = { CLIENT, OA, ICON, start, finish, unlink, pending: () => !!localStorage.getItem('wm_done') };
})();
