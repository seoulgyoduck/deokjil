/* 덕톡 창·메뉴·설정 */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, P = TK.P, $ = TK.$, $$ = TK.$$, esc = TK.esc, MD = window.TalkMD;
  const rpc = TK.rpc, sel = TK.sel, toast = TK.toast, fail = TK.fail;

  /* ---------- 기본 창 ---------- */
  function modal({ title, html, foot, cls = '', onClose }) {
    const bg = document.createElement('div'); bg.className = 'mdl-bg';
    bg.innerHTML = `<div class="mdl ${cls}" role="dialog" aria-modal="true">${title != null ? `<div class="mdl-h"><b>${esc(title)}</b><button class="x" aria-label="닫기">✕</button></div>` : ''}<div class="mdl-b">${html}</div>${foot ? `<div class="mdl-f">${foot}</div>` : ''}</div>`;
    document.body.append(bg);
    const key = e => { if (e.key === 'Escape' && $$('.mdl-bg').pop() === bg && !$('.cmenu,.pop')) { e.stopPropagation(); close(); } };
    function close() { bg.remove(); document.removeEventListener('keydown', key, true); onClose && onClose(); }
    document.addEventListener('keydown', key, true);
    bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
    const x = $('.mdl-h .x', bg); if (x) x.onclick = close;
    const f = $('input:not([type=hidden]),textarea', bg); if (f && innerWidth > 720) setTimeout(() => f.focus(), 30);
    return { bg, el: $('.mdl', bg), body: $('.mdl-b', bg), foot: $('.mdl-f', bg), close };
  }
  TK.modal = modal;
  TK.confirmBox = (title, html, ok = '확인', danger = false) => new Promise(res => {
    const m = modal({ title, html: `<div style="color:var(--ink2)">${html}</div>`, foot: `<button class="b ghost" data-n>취소</button><button class="b ${danger ? 'red' : ''}" data-y>${esc(ok)}</button>`, onClose: () => res(false) });
    $('[data-n]', m.el).onclick = () => m.close(); $('[data-y]', m.el).onclick = () => { m.close = (c => () => { c(); })(m.close); res(true); m.bg.remove(); };
    setTimeout(() => $('[data-y]', m.el).focus(), 30);
  });
  TK.alertBox = (title, html) => { const m = modal({ title, html, foot: '<button class="b" data-y>확인</button>' }); $('[data-y]', m.el).onclick = m.close; };
  TK.promptBox = (title, label, value = '', opt = {}) => new Promise(res => {
    const m = modal({ title, html: `<label class="lbl">${esc(label)}</label><input class="in" maxlength="${opt.max || 100}" value="${esc(value)}" placeholder="${esc(opt.ph || '')}">${opt.hint ? `<div class="hint">${opt.hint}</div>` : ''}`, foot: `<button class="b ghost" data-n>취소</button><button class="b" data-y>${esc(opt.ok || '저장')}</button>`, onClose: () => res(null) });
    const inp = $('input', m.el); setTimeout(() => { inp.focus(); inp.select(); }, 30);
    const ok = () => { const v = inp.value; m.bg.remove(); res(v); };
    $('[data-n]', m.el).onclick = () => m.close(); $('[data-y]', m.el).onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) ok(); };
  });

  /* ---------- 메뉴 ---------- */
  function closePops() { $$('.cmenu,.pop').forEach(x => { x._done && x._done(); x.remove(); }); }
  TK.closePops = closePops;
  function place(el, x, y, anchor) {
    document.body.append(el);
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    if (anchor) { const a = anchor.getBoundingClientRect(); x = a.right + 8; y = a.top; if (x + r.width > W - 8) x = a.left - r.width - 8; if (x < 8) { x = Math.max(8, Math.min(a.left, W - r.width - 8)); y = a.bottom + 6; if (y + r.height > H - 8) y = a.top - r.height - 6; } }
    el.style.left = Math.max(8, Math.min(x, W - r.width - 8)) + 'px'; el.style.top = Math.max(8, Math.min(y, H - r.height - 8)) + 'px';
  }
  function outside(el, done) {
    el._done = done;
    const off = e => { if (!el.contains(e.target)) { cleanup(); } };
    const esc2 = e => { if (e.key === 'Escape') cleanup(); };
    function cleanup() { el.remove(); document.removeEventListener('mousedown', off, true); document.removeEventListener('keydown', esc2, true); window.removeEventListener('resize', cleanup); done && done(); }
    setTimeout(() => { document.addEventListener('mousedown', off, true); document.addEventListener('keydown', esc2, true); window.addEventListener('resize', cleanup); }, 0);
    return cleanup;
  }
  TK.menu = (e, items, done) => {
    closePops();
    const el = document.createElement('div'); el.className = 'cmenu';
    items = items.filter(Boolean); while (items.length && items[items.length - 1].sep) items.pop(); while (items.length && items[0].sep) items.shift();
    el.innerHTML = items.map((it, i) => it.sep ? '<hr>' : `<button data-i="${i}" class="${it.red ? 'red' : ''}">${it.icon ? `<span>${it.icon}</span>` : ''}<span>${esc(it.label)}</span>${it.check != null ? `<span class="chk">${it.check ? '☑' : '☐'}</span>` : ''}${it.k ? `<span class="k">${esc(it.k)}</span>` : ''}</button>`).join('');
    let x = e.clientX, y = e.clientY;
    if (e.currentTarget && e.currentTarget.getBoundingClientRect && !(e.type === 'contextmenu')) { const r = e.currentTarget.getBoundingClientRect(); x = r.left; y = r.bottom + 4; }
    place(el, x, y);
    const close = outside(el, done);
    $$('button', el).forEach(b => b.onclick = () => { const it = items[+b.dataset.i]; close(); it.fn && it.fn(); });
  };
  function popover(anchor, html, cls, side) {
    closePops();
    const el = document.createElement('div'); el.className = 'pop ' + (cls || ''); el.innerHTML = html;
    if (side === 'left' && anchor) { document.body.append(el); const a = anchor.getBoundingClientRect(), r = el.getBoundingClientRect(); el.style.left = Math.max(8, a.left - r.width - 10) + 'px'; el.style.top = Math.max(8, Math.min(a.top, innerHeight - r.height - 8)) + 'px'; }
    else place(el, 0, 0, anchor || document.body);
    el.close = outside(el);
    return el;
  }
  TK.popover = popover;

  /* ---------- 이모지 고르기 ---------- */
  const recent = () => JSON.parse(localStorage.getItem('tk_emo') || '[]');
  TK.recentEmoji = e => { const r = recent().filter(x => x !== e); r.unshift(e); localStorage.setItem('tk_emo', JSON.stringify(r.slice(0, 24))); };
  TK.emojiPicker = (anchor, pick, keepOpen) => {
    const cur = S.cur.s, mine = [...(S.emojis || new Map()).values()].filter(e => S.servers.has(e.server));
    const srvCats = [...new Set(mine.map(e => e.server))].sort((a, b) => (b === cur) - (a === cur)).map(sid => { const sv = S.servers.get(sid); return [sv.icon ? `<img src="${esc(sv.icon)}" alt="" style="width:20px;height:20px;border-radius:6px;object-fit:cover">` : '😀', sv.name, mine.filter(e => e.server === sid).sort((a, b) => a.name.localeCompare(b.name)).map(e => `<:${e.name}:${e.id}>`).join(' '), true]; });
    const cats = [['🕘', '최근', recent().filter(e => !/^<:/.test(e) || (S.emojis && S.emojis.has(e.slice(-37, -1)))).join(' ')], ...srvCats, ...MD.EMOJI_CATS].filter(c => c[2]);
    const names = Object.entries(MD.EMOJI);
    const btn = e => /^<:/.test(e) ? `<button data-e="${esc(e)}" title=":${esc(e.slice(2).split(':')[0])}:">${TK.emoHtml ? TK.emoHtml(e) : esc(e)}</button>` : `<button>${e}</button>`;
    const el = popover(anchor, `<div class="emp"><div class="top"><input class="in" placeholder="이모지 찾기 (영어 이름, 예: fire)" style="padding:7px 10px"></div><div class="body"><div class="cats">${cats.map((c, i) => `<button data-c="${i}" title="${esc(c[1])}">${c[3] ? c[0] : c[0]}</button>`).join('')}</div><div class="grid"></div></div></div>`);
    const grid = $('.grid', el), inp = $('input', el);
    const draw = q => {
      if (q) { const ql = q.toLowerCase(), hits = [...new Set(mine.filter(e => e.name.includes(ql)).map(e => `<:${e.name}:${e.id}>`).concat(names.filter(([k]) => k.includes(ql)).map(([, v]) => v), MD.EMOJI_ALL.filter(e => e === q)))]; grid.innerHTML = `<div class="gh">검색 결과</div><div class="g">${hits.map(btn).join('') || '<div class="muted" style="grid-column:1/-1;padding:10px">없어요</div>'}</div>`; }
      else grid.innerHTML = cats.map((c, i) => `<div class="gh" id="emc${i}">${esc(c[1])}</div><div class="g">${c[2].split(' ').filter(Boolean).map(btn).join('')}</div>`).join('');
    };
    draw('');
    inp.oninput = () => draw(inp.value.trim());
    if (innerWidth > 720) setTimeout(() => inp.focus(), 20);
    grid.onclick = e => { const b = e.target.closest('.g button'); if (!b) return; pick(b.dataset.e || b.textContent); if (!keepOpen || !e.shiftKey) el.close(); };
    $$('[data-c]', el).forEach(b => b.onclick = () => { inp.value = ''; draw(''); const h = $('#emc' + b.dataset.c, grid); if (h) grid.scrollTop = h.offsetTop - grid.offsetTop; });
  };

  /* ---------- 프로필 카드 ---------- */
  TK.profile = async (uid, anchor, sid, side) => {
    if (!uid) return;
    if (!TK.user(uid)) await TK.ensureUsers([uid]);
    const u = TK.user(uid); if (!u) return toast('알 수 없는 사용자예요.', true);
    const me = uid === S.uid, st = TK.status(uid), roles = sid ? TK.memberRoles(sid, uid) : [], mem = sid && TK.memberOf(sid, uid);
    const f = S.friends.get(uid), canRoles = sid && TK.scan(sid, P.MANAGE_ROLES);
    const el = popover(anchor, `<div class="pcard"><div class="bn" style="background:${esc(u.banner || TK.hashColor(uid))}"></div><div class="top">${TK.av(uid, { dot: true })}</div>
      <div class="bx"><h3>${esc(TK.dn(uid, sid))}${TK.botTag(u)}</h3><div class="hd">${esc(u.handle)}${u.via === 'deokjil' ? ' · <span class="tagdj">덕질역</span>' : ''}${mem && mem.nick ? ` · ${esc(u.name)}` : ''}</div>
      ${u.custom_status ? `<div class="cs">${esc(u.custom_status)}</div>` : ''}<hr>
      ${u.about ? `<div class="k">자기소개</div><p>${MD.render(u.about, TK.mdCtx(sid))}</p>` : ''}
      <div class="k">덕톡 가입일</div><p>${new Date(u.created_at).toLocaleDateString('ko-KR')}${mem ? ` · 서버 참여 ${new Date(mem.joined_at).toLocaleDateString('ko-KR')}` : ''}</p>
      ${sid ? `<div class="k">역할</div><div>${roles.map(r => `<span class="chip"><i style="background:${r.color || 'var(--ink3)'}"></i>${esc(r.name)}${canRoles && r.pos < TK.topPos(sid, S.uid) ? `<button data-rrm="${r.id}" title="역할 빼기">✕</button>` : ''}</span>`).join('')}${canRoles ? '<span class="chip" data-radd style="cursor:pointer">＋</span>' : ''}${!roles.length && !canRoles ? '<span class="muted" style="font-size:13px">없음</span>' : ''}</div>` : ''}
      ${me ? `<div class="acts"><button class="b gray sm" data-edit>프로필 편집</button></div>` : `${f && f.status === 'accepted' || !S.blocks.has(uid) ? `<input class="in msgin" placeholder="@${esc(u.name)}에게 메시지 보내기" maxlength="2000">` : ''}
      <div class="acts">${!f ? `<button class="b sm" data-fr>친구 추가</button>` : f.status === 'pending' && f.requester !== S.uid ? `<button class="b sm" data-acc>친구 요청 수락</button>` : f.status === 'pending' ? `<button class="b gray sm" disabled>요청 보냄</button>` : `<button class="b gray sm" disabled>✓ 친구</button>`}<button class="b gray sm" data-more>⋯</button></div>`}</div></div>`, '', side);
    const q = s => $(s, el);
    if (q('[data-edit]')) q('[data-edit]').onclick = () => { el.close(); TK.userSettings('profile'); };
    if (q('[data-fr]')) q('[data-fr]').onclick = async () => { try { await rpc('tk_friend', { p_target: uid, p_action: 'add' }); toast('친구 요청을 보냈어요.'); el.close(); } catch (e) { fail(e); } };
    if (q('[data-acc]')) q('[data-acc]').onclick = async () => { try { await rpc('tk_friend', { p_target: uid, p_action: 'accept' }); toast('이제 친구예요!'); el.close(); } catch (e) { fail(e); } };
    if (q('[data-more]')) q('[data-more]').onclick = e => TK.userMenu(uid, e, sid);
    if (q('.msgin')) q('.msgin').onkeydown = async e => { if (e.key !== 'Enter' || e.isComposing || !e.target.value.trim()) return; const v = e.target.value; e.target.disabled = true; try { const ch = await rpc('tk_dm_open', { p_uid: uid }); await rpc('tk_send', { p_ch: ch, p_content: v }); el.close(); TK.openDm(uid); } catch (x) { fail(x); e.target.disabled = false; } };
    $$('[data-rrm]', el).forEach(b => b.onclick = async () => { try { await rpc('tk_role_assign', { p_server: sid, p_uid: uid, p_role: b.dataset.rrm, p_on: false }); el.close(); } catch (e) { fail(e); } });
    if (q('[data-radd]')) q('[data-radd]').onclick = e => { const top = TK.topPos(sid, S.uid), list = TK.rolesOf(sid).filter(r => !r.everyone && r.pos < top && !mem.roles.has(r.id)); if (!list.length) return toast('줄 수 있는 역할이 없어요.'); TK.menu(e, list.map(r => ({ label: r.name, icon: `<i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${r.color || 'var(--ink3)'}"></i>`, fn: () => rpc('tk_role_assign', { p_server: sid, p_uid: uid, p_role: r.id, p_on: true }).then(() => toast(`'${r.name}' 역할을 줬어요.`)).catch(fail) }))); };
  };

  TK.userMenu = (uid, e, sid) => {
    const u = TK.user(uid) || {}, me = uid === S.uid, f = S.friends.get(uid), s = sid && S.servers.get(sid);
    const above = sid && !me && s.owner !== uid && TK.topPos(sid, S.uid) > TK.topPos(sid, uid);
    const inVoice = TK.voice && TK.voice.cid && TK.voiceOf(TK.voice.cid).some(x => x.uid === uid) && !me;
    TK.menu(e, [
      { label: '프로필', icon: '👤', fn: () => TK.profile(uid, e.target.closest('[data-u],[data-user]') || null, sid) },
      !me && { label: '메시지 보내기', icon: '💬', fn: () => TK.openDm(uid) },
      { label: '멘션하기', icon: '@', fn: () => { const ta = $('#cin'); if (!ta) return; S.labels.set('@' + u.handle, '<@' + uid + '>'); TK.insertAt(ta, '@' + u.handle + ' '); } },
      inVoice && { label: `볼륨 (${Math.round((TK.voice.vol(uid)) * 100)}%)`, icon: '🔊', fn: () => TK.voice.volDialog(uid) },
      inVoice && { label: TK.voice.isLocalMuted(uid) ? '음소거 풀기' : '나만 음소거', icon: '🔇', fn: () => TK.voice.localMute(uid) },
      { sep: true },
      sid && (me ? TK.scan(sid, P.NICK) || TK.scan(sid, P.MANAGE_NICK) : above && TK.scan(sid, P.MANAGE_NICK)) && { label: me ? '내 별명 바꾸기' : '별명 바꾸기', icon: '🏷️', fn: async () => { const v = await TK.promptBox('별명 바꾸기', '별명 (비우면 원래 이름)', (TK.memberOf(sid, uid) || {}).nick || '', { max: 32 }); if (v != null) rpc('tk_nick', { p_server: sid, p_uid: uid, p_nick: v }).catch(fail); } },
      sid && (TK.memberOf(sid, uid) || {}).pending && (TK.scan(sid, P.KICK) || TK.scan(sid, P.MANAGE_SERVER)) && { label: '가입 승인하기', icon: '✅', fn: () => rpc('tk_screen_approve', { p_server: sid, p_uid: uid }).then(() => toast('승인했어요.')).catch(fail) },
      above && TK.scan(sid, P.TIMEOUT) && { label: '타임아웃', icon: '⏳', fn: () => timeoutDlg(sid, uid) },
      above && TK.scan(sid, P.KICK) && { label: `${u.name} 추방하기`, icon: '👢', red: true, fn: async () => { if (await TK.confirmBox(`'${u.name}' 추방하기`, `정말 ${esc(u.name)}님을 서버에서 내보낼까요? 초대를 받으면 다시 들어올 수 있어요.`, '추방', true)) rpc('tk_kick', { p_server: sid, p_uid: uid }).then(() => toast('추방했어요.')).catch(fail); } },
      above && TK.scan(sid, P.BAN) && { label: `${u.name} 차단하기`, icon: '🔨', red: true, fn: () => banDlg(sid, uid) },
      { sep: true },
      !me && !f && { label: '친구 추가하기', icon: '➕', fn: () => rpc('tk_friend', { p_target: uid, p_action: 'add' }).then(() => toast('친구 요청을 보냈어요.')).catch(fail) },
      !me && f && { label: f.status === 'accepted' ? '친구 삭제하기' : '친구 요청 취소', icon: '➖', red: true, fn: () => rpc('tk_friend', { p_target: uid, p_action: 'remove' }).catch(fail) },
      !me && (S.blocks.has(uid) ? { label: '차단 풀기', icon: '🔓', fn: () => rpc('tk_friend', { p_target: uid, p_action: 'unblock' }).then(() => { S.blocks.delete(uid); toast('차단을 풀었어요.'); TK.renderAll(true); }).catch(fail) }
        : { label: '이 사람 차단하기', icon: '🚫', red: true, fn: async () => { if (await TK.confirmBox('차단하기', `${esc(u.name)}님을 차단할까요? 친구에서도 빠지고 개인 메시지를 받을 수 없어요.`, '차단', true)) rpc('tk_friend', { p_target: uid, p_action: 'block' }).then(() => { S.blocks.add(uid); toast('차단했어요.'); TK.renderAll(true); }).catch(fail); } }),
      { sep: true },
      { label: '사용자명 복사하기', icon: '📋', fn: () => { navigator.clipboard.writeText(u.handle || ''); toast('복사했어요.'); } }
    ]);
  };
  function timeoutDlg(sid, uid) {
    const u = TK.user(uid) || {};
    const opts = [[1, '1분'], [5, '5분'], [10, '10분'], [60, '1시간'], [1440, '1일'], [10080, '1주일'], [0, '타임아웃 풀기']];
    const m = modal({ title: `${u.name} 타임아웃`, html: `<p class="muted" style="margin-top:0">타임아웃 동안 메시지·반응·음성 말하기를 할 수 없어요.</p><div class="opts">${opts.map(([v, t]) => `<div class="opt" data-v="${v}"><span class="ic">${v ? '⏳' : '✅'}</span><b>${t}</b></div>`).join('')}</div>` });
    $$('.opt', m.el).forEach(o => o.onclick = () => { rpc('tk_timeout', { p_server: sid, p_uid: uid, p_minutes: +o.dataset.v }).then(() => { toast(+o.dataset.v ? '타임아웃을 걸었어요.' : '타임아웃을 풀었어요.'); m.close(); }).catch(fail); });
  }
  function banDlg(sid, uid) {
    const u = TK.user(uid) || {};
    const m = modal({ title: `'${u.name}' 차단하기`, html: `<p class="muted" style="margin-top:0">차단하면 추방되고 초대를 받아도 다시 들어올 수 없어요.</p><label class="lbl">사유 (선택)</label><input class="in" id="bReason" maxlength="200"><label class="row" style="margin-top:14px"><input type="checkbox" id="bPurge"> 최근 24시간 메시지도 지우기</label>`, foot: '<button class="b ghost" data-n>취소</button><button class="b red" data-y>차단</button>' });
    $('[data-n]', m.el).onclick = m.close;
    $('[data-y]', m.el).onclick = () => rpc('tk_ban', { p_server: sid, p_uid: uid, p_reason: $('#bReason').value, p_purge: $('#bPurge').checked }).then(() => { toast('차단했어요.'); m.close(); }).catch(fail);
  }

  /* ---------- 상태 ---------- */
  TK.statusMenu = e => {
    const set = async st => { try { S.me = await rpc('tk_profile', { p: { status: st } }); S.users.set(S.uid, S.me); TK.track(); TK.renderUserBar(); TK.renderMembers(); } catch (x) { fail(x); } };
    TK.menu(e, [
      ...[['online', '🟢'], ['idle', '🌙'], ['dnd', '⛔'], ['invisible', '⚫']].map(([k, ic]) => ({ label: TK.STATUS_KO[k], icon: ic, check: S.me.status === k, fn: () => set(k) })),
      { sep: true },
      { label: S.me.custom_status ? '상태 메시지 바꾸기' : '상태 메시지 정하기', icon: '💬', fn: async () => { const v = await TK.promptBox('상태 메시지', '지금 뭐 하고 있어요?', S.me.custom_status || '', { max: 128, ph: '예) 2호선 타는 중 🚇' }); if (v == null) return; try { S.me = await rpc('tk_profile', { p: { custom_status: v } }); S.users.set(S.uid, S.me); TK.renderUserBar(); TK.renderMembers(); } catch (x) { fail(x); } } },
      { label: '프로필 편집', icon: '✏️', fn: () => TK.userSettings('profile') },
      { label: '사용자명 복사하기', icon: '📋', fn: () => { navigator.clipboard.writeText(S.me.handle); toast('복사했어요.'); } }
    ]);
  };

  /* ---------- 고정·검색·빠른 이동 ---------- */
  TK.pins = async (cid, anchor) => {
    const el = popover(anchor, `<div class="pins"><div class="h">📌 고정된 메시지</div><div class="l"><div class="muted" style="padding:10px">불러오는 중…</div></div></div>`);
    try {
      const rows = await sel(TK.sb.from('tk_messages').select('*').eq('channel', cid).eq('pinned', true).order('id', { ascending: false }).limit(50));
      await TK.ensureUsers(rows.map(r => r.author));
      const sid = (S.ch.get(cid) || {}).server, man = TK.can(cid, P.MANAGE_MSG) || !sid;
      $('.l', el).innerHTML = rows.map(m => `<div class="pm" data-id="${m.id}"><div class="hd">${TK.av(m.author)}<b>${esc(TK.dn(m.author, sid))}</b><time>${TK.fmtWhen(m.created_at)}</time>${man ? `<button class="b ghost sm" data-un="${m.id}" style="margin-left:auto;padding:2px 6px" title="고정 해제">✕</button>` : ''}</div><div>${MD.render(m.content, TK.mdCtx(sid))}${(m.attachments || []).length ? `<div class="muted">📎 첨부 ${(m.attachments || []).length}개</div>` : ''}</div></div>`).join('') || '<div class="empty" style="padding:30px"><div class="e">📌</div>아직 고정된 메시지가 없어요.</div>';
      $$('.pm', el).forEach(d => d.onclick = e => { const un = e.target.closest('[data-un]'); if (un) { e.stopPropagation(); return rpc('tk_pin', { p_id: +un.dataset.un, p_on: false }).then(() => d.remove()).catch(fail); } el.close(); TK.jumpTo(+d.dataset.id); });
    } catch (e) { fail(e); }
  };
  TK.search = async (sid, q, anchor) => {
    const el = popover(anchor, `<div class="pins srch-res"><div class="h">🔍 '${esc(q)}' 검색 결과</div><div class="l"><div class="muted" style="padding:10px">찾는 중…</div></div></div>`);
    try {
      const rows = await rpc('tk_search', { p_server: sid || null, p_q: q, p_limit: 40 });
      await TK.ensureUsers(rows.map(r => r.author));
      $('.l', el).innerHTML = rows.map(m => { const c = S.ch.get(m.channel) || {}; return `<div class="pm" data-id="${m.id}" data-ch="${m.channel}"><div class="hd">${TK.av(m.author)}<b>${esc(TK.dn(m.author, sid))}</b><span class="muted" style="font-size:12px">${c.server ? '#' + esc(c.name) : esc(TK.dmTitle(c))}</span><time>${TK.fmtWhen(m.created_at)}</time></div><div>${MD.render(m.content, TK.mdCtx(sid))}</div></div>`; }).join('') || '<div class="empty" style="padding:30px"><div class="e">🔎</div>찾는 메시지가 없어요.</div>';
      $$('.pm', el).forEach(d => d.onclick = () => { el.close(); const c = S.ch.get(d.dataset.ch); if (!c) return; S.jumpTo = +d.dataset.id; if (S.cur.c === c.id) { S.jumpTo = null; TK.jumpTo(+d.dataset.id); } else TK.go(c.server ? `#/s/${c.server}/${c.id}` : `#/@me/${c.id}`); });
    } catch (e) { fail(e); }
  };
  TK.quickSwitch = () => {
    const m = modal({ title: null, cls: 'qs', html: `<div style="padding-top:12px"><div class="muted" style="font-size:13px;margin-bottom:8px">어디로 갈까요? (Ctrl+K)</div><input class="in" placeholder="채널·서버·친구 이름" style="font-size:17px;padding:12px"><div class="qsl" style="margin-top:10px;max-height:50vh;overflow-y:auto"></div></div>` });
    const inp = $('input', m.el), list = $('.qsl', m.el); let items = [], i = 0;
    const all = () => {
      const out = [];
      for (const c of S.ch.values()) {
        if (c.kind === 'category' || !TK.can(c.id, P.VIEW)) continue;
        if (c.server) { const s = S.servers.get(c.server); if (s) out.push({ t: (c.kind === 'voice' ? '🔊 ' : '# ') + c.name, sub: s.name, go: `#/s/${c.server}/${c.id}`, u: S.unread.has(c.id) }); }
        else if (S.dm.has(c.id)) out.push({ t: (c.kind === 'group' ? '👥 ' : '@ ') + TK.dmTitle(c), sub: '개인 메시지', go: `#/@me/${c.id}`, u: S.unread.has(c.id) });
      }
      for (const [u, f] of S.friends) if (f.status === 'accepted' && ![...S.dm.values()].some(d => d.size === 2 && d.has(u))) { const uu = TK.user(u); if (uu) out.push({ t: '@ ' + uu.name, sub: '친구 · ' + uu.handle, dm: u }); }
      for (const s of S.servers.values()) out.push({ t: '🏠 ' + s.name, sub: '서버', go: `#/s/${s.id}` });
      return out;
    };
    const A = all();
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      items = (q ? A.filter(x => x.t.toLowerCase().includes(q) || x.sub.toLowerCase().includes(q)) : A.filter(x => x.u).concat(A.filter(x => !x.u)).slice(0, 12)).slice(0, 30); i = 0;
      list.innerHTML = items.map((x, k) => `<div class="mi${k === 0 ? ' on' : ''}" data-k="${k}" style="${k === 0 ? 'background:var(--bg3)' : ''}"><div class="tx"><b>${esc(x.t)}${x.u ? ' <span class="badge">•</span>' : ''}</b><small>${esc(x.sub)}</small></div></div>`).join('') || '<div class="muted" style="padding:10px">없어요</div>';
      $$('[data-k]', list).forEach(d => d.onclick = () => { i = +d.dataset.k; go(); });
    };
    const go = () => { const x = items[i]; if (!x) return; m.close(); if (x.dm) TK.openDm(x.dm); else TK.go(x.go); };
    inp.oninput = draw; draw();
    inp.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length); $$('[data-k]', list).forEach((d, k) => d.style.background = k === i ? 'var(--bg3)' : ''); } else if (e.key === 'Enter' && !e.isComposing) go(); };
    setTimeout(() => inp.focus(), 30);
  };

  /* ---------- 서버 만들기·참여·초대 ---------- */
  const pickImage = (cb, maxMB = 8) => { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.onchange = async () => { const file = f.files[0]; if (!file) return; if (file.size > maxMB * 1048576) return toast(`그림은 ${maxMB}MB까지예요.`, true); try { toast('올리는 중…'); const r = await TK.upload(await shrink(file, 512)); cb(r.url); } catch (e) { fail(e); } }; f.click(); };
  TK.pickImage = pickImage; TK.shrink = (f, m) => shrink(f, m);
  async function shrink(file, max) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
    const img = await createImageBitmap(file).catch(() => null); if (!img || (img.width <= max && img.height <= max)) return file;
    const k = max / Math.max(img.width, img.height), cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise(r => cv.toBlob(r, 'image/webp', .9)); return new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
  }
  /* 서버 틀: 철도·버스·항공 아무거나 섞어 고름 (여러 개면 '같이 덕질' 채널도) */
  const TPL = {
    rail: { ic: '🚆', name: '철도', short: '철도', desc: '탑승기·출사·편성 제보·운행 소식', cat: '🚆 철도', ch: [['탑승기', 'text', '타 본 열차·노선 후기'], ['출사-사진', 'text', '열차 사진 올리는 곳'], ['편성-제보', 'text', '오늘 본 편성 번호·운용'], ['운행-소식', 'announce', '개통·개편·시각표 변경'], ['열차-이야기', 'voice']] },
    bus: { ic: '🚌', name: '버스', short: '버스', desc: '노선·차량 사진·정류장·개편 소식', cat: '🚌 버스', ch: [['노선-이야기', 'text', '노선·배차·경로 이야기'], ['차량-사진', 'text', '버스 사진·차종'], ['정류장-제보', 'text', '정류장·도착 정보 제보'], ['개편-소식', 'announce', '노선 신설·폐선·개편'], ['버스-이야기', 'voice']] },
    air: { ic: '✈️', name: '항공', short: '항공', desc: '비행 후기·스포팅·기체·운항 소식', cat: '✈️ 항공', ch: [['비행-후기', 'text', '탑승한 편명·좌석·기내식 후기'], ['스포팅-사진', 'text', '공항·비행기 사진'], ['기체-정보', 'text', '기종·등록번호·도색 이야기'], ['운항-소식', 'announce', '신규 취항·노선·항공사 소식'], ['항공-이야기', 'voice']] }
  };
  const TPL_KEYS = ['rail', 'bus', 'air'];
  const TPL_MIX = ['🧳 같이 덕질', [['덕질-여행-계획', 'text', '철도·버스·비행기 다 엮은 여행 계획'], ['환승-연계', 'text', '공항철도·공항버스·환승 꿀팁'], ['카메라-장비', 'text', '출사·스포팅 장비 이야기'], ['다같이-수다', 'voice']]];
  TK.createServer = () => {
    let icon = '';
    const m = modal({ title: '서버 만들기', html: `<p class="muted" style="margin-top:0;text-align:center">서버는 친구들과 어울리는 공간이에요. 직접 만들고 이야기를 시작해 보세요.</p>
      <div style="display:flex;justify-content:center;margin:14px 0"><div class="big-av sq" id="csIc"><span class="av" style="background:var(--bg4);color:var(--ink2);font-size:28px"><span class="ini">📷</span></span></div></div>
      <label class="lbl">서버 이름</label><input class="in" id="csName" maxlength="100" value="${esc(S.me.name)}님의 서버">
      <div class="hint">만들면 커뮤니티 이용 규칙에 동의한 걸로 봐요.</div>
      <label class="lbl" style="margin-top:16px">어떤 덕질을 하나요? <span class="muted" style="font-weight:400">여러 개 골라도 돼요</span></label>
      <div class="opts tpl-opts">${TPL_KEYS.map(k => `<div class="opt" data-tpl="${k}"><span class="ic">${TPL[k].ic}</span><div><b>${TPL[k].name}</b><small>${TPL[k].desc}</small></div><span class="ck">✓</span></div>`).join('')}</div>
      <div class="hint" id="csTplHint">아무것도 안 고르면 일반 채팅·음성 채널만 만들어요.</div>
      <button class="imp-link" id="csImp"><span>📥</span><div><b>디스코드 서버 가져오기</b><small>쓰던 디스코드 서버의 역할·채널·권한을 그대로 복제해요</small></div><span class="ar">›</span></button>`,
      foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>만들기</button>' });
    const tpl = new Set();
    const hint = () => { $('#csTplHint').textContent = !tpl.size ? '아무것도 안 고르면 일반 채팅·음성 채널만 만들어요.' : tpl.size > 1 ? `${[...tpl].map(k => TPL[k].short).join('·')} 채널에 '🧳 같이 덕질' 채널도 함께 만들어요.` : `${TPL[[...tpl][0]].name} 채널을 미리 만들어요.`; };
    $$('[data-tpl]', m.el).forEach(o => o.onclick = () => { const k = o.dataset.tpl; tpl.has(k) ? tpl.delete(k) : tpl.add(k); o.classList.toggle('on', tpl.has(k)); hint(); });
    $('#csIc').onclick = () => pickImage(u => { icon = u; $('#csIc').innerHTML = `<span class="av"><img src="${esc(u)}" alt=""></span>`; });
    $('#csImp').onclick = () => { m.close(); TK.importDiscord(); };
    $('[data-n]', m.el).onclick = m.close;
    $('[data-y]', m.el).onclick = async e => {
      e.target.disabled = true;
      try {
        const sid = await rpc('tk_server_create', { p_name: $('#csName').value.trim() || '새 서버', p_icon: icon || null });
        await TK.addServer(sid);
        const T = TPL_KEYS.filter(k => tpl.has(k)).map(k => [TPL[k].cat, TPL[k].ch]);
        if (T.length > 1) T.push(TPL_MIX);
        for (const [cat, list] of T) { const cid = await rpc('tk_channel_save', { p_server: sid, p_id: null, p: { kind: 'category', name: cat } }); for (const [n, k, topic] of list) await rpc('tk_channel_save', { p_server: sid, p_id: null, p: { kind: k, name: n, parent: cid, topic: topic || null } }); }
        if (T.length) TK.reloadServer(sid);
        m.close(); TK.go('#/s/' + sid);
      } catch (x) { fail(x); e.target.disabled = false; }
    };
  };
  TK.joinServer = () => {
    const m = modal({ title: '서버 참여하기', html: `<p class="muted" style="margin-top:0">받은 초대 링크나 코드를 넣어 주세요.</p><label class="lbl">초대 링크</label><input class="in" id="jsCode" placeholder="https://deokjil.xyz/talk/#/invite/AbCd2345 또는 AbCd2345"><div class="err" id="jsErr"></div>`, foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>참여하기</button>' });
    $('[data-n]', m.el).onclick = m.close;
    const go = async () => { const v = $('#jsCode').value.trim(), code = (v.match(/invite\/([\w-]+)/) || [, v])[1]; if (!code) return; try { const sid = await rpc('tk_join', { p_code: code }); if (!S.servers.has(sid)) await TK.addServer(sid); m.close(); TK.go('#/s/' + sid); } catch (x) { $('#jsErr').textContent = '⚠ ' + x.message; } };
    $('[data-y]', m.el).onclick = go; $('#jsCode').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); };
  };
  const inviteUrl = code => `${location.origin}/talk/#/invite/${code}`;
  TK.invite = async (sid, cid) => {
    const s = S.servers.get(sid); if (!s) return;
    if (!TK.scan(sid, P.INVITE)) return toast('초대를 만들 권한이 없어요.', true);
    let hours = 168, max = 0;
    const m = modal({ title: `${s.name}에 친구 초대하기`, html: `<div id="ivFr"></div><label class="lbl">또는 서버 초대 링크를 보내세요</label><div class="inv-link"><input id="ivUrl" readonly value="만드는 중…"><button class="b sm" id="ivCp">복사</button></div>
      <div class="hint" id="ivHint"></div><details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-size:13px">초대 링크 설정</summary><div class="row" style="margin-top:10px"><select class="in" id="ivH">${[[0.5, '30분'], [1, '1시간'], [6, '6시간'], [12, '12시간'], [24, '1일'], [168, '7일'], [0, '만료 없음']].map(([v, t]) => `<option value="${v}"${v === 168 ? ' selected' : ''}>${t}</option>`).join('')}</select><select class="in" id="ivM">${[[0, '사용 횟수 제한 없음'], [1, '1회'], [5, '5회'], [10, '10회'], [25, '25회'], [50, '50회'], [100, '100회']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select><button class="b gray sm" id="ivNew">새 링크</button></div></details>` });
    const make = async () => { try { const code = await rpc('tk_invite_create', { p_server: sid, p_max: max, p_hours: Math.ceil(hours) || 0 }); $('#ivUrl').value = inviteUrl(code); $('#ivHint').textContent = (hours ? `이 링크는 ${$('#ivH').selectedOptions[0].textContent} 뒤에 만료돼요.` : '이 링크는 만료되지 않아요.') + (max ? ` · ${max}번 쓸 수 있어요.` : ''); } catch (e) { fail(e); } };
    await make();
    $('#ivCp').onclick = () => { navigator.clipboard.writeText($('#ivUrl').value); $('#ivCp').textContent = '복사됨!'; setTimeout(() => { const b = $('#ivCp'); if (b) b.textContent = '복사'; }, 1500); };
    $('#ivNew').onclick = () => { hours = +$('#ivH').value; max = +$('#ivM').value; make(); };
    const fr = [...S.friends].filter(([u, f]) => f.status === 'accepted' && !(TK.memberOf(sid, u))).slice(0, 30);
    $('#ivFr').innerHTML = fr.length ? `<label class="lbl">친구에게 보내기</label>${fr.map(([u]) => `<div class="mi" style="cursor:default">${TK.av(u, { dot: true })}<div class="tx" style="flex:1"><b>${esc((TK.user(u) || {}).name)}</b></div><button class="b gray sm" data-send="${u}">초대</button></div>`).join('')}` : '';
    $$('[data-send]', m.el).forEach(b => b.onclick = async () => { b.disabled = true; try { const ch = await rpc('tk_dm_open', { p_uid: b.dataset.send }); await rpc('tk_send', { p_ch: ch, p_content: $('#ivUrl').value }); b.textContent = '보냄 ✓'; } catch (e) { fail(e); b.disabled = false; } });
  };
  TK.invitePage = async code => {
    const main = $('#main'); if (!main) return;
    let inv; try { inv = await rpc('tk_invite_info', { p_code: code }); } catch (e) { }
    const back = () => { history.replaceState(null, '', '#/@me'); TK.route(); };
    if (!inv) { toast('없거나 만료된 초대예요.', true); return back(); }
    if (inv.joined) { location.hash = '#/s/' + inv.server; return; }
    const m = modal({ title: null, html: `<div style="text-align:center;padding:18px 0 4px"><div class="inv-ic">${inv.icon ? `<img src="${esc(inv.icon)}" style="width:72px;height:72px;border-radius:22px;object-fit:cover">` : `<div class="av" style="width:72px;height:72px;border-radius:22px;font-size:26px;background:${TK.hashColor(inv.server)}"><span class="ini" style="border-radius:22px">${esc(inv.name.slice(0, 2))}</span></div>`}</div>
      <p class="muted" style="margin:14px 0 2px">${esc(inv.inviter || '누군가')}님이 초대했어요</p><h2 style="margin:0 0 6px">${esc(inv.name)}</h2><p class="muted" style="margin:0">👥 멤버 ${inv.members}명</p>${inv.description ? `<p style="color:var(--ink2)">${esc(inv.description)}</p>` : ''}
      ${inv.expired ? '<p style="color:var(--danger)">이 초대는 만료됐어요.</p>' : `<button class="b" id="ivJoin" style="width:100%;margin-top:16px;padding:12px">초대 수락하기</button>`}<div class="err" id="ivErr"></div></div>`, onClose: () => { if (/^#\/invite\//.test(location.hash)) back(); } });
    if ($('#ivJoin')) $('#ivJoin').onclick = async e => { e.target.disabled = true; try { const sid = await rpc('tk_join', { p_code: code }); if (!S.servers.has(sid)) await TK.addServer(sid); m.bg.remove(); location.hash = '#/s/' + sid; } catch (x) { $('#ivErr').textContent = '⚠ ' + x.message; e.target.disabled = false; } };
  };

  /* ---------- 서버·채널 메뉴 ---------- */
  TK.serverMenu = (sid, e) => {
    const s = S.servers.get(sid); if (!s) return;
    const owner = s.owner === S.uid;
    TK.menu(e, [
      TK.scan(sid, P.INVITE) && { label: '친구 초대하기', icon: '👤', fn: () => TK.invite(sid) },
      TK.notifMenuItem && TK.notifMenuItem(sid),
      (TK.scan(sid, P.MANAGE_SERVER) || TK.scan(sid, P.MANAGE_ROLES) || TK.scan(sid, P.BAN) || TK.scan(sid, P.KICK)) && { label: '서버 설정', icon: '⚙️', fn: () => TK.serverSettings(sid) },
      TK.scan(sid, P.MANAGE_CH) && { label: '채널 만들기', icon: '➕', fn: () => TK.createChannel(sid) },
      TK.scan(sid, P.MANAGE_CH) && { label: '카테고리 만들기', icon: '📁', fn: () => TK.createChannel(sid, null, 'category') },
      { sep: true },
      (TK.scan(sid, P.NICK) || TK.scan(sid, P.MANAGE_NICK)) && { label: '내 별명 바꾸기', icon: '🏷️', fn: async () => { const v = await TK.promptBox('별명 바꾸기', '이 서버에서 쓸 별명 (비우면 원래 이름)', (TK.memberOf(sid, S.uid) || {}).nick || '', { max: 32 }); if (v != null) rpc('tk_nick', { p_server: sid, p_uid: S.uid, p_nick: v }).catch(fail); } },
      { label: '모두 읽음으로 표시', icon: '✔️', fn: () => { for (const [cid] of [...S.unread]) { const c = S.ch.get(cid); if (c && c.server === sid) { S.unread.delete(cid); rpc('tk_read', { p_ch: cid, p_last: +c.last_msg }).catch(() => { }); } } TK.renderAll(true); } },
      { label: '서버 ID 복사하기', icon: '📋', fn: () => { navigator.clipboard.writeText(sid); toast('복사했어요.'); } },
      { sep: true },
      !owner && { label: '서버 나가기', icon: '🚪', red: true, fn: async () => { if (await TK.confirmBox(`'${s.name}' 나가기`, `정말 <b>${esc(s.name)}</b>에서 나갈까요? 초대를 받지 않으면 다시 들어올 수 없어요.`, '서버 나가기', true)) rpc('tk_leave', { p_server: sid }).catch(fail); } }
    ]);
  };
  TK.channelMenu = (cid, e) => {
    const c = S.ch.get(cid); if (!c) return;
    const man = TK.scan(c.server, P.MANAGE_CH);
    const sib = [...S.ch.values()].filter(x => x.server === c.server && (c.kind === 'category' ? x.kind === 'category' : x.kind !== 'category' && (x.parent || null) === (c.parent || null))).sort((a, b) => a.pos - b.pos);
    const move = async d => { const i = sib.indexOf(c), j = i + d; if (j < 0 || j >= sib.length) return; [sib[i], sib[j]] = [sib[j], sib[i]]; try { await rpc('tk_channel_order', { p_server: c.server, items: sib.map((x, k) => ({ id: x.id, parent: x.parent, pos: k })) }); sib.forEach((x, k) => x.pos = k); TK.renderSide(); } catch (x) { fail(x); } };
    TK.menu(e, [
      TK.notifMenuItem && TK.notifMenuItem(cid),
      c.kind !== 'category' && S.unread.has(cid) && { label: '읽음으로 표시', icon: '✔️', fn: () => { S.unread.delete(cid); rpc('tk_read', { p_ch: cid, p_last: +c.last_msg }).catch(() => { }); TK.renderAll(true); } },
      c.kind !== 'category' && TK.scan(c.server, P.INVITE) && { label: '초대하기', icon: '👤', fn: () => TK.invite(c.server, cid) },
      c.kind !== 'category' && { label: '링크 복사하기', icon: '🔗', fn: () => { navigator.clipboard.writeText(`${location.origin}/talk/#/s/${c.server}/${cid}`); toast('복사했어요.'); } },
      { sep: true },
      man && { label: '위로 옮기기', icon: '⬆️', fn: () => move(-1) },
      man && { label: '아래로 옮기기', icon: '⬇️', fn: () => move(1) },
      man && c.kind !== 'category' && { label: '카테고리 옮기기', icon: '📁', fn: ev => {
        const cats = [...S.ch.values()].filter(x => x.server === c.server && x.kind === 'category').sort((a, b) => a.pos - b.pos);
        TK.menu(e, [{ label: '(카테고리 없음)', fn: () => rpc('tk_channel_save', { p_server: c.server, p_id: cid, p: { parent: '' } }).catch(fail) }, ...cats.map(k => ({ label: k.name, check: c.parent === k.id, fn: () => rpc('tk_channel_save', { p_server: c.server, p_id: cid, p: { parent: k.id } }).catch(fail) }))]);
      } },
      man && { label: c.kind === 'category' ? '카테고리 설정' : '채널 설정', icon: '⚙️', fn: () => TK.channelSettings(cid) },
      man && c.kind === 'category' && { label: '이 카테고리에 채널 만들기', icon: '➕', fn: () => TK.createChannel(c.server, cid) },
      man && { label: c.kind === 'category' ? '카테고리 삭제하기' : '채널 삭제하기', icon: '🗑️', red: true, fn: () => deleteChannel(cid) }
    ]);
  };
  async function deleteChannel(cid) {
    const c = S.ch.get(cid);
    if (await TK.confirmBox(c.kind === 'category' ? '카테고리 삭제하기' : '채널 삭제하기', `정말 <b>${esc(c.name)}</b>을(를) 지울까요? ${c.kind === 'category' ? '안의 채널은 카테고리 밖으로 나와요.' : '메시지도 모두 사라지고 되돌릴 수 없어요.'}`, '삭제', true))
      rpc('tk_channel_delete', { p_ch: cid }).then(() => toast('지웠어요.')).catch(fail);
  }
  TK.createChannel = (sid, parent, kind) => {
    const cats = [...S.ch.values()].filter(x => x.server === sid && x.kind === 'category').sort((a, b) => a.pos - b.pos);
    const isCat = kind === 'category';
    const m = modal({ title: isCat ? '카테고리 만들기' : '채널 만들기', html: `${isCat ? '' : `<label class="lbl">채널 유형</label><div class="opts">${[['text', '#', '텍스트', '메시지·사진·이모지·의견을 나눠요'], ['voice', '🔊', '음성', '음성·영상·화면 공유로 함께 어울려요'], ['forum', '🗂️', '포럼', '주제별로 글을 올리고 댓글로 이야기해요'], ['announce', '📢', '공지', '운영진만 글을 쓸 수 있는 채널']].map(([k, ic, t, d], i) => `<div class="opt${i === 0 ? ' on' : ''}" data-k="${k}"><span class="ic">${ic}</span><div><b>${t}</b><small>${d}</small></div></div>`).join('')}</div>`}
      <label class="lbl">${isCat ? '카테고리 이름' : '채널 이름'}</label><input class="in" id="ccName" maxlength="100" placeholder="${isCat ? '새 카테고리' : '새-채널'}">
      ${isCat ? '' : `<label class="lbl">카테고리</label><select class="in" id="ccPar"><option value="">(없음)</option>${cats.map(k => `<option value="${k.id}"${k.id === parent ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</select>`}
      <label class="row" style="margin-top:16px;justify-content:space-between"><span><b>🔒 비공개 ${isCat ? '카테고리' : '채널'}</b><br><small class="muted">고른 역할과 운영진만 볼 수 있어요. 만든 뒤 권한에서 역할을 넣어 주세요.</small></span><span class="sw"><input type="checkbox" id="ccPriv"><span></span></span></label>`,
      foot: `<button class="b ghost" data-n>취소</button><button class="b" data-y>만들기</button>` });
    let k = isCat ? 'category' : 'text';
    $$('[data-k]', m.el).forEach(o => o.onclick = () => { k = o.dataset.k; $$('[data-k]', m.el).forEach(x => x.classList.toggle('on', x === o)); });
    $('[data-n]', m.el).onclick = m.close;
    const go = async e => {
      const name = $('#ccName').value.trim(); if (!name) return $('#ccName').focus();
      try { const id = await rpc('tk_channel_save', { p_server: sid, p_id: null, p: { kind: k, name, parent: $('#ccPar') ? $('#ccPar').value : '', private: $('#ccPriv').checked } }); m.close(); TK.reloadServer(sid); if (k !== 'category') setTimeout(() => TK.go(`#/s/${sid}/${id}`), 400); }
      catch (x) { fail(x); }
    };
    $('[data-y]', m.el).onclick = go; $('#ccName').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); };
  };

  /* ---------- 전체 화면 설정 틀 ---------- */
  function settingsShell(navHtml, onTab, first, onClose) {
    const bg = document.createElement('div'); bg.className = 'mdl-bg fullbg';
    bg.innerHTML = `<div class="mdl full"><nav class="st-nav">${navHtml}</nav><div class="st-body"><button class="st-close" title="닫기 (Esc)">✕</button><div class="st-mnav"></div><div class="st-in"></div></div></div>`;
    document.body.append(bg);
    const body = $('.st-in', bg);
    const btns = $$('.st-nav [data-tab]', bg);
    $('.st-mnav', bg).innerHTML = `<select class="in">${btns.map(b => `<option value="${b.dataset.tab}">${b.textContent}</option>`).join('')}</select>`;
    const msel = $('.st-mnav select', bg);
    const show = t => { btns.forEach(b => b.classList.toggle('on', b.dataset.tab === t)); msel.value = t; body.innerHTML = ''; onTab(t, body); };
    btns.forEach(b => b.onclick = () => show(b.dataset.tab)); msel.onchange = () => show(msel.value);
    const key = e => { if (e.key === 'Escape' && $$('.mdl-bg').pop() === bg && !$('.cmenu,.pop')) close(); };
    function close() { bg.remove(); document.removeEventListener('keydown', key); onClose && onClose(); }
    document.addEventListener('keydown', key); $('.st-close', bg).onclick = close;
    $$('.st-nav [data-act]', bg).forEach(b => b.onclick = () => onTab(b.dataset.act, body, close));
    show(first);
    return { bg, close, show };
  }
  const swatches = ['#1abc9c', '#2ecc71', '#3498db', '#9b59b6', '#e91e63', '#f1c40f', '#e67e22', '#e74c3c', '#95a5a6', '#607d8b', '#0052a4', '#11806a', '#1f8b4c', '#206694', '#71368a', '#ad1457', '#c27c0e', '#a84300', '#992d22', '#979c9f'];

  /* ---------- 서버 설정 ---------- */
  TK.serverSettings = (sid, first) => {
    const s = S.servers.get(sid); if (!s) return;
    const owner = s.owner === S.uid;
    const nav = `<div class="h">${esc(s.name)}</div>${TK.scan(sid, P.MANAGE_SERVER) ? '<button data-tab="ov">개요</button>' : ''}${TK.scan(sid, P.MANAGE_ROLES) ? '<button data-tab="roles">역할</button>' : ''}<div class="h">사용자 관리</div><button data-tab="mem">멤버</button>${TK.scan(sid, P.MANAGE_SERVER) || TK.scan(sid, P.INVITE) ? '<button data-tab="inv">초대</button>' : ''}${TK.scan(sid, P.BAN) ? '<button data-tab="bans">차단</button>' : ''}${TK.scan(sid, P.MANAGE_SERVER) && TK.emojiTab ? '<button data-tab="emoji">😀 이모지</button>' : ''}${TK.mod && TK.scan(sid, P.MANAGE_SERVER) ? '<div class="h">관리</div><button data-tab="automod">🛡 자동 관리</button>' : ''}${TK.mod && (TK.scan(sid, P.MANAGE_SERVER) || TK.scan(sid, P.KICK)) ? `${TK.scan(sid, P.MANAGE_SERVER) ? '' : '<div class="h">관리</div>'}<button data-tab="screen">🚪 가입 심사</button>` : ''}${TK.scan(sid, P.MANAGE_SERVER) && TK.bots ? '<div class="h">연동</div><button data-tab="bots">🤖 봇</button>' : ''}${owner ? '<hr><button data-act="del" class="red">서버 삭제하기</button>' : ''}`;
    TK.loadMembers(sid).catch(() => { });
    settingsShell(nav, (t, body, close) => {
      if (t === 'del') return delServer(sid, close);
      if (t === 'bots') return TK.bots.serverTab(sid, body);
      if (t === 'emoji') return TK.emojiTab(sid, body);
      if (t === 'automod') return TK.mod.automodTab(sid, body);
      if (t === 'screen') return TK.mod.screenTab(sid, body);
      ({ ov: ssOverview, roles: ssRoles, mem: ssMembers, inv: ssInvites, bans: ssBans }[t] || ssMembers)(sid, body);
    }, first || (TK.scan(sid, P.MANAGE_SERVER) ? 'ov' : TK.scan(sid, P.MANAGE_ROLES) ? 'roles' : 'mem'));
  };
  async function delServer(sid, close) {
    const s = S.servers.get(sid);
    const v = await TK.promptBox(`'${s.name}' 삭제하기`, '확인을 위해 서버 이름을 그대로 적어 주세요', '', { ok: '서버 삭제하기', hint: '서버의 채널·메시지·역할이 모두 사라지고 되돌릴 수 없어요.' });
    if (v == null) return; if (v.trim() !== s.name) return toast('서버 이름이 맞지 않아요.', true);
    try { await rpc('tk_server_delete', { p_server: sid }); close(); S.servers.delete(sid); location.hash = '#/@me'; TK.renderAll(); toast('서버를 지웠어요.'); } catch (e) { fail(e); }
  }
  function ssOverview(sid, body) {
    const s = S.servers.get(sid); let icon = s.icon || '';
    const texts = [...S.ch.values()].filter(c => c.server === sid && c.kind === 'text');
    body.innerHTML = `<h2>서버 개요</h2><div class="row" style="gap:24px;align-items:flex-start;flex-wrap:wrap"><div class="big-av sq" id="soIc">${icon ? `<span class="av"><img src="${esc(icon)}" alt=""></span>` : `<span class="av" style="background:${TK.hashColor(sid)}"><span class="ini">${esc(s.name.slice(0, 2))}</span></span>`}</div>
      <div style="flex:1;min-width:220px"><label class="lbl">서버 이름</label><input class="in" id="soName" maxlength="100" value="${esc(s.name)}"><div class="row" style="margin-top:10px"><button class="b gray sm" id="soUp">아이콘 올리기</button>${icon ? '<button class="b ghost sm" id="soRm">아이콘 지우기</button>' : ''}</div></div></div>
      <label class="lbl">서버 설명</label><textarea class="in" id="soDesc" maxlength="300" placeholder="초대 화면에 보여요">${esc(s.description || '')}</textarea>
      <label class="lbl">시스템 메시지 채널</label><select class="in" id="soSys"><option value="">(시스템 메시지 안 보내기)</option>${texts.map(c => `<option value="${c.id}"${c.id === s.system_channel ? ' selected' : ''}>#${esc(c.name)}</option>`).join('')}</select><div class="hint">새 멤버가 들어오면 이 채널에 환영 메시지가 올라가요.</div>
      <div class="save-bar"><span>바꾼 내용은 저장해야 적용돼요.</span><button class="b" id="soSave">저장하기</button></div>`;
    const drawIc = () => { $('#soIc').innerHTML = icon ? `<span class="av"><img src="${esc(icon)}" alt=""></span>` : `<span class="av" style="background:${TK.hashColor(sid)}"><span class="ini">${esc(s.name.slice(0, 2))}</span></span>`; };
    $('#soIc').onclick = $('#soUp').onclick = () => pickImage(u => { icon = u; drawIc(); });
    if ($('#soRm')) $('#soRm').onclick = () => { icon = ''; drawIc(); };
    $('#soSave').onclick = async () => { try { await rpc('tk_server_update', { p_server: sid, p: { name: $('#soName').value.trim(), icon, description: $('#soDesc').value, system_channel: $('#soSys').value } }); Object.assign(s, { name: $('#soName').value.trim(), icon, description: $('#soDesc').value, system_channel: $('#soSys').value || null }); TK.renderAll(true); toast('저장했어요.'); } catch (e) { fail(e); } };
  }
  const PERMS = [
    ['일반 서버 권한', [[P.VIEW, '채널 보기', '채널을 보고 메시지 기록을 읽어요. 끄면 비공개 채널처럼 돼요.'], [P.MANAGE_CH, '채널 관리하기', '채널·카테고리를 만들고 고치고 지워요.'], [P.MANAGE_ROLES, '역할 관리하기', '자기보다 낮은 역할을 만들고 고치고 줄 수 있어요.'], [P.MANAGE_SERVER, '서버 관리하기', '서버 이름·아이콘·설명을 바꾸고 초대를 관리해요.']]],
    ['멤버십 권한', [[P.INVITE, '초대 코드 만들기', '친구를 초대할 수 있어요.'], [P.NICK, '별명 바꾸기', '이 서버에서 자기 별명을 바꿔요.'], [P.MANAGE_NICK, '별명 관리하기', '다른 멤버의 별명을 바꿔요.'], [P.KICK, '멤버 추방하기', '멤버를 서버에서 내보내요.'], [P.BAN, '멤버 차단하기', '멤버를 내보내고 다시 못 들어오게 해요.'], [P.TIMEOUT, '타임아웃하기', '잠깐 동안 메시지·음성을 못 하게 해요.']]],
    ['채팅 권한', [[P.SEND, '메시지 보내기', '텍스트 채널에 메시지를 보내요.'], [P.ATTACH, '파일 첨부하기', '사진·파일을 올려요.'], [P.REACT, '반응 추가하기', '메시지에 이모지 반응을 달아요.'], [P.EVERYONE, '@everyone·@here·모든 역할 멘션', '모두를 부르거나 멘션 불가 역할도 불러요.'], [P.MANAGE_MSG, '메시지 관리하기', '다른 사람 메시지를 지우고 고정해요. 슬로우 모드도 무시해요.']]],
    ['음성 채널 권한', [[P.CONNECT, '연결하기', '음성 채널에 들어가요.'], [P.SPEAK, '말하기', '음성 채널에서 말해요.'], [P.VIDEO, '영상·화면 공유', '카메라를 켜거나 화면을 공유해요.']]],
    ['고급 권한', [[P.ADMIN, '관리자', '모든 권한을 갖고 채널 권한도 무시해요. 아주 믿을 만한 사람에게만 주세요.']]]
  ];
  TK.PERMS = PERMS;
  function ssRoles(sid, body, pick) {
    const top = TK.topPos(sid, S.uid), mine = TK.srvPerms(sid);
    const roles = TK.rolesOf(sid);
    let cur = pick && roles.find(r => r.id === pick) || roles.find(r => !r.everyone && r.pos < top) || roles.find(r => r.everyone);
    const draw = () => {
      const r = cur, locked = !r.everyone && r.pos >= top;
      body.innerHTML = `<h2>역할</h2><p class="muted" style="margin-top:-10px">역할로 멤버를 묶고 권한을 줘요. 위에 있는 역할일수록 높아요.</p><div class="split"><div><button class="b sm" id="rNew" style="width:100%;margin-bottom:10px">＋ 역할 만들기</button><div class="rl-list">${roles.map((x, i) => `<div class="rl${x.id === r.id ? ' on' : ''}" data-r="${x.id}"><span class="c" style="background:${x.color || 'var(--ink3)'}"></span><span class="t">${esc(x.name)}</span>${!x.everyone && x.pos < top ? `<button class="mv" data-up="${x.id}" title="위로">▲</button><button class="mv" data-dn="${x.id}" title="아래로">▼</button>` : ''}</div>`).join('')}</div></div>
        <div>${locked ? '<p style="color:var(--idle)">🔒 나보다 높거나 같은 역할이라 고칠 수 없어요.</p>' : ''}
        ${r.everyone ? '<p class="muted">@everyone은 서버의 모든 멤버에게 적용되는 기본 권한이에요.</p>' : `<label class="lbl">역할 이름</label><input class="in" id="rName" maxlength="100" value="${esc(r.name)}" ${locked ? 'disabled' : ''}>
        <label class="lbl">역할 색</label><div class="colors">${['', ...swatches].map(c => `<button data-c="${c}" class="${(r.color || '') === c ? 'on' : ''}" style="background:${c || 'var(--ink3)'}" title="${c || '기본'}"></button>`).join('')}<input type="color" id="rColor" value="${r.color || '#3d84ff'}" style="width:30px;height:30px;border:0;padding:0;background:none"></div>
        <label class="row" style="margin-top:16px;justify-content:space-between"><span><b>온라인 멤버와 따로 보이기</b><br><small class="muted">멤버 목록에 이 역할 묶음을 따로 보여 줘요.</small></span><span class="sw"><input type="checkbox" id="rHoist" ${r.hoist ? 'checked' : ''}><span></span></span></label>
        <label class="row" style="margin-top:12px;justify-content:space-between"><span><b>누구나 @멘션 할 수 있게</b><br><small class="muted">@${esc(r.name)}로 이 역할을 가진 사람을 불러요.</small></span><span class="sw"><input type="checkbox" id="rMent" ${r.mentionable ? 'checked' : ''}><span></span></span></label>`}
        <h3 style="margin:26px 0 4px">권한</h3>${PERMS.map(([g, list]) => `<div class="lbl" style="margin-top:18px">${g}</div>${list.map(([bit, t, d]) => `<label class="perm"><div class="tx"><b>${t}</b><small>${d}</small></div><span class="sw"><input type="checkbox" data-bit="${bit}" ${+r.perms & bit ? 'checked' : ''} ${locked || !(mine & bit) ? 'disabled' : ''}><span></span></span></label>`).join('')}`).join('')}
        ${!r.everyone && !locked ? '<button class="b red sm" id="rDel" style="margin-top:20px">이 역할 지우기</button>' : ''}
        ${!locked ? '<div class="save-bar"><span>바꾼 내용은 저장해야 적용돼요.</span><button class="b" id="rSave">저장하기</button></div>' : ''}
        ${!r.everyone ? `<h3 style="margin:30px 0 8px">이 역할을 가진 멤버</h3><div id="rMems"></div>` : ''}</div></div>`;
      $$('[data-r]', body).forEach(d => d.onclick = e => { if (e.target.closest('.mv')) return; cur = roles.find(x => x.id === d.dataset.r); draw(); });
      const order = async (id, d) => { const list = roles.filter(x => !x.everyone); const i = list.findIndex(x => x.id === id), j = i + d; if (j < 0 || j >= list.length || (d < 0 && list[j].pos >= top)) return; [list[i], list[j]] = [list[j], list[i]]; try { await rpc('tk_role_order', { p_server: sid, p_ids: list.map(x => x.id) }); list.forEach((x, k) => x.pos = list.length - k); roles.sort((a, b) => b.pos - a.pos); draw(); } catch (e) { fail(e); } };
      $$('[data-up]', body).forEach(b => b.onclick = () => order(b.dataset.up, -1)); $$('[data-dn]', body).forEach(b => b.onclick = () => order(b.dataset.dn, 1));
      $('#rNew').onclick = async () => { try { const id = await rpc('tk_role_save', { p_server: sid, p_id: null, p: { name: '새 역할', perms: 0 } }); const fresh = await sel(TK.sb.from('tk_roles').select('*').eq('server', sid)); S.roles.set(sid, fresh); ssRoles(sid, body, id); } catch (e) { fail(e); } };
      let color = r.color || '';
      $$('[data-c]', body).forEach(b => b.onclick = () => { color = b.dataset.c; $$('[data-c]', body).forEach(x => x.classList.toggle('on', x === b)); });
      if ($('#rColor')) $('#rColor').oninput = e => { color = e.target.value; $$('[data-c]', body).forEach(x => x.classList.remove('on')); };
      if ($('#rSave')) $('#rSave').onclick = async () => {
        let perms = 0; $$('[data-bit]', body).forEach(c => { if (c.checked) perms |= +c.dataset.bit; });
        const p = { perms }; if (!r.everyone) Object.assign(p, { name: $('#rName').value.trim(), color, hoist: $('#rHoist').checked, mentionable: $('#rMent').checked });
        try { await rpc('tk_role_save', { p_server: sid, p_id: r.id, p }); Object.assign(r, p); TK.reloadServer(sid); toast('저장했어요.'); draw(); } catch (e) { fail(e); }
      };
      if ($('#rDel')) $('#rDel').onclick = async () => { if (await TK.confirmBox('역할 지우기', `'${esc(r.name)}' 역할을 지울까요?`, '삭제', true)) { try { await rpc('tk_role_delete', { p_role: r.id }); S.roles.set(sid, (S.roles.get(sid) || []).filter(x => x.id !== r.id)); ssRoles(sid, body); } catch (e) { fail(e); } } };
      const rm = $('#rMems'); if (rm) { const map = TK.S.mem.get(sid) || new Map(); const ids = [...map].filter(([, m]) => m.roles.has(r.id)).map(([u]) => u); rm.innerHTML = ids.map(u => `<span class="chip">${esc(TK.dn(u, sid))}${!locked ? `<button data-rmm="${u}">✕</button>` : ''}</span>`).join('') || '<span class="muted">아직 없어요. 멤버 탭이나 프로필에서 역할을 줄 수 있어요.</span>'; $$('[data-rmm]', rm).forEach(b => b.onclick = () => rpc('tk_role_assign', { p_server: sid, p_uid: b.dataset.rmm, p_role: r.id, p_on: false }).then(() => b.parentNode.remove()).catch(fail)); }
    };
    draw();
  }
  async function ssMembers(sid, body) {
    body.innerHTML = '<h2>멤버</h2><p class="muted">불러오는 중…</p>';
    await TK.loadMembers(sid, true).catch(fail);
    const s = S.servers.get(sid), map = S.mem.get(sid) || new Map(), top = TK.topPos(sid, S.uid);
    const draw = q => {
      const ids = [...map.keys()].filter(u => !q || TK.dn(u, sid).toLowerCase().includes(q) || ((TK.user(u) || {}).handle || '').includes(q)).sort((a, b) => TK.dn(a, sid).localeCompare(TK.dn(b, sid), 'ko'));
      $('#smList').innerHTML = `<table class="tbl"><tr><th>이름</th><th>역할</th><th>참여일</th><th></th></tr>${ids.map(u => { const m = map.get(u), uu = TK.user(u) || {}; return `<tr><td><div class="row">${TK.av(u, { dot: true })}<div><b>${esc(TK.dn(u, sid))}</b>${s.owner === u ? ' 👑' : ''}<br><small class="muted">${esc(uu.handle || '')}${m.timeout_until && new Date(m.timeout_until) > new Date() ? ' · ⏳ 타임아웃' : ''}</small></div></div></td><td>${TK.memberRoles(sid, u).map(r => `<span class="chip"><i style="background:${r.color || 'var(--ink3)'}"></i>${esc(r.name)}</span>`).join('')}${TK.scan(sid, P.MANAGE_ROLES) ? `<span class="chip" data-add="${u}" style="cursor:pointer">＋</span>` : ''}</td><td class="muted" style="font-size:13px">${new Date(m.joined_at).toLocaleDateString('ko-KR')}</td><td><button class="b ghost sm" data-more="${u}">⋯</button></td></tr>`; }).join('')}</table>`;
      $$('[data-more]', body).forEach(b => b.onclick = e => {
        const u = b.dataset.more;
        TK.menu(e, [
          ...[ { label: '프로필 보기', fn: () => TK.profile(u, b, sid) } ],
          s.owner === S.uid && u !== S.uid && { label: '서버 주인 넘기기', icon: '👑', red: true, fn: async () => { if (await TK.confirmBox('서버 주인 넘기기', `${esc(TK.dn(u, sid))}님에게 서버 주인을 넘길까요? 되돌리려면 새 주인이 다시 넘겨 줘야 해요.`, '넘기기', true)) rpc('tk_transfer', { p_server: sid, p_uid: u }).then(() => { s.owner = u; toast('넘겼어요.'); ssMembers(sid, body); }).catch(fail); } }
        ].filter(Boolean).concat([{ sep: true }]));
        setTimeout(() => { TK.closePops(); TK.userMenu(u, e, sid); }, 0);
      });
      $$('[data-add]', body).forEach(b => b.onclick = e => { const u = b.dataset.add, m = map.get(u); const list = TK.rolesOf(sid).filter(r => !r.everyone && r.pos < top); if (!list.length) return toast('줄 수 있는 역할이 없어요. 역할 탭에서 먼저 만들어 주세요.'); TK.menu(e, list.map(r => ({ label: r.name, check: m.roles.has(r.id), fn: () => rpc('tk_role_assign', { p_server: sid, p_uid: u, p_role: r.id, p_on: !m.roles.has(r.id) }).then(() => { m.roles.has(r.id) ? m.roles.delete(r.id) : m.roles.add(r.id); draw($('#smQ').value.trim().toLowerCase()); }).catch(fail) }))); });
    };
    body.innerHTML = `<h2>멤버 ${map.size}명</h2><input class="in" id="smQ" placeholder="멤버 찾기" style="max-width:300px;margin-bottom:12px"><div id="smList"></div>`;
    $('#smQ').oninput = e => draw(e.target.value.trim().toLowerCase());
    draw('');
  }
  async function ssInvites(sid, body) {
    body.innerHTML = '<h2>초대</h2><p class="muted">불러오는 중…</p>';
    try {
      const rows = await sel(TK.sb.from('tk_invites').select('*').eq('server', sid).order('created_at', { ascending: false }));
      await TK.ensureUsers(rows.map(r => r.creator));
      const man = TK.scan(sid, P.MANAGE_SERVER);
      body.innerHTML = `<h2>초대</h2><button class="b sm" id="siNew" style="margin-bottom:14px">＋ 초대 링크 만들기</button><table class="tbl"><tr><th>만든 사람</th><th>코드</th><th>사용</th><th>만료</th><th></th></tr>${rows.map(r => { const ex = r.expires_at && new Date(r.expires_at) < new Date(); return `<tr style="${ex ? 'opacity:.5' : ''}"><td>${esc(TK.dn(r.creator, sid))}</td><td><code class="md-code">${esc(r.code)}</code></td><td>${r.uses}${r.max_uses ? ' / ' + r.max_uses : ''}</td><td class="muted" style="font-size:13px">${r.expires_at ? (ex ? '만료됨' : TK.fmtWhen(r.expires_at)) : '없음'}</td><td>${man || r.creator === S.uid ? `<button class="b ghost sm" data-del="${esc(r.code)}">삭제</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">아직 초대가 없어요.</td></tr>'}</table>`;
      $('#siNew').onclick = () => TK.invite(sid);
      $$('[data-del]', body).forEach(b => b.onclick = () => rpc('tk_invite_delete', { p_code: b.dataset.del }).then(() => ssInvites(sid, body)).catch(fail));
    } catch (e) { fail(e); }
  }
  async function ssBans(sid, body) {
    body.innerHTML = '<h2>차단</h2><p class="muted">불러오는 중…</p>';
    try {
      const rows = await sel(TK.sb.from('tk_bans').select('*').eq('server', sid).order('created_at', { ascending: false }));
      await TK.ensureUsers(rows.map(r => r.uid).concat(rows.map(r => r.by)));
      body.innerHTML = `<h2>차단 ${rows.length}명</h2><table class="tbl"><tr><th>사용자</th><th>사유</th><th>차단한 사람</th><th></th></tr>${rows.map(r => `<tr><td><div class="row">${TK.av(r.uid)}<b>${esc((TK.user(r.uid) || {}).name || '?')}</b></div></td><td>${esc(r.reason || '—')}</td><td class="muted">${esc((TK.user(r.by) || {}).name || '')}<br><small>${TK.fmtWhen(r.created_at)}</small></td><td><button class="b ghost sm" data-un="${r.uid}">차단 풀기</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">차단한 사람이 없어요.</td></tr>'}</table>`;
      $$('[data-un]', body).forEach(b => b.onclick = () => rpc('tk_unban', { p_server: sid, p_uid: b.dataset.un }).then(() => ssBans(sid, body)).catch(fail));
    } catch (e) { fail(e); }
  }

  /* ---------- 채널 설정 ---------- */
  TK.channelSettings = cid => {
    const c = S.ch.get(cid); if (!c) return;
    const isCat = c.kind === 'category';
    settingsShell(`<div class="h">${isCat ? '' : TK.chIc(c) + ' '}${esc(c.name)}</div><button data-tab="ov">개요</button><button data-tab="perm">권한</button>${!isCat && ['text', 'announce', 'post'].includes(c.kind) && TK.bots ? '<button data-tab="hooks">🪝 웹훅</button>' : ''}<hr><button data-act="del" class="red">${isCat ? '카테고리' : '채널'} 삭제하기</button>`, (t, body, close) => {
      if (t === 'del') return (async () => { close(); deleteChannel(cid); })();
      if (t === 'ov') {
        body.innerHTML = `<h2>개요</h2><label class="lbl">${isCat ? '카테고리' : '채널'} 이름</label><input class="in" id="coName" maxlength="100" value="${esc(c.name)}">
          ${isCat || c.kind === 'voice' ? '' : `<label class="lbl">${c.kind === 'forum' ? '글쓰기 안내' : '채널 주제'}</label><textarea class="in" id="coTopic" maxlength="1024" placeholder="${c.kind === 'forum' ? '글 목록 위와 새 글 창에 보여요. 예: 제목에 노선 이름을 넣어 주세요.' : '이 채널에서 뭘 이야기하는지 알려 주세요'}">${esc(c.topic || '')}</textarea>
          ${c.kind === 'forum' ? '<label class="lbl">태그 <small class="muted">(20개까지, 글쓴이가 5개까지 골라 붙여요)</small></label><div id="coTags"></div>' : ''}
          <label class="lbl">슬로우 모드</label><select class="in" id="coSlow">${[[0, '끄기'], [5, '5초'], [10, '10초'], [15, '15초'], [30, '30초'], [60, '1분'], [120, '2분'], [300, '5분'], [600, '10분'], [900, '15분'], [1800, '30분'], [3600, '1시간'], [7200, '2시간'], [21600, '6시간']].map(([v, tt]) => `<option value="${v}"${c.slowmode === v ? ' selected' : ''}>${tt}</option>`).join('')}</select><div class="hint">메시지를 보낸 뒤 이 시간만큼 기다려야 다음 메시지를 보낼 수 있어요. 메시지 관리 권한이 있으면 상관없어요.</div>`}
          <div class="save-bar"><span>바꾼 내용은 저장해야 적용돼요.</span><button class="b" id="coSave">저장하기</button></div>`;
        const getTags = $('#coTags') && TK.tagEditor($('#coTags'), c.tags);
        $('#coSave').onclick = async () => { const p = { name: $('#coName').value.trim() }; if ($('#coTopic')) Object.assign(p, { topic: $('#coTopic').value, slowmode: +$('#coSlow').value }); if (getTags) p.tags = getTags(); try { await rpc('tk_channel_save', { p_server: c.server, p_id: cid, p }); toast('저장했어요.'); } catch (e) { fail(e); } };
        return;
      }
      if (t === 'hooks') return TK.bots.hookTab(c, body);
      permTab(c, body);
    }, 'ov');
  };
  function permTab(c, body, pickRole) {
    const sid = c.server, roles = TK.rolesOf(sid), own = (S.ow.get(c.id) || []), synced = !own.length && c.parent;
    const src = own.length || !c.parent ? own : (S.ow.get(c.parent) || []);
    const listed = roles.filter(r => r.everyone || src.some(o => o.role === r.id));
    let cur = pickRole && roles.find(r => r.id === pickRole) || listed[0] || roles.find(r => r.everyone);
    const val = (bit) => { const o = src.find(x => x.role === cur.id); if (!o) return 0; return +o.allow & bit ? 1 : +o.deny & bit ? -1 : 0; };
    const bits = c.kind === 'voice' ? [P.VIEW, P.MANAGE_CH, P.INVITE, P.CONNECT, P.SPEAK, P.VIDEO] : c.kind === 'category' ? null : [P.VIEW, P.MANAGE_CH, P.INVITE, P.SEND, P.ATTACH, P.REACT, P.EVERYONE, P.MANAGE_MSG];
    const groups = PERMS.slice(0, 4).map(([g, l]) => [g, l.filter(([b]) => (!bits || bits.includes(b)) && ![P.MANAGE_ROLES, P.MANAGE_SERVER, P.NICK, P.MANAGE_NICK, P.KICK, P.BAN, P.TIMEOUT].includes(b))]).filter(([, l]) => l.length);
    body.innerHTML = `<h2>채널 권한</h2>${synced ? `<p style="background:var(--bg1);padding:10px 12px;border-radius:8px">🔗 지금은 카테고리 <b>${esc((S.ch.get(c.parent) || {}).name)}</b>의 권한을 그대로 따르고 있어요. 여기서 바꾸면 이 채널만 따로 정해져요.</p>` : own.length && c.parent ? `<p><button class="b gray sm" id="pSync">카테고리 권한과 맞추기</button></p>` : ''}
      <label class="row" style="justify-content:space-between;background:var(--bg1);padding:12px;border-radius:8px"><span><b>🔒 비공개 ${c.kind === 'category' ? '카테고리' : '채널'}</b><br><small class="muted">@everyone의 '채널 보기'를 꺼요. 볼 수 있게 할 역할을 아래에 넣어 주세요.</small></span><span class="sw"><input type="checkbox" id="pPriv" ${TK.isPrivate(c) ? 'checked' : ''}><span></span></span></label>
      <div class="split" style="margin-top:20px"><div><div class="lbl">역할</div><div class="rl-list">${listed.map(r => `<div class="rl${r.id === cur.id ? ' on' : ''}" data-r="${r.id}"><span class="c" style="background:${r.color || 'var(--ink3)'}"></span><span class="t">${esc(r.name)}</span></div>`).join('')}</div><button class="b gray sm" id="pAdd" style="margin-top:8px;width:100%">＋ 역할 넣기</button></div>
      <div><p class="muted" style="margin-top:0;font-size:13px"><b style="color:var(--danger)">✕</b> 막기 · <b>／</b> 서버 역할 따르기 · <b style="color:var(--ok)">✓</b> 허락</p>${groups.map(([g, l]) => `<div class="lbl" style="margin-top:16px">${g}</div>${l.map(([bit, t, d]) => `<div class="perm"><div class="tx"><b>${t}</b><small>${d}</small></div><div class="tri" data-bit="${bit}">${[-1, 0, 1].map(v => `<button data-v="${v}" class="${val(bit) === v ? 'on' : ''}">${v < 0 ? '✕' : v ? '✓' : '／'}</button>`).join('')}</div></div>`).join('')}`).join('')}</div></div>`;
    const save = async (role, allow, deny) => { try { await rpc('tk_overwrite', { p_ch: c.id, p_role: role, p_allow: allow, p_deny: deny }); await refreshOw(); permTab(S.ch.get(c.id), body, role); } catch (e) { fail(e); } };
    const refreshOw = async () => { const ows = await sel(TK.sb.from('tk_overwrites').select('*')); S.ow = new Map(); for (const o of ows) { if (!S.ow.has(o.channel)) S.ow.set(o.channel, []); S.ow.get(o.channel).push(o); } TK.reloadServer(sid); };
    // 처음 바꿀 때 카테고리 것을 복사해 와서 이 채널 것으로
    const ensureOwn = async () => { if ((S.ow.get(c.id) || []).length || !c.parent) return; for (const o of S.ow.get(c.parent) || []) await rpc('tk_overwrite', { p_ch: c.id, p_role: o.role, p_allow: +o.allow, p_deny: +o.deny }); };
    $$('[data-r]', body).forEach(d => d.onclick = () => permTab(c, body, d.dataset.r));
    $$('.tri', body).forEach(tr => $$('button', tr).forEach(b => b.onclick = async () => {
      const bit = +tr.dataset.bit, v = +b.dataset.v; await ensureOwn();
      const o = (S.ow.get(c.id) || []).find(x => x.role === cur.id) || { allow: 0, deny: 0 }; let a = +o.allow & ~bit, dn = +o.deny & ~bit; if (v > 0) a |= bit; if (v < 0) dn |= bit; save(cur.id, a, dn);
    }));
    $('#pPriv').onchange = async e => { const ev = roles.find(r => r.everyone); await ensureOwn(); const o = (S.ow.get(c.id) || []).find(x => x.role === ev.id) || { allow: 0, deny: 0 }; save(ev.id, +o.allow & ~1, e.target.checked ? (+o.deny | 1) : (+o.deny & ~1)); };
    $('#pAdd').onclick = e => { const rest = roles.filter(r => !listed.includes(r)); if (!rest.length) return toast('넣을 역할이 없어요.'); TK.menu(e, rest.map(r => ({ label: r.name, fn: async () => { await ensureOwn(); save(r.id, r.id && c.kind !== 'category' && TK.isPrivate(c) ? 1 : 0, 0).then(() => { if (!TK.isPrivate(c)) return; }); if (!TK.isPrivate(c)) { await rpc('tk_overwrite', { p_ch: c.id, p_role: r.id, p_allow: 0, p_deny: 0 }).catch(() => { }); } } }))); };
    if ($('#pSync')) $('#pSync').onclick = async () => { try { await rpc('tk_channel_sync', { p_ch: c.id }); await refreshOw(); permTab(S.ch.get(c.id), body); toast('카테고리 권한과 맞췄어요.'); } catch (e) { fail(e); } };
  }

  /* ---------- 사용자 설정 ---------- */
  TK.userSettings = first => {
    settingsShell(`<div class="h">사용자 설정</div><button data-tab="profile">내 프로필</button><button data-tab="account">내 계정</button><div class="h">앱 설정</div><button data-tab="look">모양</button><button data-tab="voice">음성·영상</button><button data-tab="notif">알림</button><button data-tab="keys">단축키</button><div class="h">개발자</div><button data-tab="bots">🤖 내 봇</button><hr><button data-tab="about">덕톡 정보</button><button data-act="out" class="red">로그아웃</button>`, (t, body, close) => {
      if (t === 'out') return (async () => { if (await TK.confirmBox('로그아웃', '정말 로그아웃할까요? 같은 기기의 덕질역에서도 함께 로그아웃돼요.', '로그아웃', true)) { if (TK.voice) TK.voice.leave(); await TK.sb.auth.signOut(); location.reload(); } })();
      if (t === 'bots') return TK.bots.mineTab(body);
      ({ profile: usProfile, account: usAccount, look: usLook, voice: usVoice, notif: usNotif, keys: usKeys, about: usAbout }[t])(body);
    }, first || 'profile', () => TK.voice && TK.voice.stopTest && TK.voice.stopTest());
  };
  function usProfile(body) {
    const me = S.me; let avatar = me.avatar || '', banner = me.banner || '';
    body.innerHTML = `<h2>내 프로필</h2><div class="split prof"><div>
      <label class="lbl">표시 이름</label><input class="in" id="upName" maxlength="32" value="${esc(me.name)}">
      <label class="lbl">사용자명</label><input class="in" id="upHandle" maxlength="32" value="${esc(me.handle)}" autocapitalize="off" spellcheck="false"><div class="hint">영어 소문자·숫자·_·. 2~32글자 · 친구 추가에 쓰여요.</div>
      <label class="lbl">프로필 사진</label><div class="row"><button class="b gray sm" id="upAv">사진 올리기</button>${avatar ? '<button class="b ghost sm" id="upAvRm">사진 지우기</button>' : ''}</div>
      <label class="lbl">배너 색</label><div class="colors">${['', ...swatches].map(c => `<button data-bc="${c}" class="${banner === c ? 'on' : ''}" style="background:${c || TK.hashColor(S.uid)}" title="${c || '자동'}"></button>`).join('')}</div>
      <label class="lbl">자기소개</label><textarea class="in" id="upAbout" maxlength="190" placeholder="좋아하는 노선, 차량, 덕질 이야기를 적어 보세요">${esc(me.about || '')}</textarea>
      <label class="lbl">상태 메시지</label><input class="in" id="upCs" maxlength="128" value="${esc(me.custom_status || '')}" placeholder="예) 2호선 타는 중 🚇">
      </div><div><div class="lbl">미리 보기</div><div id="upPrev" style="border-radius:10px;overflow:hidden;background:var(--bg1)"></div></div></div>
      <div class="save-bar"><span>바꾼 내용은 저장해야 적용돼요.</span><button class="b" id="upSave">저장하기</button></div>`;
    const prev = () => { $('#upPrev').innerHTML = `<div class="pcard" style="width:auto"><div class="bn" style="background:${esc(banner || TK.hashColor(S.uid))}"></div><div class="top">${TK.av(S.uid, { dot: true, src: avatar, name: $('#upName').value })}</div><div class="bx"><h3>${esc($('#upName').value)}</h3><div class="hd">${esc($('#upHandle').value)}</div>${$('#upCs').value ? `<div class="cs">${esc($('#upCs').value)}</div>` : ''}<hr>${$('#upAbout').value ? `<div class="k">자기소개</div><p>${esc($('#upAbout').value)}</p>` : ''}</div></div>`; };
    prev(); $$('input,textarea', body).forEach(i => i.addEventListener('input', prev));
    $('#upHandle').oninput = e => { e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''); prev(); };
    $('#upAv').onclick = () => pickImage(u => { avatar = u; prev(); });
    if ($('#upAvRm')) $('#upAvRm').onclick = () => { avatar = ''; prev(); };
    $$('[data-bc]', body).forEach(b => b.onclick = () => { banner = b.dataset.bc; $$('[data-bc]', body).forEach(x => x.classList.toggle('on', x === b)); prev(); });
    $('#upSave').onclick = async () => {
      try { S.me = await rpc('tk_profile', { p: { name: $('#upName').value.trim(), handle: $('#upHandle').value, avatar, banner, about: $('#upAbout').value, custom_status: $('#upCs').value } }); S.users.set(S.uid, S.me); TK.renderAll(true); TK.rerenderMsgs(); toast('저장했어요.'); }
      catch (e) { fail(e); }
    };
  }
  function usAccount(body) {
    const u = S.session.user, prov = (u.app_metadata || {}).provider || 'email';
    body.innerHTML = `<h2>내 계정</h2><div style="background:var(--bg1);border-radius:10px;padding:16px"><div class="row">${TK.av(S.uid, { dot: true })}<div><b>${esc(S.me.name)}</b><br><small class="muted">${esc(S.me.handle)}</small></div></div>
      <label class="lbl" style="margin-top:16px">로그인 방법</label><p style="margin:0">${prov === 'google' ? 'Google' : prov === 'github' ? 'GitHub' : prov === 'discord' ? 'Discord' : '덕질역 계정'} 로그인</p>
      <label class="lbl">이메일</label><p style="margin:0">${esc((u.email || '').replace(/^(.{2}).*(@.*)$/, '$1•••$2'))}</p></div>
      <p class="muted" style="margin-top:20px">덕톡은 덕질역 계정을 같이 써요. 비밀번호·이메일 바꾸기와 회원 탈퇴는 <a href="../main.html#/me" target="_blank" rel="noopener">덕질역 내 정보</a>에서 할 수 있어요.</p>`;
  }
  function usLook(body) {
    const th = document.documentElement.dataset.theme;
    body.innerHTML = `<h2>모양</h2><div class="lbl">테마</div><div class="opts">${[['dark', '🌙', '어두운 테마'], ['light', '☀️', '밝은 테마']].map(([k, ic, t]) => `<div class="opt${th === k ? ' on' : ''}" data-th="${k}"><span class="ic">${ic}</span><b>${t}</b></div>`).join('')}</div>
      <div class="lbl">글자 크기</div><div class="opts" style="flex-direction:row">${[['s', '작게'], ['m', '보통'], ['l', '크게']].map(([k, t]) => `<div class="opt${S.prefs.fs === k ? ' on' : ''}" data-fs="${k}" style="flex:1;justify-content:center"><b>${t}</b></div>`).join('')}</div>
      <label class="perm"><div class="tx"><b>Enter로 보내기</b><small>끄면 Ctrl+Enter로 보내고 Enter는 줄바꿈이에요.</small></div><span class="sw"><input type="checkbox" id="lEnter" ${S.prefs.enterSend ? 'checked' : ''}><span></span></span></label>`;
    $$('[data-th]', body).forEach(o => o.onclick = () => { document.documentElement.dataset.theme = o.dataset.th; localStorage.setItem('tk_theme', o.dataset.th); usLook(body); });
    $$('[data-fs]', body).forEach(o => o.onclick = () => { S.prefs.fs = o.dataset.fs; TK.savePrefs(); TK.applyPrefs(); usLook(body); });
    $('#lEnter').onchange = e => { S.prefs.enterSend = e.target.checked; TK.savePrefs(); };
  }
  function usVoice(body) { if (TK.voice) TK.voice.settings(body); else body.innerHTML = '<h2>음성·영상</h2><p>음성 기능을 불러오지 못했어요.</p>'; }
  function usNotif(body) {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    body.innerHTML = `<h2>알림</h2><label class="perm"><div class="tx"><b>데스크톱 알림</b><small>덕톡 창이 열려 있는데 보고 있지 않을 때 알려 줘요 (무엇을 받을지는 🔔 알림 설정대로). ${perm === 'denied' ? '<br><span style="color:var(--danger)">브라우저에서 알림이 막혀 있어요. 주소창 왼쪽 자물쇠에서 허용해 주세요.</span>' : perm === 'unsupported' ? '<br>이 브라우저는 알림을 지원하지 않아요.' : ''}</small></div><span class="sw"><input type="checkbox" id="nOn" ${S.prefs.notif && perm === 'granted' ? 'checked' : ''}><span></span></span></label>
      <label class="perm"><div class="tx"><b>알림 소리</b><small>새 개인 메시지·멘션이 오면 소리를 내요. (방해 금지면 안 남)</small></div><span class="sw"><input type="checkbox" id="nSnd" ${S.prefs.sound ? 'checked' : ''}><span></span></span></label><button class="b gray sm" id="nTest" style="margin-top:12px">소리 들어 보기</button>${TK.pushSettingsHtml ? TK.pushSettingsHtml() : ''}`;
    $('#nOn').onchange = async e => { if (e.target.checked && 'Notification' in window && Notification.permission !== 'granted') { const r = await Notification.requestPermission(); if (r !== 'granted') { e.target.checked = false; return toast('알림을 허용하지 않았어요.', true); } } S.prefs.notif = e.target.checked; TK.savePrefs(); };
    $('#nSnd').onchange = e => { S.prefs.sound = e.target.checked; TK.savePrefs(); };
    $('#nTest').onclick = () => { const o = S.prefs.sound; S.prefs.sound = true; TK.blip(); S.prefs.sound = o; };
    if (TK.pushSettingsBind) TK.pushSettingsBind();
  }
  function usKeys(body) {
    body.innerHTML = `<h2>단축키</h2><table class="tbl">${[['Ctrl+K', '빠른 이동 (채널·친구 찾기)'], ['Alt+↑ / Alt+↓', '이전·다음 채널'], ['Alt+Shift+↑ / ↓', '안 읽은 채널로'], ['↑ (빈 입력창)', '내 마지막 메시지 고치기'], ['Shift+Enter', '줄바꿈'], ['Esc', '답장 취소 · 창 닫기'], ['Shift+🗑️', '확인 없이 메시지 지우기'], ['@ · # · :', '멤버·채널·이모지 자동 완성'], ['/shrug /tableflip /me /spoiler /nick', '빗금 명령']].map(([k, d]) => `<tr><td><code class="md-code">${esc(k)}</code></td><td>${esc(d)}</td></tr>`).join('')}</table>
      <h3 style="margin-top:28px">글 꾸미기</h3><table class="tbl">${[['**굵게**', '<b>굵게</b>'], ['*기울임*', '<i>기울임</i>'], ['__밑줄__', '<u>밑줄</u>'], ['~~취소선~~', '<s>취소선</s>'], ['||스포일러||', '<span class="spoiler">스포일러</span>'], ['`코드`', '<code class="md-code">코드</code>'], ['```코드 블록```', '여러 줄 코드'], ['> 인용', '인용문'], ['# 제목', '큰 글씨'], ['-# 작은 글씨', '<span class="md-sub">작은 글씨</span>'], ['[글자](주소)', '링크']].map(([k, d]) => `<tr><td><code class="md-code">${esc(k)}</code></td><td>${d}</td></tr>`).join('')}</table>`;
  }
  function usAbout(body) {
    body.innerHTML = `<h2>덕톡 정보</h2><div class="row" style="gap:16px">${TK.LOGO_BIG}<div><h3 style="margin:0">덕톡 <small class="muted">${esc(TK.VERSION)}</small></h3><p class="muted" style="margin:4px 0 0">덕질역의 채팅·음성 커뮤니티 · 모든 기능 무료</p></div></div>
      <p style="background:var(--acc-soft);padding:10px 12px;border-radius:8px">🧪 지금은 링크를 받은 사람만 쓰는 <b>비공개 베타</b>예요. 버그나 의견은 운영진에게 알려 주세요!</p><ul style="color:var(--ink2);line-height:1.9;margin-top:20px"><li>서버·카테고리·텍스트/음성/공지 채널</li><li>역할·채널별 권한·초대 링크·추방·차단·타임아웃</li><li>개인 메시지·그룹 메시지·친구</li><li>답장·반응·고정·수정·검색·멘션·파일(25MB)</li><li>음성·영상 통화·화면 공유 (브라우저끼리 바로 연결)</li></ul>
      <p class="muted">음성·영상은 브라우저끼리 직접(P2P) 이어져요. 회사 네트워크처럼 막힌 곳에서는 연결이 안 될 수 있어요.</p><p><a href="../main.html">🚉 덕질역으로 가기</a> · <a href="../privacy.html" target="_blank">개인정보처리방침</a></p>`;
  }

  /* ---------- 그룹 메시지 ---------- */
  TK.createGroup = () => {
    const fr = [...S.friends].filter(([, f]) => f.status === 'accepted').map(([u]) => u);
    if (!fr.length) return toast('먼저 친구를 추가해 주세요.', true);
    const picked = new Set();
    const m = modal({ title: '친구 선택하기', html: `<p class="muted" style="margin-top:0">친구를 9명까지 더 고를 수 있어요.</p><input class="in" id="gName" maxlength="100" placeholder="그룹 이름 (선택)"><div style="margin-top:10px;max-height:340px;overflow-y:auto">${fr.map(u => `<label class="mi"><input type="checkbox" value="${u}">${TK.av(u, { dot: true })}<div class="tx"><b>${esc((TK.user(u) || {}).name)}</b><small>${esc((TK.user(u) || {}).handle)}</small></div></label>`).join('')}</div>`, foot: '<button class="b ghost" data-n>취소</button><button class="b" data-y>만들기</button>' });
    $$('input[type=checkbox]', m.el).forEach(c => c.onchange = () => { c.checked ? picked.add(c.value) : picked.delete(c.value); if (picked.size > 9) { c.checked = false; picked.delete(c.value); toast('9명까지예요.'); } });
    $('[data-n]', m.el).onclick = m.close;
    $('[data-y]', m.el).onclick = async () => { if (!picked.size) return toast('한 명 이상 골라 주세요.'); try { const ch = picked.size === 1 && !$('#gName').value.trim() ? await rpc('tk_dm_open', { p_uid: [...picked][0] }) : await rpc('tk_group_create', { p_uids: [...picked], p_name: $('#gName').value.trim() || null }); m.close(); const fresh = await sel(TK.sb.from('tk_channels').select('*').eq('id', ch)); fresh.forEach(c => S.ch.set(c.id, c)); const ds = await sel(TK.sb.from('tk_dm').select('*').eq('channel', ch)); S.dm.set(ch, new Map(ds.map(d => [d.uid, d]))); TK.go('#/@me/' + ch); } catch (e) { fail(e); } };
  };
  TK.leaveGroup = async cid => { if (await TK.confirmBox('그룹 나가기', '이 그룹 메시지에서 나갈까요? 다시 초대받기 전에는 들어올 수 없어요.', '나가기', true)) rpc('tk_group_leave', { p_ch: cid }).then(() => { S.dm.delete(cid); S.ch.delete(cid); if (S.cur.c === cid) location.hash = '#/@me'; else TK.renderSide(); }).catch(fail); };
})();
