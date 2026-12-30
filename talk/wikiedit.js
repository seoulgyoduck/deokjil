/* 덕톡 — 위키백과 문서 편집·만들기·이동·삭제
   사람마다 자기 위키백과 계정의 '나만 쓰는 OAuth 2.0' 액세스 토큰을 등록하면 브라우저에서 바로 위키백과 API(crossorigin + Bearer)로 씀.
   토큰은 이 기기 localStorage('tk_wauth')에만 저장하고 덕톡 서버로는 보내지 않음. 편집은 그 사람 계정·IP로 위키백과에 기록됨. */
(() => {
  const TK = window.TK, $ = TK.$, $$ = TK.$$, esc = TK.esc;
  const KEY = 'tk_wauth', host = l => `https://${l}.wikipedia.org`, enc = t => encodeURIComponent(String(t).replace(/ /g, '_'));
  const REG = 'https://meta.wikimedia.org/wiki/Special:OAuthConsumerRegistration/propose/oauth2';
  // 덕톡 위키백과 연동 앱(메타위키 OAuth 2.0, 공개 클라이언트·PKCE). Client ID는 비밀이 아님. 비어 있으면 '연동' 버튼 대신 토큰 붙여 넣기만.
  const WM_CLIENT = '';
  const OA = 'https://meta.wikimedia.org/w/rest.php/oauth2';
  const info = {}; // 언어 → {name, rights:Set, blocked}
  const auth = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
  TK.wikiUser = () => (auth() || {}).user || '';

  const ERR = {
    'mwoauth-invalid-authorization': '토큰이 맞지 않거나 만료됐어요. 계정을 다시 연동해 주세요.',
    'mwoauth-invalid-authorization-invalid-user': '토큰이 맞지 않거나 만료됐어요. 계정을 다시 연동해 주세요.',
    'mwoauth-invalid-authorization-not-approved': '토큰의 앱이 아직 승인되지 않았어요. "이 계정만 사용"에 체크했는지 봐 주세요.',
    editconflict: '그새 다른 사람이 이 문서를 고쳤어요. 내용을 복사해 두고 다시 열어 주세요.',
    articleexists: '이미 그 이름의 문서가 있어요.',
    protectedpage: '보호된 문서라 고칠 권한이 없어요.', cascadeprotected: '보호된 문서라 고칠 권한이 없어요.',
    protectedtitle: '이 제목은 만들 수 없게 보호돼 있어요.', permissiondenied: '이 작업을 할 권한이 없어요.',
    blocked: '위키백과에서 차단된 계정이에요.', autoblocked: '이 IP가 위키백과에서 자동 차단됐어요.',
    missingtitle: '문서가 없어요.', 'cantmove-anon': '로그인해야 옮길 수 있어요.', cantmove: '이 문서를 옮길 권한이 없어요.',
    selfmove: '같은 제목으로는 옮길 수 없어요.', nosuchrevid: '판이 없어요.', ratelimited: '너무 빨리 하고 있어요. 잠깐 쉬었다가 해 주세요.',
    'abusefilter-warning': '편집 필터 경고가 떴어요. 내용을 확인하고 한 번 더 저장하면 저장돼요.',
    'abusefilter-disallowed': '편집 필터가 이 편집을 막았어요.', spamblacklist: '금지된 링크가 들어 있어요.',
    readonly: '위키백과가 지금 읽기 전용이에요.', badtoken: '토큰이 만료됐어요. 다시 해 주세요.'
  };
  // 연동(OAuth) 토큰은 4시간쯤 가서 refresh_token으로 새로 받음
  async function fresh(force) {
    const a = auth(); if (!a || !a.refresh || !a.client) return a;
    if (!force && (!a.exp || Date.now() < a.exp - 60000)) return a;
    try {
      const r = await fetch(OA + '/access_token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: a.refresh, client_id: a.client }) });
      const j = await r.json(); if (!r.ok || !j.access_token) throw 0;
      const b = { ...a, token: j.access_token, refresh: j.refresh_token || a.refresh, exp: Date.now() + (j.expires_in || 14400) * 1000 };
      localStorage.setItem(KEY, JSON.stringify(b)); return b;
    } catch { return a; }
  }
  async function api(lang, params, post, again) {
    const a = await fresh(); if (!a) throw Object.assign(new Error('먼저 위키백과 계정을 연동해 주세요.'), { noauth: true });
    const q = new URLSearchParams({ format: 'json', formatversion: '2', crossorigin: '', ...(post ? {} : params) });
    const opt = { headers: { Authorization: 'Bearer ' + a.token }, method: post ? 'POST' : 'GET' };
    if (post) { opt.body = new URLSearchParams(params); }
    let r;
    try { r = await fetch(`${host(lang)}/w/api.php?${q}`, opt); } catch { throw new Error('위키백과에 연결하지 못했어요.'); }
    const j = await r.json().catch(() => ({}));
    if ((r.status === 401 || j.httpCode === 401) && !again && a.refresh) { await fresh(true); return api(lang, params, post, true); }
    if (r.status === 401 || j.httpCode === 401) throw Object.assign(new Error(ERR['mwoauth-invalid-authorization']), { noauth: true });
    const e = j.error || (j.errors && j.errors[0]);
    if (e) { const c = e.code || ''; throw Object.assign(new Error(ERR[c] || e.info || e.text || c || '위키백과 오류'), { code: c }); }
    if (!r.ok) throw new Error('위키백과가 응답하지 않아요 (' + r.status + ')');
    return j;
  }
  async function me(lang, force) {
    if (info[lang] && !force) return info[lang];
    const j = await api(lang, { action: 'query', meta: 'userinfo', uiprop: 'rights|blockinfo|editcount' });
    const u = j.query.userinfo; if (u.anon) throw Object.assign(new Error(ERR['mwoauth-invalid-authorization']), { noauth: true });
    return info[lang] = { name: u.name, rights: new Set(u.rights || []), blocked: !!u.blockid, edits: u.editcount || 0 };
  }
  const token = async lang => (await api(lang, { action: 'query', meta: 'tokens', type: 'csrf' })).query.tokens.csrftoken;
  const drop = () => { for (const k in info) delete info[k]; TK.wikiCacheClear && TK.wikiCacheClear(); };

  /* ---------- 아이디 등록 ---------- */
  TK.wikiAuth = (after) => {
    const a = auth();
    const m = TK.modal({ title: '📖 위키백과 계정 연동', cls: 'wka', html: a ? `<p>지금 <b>${esc(a.user)}</b> 계정으로 등록돼 있어요.</p><p class="muted">덕톡에서 한 편집은 이 계정 이름으로 위키백과 기록에 남아요.</p>` : `
      <p class="muted" style="margin-top:0">덕톡에서 위키백과 문서를 편집·만들기·이동·삭제하려면 <b>내 위키백과 계정</b>을 연동해요. 열쇠(토큰)는 <b>이 기기에만</b> 저장되고 덕톡 서버로 보내지 않아요.</p>
      ${WM_CLIENT ? `<button class="b wka-go" id="wkaGo">🔗 위키백과 계정 연동하기</button><p class="muted wka-sm">위키백과(메타위키)에서 로그인하고 <b>허용</b>을 누르면 돌아와요. 계정이 없으면 <a href="https://ko.wikipedia.org/wiki/특수:계정만들기" target="_blank" rel="noopener">계정 만들기 ↗</a></p><details class="wka-adv"><summary>직접 토큰 넣기</summary>` : ''}
      <ol class="wka-how">
        <li>위키백과 계정이 없으면 <a href="https://ko.wikipedia.org/wiki/특수:계정만들기" target="_blank" rel="noopener">계정 만들기 ↗</a></li>
        <li><a href="${REG}" target="_blank" rel="noopener"><b>OAuth 2.0 앱 만들기 ↗</b></a> (메타위키, 위키백과와 같은 계정으로 로그인)
          <ul><li>Application name: <code>DeokTalk-내아이디</code> 아무거나</li>
          <li>Application description: <code>덕톡에서 편집</code></li>
          <li>✅ <b>This consumer is for use only by 내아이디</b> 체크 (나만 쓰는 앱이라 바로 승인돼요)</li>
          <li>Client is confidential 체크 <b>해제</b></li>
          <li>Applicable grants: <b>Edit existing pages</b>, <b>Create, edit, and move pages</b> (관리자면 <b>Delete pages, revisions, and log entries</b>도)</li>
          <li>맨 아래 동의 체크 → <b>Propose consumer</b></li></ul></li>
        <li>다음 화면의 <b>Access token</b>(아주 긴 글자)을 복사해 아래에 붙여 넣어요. 다른 사람에게 보여 주지 마세요.</li>
      </ol>
      <label class="lbl">Access token</label><textarea class="in" id="wkaTok" rows="3" spellcheck="false" autocapitalize="off" placeholder="eyJ0eXAiOiJKV1Qi…"></textarea>${WM_CLIENT ? '</details>' : ''}<div class="err" id="wkaErr"></div>`,
      foot: a ? '<button class="b red" data-x>연동 해제</button><button class="b ghost" data-n>닫기</button>' : '<button class="b ghost" data-n>취소</button><button class="b" data-y>등록</button>' });
    $('[data-n]', m.el).onclick = m.close;
    if (a) { $('[data-x]', m.el).onclick = () => { localStorage.removeItem(KEY); drop(); m.close(); TK.toast('연동을 해제했어요. 위키백과 쪽 허용도 거두려면 메타위키 Special:OAuthManageMyGrants에서 지워요.'); TK.wikiRefresh && TK.wikiRefresh(); }; return; }
    if (WM_CLIENT) $('#wkaGo').onclick = () => link(after ? location.hash : '');
    const ok = $('[data-y]', m.el);
    ok.onclick = async () => {
      const t = $('#wkaTok').value.replace(/\s+/g, '').replace(/^Bearer/i, '');
      if (t.split('.').length !== 3) return $('#wkaErr').textContent = '⚠ Access token을 그대로 붙여 넣어 주세요. (점 두 개가 들어간 긴 글자)';
      ok.disabled = true; $('#wkaErr').textContent = '';
      localStorage.setItem(KEY, JSON.stringify({ token: t })); drop();
      try { const u = await me('ko', true); localStorage.setItem(KEY, JSON.stringify({ token: t, user: u.name, at: Date.now() })); m.close(); TK.toast(`${u.name} 계정을 등록했어요.`); TK.wikiRefresh && TK.wikiRefresh(); after && after(); }
      catch (e) { localStorage.removeItem(KEY); ok.disabled = false; $('#wkaErr').textContent = '⚠ ' + e.message; }
    };
  };
  // 연동 시작: PKCE → 메타위키 허용 화면 → talk/wikiauth.html이 토큰으로 바꿔 저장하고 돌아옴
  async function link(back) {
    const rnd = n => { const a = crypto.getRandomValues(new Uint8Array(n)); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    const v = rnd(48), state = rnd(16);
    const ch = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem('tk_wpkce', JSON.stringify({ v, state, client: WM_CLIENT, back: back || location.hash || '#/wiki', at: Date.now() }));
    location.href = `${OA}/authorize?` + new URLSearchParams({ response_type: 'code', client_id: WM_CLIENT, code_challenge: ch, code_challenge_method: 'S256', state });
  }
  const need = fn => auth() ? fn() : TK.wikiAuth(fn);

  /* ---------- 문서 도구 (문서 화면 버튼) ---------- */
  TK.wikiTools = async (box, lang, title) => {
    const a = auth();
    if (!a) { box.innerHTML = `<button class="b gray sm" data-w="auth">✏️ 편집하려면 위키백과 계정 연동</button>`; $('[data-w]', box).onclick = () => TK.wikiAuth(); return; }
    box.innerHTML = `<button class="b gray sm" data-w="edit">✏️ 편집</button>`;
    $('[data-w=edit]', box).onclick = () => TK.go(`#/wiki/edit/${lang}/${enc(title)}`);
    try {
      const u = await me(lang); if (!box.isConnected) return;
      if (u.rights.has('move')) box.insertAdjacentHTML('beforeend', `<button class="b gray sm" data-w="move">🔀 이동</button>`);
      if (u.rights.has('delete')) box.insertAdjacentHTML('beforeend', `<button class="b gray sm" data-w="del">🗑️ 삭제</button>`);
      const mv = $('[data-w=move]', box), dl = $('[data-w=del]', box);
      if (mv) mv.onclick = () => movePage(lang, title, u); if (dl) dl.onclick = () => delPage(lang, title);
    } catch (e) { if (e.noauth) box.insertAdjacentHTML('beforeend', `<small class="err">토큰 만료 — <a href="#" data-w="re">다시 등록</a></small>`), $('[data-w=re]', box).onclick = ev => { ev.preventDefault(); localStorage.removeItem(KEY); TK.wikiAuth(); }; }
  };
  TK.wikiNew = lang => need(() => {
    const m = TK.modal({ title: '📝 새 문서 만들기', html: `<label class="lbl">문서 제목</label><input class="in" id="wnT" maxlength="255" placeholder="예: 덕질역 (커뮤니티)"><div class="err" id="wnE"></div><div class="hint">이미 있는 제목이면 그 문서 편집으로 가요. 위키백과의 <a href="https://ko.wikipedia.org/wiki/위키백과:독자_연구_금지" target="_blank" rel="noopener">독자 연구 금지</a>·<a href="https://ko.wikipedia.org/wiki/위키백과:신뢰할_수_있는_출처" target="_blank" rel="noopener">출처</a> 규칙을 지켜 주세요.</div>`,
      foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>만들기</button>' });
    $('[data-n]', m.el).onclick = m.close;
    const go = () => { const t = $('#wnT').value.trim(); if (!t) return $('#wnE').textContent = '⚠ 제목을 넣어 주세요.'; m.close(); TK.go(`#/wiki/edit/${lang}/${enc(t)}`); };
    $('[data-y]', m.el).onclick = go; $('#wnT').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); };
  });

  /* ---------- 편집기 ---------- */
  TK.wikiEditor = async (box, lang, title) => {
    if (!auth()) { box.innerHTML = `<div class="empty"><div class="e">✏️</div><b>위키백과 계정을 연동하면 편집할 수 있어요</b><p><button class="b" id="weA">계정 연동</button></p></div>`; $('#weA').onclick = () => TK.wikiAuth(() => TK.wikiEditor(box, lang, title)); return; }
    box.innerHTML = '<div class="muted wk-load">원문을 불러오는 중…</div>';
    let j, u;
    try {
      [j, u] = await Promise.all([api(lang, { action: 'query', prop: 'revisions|info', inprop: 'protection', rvprop: 'content|timestamp|ids', rvslots: 'main', titles: title, curtimestamp: '1' }), me(lang)]);
    } catch (e) { box.innerHTML = `<div class="empty"><div class="e">⚠️</div><b>불러오지 못했어요</b><p>${esc(e.message)}</p></div>`; if (e.noauth) localStorage.removeItem(KEY); return; }
    if (!box.isConnected) return;
    const pg = j.query.pages[0], isNew = !!pg.missing, rv = !isNew && pg.revisions && pg.revisions[0];
    if (pg.invalid) { box.innerHTML = `<div class="empty"><div class="e">⚠️</div><b>쓸 수 없는 제목이에요</b><p>${esc(pg.invalidreason || '')}</p></div>`; return; }
    const real = pg.title, start = j.curtimestamp, base = rv ? rv.timestamp : '', text0 = rv ? rv.slots.main.content : '';
    const prot = (pg.protection || []).filter(p => p.type === 'edit').map(p => p.level).join(', ');
    TK.wikiSetTitle && TK.wikiSetTitle((isNew ? '새 문서: ' : '편집: ') + real);
    box.innerHTML = `<div class="we">
      <div class="we-top"><h1>${isNew ? '📝 새 문서' : '✏️ 편집'} <span>${esc(real)}</span></h1>
        <div class="muted">${esc(u.name)} 계정 · ${{ ko: '한국어', en: 'English', ja: '日本語' }[lang]} 위키백과${prot ? ` · 🔒 보호(${esc(prot)})` : ''}${u.blocked ? ' · ⛔ 차단됨' : ''}</div></div>
      ${isNew ? `<div class="we-note">새 문서는 주제가 <b>널리 알려져 있고</b>(독립된 출처가 있음) <b>출처</b>를 달아야 지워지지 않아요. 연습은 <a href="#/wiki/edit/${lang}/${enc('사용자:' + u.name + '/연습장')}">내 연습장</a>에서!</div>` : ''}
      <div class="we-bar"><button class="b gray sm" data-i="'''|'''|굵게">B</button><button class="b gray sm" data-i="''|''|기울임"><i>I</i></button><button class="b gray sm" data-i="[[|]]|문서 이름">🔗 링크</button><button class="b gray sm" data-i="<ref>|</ref>|출처">📎 출처</button><button class="b gray sm" data-i="\n== | ==\n|문단 제목">H 문단</button><button class="b gray sm" data-i="\n* ||목록">• 목록</button><span class="sp"></span><button class="b gray sm" data-t="edit">원문</button><button class="b gray sm" data-t="prev">👁 미리 보기</button>${isNew ? '' : '<button class="b gray sm" data-t="diff">± 바뀐 곳</button>'}</div>
      <textarea class="in we-ta" id="weTa" spellcheck="false">${esc(text0)}</textarea>
      <div class="we-out" id="weOut" hidden></div>
      <div class="we-foot"><input class="in" id="weSum" maxlength="400" placeholder="편집 요약 (무엇을 바꿨는지)">
        <label class="we-ck"><input type="checkbox" id="weMin"${isNew ? ' disabled' : ''}> 사소한 편집</label>
        <span class="sp"></span><button class="b ghost" id="weCancel">취소</button><button class="b" id="weSave">${isNew ? '문서 만들기' : '저장'}</button></div>
      <div class="err" id="weErr"></div>
      <div class="muted we-lic">저장하면 내 기여를 <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ko" target="_blank" rel="noopener">CC BY-SA 4.0</a>과 GFDL로 공개하는 데 동의하는 거예요. 편집은 <b>${esc(u.name)}</b> 계정과 내 IP로 위키백과 기록에 남아요.</div></div>`;
    const ta = $('#weTa'), out = $('#weOut'), err = $('#weErr'), back = () => TK.go(`#/wiki/${lang}/${enc(real)}`);
    let dirty = false, warned = false; ta.oninput = () => { dirty = true; warned = false; };
    ta.style.height = (innerWidth < 720 ? Math.max(220, innerHeight * 0.42) : Math.max(320, Math.min(innerHeight * 0.6, 900))) + 'px';
    $$('[data-i]', box).forEach(b => b.onclick = () => {
      const [l, r, ph] = b.dataset.i.replace(/\\n/g, '\n').split('|'), s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || ph;
      ta.setRangeText(l + sel + r, s, e, 'end'); ta.selectionStart = s + l.length; ta.selectionEnd = s + l.length + sel.length; ta.focus(); dirty = true;
    });
    const tabs = async t => {
      $$('[data-t]', box).forEach(b => b.classList.toggle('on', b.dataset.t === t));
      ta.hidden = t !== 'edit'; out.hidden = t === 'edit'; if (t === 'edit') return ta.focus();
      out.innerHTML = '<div class="muted wk-load">만드는 중…</div>';
      try {
        if (t === 'prev') {
          const p = await api(lang, { action: 'parse', title: real, text: ta.value, contentmodel: 'wikitext', pst: '1', prop: 'text', disablelimitreport: '1', disableeditsection: '1' }, true);
          out.innerHTML = '<div class="we-pv">미리 보기 — 아직 저장 안 됐어요</div><article class="wk-body"></article>';
          $('article', out).append(TK.wikiClean(p.parse.text, lang, real));
        } else {
          const c = await api(lang, { action: 'compare', fromrev: String(rv.revid), toslots: 'main', 'totext-main': ta.value, 'tocontentmodel-main': 'wikitext', prop: 'diff', difftype: 'table' }, true);
          out.innerHTML = diffHtml(c.compare && c.compare.body);
        }
      } catch (e) { out.innerHTML = `<div class="err">⚠ ${esc(e.message)}</div>`; }
    };
    $$('[data-t]', box).forEach(b => b.onclick = () => tabs(b.dataset.t)); tabs('edit');
    $('#weCancel').onclick = async () => { if (dirty && !await TK.confirmBox('편집 취소', '고친 내용을 버릴까요?', '버리기', true)) return; back(); };
    const save = $('#weSave');
    save.onclick = async () => {
      if (!ta.value.trim()) return err.textContent = '⚠ 내용이 비어 있어요.';
      if (!isNew && ta.value === text0) return err.textContent = '⚠ 바뀐 게 없어요.';
      save.disabled = true; err.textContent = '';
      try {
        const p = { action: 'edit', title: real, text: ta.value, summary: $('#weSum').value.trim(), starttimestamp: start, token: await token(lang) };
        if (isNew) p.createonly = '1'; else { p.nocreate = '1'; p.basetimestamp = base; if ($('#weMin').checked) p.minor = '1'; }
        const r = (await api(lang, p, true)).edit || {};
        if (r.result !== 'Success') {
          if (r.captcha) throw new Error('위키백과가 캡차(자동 입력 방지)를 요구해요. 새 계정이 바깥 링크를 넣으면 그래요 — 이번 편집은 위키백과에서 해 주세요.');
          if (r.code && /abusefilter/.test(r.code) && !warned) { warned = true; throw new Error((ERR['abusefilter-warning']) + (r.warning ? ' — ' + String(r.warning).replace(/<[^>]+>/g, '').slice(0, 200) : '')); }
          throw new Error(r.info || r.code || '저장하지 못했어요.');
        }
        dirty = false; TK.wikiCacheClear && TK.wikiCacheClear(); TK.toast(r.nochange ? '바뀐 게 없어서 그대로예요.' : isNew ? '문서를 만들었어요! 🎉' : '저장했어요.'); back();
      } catch (e) { err.textContent = '⚠ ' + e.message; save.disabled = false; if (e.code === 'editconflict') save.disabled = true; }
    };
  };
  // compare 결과 표 → 칸 글자만 다시 그림(위키 HTML을 그대로 넣지 않음)
  function diffHtml(body) {
    if (!body) return '<div class="muted we-pv">바뀐 곳이 없어요.</div>';
    const d = new DOMParser().parseFromString(`<table>${body}</table>`, 'text/html'); let h = '';
    for (const tr of d.querySelectorAll('tr')) {
      for (const td of tr.querySelectorAll('td')) {
        const c = td.className, mk = n => { let s = ''; for (const x of n.childNodes) s += x.nodeType === 3 ? esc(x.textContent) : /^(DEL|INS)$/.test(x.nodeName) ? `<${x.nodeName.toLowerCase()}>${esc(x.textContent)}</${x.nodeName.toLowerCase()}>` : mk(x); return s; };
        if (/diff-lineno/.test(c)) h += `<div class="wd-ln">${esc(td.textContent)}</div>`;
        else if (/diff-deletedline/.test(c)) h += `<div class="wd-del">− ${mk(td)}</div>`;
        else if (/diff-addedline/.test(c)) h += `<div class="wd-add">+ ${mk(td)}</div>`;
      }
    }
    return `<div class="we-pv">바뀐 곳 (빨강=지움, 초록=넣음)</div><div class="wd">${h || '<div class="muted">바뀐 곳이 없어요.</div>'}</div>`;
  }

  /* ---------- 이동 · 삭제 ---------- */
  function movePage(lang, title, u) {
    const m = TK.modal({ title: '🔀 문서 이동 (제목 바꾸기)', html: `<p class="muted" style="margin-top:0">「${esc(title)}」 문서를 새 제목으로 옮겨요. 기록도 같이 옮겨져요.</p>
      <label class="lbl">새 제목</label><input class="in" id="wmT" maxlength="255" value="${esc(title)}">
      <label class="lbl">이유</label><input class="in" id="wmR" maxlength="300" placeholder="예: 공식 명칭에 맞춤">
      <label class="we-ck"><input type="checkbox" id="wmTalk" checked> 토론 문서도 같이 옮기기</label>
      ${u.rights.has('suppressredirect') ? '<label class="we-ck"><input type="checkbox" id="wmNo"> 넘겨주기 남기지 않기</label>' : '<div class="hint">옛 제목엔 새 제목으로 가는 넘겨주기가 남아요.</div>'}<div class="err" id="wmE"></div>`,
      foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>옮기기</button>' });
    $('[data-n]', m.el).onclick = m.close;
    const ok = $('[data-y]', m.el);
    ok.onclick = async () => {
      const to = $('#wmT').value.trim(); if (!to || to === title) return $('#wmE').textContent = '⚠ 새 제목을 넣어 주세요.';
      ok.disabled = true; $('#wmE').textContent = '';
      try {
        const p = { action: 'move', from: title, to, reason: $('#wmR').value.trim(), token: await token(lang) };
        if ($('#wmTalk').checked) p.movetalk = '1'; if ($('#wmNo') && $('#wmNo').checked) p.noredirect = '1';
        const r = (await api(lang, p, true)).move; TK.wikiCacheClear && TK.wikiCacheClear(); m.close(); TK.toast('옮겼어요.'); TK.go(`#/wiki/${lang}/${enc(r.to)}`);
      } catch (e) { ok.disabled = false; $('#wmE').textContent = '⚠ ' + e.message; }
    };
  }
  function delPage(lang, title) {
    const m = TK.modal({ title: '🗑️ 문서 삭제', html: `<p style="margin-top:0">「<b>${esc(title)}</b>」 문서를 위키백과에서 지워요. 관리자 권한으로 하는 작업이라 삭제 기록에 남아요.</p>
      <label class="lbl">이유</label><input class="in" id="wdR" maxlength="300" placeholder="예: 저작권 침해, 장난 문서"><label class="we-ck"><input type="checkbox" id="wdTalk"> 토론 문서도 지우기</label>
      <label class="lbl">확인하려면 문서 제목을 그대로 적어 주세요</label><input class="in" id="wdC" autocomplete="off"><div class="err" id="wdE"></div>`,
      foot: '<button class="b ghost" data-n>취소</button><button class="b red" data-y>삭제</button>' });
    $('[data-n]', m.el).onclick = m.close;
    const ok = $('[data-y]', m.el);
    ok.onclick = async () => {
      if ($('#wdC').value.trim() !== title) return $('#wdE').textContent = '⚠ 제목이 맞지 않아요.';
      if (!$('#wdR').value.trim()) return $('#wdE').textContent = '⚠ 이유를 적어 주세요.';
      ok.disabled = true;
      try {
        const p = { action: 'delete', title, reason: $('#wdR').value.trim(), token: await token(lang) }; if ($('#wdTalk').checked) p.deletetalk = '1';
        await api(lang, p, true); TK.wikiCacheClear && TK.wikiCacheClear(); m.close(); TK.toast('지웠어요.'); TK.go(`#/wiki/${lang}`);
      } catch (e) { ok.disabled = false; $('#wdE').textContent = '⚠ ' + e.message; }
    };
  }
})();
