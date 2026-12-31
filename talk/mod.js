/* 덕톡 🛡 자동 관리 · 🚪 가입 심사 (v67) — 검사는 모두 서버(트리거 tk_automod_guard·tk_member_screen)가 하고, 여기는 설정 화면과 심사 중 안내만 */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, P = TK.P, $ = TK.$, $$ = TK.$$, esc = TK.esc, MD = window.TalkMD;
  const rpc = TK.rpc, sel = TK.sel, toast = TK.toast, fail = TK.fail;
  const sw = (id, on, t, d) => `<label class="perm"><div class="tx"><b>${t}</b>${d ? `<small>${d}</small>` : ''}</div><span class="sw"><input type="checkbox" id="${id}"${on ? ' checked' : ''}><span></span></span></label>`;

  async function automodTab(sid, body) {
    body.innerHTML = '<h2>🛡 자동 관리</h2><p class="muted">불러오는 중…</p>';
    let a = {};
    try { [a = {}] = await sel(TK.sb.from('tk_automod').select('*').eq('server', sid)); } catch (e) { return fail(e); }
    const roles = TK.rolesOf(sid).filter(r => !r.everyone), chans = [...S.ch.values()].filter(c => c.server === sid && ['text', 'announce', 'forum', 'category'].includes(c.kind));
    const ex = new Set([...(a.exempt_roles || []), ...(a.exempt_channels || [])]);
    body.innerHTML = `<h2>🛡 자동 관리</h2><p class="muted" style="margin-top:0">메시지를 올리기 전에 덕톡 서버가 검사해요. 걸리면 메시지가 안 올라가고 보낸 사람에게만 이유가 보여요. <b>메시지 관리 권한</b>이 있는 사람·서버 주인·아래 예외는 검사하지 않아요.</p>
      ${sw('amOn', a.on_, '자동 관리 켜기', '끄면 아래 설정은 남아 있지만 검사하지 않아요.')}
      <h3>🚫 금칙어</h3><textarea class="in" id="amWords" rows="5" placeholder="한 줄에 하나씩 (또는 쉼표로). 띄어쓰기·기호를 섞어 써도 잡아요.&#10;예) 나쁜말">${esc((a.words || []).join('\n'))}</textarea>
      <div class="hint">최대 300개 · 대소문자 구분 없음</div>
      <div class="row" style="gap:14px;margin:8px 0 4px;flex-wrap:wrap"><label class="nt-opt"><input type="radio" name="amAct" value="block"${a.word_action !== 'mask' ? ' checked' : ''}> 메시지 막기</label><label class="nt-opt"><input type="radio" name="amAct" value="mask"${a.word_action === 'mask' ? ' checked' : ''}> ●●로 가리고 올리기</label></div>
      <h3>🔗 링크·초대</h3>
      ${sw('amLinks', a.block_links, '링크 막기', '덕질역(deokjil.xyz)과 아래 허용 주소만 올릴 수 있어요.')}
      <input class="in" id="amAllow" placeholder="허용 주소 (쉼표로) 예) youtube.com, rail.blue" value="${esc((a.allow_domains || []).join(', '))}" style="margin-top:6px">
      ${sw('amInv', a.block_invites, '초대 링크 막기', '다른 덕톡 서버·디스코드 서버 초대 링크')}
      <h3>📣 도배</h3>
      <label class="lbl">한 메시지 멘션 수</label><select class="in" id="amMen" style="max-width:220px">${[0, 3, 5, 10, 20].map(n => `<option value="${n}"${(a.max_mentions || 0) === n ? ' selected' : ''}>${n ? n + '번까지' : '제한 없음'}</option>`).join('')}</select>
      <div class="hint">제한이 있으면 @everyone·@here는 권한이 있어도 막혀요(운영진 빼고).</div>
      ${sw('amDup', a.block_dup, '같은 메시지 반복 막기', '1분 안에 똑같은 메시지를 세 번째 보내면 막아요.')}
      <h3>🙅 예외</h3><p class="muted" style="margin-top:0">고른 역할을 가진 사람과 고른 채널(카테고리면 그 안 채널 모두)은 검사하지 않아요.</p>
      <div class="am-ex">${roles.map(r => `<label class="chip"><input type="checkbox" value="${r.id}"${ex.has(r.id) ? ' checked' : ''}><i style="background:${r.color || 'var(--ink3)'}"></i>${esc(r.name)}</label>`).join('')}</div>
      <div class="am-ex" style="margin-top:8px">${chans.map(c => `<label class="chip"><input type="checkbox" value="${c.id}"${ex.has(c.id) ? ' checked' : ''}>${c.kind === 'category' ? '📁' : TK.chIc(c)} ${esc(c.name)}</label>`).join('')}</div>
      <button class="b" id="amSave" style="margin-top:20px">저장하기</button>`;
    $('#amSave').onclick = async e => {
      const ids = new Set($$('.am-ex input:checked', body).map(i => i.value));
      const p = { on: $('#amOn').checked, words: $('#amWords').value.split(/[\n,]/).map(x => x.trim()).filter(Boolean), word_action: ($('[name=amAct]:checked', body) || {}).value,
        block_links: $('#amLinks').checked, allow_domains: $('#amAllow').value.split(/[\s,]+/).map(x => x.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean),
        block_invites: $('#amInv').checked, max_mentions: +$('#amMen').value, block_dup: $('#amDup').checked,
        exempt_roles: roles.filter(r => ids.has(r.id)).map(r => r.id), exempt_channels: chans.filter(c => ids.has(c.id)).map(c => c.id) };
      e.target.disabled = true;
      try { await rpc('tk_automod_set', { p_server: sid, p }); toast('저장했어요.'); } catch (x) { fail(x); }
      e.target.disabled = false;
    };
  }

  async function screenTab(sid, body) {
    const s = S.servers.get(sid), sc = s.screening || {}, man = TK.scan(sid, P.MANAGE_SERVER);
    await TK.loadMembers(sid, true).catch(() => { });
    const pend = [...(S.mem.get(sid) || new Map()).values()].filter(m => m.pending).sort((a, b) => a.joined_at.localeCompare(b.joined_at));
    const AGE = [[0, '제한 없음'], [10, '10분'], [60, '1시간'], [1440, '하루'], [10080, '일주일']];
    body.innerHTML = `<h2>🚪 가입 심사</h2>
      ${man ? `<p class="muted" style="margin-top:0">새로 들어온 사람이 바로 이야기하지 못하게 해요. 심사 중인 사람은 채널을 볼 수만 있어요.</p>
      <div class="nt-sec">${[['off', '끄기', '들어오면 바로 이야기할 수 있어요.'], ['rules', '규칙 동의', '아래 규칙을 읽고 "동의"를 눌러야 이야기할 수 있어요.'], ['approve', '운영진 승인', '추방 권한이 있는 사람이 승인해야 이야기할 수 있어요.']].map(([k, t, d]) => `<label class="nt-opt"><input type="radio" name="scMode" value="${k}"${(sc.mode || 'off') === k ? ' checked' : ''}> <b>${t}</b> <span class="muted" style="font-size:13px">— ${d}</span></label>`).join('')}</div>
      <label class="lbl">서버 규칙</label><textarea class="in" id="scRules" rows="7" maxlength="3000" placeholder="1. 서로 존중해 주세요.&#10;2. 사진은 출처를 밝혀 주세요.&#10;3. 도배·광고는 안 돼요.">${esc(sc.rules || '')}</textarea>
      <div class="hint">글 꾸미기(**굵게** 등)를 쓸 수 있어요. 심사 중인 사람에게 보여요.</div>
      <h3>들어올 수 있는 사람</h3>
      <label class="lbl">덕톡 가입 뒤 지난 시간</label><select class="in" id="scAge" style="max-width:220px">${AGE.map(([v, t]) => `<option value="${v}"${(+sc.min_age || 0) === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      ${sw('scDj', sc.deokjil_only, '덕질역 회원만', '덕질역 계정으로 덕톡 프로필을 만든 사람만 들어올 수 있어요.')}
      <button class="b" id="scSave" style="margin-top:16px">저장하기</button>` : ''}
      <h3 style="margin-top:28px">심사 중 — ${pend.length}명</h3>
      ${pend.length ? `<table class="tbl">${pend.map(m => `<tr data-u="${m.uid}"><td><div class="row">${TK.av(m.uid)}<div><b>${esc(TK.dn(m.uid, sid))}</b><br><small class="muted">${esc((TK.user(m.uid) || {}).handle || '')}${(TK.user(m.uid) || {}).via === 'deokjil' ? ' · 덕질역' : ''} · ${TK.fmtWhen(m.joined_at)} 참여</small></div></div></td><td style="text-align:right;white-space:nowrap"><button class="b sm" data-ok>승인</button> ${TK.scan(sid, P.KICK) ? '<button class="b ghost sm red" data-kick>내보내기</button>' : ''}</td></tr>`).join('')}</table>` : '<p class="muted">심사를 기다리는 사람이 없어요.</p>'}`;
    if ($('#scSave')) $('#scSave').onclick = async e => {
      const p = { mode: ($('[name=scMode]:checked', body) || {}).value || 'off', rules: $('#scRules').value, min_age: +$('#scAge').value, deokjil_only: $('#scDj').checked };
      if (p.mode === 'rules' && !p.rules.trim()) return toast('규칙 동의를 쓰려면 규칙을 적어 주세요.', true);
      e.target.disabled = true;
      try { await rpc('tk_screening_set', { p_server: sid, p }); s.screening = p; toast(p.mode === 'off' ? '심사를 껐어요. 기다리던 사람도 모두 들어왔어요.' : '저장했어요.'); screenTab(sid, body); } catch (x) { fail(x); e.target.disabled = false; }
    };
    $$('tr[data-u]', body).forEach(tr => {
      const uid = tr.dataset.u;
      tr.querySelector('[data-ok]').onclick = async () => { try { await rpc('tk_screen_approve', { p_server: sid, p_uid: uid }); const m = TK.memberOf(sid, uid); if (m) m.pending = false; tr.remove(); toast('승인했어요.'); } catch (x) { fail(x); } };
      const k = tr.querySelector('[data-kick]'); if (k) k.onclick = async () => { if (!await TK.confirmBox('내보내기', `${esc(TK.dn(uid, sid))}님을 서버에서 내보낼까요?`, '내보내기', true)) return; try { await rpc('tk_kick', { p_server: sid, p_uid: uid }); tr.remove(); } catch (x) { fail(x); } };
    });
  }

  // 입력창 자리: 내가 이 서버에서 심사 중이면 규칙·동의 버튼
  TK.pendingNote = c => {
    if (!c || !c.server) return null;
    const m = TK.memberOf(c.server, S.uid), s = S.servers.get(c.server);
    if (!m || !m.pending || !s || s.owner === S.uid) return null;
    const sc = s.screening || {};
    return `<div class="sc-card"><b>🚪 ${esc(s.name)}에 오신 걸 환영해요!</b>
      ${sc.mode === 'rules' ? `<p>이야기하기 전에 서버 규칙을 읽고 동의해 주세요.</p>${sc.rules ? `<div class="sc-rules">${MD.render(sc.rules, TK.mdCtx(c.server))}</div>` : ''}<label class="row" style="gap:8px;margin:10px 0"><input type="checkbox" id="scAgree"> 규칙을 읽었고 지킬게요</label><button class="b" id="scGo" disabled>동의하고 참여하기</button>`
        : `<p>⏳ 운영진이 가입을 승인하면 이야기할 수 있어요. 그동안 채널은 둘러볼 수 있어요.</p>${sc.rules ? `<details><summary>서버 규칙 보기</summary><div class="sc-rules">${MD.render(sc.rules, TK.mdCtx(c.server))}</div></details>` : ''}`}</div>`;
  };
  TK.bindPending = (c, el) => {
    const ag = $('#scAgree', el), go = $('#scGo', el); if (!ag) return;
    ag.onchange = () => { go.disabled = !ag.checked; };
    go.onclick = async () => { go.disabled = true; try { await rpc('tk_screen_accept', { p_server: c.server }); const m = TK.memberOf(c.server, S.uid); if (m) m.pending = false; toast('환영해요! 이제 이야기할 수 있어요. 🎉'); TK.renderAll(true); TK.renderComposer(); } catch (x) { fail(x); go.disabled = false; } };
  };

  TK.mod = { automodTab, screenTab };
})();
