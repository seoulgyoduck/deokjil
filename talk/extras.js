/* 덕톡 🧵 스레드 · 📊 투표 · 😀 서버 이모지 (v65)
   스레드 = kind 'post' 채널(parent = 일반·공지 채널, thread_of = 시작 메시지). 투표 = 메시지 meta.poll + tk_poll_votes. 서버 이모지 = tk_emojis, 본문 <:이름:id>, 반응 'c:id'. */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, P = TK.P, $ = TK.$, $$ = TK.$$, esc = TK.esc, MD = window.TalkMD;
  const rpc = TK.rpc, sel = TK.sel, toast = TK.toast, fail = TK.fail;
  S.emojis = S.emojis || new Map();

  /* ---------- 서버 이모지 ---------- */
  TK.loadEmojis = async () => { const rows = await sel(TK.sb.from('tk_emojis').select('*')); S.emojis = new Map(rows.map(e => [e.id, e])); };
  TK.onEmoji = p => {
    if (p.eventType === 'DELETE') S.emojis.delete(p.old.id); else S.emojis.set(p.new.id, p.new);
    TK.rerenderMsgs(); if (TK.emojiTabRefresh) TK.emojiTabRefresh();
  };
  const emoImg = (e, n) => `<img class="cemo" src="${esc(e.url)}" alt=":${esc(n || e.name)}:" title=":${esc(n || e.name)}:" loading="lazy">`;
  // 반응·고르기 칸에 보일 모양: 'c:id' · '<:이름:id>' · 보통 이모지
  TK.emoHtml = s => {
    let m = /^c:([0-9a-f-]{36})$/.exec(s) || /^<:([a-z0-9_]{2,32}):([0-9a-f-]{36})>$/.exec(s);
    if (!m) return esc(s);
    const id = m[2] || m[1], e = S.emojis.get(id);
    return e ? emoImg(e) : `<span class="cemo-x" title="볼 수 없는 이모지">:${esc(m[2] ? m[1] : '?')}:</span>`;
  };
  TK.customEmojiAc = (q, sid) => [...S.emojis.values()].filter(e => S.servers.has(e.server) && e.name.includes(q)).sort((a, b) => (b.server === sid) - (a.server === sid) || a.name.localeCompare(b.name)).slice(0, 6)
    .map(e => ({ html: `<span class="em">${emoImg(e)}</span><span>:${esc(e.name)}:</span><small>${esc((S.servers.get(e.server) || {}).name || '')}</small>`, label: ':' + e.name + ':', token: `<:${e.name}:${e.id}>` }));

  TK.emojiTab = (sid, body) => {
    const draw = () => {
      if (!body.isConnected) { TK.emojiTabRefresh = null; return; }
      const list = [...S.emojis.values()].filter(e => e.server === sid).sort((a, b) => a.name.localeCompare(b.name));
      body.innerHTML = `<h2>😀 이모지</h2><p class="muted" style="margin-top:0">이 서버 사람들만 쓸 수 있는 이모지예요. 메시지에 <code>:이름:</code>을 적거나 이모지 칸에서 골라 써요. 반응에도 달 수 있어요. 서버마다 100개까지 (${list.length}/100).</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:14px"><input class="in" id="emName" maxlength="32" placeholder="이름 (영어 소문자·숫자·_)" style="max-width:240px" autocapitalize="off" spellcheck="false"><button class="b" id="emUp"${list.length >= 100 ? ' disabled' : ''}>그림 올리기</button></div>
        <div class="hint" style="margin:-6px 0 14px">PNG·JPG·WEBP·GIF, 256KB까지. 큰 그림은 128px로 줄여서 올려요(GIF는 그대로).</div>
        <div class="em-list">${list.map(e => `<div class="em-row" data-id="${e.id}"><img src="${esc(e.url)}" alt=""><code>:${esc(e.name)}:</code><span class="muted" style="font-size:12px;flex:1">${esc(TK.dn(e.creator, sid))}</span><button class="b gray sm" data-a="ren">이름 바꾸기</button><button class="b ghost sm red" data-a="del">지우기</button></div>`).join('') || '<p class="muted">아직 이모지가 없어요.</p>'}</div>`;
      const nm = $('#emName'); nm.oninput = () => { nm.value = nm.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); };
      $('#emUp').onclick = () => {
        const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/png,image/jpeg,image/webp,image/gif';
        f.onchange = async () => {
          let file = f.files[0]; if (!file) return;
          let name = nm.value || file.name.replace(/\.\w+$/, '').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
          if (name.length < 2) return toast('이름을 영어 소문자·숫자·_ 2글자 이상으로 적어 주세요.', true);
          try {
            if (file.type !== 'image/gif') file = await TK.shrink(file, 128);
            if (file.size > 262144) return toast('256KB가 넘어요. 더 작은 그림을 골라 주세요.', true);
            toast('올리는 중…');
            const r = await TK.upload(file);
            await rpc('tk_emoji_add', { p_server: sid, p_name: name, p_url: r.url });
            nm.value = ''; await TK.loadEmojis(); draw(); toast(`:${name}: 이모지를 만들었어요.`);
          } catch (e) { fail(e); }
        };
        f.click();
      };
      $$('.em-row', body).forEach(row => {
        const e = S.emojis.get(row.dataset.id);
        row.querySelector('[data-a=ren]').onclick = async () => { const v = await TK.promptBox('이름 바꾸기', '새 이름 (영어 소문자·숫자·_)', e.name, { max: 32 }); if (v == null) return; try { await rpc('tk_emoji_rename', { p_id: e.id, p_name: v.trim().toLowerCase() }); await TK.loadEmojis(); draw(); } catch (x) { fail(x); } };
        row.querySelector('[data-a=del]').onclick = async () => { if (!await TK.confirmBox('이모지 지우기', `<img src="${esc(e.url)}" style="width:32px;height:32px;vertical-align:middle"> <b>:${esc(e.name)}:</b>을(를) 지울까요? 이미 보낸 메시지에서는 이름 글자로 보여요.`, '지우기', true)) return; try { await rpc('tk_emoji_delete', { p_id: e.id }); S.emojis.delete(e.id); draw(); } catch (x) { fail(x); } };
      });
    };
    TK.emojiTabRefresh = draw; draw();
  };

  /* ---------- 투표 ---------- */
  TK.decoratePolls = async rows => {
    const ids = rows.filter(m => m.meta && m.meta.poll).map(m => m.id); if (!ids.length) return;
    const vs = await sel(TK.sb.from('tk_poll_votes').select('msg,uid,opt').in('msg', ids));
    const by = new Map(rows.map(m => [m.id, m]));
    for (const id of ids) by.get(id).pv = new Map();
    for (const v of vs) { const m = by.get(+v.msg); if (!m) continue; if (!m.pv.has(v.uid)) m.pv.set(v.uid, new Set()); m.pv.get(v.uid).add(v.opt); }
  };
  TK.onPollVote = p => {
    const r = p.eventType === 'DELETE' ? p.old : p.new, m = S.msgIdx.get(+r.msg); if (!m) return;
    if (!m.pv) m.pv = new Map();
    if (r.uid === S.uid && m.pvLocal && Date.now() - m.pvLocal < 1500) return; // 내 클릭은 이미 반영함
    let set = m.pv.get(r.uid);
    if (p.eventType === 'DELETE') { if (set) { set.delete(r.opt); if (!set.size) m.pv.delete(r.uid); } }
    else { if (!set) m.pv.set(r.uid, set = new Set()); set.add(r.opt); }
    if (m.channel === S.cur.c) TK.patchMsg(m);
  };
  const left = iso => { const s = (new Date(iso) - Date.now()) / 1000; if (s <= 0) return null; if (s < 3600) return Math.ceil(s / 60) + '분 남음'; if (s < 86400) return Math.round(s / 3600) + '시간 남음'; return Math.round(s / 86400) + '일 남음'; };
  function pollHtml(m) {
    const po = m.meta.poll, pv = m.pv || new Map(), cnt = po.opts.map(() => 0), mine = pv.get(S.uid) || new Set();
    for (const set of pv.values()) for (const o of set) if (cnt[o] != null) cnt[o]++;
    const voters = pv.size, max = Math.max(1, ...cnt), lf = left(po.ends), ended = !lf, showRes = ended || mine.size;
    const c = S.ch.get(m.channel), canEnd = !ended && (m.author === S.uid || (c && TK.can(c.id, P.MANAGE_MSG)));
    const ctx = TK.mdCtx(c && c.server);
    return `<div class="poll${ended ? ' ended' : ''}" data-poll="${m.id}"><div class="poll-q">${MD.render(po.q, ctx)}</div><div class="poll-sub">${po.multi ? '여러 개 고를 수 있어요' : '하나만 골라요'}</div>
      ${po.opts.map((o, i) => { const pct = voters ? Math.round(cnt[i] / voters * 100) : 0, win = ended && cnt[i] === max && cnt[i] > 0;
        return `<button class="poll-o${mine.has(i) ? ' me' : ''}${win ? ' win' : ''}" data-opt="${i}"${ended ? ' disabled' : ''}>${showRes ? `<span class="poll-bar" style="width:${pct}%"></span>` : ''}<span class="poll-ck">${mine.has(i) ? '✓' : ''}</span><span class="poll-t">${MD.render(o, ctx)}</span>${showRes ? `<span class="poll-n">${cnt[i]}표 · ${pct}%</span>` : ''}</button>`; }).join('')}
      <div class="poll-f"><span>${voters}명 참여 · ${ended ? '끝난 투표' : lf}</span>${!ended && !mine.size ? '<span class="muted">· 고르면 결과가 보여요</span>' : ''}${canEnd ? '<button class="b ghost sm" data-pend>투표 끝내기</button>' : ''}</div></div>`;
  }
  async function vote(m, i) {
    const po = m.meta.poll; if (!m.pv) m.pv = new Map();
    const cur = new Set(m.pv.get(S.uid) || []);
    if (po.multi) cur.has(i) ? cur.delete(i) : cur.add(i);
    else if (cur.has(i) && cur.size === 1) cur.clear(); else { cur.clear(); cur.add(i); }
    const before = m.pv.get(S.uid);
    if (cur.size) m.pv.set(S.uid, cur); else m.pv.delete(S.uid);
    m.pvLocal = Date.now(); TK.patchMsg(m);
    try { await rpc('tk_poll_vote', { p_msg: m.id, p_opts: [...cur] }); }
    catch (e) { if (before) m.pv.set(S.uid, before); else m.pv.delete(S.uid); TK.patchMsg(m); fail(e); }
  }
  TK.pollCreate = cid => {
    const md = TK.modal({ title: '📊 투표 만들기', html: `<label class="lbl">질문</label><input class="in" id="pQ" maxlength="300" placeholder="예) 가장 좋아하는 전동차는?">
      <label class="lbl">보기</label><div id="pOpts"></div><button class="b ghost sm" id="pAdd" style="margin-top:4px">＋ 보기 더하기</button>
      <div class="row" style="gap:10px;margin-top:14px;flex-wrap:wrap"><label class="lbl" style="margin:0">기간</label><select class="in" id="pH" style="max-width:150px"><option value="1">1시간</option><option value="4">4시간</option><option value="8">8시간</option><option value="24" selected>하루</option><option value="72">3일</option><option value="168">일주일</option><option value="336">2주</option></select>
      <label class="row" style="gap:6px;margin-left:auto;cursor:pointer"><input type="checkbox" id="pMulti"> 여러 개 고르기</label></div>`, foot: '<button class="b gray" data-x>취소</button><button class="b" data-ok>올리기</button>' });
    const box = $('#pOpts', md.el);
    const add = v => { if ($$('.p-o', box).length >= 10) return; box.insertAdjacentHTML('beforeend', `<div class="row p-o" style="gap:6px;margin-bottom:6px"><input class="in" maxlength="55" placeholder="보기 ${$$('.p-o', box).length + 1}" value="${esc(v || '')}"><button class="b ghost sm" title="빼기">✕</button></div>`); const r = box.lastElementChild; r.querySelector('button').onclick = () => { if ($$('.p-o', box).length > 2) r.remove(); }; $('#pAdd', md.el).disabled = $$('.p-o', box).length >= 10; };
    add(); add();
    $('#pAdd', md.el).onclick = () => { add(); const l = $$('.p-o input', box); l[l.length - 1].focus(); };
    $('[data-x]', md.el).onclick = md.close;
    $('[data-ok]', md.el).onclick = async e => {
      const q = $('#pQ', md.el).value.trim(), opts = $$('.p-o input', box).map(i => i.value.trim()).filter(Boolean);
      if (!q) return toast('질문을 적어 주세요.', true); if (opts.length < 2) return toast('보기를 2개 이상 적어 주세요.', true);
      e.target.disabled = true;
      try {
        const id = await rpc('tk_poll_create', { p_ch: cid, p_q: q, p_opts: opts, p_multi: $('#pMulti', md.el).checked, p_hours: +$('#pH', md.el).value });
        md.close();
        if (!S.msgIdx.has(+id)) { const [m] = await sel(TK.sb.from('tk_messages').select('*').eq('id', id)); if (m && !S.msgIdx.has(+id)) { m.id = +m.id; m.rx = new Map(); m.pv = new Map(); const st = S.msgs.get(cid); if (st) { st.list.push(m); st.list.sort((a, b) => a.id - b.id); S.msgIdx.set(m.id, m); TK.rerenderMsgs(); } } }
      } catch (x) { e.target.disabled = false; fail(x); }
    };
  };

  /* ---------- 스레드 ---------- */
  const isThreadable = c => c && c.server && ['text', 'announce'].includes(c.kind);
  const threadsOf = cid => [...S.ch.values()].filter(t => t.kind === 'post' && t.thread_of && t.parent === cid);
  function threadChip(m) {
    const t = S.ch.get(m.thread);
    if (!t) { fetchThread(m.thread); return `<div class="thr-chip" data-thr="${m.thread}"><span class="ic">🧵</span><b>스레드</b><span class="muted">불러오는 중…</span></div>`; }
    const n = Math.max(0, (t.msg_count || 0)), u = S.unread.get(t.id);
    return `<div class="thr-chip${u ? ' unread' : ''}" data-thr="${t.id}"><span class="ic">🧵</span><b>${esc(t.name)}</b><span class="muted">${n ? `메시지 ${n}개` : '아직 메시지 없음'}${t.closed ? ' · 🔒 닫힘' : ''}</span><span class="go">›</span></div>`;
  }
  const fetching = new Set();
  async function fetchThread(id) {
    if (!id || fetching.has(id)) return; fetching.add(id);
    try { const [c] = await sel(TK.sb.from('tk_channels').select('*').eq('id', id)); if (c) { S.ch.set(c.id, c); TK.threadChanged(c); TK.renderSide(); } } catch (e) { }
  }
  TK.threadChanged = c => { if (!c || !c.thread_of) return; const m = S.msgIdx.get(+c.thread_of); if (m) { m.thread = c.id; if (m.channel === S.cur.c) TK.patchMsg(m); } };
  TK.msgExtra = m => (m.meta && m.meta.poll ? pollHtml(m) : '') + (m.thread ? threadChip(m) : '');
  TK.msgClick = (e, m) => {
    const t = e.target;
    const th = t.closest('[data-thr]'); if (th) { const c = S.ch.get(m.channel); TK.go(`#/s/${c.server}/${th.dataset.thr}`); return true; }
    if (t.closest('[data-pend]')) { TK.confirmBox('투표 끝내기', '지금 투표를 끝낼까요? 더는 고를 수 없어요.', '끝내기', true).then(ok => ok && rpc('tk_poll_end', { p_msg: m.id }).catch(fail)); return true; }
    const op = t.closest('[data-opt]'); if (op && t.closest('.poll')) { if (!op.disabled) vote(m, +op.dataset.opt); return true; }
    return false;
  };
  async function openThread(m, c) {
    if (m.thread) return TK.go(`#/s/${c.server}/${m.thread}`);
    const def = MD.plain(m.content, TK.mdCtx(c.server)).slice(0, 40) || '스레드';
    const v = await TK.promptBox('🧵 스레드 만들기', '스레드 이름', def, { max: 100, ok: '만들기', hint: '이 메시지에 이어지는 이야기를 따로 나눠요. 채널을 볼 수 있는 사람은 누구나 들어와요.' });
    if (v == null) return;
    try { const id = await rpc('tk_thread_create', { p_msg: m.id, p_name: v.trim() }); m.thread = id; await fetchThread(id); TK.go(`#/s/${c.server}/${id}`); } catch (e) { fail(e); }
  }
  TK.threadItem = (m, c) => isThreadable(c) && m.kind === 'default' && (m.thread || TK.can(c.id, P.SEND)) && { label: m.thread ? '스레드 열기' : '스레드 만들기', icon: '🧵', fn: () => openThread(m, c) };
  TK.threadWelcome = c => {
    const fo = S.ch.get(c.parent) || {}, m = S.msgIdx.get(+c.thread_of);
    const start = m ? `<div class="thr-start" data-jumpto="#/s/${c.server}/${fo.id}/${m.id}">${TK.av(m.author, { size: 22 })}<b>${esc(TK.dn(m.author, c.server))}</b><span>${esc(MD.plain(m.content, TK.mdCtx(c.server)).slice(0, 160) || (m.attachments && m.attachments.length ? '📎 첨부 파일' : ''))}</span></div>` : `<div class="thr-start" data-jumpto="#/s/${c.server}/${fo.id}/${c.thread_of}"><span>시작 메시지 보기 ›</span></div>`;
    if (!m && c.thread_of) { sel(TK.sb.from('tk_messages').select('*').eq('id', c.thread_of)).then(([x]) => { if (x && !S.msgIdx.has(+x.id)) { x.id = +x.id; x.rx = new Map(); x.ghost = true; S.msgIdx.set(x.id, x); TK.ensureUsers([x.author]).then(() => { if (S.cur.c === c.id) TK.rerenderMsgs(); }); } }).catch(() => { }); }
    setTimeout(() => $$('[data-jumpto]').forEach(d => d.onclick = () => TK.go(d.dataset.jumpto)), 0);
    return `<div class="welcome post"><div class="pmeta">🧵 #${esc(fo.name || '')}의 스레드${c.closed ? ' · 🔒 닫힘' : ''}</div><h2>${esc(c.name)}</h2>${start}</div>`;
  };
  // 왼쪽 목록: 채널 아래에 요즘 스레드 (3일 안에 만든 것·내 것·안 읽은 것·지금 보는 것, 5개까지)
  TK.sideThreads = c => {
    if (!isThreadable(c)) return '';
    const day3 = Date.now() - 3 * 86400e3;
    const l = threadsOf(c.id).filter(t => !t.closed && (t.id === S.cur.c || S.unread.has(t.id) || t.owner === S.uid || new Date(t.created_at) > day3))
      .sort((a, b) => (+b.last_msg || 0) - (+a.last_msg || 0) || String(b.created_at).localeCompare(String(a.created_at))).slice(0, 5);
    return l.map((t, i) => `<div class="chi thr${S.cur.c === t.id ? ' on' : ''}${S.unread.has(t.id) ? ' unread' : ''}" data-go="#/s/${c.server}/${t.id}"><span class="thr-l${i === l.length - 1 ? ' last' : ''}"></span><span class="nm">${esc(t.name)}</span>${S.unread.get(t.id) && S.unread.get(t.id).m ? `<span class="badge">${S.unread.get(t.id).m}</span>` : ''}</div>`).join('');
  };
  TK.threadList = async (cid, anchor) => {
    const c = S.ch.get(cid);
    const el = TK.popover(anchor, `<div class="pins thr-pop"><div class="h">🧵 스레드</div><div class="l"><div class="muted" style="padding:10px">불러오는 중…</div></div></div>`);
    let rows = [];
    try { rows = await sel(TK.sb.from('tk_channels').select('*').eq('parent', cid).eq('kind', 'post').not('thread_of', 'is', null).order('created_at', { ascending: false }).limit(50)); } catch (e) { return fail(e); }
    for (const r of rows) S.ch.set(r.id, Object.assign(S.ch.get(r.id) || {}, r));
    await TK.ensureUsers(rows.map(r => r.owner).filter(Boolean));
    const pl = $('.l', el); if (!pl) return;
    const act = rows.filter(r => !r.closed), old = rows.filter(r => r.closed);
    const row = r => `<div class="thr-row" data-t="${r.id}"><div class="t">${r.closed ? '🔒 ' : ''}${esc(r.name)}</div><div class="s">${TK.av(r.owner, { size: 16 })} ${esc(TK.dn(r.owner, c.server))} · 메시지 ${r.msg_count || 0}개 · ${new Date(r.created_at).toLocaleDateString('ko-KR')}</div></div>`;
    pl.innerHTML = rows.length ? `${act.length ? `<div class="gh">진행 중 — ${act.length}</div>${act.map(row).join('')}` : ''}${old.length ? `<div class="gh">닫힌 스레드 — ${old.length}</div>${old.map(row).join('')}` : ''}`
      : `<div class="empty" style="padding:24px 12px"><div class="e">🧵</div><b>아직 스레드가 없어요</b><p>메시지에 마우스를 올리고 ⋯ → '스레드 만들기'로 시작해요.</p></div>`;
    $$('[data-t]', pl).forEach(d => d.onclick = () => { el.close(); TK.go(`#/s/${c.server}/${d.dataset.t}`); });
  };
})();
