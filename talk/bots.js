/* 덕톡 봇·웹훅 화면: 사용자 설정 '내 봇' · 서버 설정 '봇' · 채널 설정 '웹훅' */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, $ = TK.$, $$ = TK.$$, esc = TK.esc;
  const rpc = TK.rpc, sel = TK.sel, toast = TK.toast, fail = TK.fail;
  const base = () => `${TK.sb.supabaseUrl}/functions/v1/talk-bot`;
  const DOCS = 'bots.html';

  async function manage(body) {
    const { data } = await TK.sb.auth.getSession();
    const r = await fetch(base() + '/manage', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session && data.session.access_token) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || '실패했어요.');
    return j;
  }
  function secretBox(title, label, value, note) {
    const m = TK.modal({ title, html: `<p style="margin-top:0">${note}</p><label class="lbl">${esc(label)}</label><div class="row"><input class="in" readonly value="${esc(value)}" style="font-family:monospace;font-size:12.5px"><button class="b sm" data-cp>복사</button></div><p class="hint" style="color:var(--danger)">이 창을 닫으면 다시 볼 수 없어요. 남에게 알려 주지 마세요 — 알면 누구나 이 이름으로 보낼 수 있어요.</p>`, foot: '<button class="b" data-ok>다 적었어요</button>' });
    $('[data-cp]', m.el).onclick = () => { navigator.clipboard.writeText(value).then(() => toast('복사했어요.')); };
    $('[data-ok]', m.el).onclick = m.close;
    const i = $('input', m.el); i.onclick = () => i.select();
  }
  const hookUrl = (id, tok) => `${base()}/hooks/${id}/${tok}`;

  /* ---------- 내 봇 ---------- */
  async function mineTab(body) {
    body.innerHTML = '<h2>내 봇</h2><p class="muted">불러오는 중…</p>';
    let rows = [];
    try { rows = await rpc('tk_bot_mine'); } catch (e) { return fail(e); }
    body.innerHTML = `<h2>내 봇</h2>
      <p class="muted" style="margin-top:0">봇은 프로그램이 덕톡에 메시지를 보내고 읽게 해 주는 계정이에요. 만든 봇은 <b>서버 설정 → 🤖 봇</b>에서 서버에 넣을 수 있어요. 만드는 법은 <a href="${DOCS}" target="_blank" rel="noopener">봇 API 안내</a>를 봐 주세요.</p>
      <div class="bt-list">${rows.map(b => `<div class="bt-card" data-id="${b.id}"><div class="row">${TK.av(b.id, { src: b.avatar || '', name: b.name, size: 44 })}<div style="flex:1;min-width:0"><b>${esc(b.name)}</b>${TK.botTag({ bot: true })}<br><small class="muted">${esc(b.handle)} · 서버 ${b.servers}개${b.public ? ' · 🌐 공개' : ' · 🔒 나만 넣을 수 있음'}</small></div></div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:10px"><button class="b gray sm" data-a="edit">고치기</button><button class="b gray sm" data-a="token">토큰 새로 받기</button><button class="b ghost sm" data-a="cp">ID 복사</button><button class="b ghost sm red" data-a="del">지우기</button></div></div>`).join('') || '<p class="muted">아직 만든 봇이 없어요.</p>'}</div>
      ${rows.length < 5 ? `<h3 style="margin-top:26px">새 봇 만들기</h3><label class="lbl">봇 이름</label><input class="in" id="bnName" maxlength="32" placeholder="예) 2호선 알리미">
      <label class="lbl">사용자명</label><input class="in" id="bnHandle" maxlength="32" placeholder="예) line2_bot" autocapitalize="off" spellcheck="false"><div class="hint">영어 소문자·숫자·_·. 2~32글자</div>
      <label class="perm"><div class="tx"><b>공개 봇</b><small>켜면 다른 서버 관리자도 사용자명으로 찾아서 넣을 수 있어요.</small></div><span class="sw"><input type="checkbox" id="bnPub"><span></span></span></label>
      <button class="b" id="bnMake" style="margin-top:14px">봇 만들기</button>` : '<p class="muted">봇은 5개까지 만들 수 있어요.</p>'}`;
    if (rows.length) TK.ensureUsers(rows.map(r => r.id));
    const h = $('#bnHandle'); if (h) h.oninput = () => { h.value = h.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''); };
    if ($('#bnMake')) $('#bnMake').onclick = async e => {
      e.target.disabled = true;
      try { const r = await manage({ action: 'create', name: $('#bnName').value.trim(), handle: h.value, public: $('#bnPub').checked }); await mineTab(body); secretBox('봇을 만들었어요 🎉', '봇 토큰', r.token, '프로그램에서 <code class="md-code">Authorization: Bot 토큰</code> 헤더로 쓰세요.'); }
      catch (er) { fail(er); e.target.disabled = false; }
    };
    $$('.bt-card', body).forEach(card => {
      const b = rows.find(x => x.id === card.dataset.id);
      $$('[data-a]', card).forEach(btn => btn.onclick = async () => {
        const a = btn.dataset.a;
        if (a === 'cp') { navigator.clipboard.writeText(b.id); return toast('복사했어요.'); }
        if (a === 'token') { if (!(await TK.confirmBox('토큰 새로 받기', '지금 토큰은 바로 못 쓰게 돼요. 새 토큰을 받을까요?', '새로 받기', true))) return; try { const r = await manage({ action: 'token', id: b.id }); secretBox('새 토큰', '봇 토큰', r.token, '예전 토큰은 이제 안 돼요.'); } catch (e) { fail(e); } return; }
        if (a === 'del') { if (!(await TK.confirmBox('봇 지우기', `<b>${esc(b.name)}</b> 봇을 지울까요? 모든 서버에서 빠지고 되돌릴 수 없어요.`, '지우기', true))) return; try { await manage({ action: 'delete', id: b.id }); toast('지웠어요.'); mineTab(body); } catch (e) { fail(e); } return; }
        if (a === 'edit') {
          let avatar = b.avatar || '';
          const m = TK.modal({ title: '봇 고치기', html: `<label class="lbl">이름</label><input class="in" id="beName" maxlength="32" value="${esc(b.name)}"><label class="lbl">프로필 사진</label><div class="row"><span id="beAv">${TK.av(b.id, { src: avatar, name: b.name, size: 40 })}</span><button class="b gray sm" id="bePick">사진 올리기</button><button class="b ghost sm" id="beRm">지우기</button></div><label class="lbl">소개</label><textarea class="in" id="beAbout" maxlength="190" placeholder="이 봇이 하는 일">${esc(b.description || '')}</textarea><label class="perm"><div class="tx"><b>공개 봇</b><small>다른 서버도 넣을 수 있음</small></div><span class="sw"><input type="checkbox" id="bePub" ${b.public ? 'checked' : ''}><span></span></span></label>`, foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>저장하기</button>' });
          const pv = () => { $('#beAv').innerHTML = TK.av(b.id, { src: avatar, name: $('#beName').value, size: 40 }); };
          $('#bePick').onclick = () => TK.pickImage(u => { avatar = u; pv(); });
          $('#beRm').onclick = () => { avatar = ''; pv(); };
          $('[data-n]', m.el).onclick = m.close;
          $('[data-y]', m.el).onclick = async () => { try { await rpc('tk_bot_update', { p_bot: b.id, p: { name: $('#beName').value, avatar, about: $('#beAbout').value, description: $('#beAbout').value, public: $('#bePub').checked } }); S.users.delete(b.id); m.close(); toast('저장했어요.'); mineTab(body); } catch (e) { fail(e); } };
        }
      });
    });
  }

  /* ---------- 서버에 봇 넣기 ---------- */
  async function serverTab(sid, body) {
    body.innerHTML = '<h2>봇</h2><p class="muted">불러오는 중…</p>';
    await TK.loadMembers(sid, true).catch(() => { });
    const map = S.mem.get(sid) || new Map();
    const inServer = [...map.keys()].filter(u => (TK.user(u) || {}).bot);
    let pub = [];
    try { pub = await rpc('tk_bot_find', { p_handle: '' }); } catch (e) { }
    let mine = [];
    try { mine = await rpc('tk_bot_mine'); } catch (e) { }
    const cand = [...pub, ...mine.filter(b => !pub.some(p => p.id === b.id)).map(b => ({ ...b, official: false }))].filter(b => !map.has(b.id));
    body.innerHTML = `<h2>봇</h2><p class="muted" style="margin-top:0">봇은 역할·채널 권한을 사람과 똑같이 받아요. 넣은 뒤 <b>역할</b>에서 권한을 정해 주세요.</p>
      <h3>이 서버의 봇 ${inServer.length}개</h3>
      ${inServer.map(u => { const x = TK.user(u); return `<div class="bt-row">${TK.av(u)}<div style="flex:1"><b>${esc(x.name)}</b>${TK.botTag(x)}<br><small class="muted">${esc(x.handle)}</small></div>${TK.scan(sid, TK.P.KICK) ? `<button class="b ghost sm" data-kick="${u}">내보내기</button>` : ''}</div>`; }).join('') || '<p class="muted">아직 없어요.</p>'}
      <h3 style="margin-top:24px">봇 넣기</h3>
      ${cand.map(b => `<div class="bt-row">${TK.av(b.id, { src: b.avatar || '', name: b.name })}<div style="flex:1;min-width:0"><b>${esc(b.name)}</b>${TK.botTag({ bot: true, via: b.official ? 'discord-bot' : 'bot' })}${b.official ? ' <small class="muted">덕톡 공식</small>' : ''}<br><small class="muted">${esc(b.handle)}${b.description ? ' · ' + esc(b.description) : ''}</small></div><button class="b sm" data-add="${b.id}">넣기</button></div>`).join('') || '<p class="muted">넣을 수 있는 공개 봇·내 봇이 없어요.</p>'}
      <label class="lbl" style="margin-top:20px">사용자명으로 찾기</label><div class="row"><input class="in" id="bfQ" placeholder="예) sbot" autocapitalize="off"><button class="b gray sm" id="bfGo">찾기</button></div><div id="bfOut"></div>
      <p class="hint" style="margin-top:18px">🤖 <b>S봇</b>은 덕질역 디스코드 서버의 그 봇이에요. 넣으면 <code class="md-code">!도움</code> 같은 명령을 덕톡에서도 쓸 수 있고, 디스코드 채널과 이 서버 채널을 이을 수 있어요(채널 설정 → 🪝 웹훅).</p>`;
    const add = async id => { try { await rpc('tk_bot_add', { p_server: sid, p_bot: id }); S.users.delete(id); await TK.ensureUsers([id]); toast('봇을 넣었어요.'); serverTab(sid, body); TK.renderMembers(); } catch (e) { fail(e); } };
    $$('[data-add]', body).forEach(b => b.onclick = () => add(b.dataset.add));
    $$('[data-kick]', body).forEach(b => b.onclick = async () => { if (await TK.confirmBox('봇 내보내기', '이 봇을 서버에서 내보낼까요?', '내보내기', true)) rpc('tk_kick', { p_server: sid, p_uid: b.dataset.kick }).then(() => { map.delete(b.dataset.kick); serverTab(sid, body); }).catch(fail); });
    $('#bfGo').onclick = async () => {
      try {
        const r = await rpc('tk_bot_find', { p_handle: $('#bfQ').value.trim() });
        $('#bfOut').innerHTML = r.length ? r.map(b => `<div class="bt-row">${TK.av(b.id, { src: b.avatar || '', name: b.name })}<div style="flex:1"><b>${esc(b.name)}</b>${TK.botTag({ bot: true })}<br><small class="muted">${esc(b.handle)}</small></div>${map.has(b.id) ? '<small class="muted">이미 있음</small>' : `<button class="b sm" data-add2="${b.id}">넣기</button>`}</div>`).join('') : '<p class="muted">못 찾았어요. 공개 봇이거나 내 봇이어야 해요.</p>';
        $$('[data-add2]', body).forEach(b => b.onclick = () => add(b.dataset.add2));
      } catch (e) { fail(e); }
    };
    $('#bfQ').onkeydown = e => { if (e.key === 'Enter') $('#bfGo').click(); };
  }

  /* ---------- 채널 웹훅 ---------- */
  async function hookTab(c, body) {
    body.innerHTML = '<h2>웹훅</h2><p class="muted">불러오는 중…</p>';
    let rows;
    try { rows = await rpc('tk_webhook_list', { p_ch: c.id }); } catch (e) { body.innerHTML = `<h2>웹훅</h2><p class="muted">${esc(e.message || '채널 관리 권한이 있어야 해요.')}</p>`; return; }
    await TK.ensureUsers(rows.map(r => r.creator));
    body.innerHTML = `<h2>웹훅</h2><p class="muted" style="margin-top:0">웹훅 주소로 POST 하면 이 채널에 메시지가 올라와요. 디스코드 웹훅과 같은 모양(<code class="md-code">{"content", "username", "avatar_url", "embeds"}</code>)이라 GitHub Actions·IFTTT·내 스크립트에 바로 쓸 수 있어요.</p>
      <button class="b sm" id="whNew">＋ 새 웹훅</button>
      <div style="margin-top:14px">${rows.map(w => `<div class="bt-card" data-id="${w.id}"><div class="row">${TK.av('', { src: w.avatar || '', name: w.name, size: 40 })}<div style="flex:1;min-width:0"><b>${esc(w.name)}</b><span class="tag tagbot">웹훅</span><br><small class="muted">${esc(TK.dn(w.creator, c.server))}님이 ${new Date(w.created_at).toLocaleDateString('ko-KR')}에 만듦${w.last_used ? ' · 마지막 사용 ' + TK.fmtWhen(w.last_used) : ''}</small></div></div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:10px"><button class="b gray sm" data-a="name">이름·사진</button><button class="b gray sm" data-a="reset">주소 새로 받기</button><button class="b ghost sm red" data-a="del">지우기</button></div></div>`).join('') || '<p class="muted">아직 웹훅이 없어요.</p>'}</div>
      <h3 style="margin-top:26px">🔗 디스코드 채널과 잇기</h3>
      <ol style="color:var(--ink2);line-height:1.8;padding-left:20px"><li>이 서버에 <b>S봇</b>을 넣어요 (서버 설정 → 🤖 봇).</li><li>여기서 웹훅을 하나 만들고 주소를 복사해요.</li><li>디스코드 채널에서 <code class="md-code">/덕톡연결 웹훅주소</code>를 입력해요 (디스코드 '채널 관리' 권한).</li></ol>
      <p class="hint">그러면 디스코드 메시지는 디스코드 이름·사진으로 이 채널에, 이 채널 메시지는 디스코드 채널에 '이름 (덕톡)'으로 올라가요. 끊으려면 디스코드에서 <code class="md-code">/덕톡연결해제</code>나 여기서 웹훅을 지워요.</p>`;
    $('#whNew').onclick = async () => {
      const n = await TK.promptBox('새 웹훅', '웹훅 이름', '', { ok: '만들기', hint: '메시지에 보낸 이름이 없으면 이 이름으로 보여요.' }); if (n == null) return;
      try { const r = await rpc('tk_webhook_create', { p_ch: c.id, p_name: n.trim() || '웹훅', p_avatar: null }); await hookTab(c, body); secretBox('웹훅을 만들었어요', '웹훅 주소', hookUrl(r.id, r.token), '이 주소로 <code class="md-code">POST {"content":"안녕"}</code> 하면 이 채널에 올라와요.'); } catch (e) { fail(e); }
    };
    $$('.bt-card', body).forEach(card => {
      const w = rows.find(x => x.id === card.dataset.id);
      $$('[data-a]', card).forEach(btn => btn.onclick = async () => {
        const a = btn.dataset.a;
        if (a === 'del') { if (await TK.confirmBox('웹훅 지우기', `<b>${esc(w.name)}</b> 웹훅을 지울까요? 이 주소를 쓰는 곳(디스코드 연결 포함)이 더는 못 보내요.`, '지우기', true)) rpc('tk_webhook_delete', { p_id: w.id }).then(() => hookTab(c, body)).catch(fail); return; }
        if (a === 'reset') { if (!(await TK.confirmBox('주소 새로 받기', '지금 주소는 바로 못 쓰게 돼요.', '새로 받기', true))) return; try { const tok = await rpc('tk_webhook_update', { p_id: w.id, p_name: w.name, p_avatar: w.avatar, p_reset: true }); secretBox('새 웹훅 주소', '웹훅 주소', hookUrl(w.id, tok), '예전 주소는 이제 안 돼요.'); } catch (e) { fail(e); } return; }
        if (a === 'name') {
          let avatar = w.avatar || '';
          const m = TK.modal({ title: '웹훅 고치기', html: `<label class="lbl">이름</label><input class="in" id="whName" maxlength="80" value="${esc(w.name)}"><label class="lbl">사진</label><div class="row"><span id="whAv">${TK.av('', { src: avatar, name: w.name, size: 40 })}</span><button class="b gray sm" id="whPick">사진 올리기</button></div>`, foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>저장하기</button>' });
          $('#whPick').onclick = () => TK.pickImage(u => { avatar = u; $('#whAv').innerHTML = TK.av('', { src: avatar, name: w.name, size: 40 }); });
          $('[data-n]', m.el).onclick = m.close;
          $('[data-y]', m.el).onclick = () => rpc('tk_webhook_update', { p_id: w.id, p_name: $('#whName').value, p_avatar: avatar, p_reset: false }).then(() => { m.close(); hookTab(c, body); }).catch(fail);
        }
      });
    });
  }

  TK.bots = { mineTab, serverTab, hookTab };
})();
