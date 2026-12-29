/* 덕톡 포럼: 포럼 채널 = 글 목록, 글(post) = 포럼 아래 작은 채널(첫 메시지가 본문, 나머지는 댓글) */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, P = TK.P, $ = TK.$, $$ = TK.$$, esc = TK.esc, MD = window.TalkMD;
  const rpc = TK.rpc, toast = TK.toast, fail = TK.fail;
  const F = S.forum = { cid: null, sort: localStorage.getItem('tk_fsort') || 'active', tag: null, q: '', rows: [], more: false, loading: false, seq: 0 };

  const tagsOf = fid => ((S.ch.get(fid) || {}).tags || []);
  const tagChip = (t, on) => `<span class="ftag${on ? ' on' : ''}" data-tag="${esc(t.id)}">${t.emoji ? esc(t.emoji) + ' ' : ''}${esc(t.name)}</span>`;
  TK.postTags = c => { const all = tagsOf(c.parent), l = (c.applied || []).map(id => all.find(t => t.id === id)).filter(Boolean); return l.length ? `<span class="ftags">${l.map(t => tagChip(t)).join('')}</span>` : ''; };

  function ago(iso) {
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    if (s < 86400 * 30) return Math.floor(s / 86400) + '일 전'; return new Date(iso).toLocaleDateString('ko-KR');
  }
  const plain = t => String(t || '').replace(/<@&?[0-9a-f-]{36}>/g, '@…').replace(/<#[0-9a-f-]{36}>/g, '#…').replace(/\|\|[\s\S]*?\|\|/g, '▒▒▒').replace(/[*_~`>#]+/g, '').replace(/\s+/g, ' ').trim();

  TK.renderForum = (el, c) => {
    if (F.cid !== c.id) Object.assign(F, { cid: c.id, tag: null, q: '', rows: [], more: false });
    const canPost = TK.can(c.id, P.VIEW | P.SEND), tags = c.tags || [];
    el.innerHTML = `<div class="fm-in">
      <div class="fm-bar"><input class="in" id="fmQ" placeholder="🔍 글 찾기" maxlength="100" value="${esc(F.q)}">
        <select class="in" id="fmSort"><option value="active">최근 활동순</option><option value="new">새 글순</option></select>
        ${canPost ? '<button class="b" id="fmNew">＋ 새 글</button>' : ''}</div>
      ${tags.length ? `<div class="fm-tags"><span class="ftag${F.tag ? '' : ' on'}" data-tag="">전체</span>${tags.map(t => tagChip(t, F.tag === t.id)).join('')}</div>` : ''}
      ${c.topic ? `<details class="fm-guide"${F.rows.length ? '' : ' open'}><summary>📋 글쓰기 안내</summary><div>${MD.render(c.topic, TK.mdCtx(c.server))}</div></details>` : ''}
      <div class="fm-list" id="fmList"><div class="muted fm-empty">불러오는 중…</div></div></div>`;
    $('#fmSort').value = F.sort;
    $('#fmSort').onchange = e => { F.sort = e.target.value; localStorage.setItem('tk_fsort', F.sort); load(); };
    $('#fmQ').oninput = TK.debounce(e => { F.q = e.target.value.trim(); load(); }, 350);
    $$('.fm-tags .ftag', el).forEach(b => b.onclick = () => { F.tag = b.dataset.tag || null; $$('.fm-tags .ftag', el).forEach(x => x.classList.toggle('on', x === b)); load(); });
    if ($('#fmNew')) $('#fmNew').onclick = () => TK.newPost(c.id);
    if (F.rows.length) draw(); load();
  };

  async function load(more) {
    const c = S.ch.get(F.cid); if (!c) return;
    const seq = ++F.seq; F.loading = true;
    try {
      const rows = await rpc('tk_forum_posts', { p_forum: c.id, p_sort: F.sort, p_tag: F.tag, p_q: F.q || null, p_offset: more ? F.rows.length : 0 }) || [];
      if (seq !== F.seq) return;
      for (const r of rows) { const o = S.ch.get(r.id); S.ch.set(r.id, Object.assign(o || { server: c.server, kind: 'post', parent: c.id, topic: null, slowmode: 0 }, { name: r.name, owner: r.owner, applied: r.applied, closed: r.closed, sticky: r.sticky, last_msg: r.last_msg, created_at: r.created_at })); }
      F.rows = more ? F.rows.concat(rows) : rows; F.more = rows.length === 30;
      await TK.ensureUsers(F.rows.map(r => r.owner).filter(Boolean));
    } catch (e) { fail(e); }
    F.loading = false;
    if (seq === F.seq) draw();
  }
  TK.forumChanged = TK.debounce(fid => { if (S.cur.c === fid && F.cid === fid) load(); }, 600);

  function draw() {
    const box = $('#fmList'), c = S.ch.get(F.cid); if (!box || !c) return;
    if (!F.rows.length) { box.innerHTML = `<div class="empty"><div class="e">🗂️</div><b>${F.q || F.tag ? '맞는 글이 없어요' : '아직 글이 없어요'}</b>${!F.q && !F.tag && TK.can(c.id, P.SEND) ? '<p>첫 글을 올려 이야기를 시작해 보세요!</p>' : ''}</div>`; return; }
    box.innerHTML = F.rows.map(r => {
      const p = S.ch.get(r.id) || r, f = r.first || {}, img = (f.attachments || []).find(a => /^image\//.test(a.type || ''));
      const unread = S.unread.has(r.id);
      return `<div class="fpost${unread ? ' unread' : ''}" data-post="${r.id}">
        <div class="fp-b"><div class="fp-t">${r.sticky ? '<span title="고정">📌</span> ' : ''}${r.closed ? '<span title="닫힘">🔒</span> ' : ''}${esc(r.name)}</div>
          ${TK.postTags(p)}
          <div class="fp-p">${r.owner ? `<b>${esc(TK.dn(r.owner, c.server))}</b>: ` : ''}${esc(plain(f.content).slice(0, 160)) || '<i class="muted">(사진)</i>'}</div>
          <div class="fp-m">💬 ${Math.max(0, r.n)} · 👥 ${r.people} · ${ago(r.last_at || r.created_at)}${unread ? ' · <b class="newb">새 댓글</b>' : ''}</div></div>
        ${img ? `<img class="fp-img" src="${esc(img.url)}" alt="" loading="lazy">` : ''}</div>`;
    }).join('') + (F.more ? '<button class="b gray fm-more" id="fmMore">더 보기</button>' : '');
    $$('[data-post]', box).forEach(d => d.onclick = () => TK.go(`#/s/${c.server}/${d.dataset.post}`));
    if ($('#fmMore')) $('#fmMore').onclick = () => load(true);
  }

  /* 새 글 쓰기 */
  TK.newPost = fid => {
    const f = S.ch.get(fid); if (!f) return;
    const tags = f.tags || [], pick = new Set(), files = [];
    const m = TK.modal({ title: `새 글 · #${f.name}`, cls: 'np', html: `<label class="lbl">제목</label><input class="in" id="npT" maxlength="100" placeholder="무엇에 대한 글인가요?">
      ${tags.length ? `<label class="lbl">태그 <small class="muted">(5개까지)</small></label><div class="fm-tags np-tags">${tags.map(t => tagChip(t)).join('')}</div>` : ''}
      <label class="lbl">본문</label><textarea class="in" id="npB" maxlength="4000" rows="7" placeholder="내용을 써 주세요. **굵게**, ||스포일러||, \`코드\` 같은 꾸미기도 돼요."></textarea>
      ${TK.can(fid, P.ATTACH) ? `<div class="row" style="margin-top:8px;gap:8px"><button class="b gray sm" id="npF">📎 파일 붙이기</button><span class="muted" id="npFl"></span><input type="file" id="npIn" multiple hidden></div>` : ''}
      ${f.topic ? `<details class="fm-guide"><summary>📋 글쓰기 안내</summary><div>${MD.render(f.topic, TK.mdCtx(f.server))}</div></details>` : ''}<div class="err" id="npE"></div>`,
      foot: `<button class="b ghost" data-n>취소</button><button class="b" data-y>올리기</button>` });
    $$('.np-tags .ftag', m.el).forEach(b => b.onclick = () => { const id = b.dataset.tag; if (pick.has(id)) pick.delete(id); else if (pick.size < 5) pick.add(id); else return toast('태그는 5개까지예요.', true); b.classList.toggle('on', pick.has(id)); });
    if ($('#npF', m.el)) { $('#npF', m.el).onclick = () => $('#npIn', m.el).click(); $('#npIn', m.el).onchange = e => { for (const x of e.target.files) { if (files.length >= 10) break; if (x.size > 25 * 1048576) { toast(`'${x.name}'은(는) 25MB가 넘어요.`, true); continue; } files.push(x); } $('#npFl', m.el).textContent = files.map(x => x.name).join(', '); }; }
    $('[data-n]', m.el).onclick = m.close;
    const y = $('[data-y]', m.el);
    y.onclick = async () => {
      const t = $('#npT', m.el).value.trim(), b = $('#npB', m.el).value.trim(), err = $('#npE', m.el);
      if (!t) return $('#npT', m.el).focus();
      if (!b && !files.length) return $('#npB', m.el).focus();
      y.disabled = true; err.textContent = '';
      try {
        const atts = []; for (let i = 0; i < files.length; i++) { y.textContent = `올리는 중 ${i + 1}/${files.length}`; atts.push(await TK.upload(files[i])); }
        const id = await rpc('tk_post_create', { p_forum: fid, p_title: t, p_content: b, p_tags: [...pick], p_files: atts });
        S.ch.set(id, { id, server: f.server, kind: 'post', parent: fid, name: t, owner: S.uid, applied: [...pick], closed: false, sticky: false, last_msg: 0, topic: null, slowmode: 0 });
        m.close(); F.rows = []; TK.go(`#/s/${f.server}/${id}`);
      } catch (e) { err.textContent = '⚠ ' + TK.cleanErr(e); y.disabled = false; y.textContent = '올리기'; }
    };
  };

  /* 글 관리 (⋯) */
  TK.postMenu = (pid, e) => {
    const c = S.ch.get(pid); if (!c) return;
    const mod = TK.can(c.parent, P.MANAGE_MSG), mine = c.owner === S.uid;
    const upd = async p => { try { await rpc('tk_post_update', { p_post: pid, p }); Object.assign(c, p.tags ? { applied: p.tags } : p); TK.renderHeader(); TK.renderComposer(); toast('바꿨어요.'); } catch (x) { fail(x); } };
    TK.menu(e, [
      { label: '글 링크 복사', icon: '🔗', fn: () => { navigator.clipboard.writeText(`${location.origin}${location.pathname}#/s/${c.server}/${pid}`); toast('복사했어요.'); } },
      (mine || mod) && { label: '제목 고치기', icon: '✏️', fn: async () => { const v = await TK.promptBox('제목 고치기', '제목', c.name, { max: 100 }); if (v && v.trim()) upd({ name: v.trim() }); } },
      (mine || mod) && tagsOf(c.parent).length && { label: '태그 고르기', icon: '🏷️', fn: () => pickTags(c, upd) },
      (mine || mod) && { label: c.closed ? '글 다시 열기' : '글 닫기 (댓글 막기)', icon: c.closed ? '🔓' : '🔒', fn: () => upd({ closed: !c.closed }) },
      mod && { label: c.sticky ? '고정 풀기' : '맨 위에 고정', icon: '📌', fn: () => upd({ sticky: !c.sticky }) },
      (mine || mod) && { label: '글 지우기', icon: '🗑️', red: true, fn: async () => { if (!await TK.confirmBox('글 지우기', `'<b>${esc(c.name)}</b>' 글과 댓글이 모두 지워져요. 되돌릴 수 없어요.`, '지우기', true)) return; try { await rpc('tk_post_delete', { p_post: pid }); S.ch.delete(pid); F.rows = F.rows.filter(r => r.id !== pid); TK.go(`#/s/${c.server}/${c.parent}`); } catch (x) { fail(x); } } }
    ].filter(Boolean));
  };
  function pickTags(c, upd) {
    const all = tagsOf(c.parent), pick = new Set(c.applied || []);
    const m = TK.modal({ title: '태그 고르기', html: `<div class="fm-tags np-tags">${all.map(t => tagChip(t, pick.has(t.id))).join('')}</div><div class="hint">5개까지 고를 수 있어요.</div>`, foot: `<button class="b ghost" data-n>취소</button><button class="b" data-y>저장</button>` });
    $$('.ftag', m.el).forEach(b => b.onclick = () => { const id = b.dataset.tag; if (pick.has(id)) pick.delete(id); else if (pick.size < 5) pick.add(id); b.classList.toggle('on', pick.has(id)); });
    $('[data-n]', m.el).onclick = m.close; $('[data-y]', m.el).onclick = () => { m.close(); upd({ tags: [...pick] }); };
  }

  /* 채널 설정의 포럼 태그 편집 (dialogs.js가 부름) */
  TK.tagEditor = (box, tags) => {
    let list = (tags || []).map(t => ({ ...t }));
    const draw = () => {
      box.innerHTML = list.map((t, i) => `<div class="row tg-row" style="gap:6px;margin-bottom:6px"><input class="in" data-e="${i}" maxlength="8" style="width:64px;text-align:center" placeholder="🙂" value="${esc(t.emoji || '')}"><input class="in" data-n="${i}" maxlength="20" placeholder="태그 이름" value="${esc(t.name)}"><button class="b gray sm" data-x="${i}" title="빼기">✕</button></div>`).join('') + (list.length < 20 ? '<button class="b gray sm" id="tgAdd">＋ 태그 추가</button>' : '');
      $$('[data-e]', box).forEach(x => x.oninput = () => list[+x.dataset.e].emoji = x.value);
      $$('[data-n]', box).forEach(x => x.oninput = () => list[+x.dataset.n].name = x.value);
      $$('[data-x]', box).forEach(x => x.onclick = () => { list.splice(+x.dataset.x, 1); draw(); });
      if ($('#tgAdd', box)) $('#tgAdd', box).onclick = () => { list.push({ id: Math.random().toString(36).slice(2, 10), name: '', emoji: '' }); draw(); $$('[data-n]', box).pop().focus(); };
    };
    draw();
    return () => list.filter(t => t.name.trim()).map(t => ({ id: t.id || '', name: t.name.trim(), emoji: (t.emoji || '').trim() }));
  };
})();
