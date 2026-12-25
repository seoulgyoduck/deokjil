/* ==========================================================
   community.js — 커뮤니티 화면
   글쓰기·수정(#/write, #/edit) · 회원 프로필(#/user) · 알림 · 쪽지 · 스크랩 · 출석체크 · 상점 · 등급
   방명록 · 문의·건의 · 운영정책 · 신고 창 · 내 정보의 커뮤니티 칸
   app.js 가 Community.init(ctx) 로 연결하고, 주소는 Community.route(p, a, b) 가 그려요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, A = window.API, K = window.Common;
  const { esc, fmtDate, fmtShort, renderBody, openWin, alertBox, confirmBox, askText, prepareImage } = K;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null;                       // app.js 가 넘겨 준 도구
  let pmap = new Map();               // 회원 id → { nick, role, points, title, nameColor }
  let dmDraft = '';                   // 장터에서 '쪽지로 문의하기'를 누르면 미리 채워 둘 글
  const ROUTES = ['write', 'edit', 'user', 'notifications', 'messages', 'bookmarks', 'checkin', 'shop', 'grades', 'guestbook', 'inquiry', 'policy'];
  const handles = p => ROUTES.includes(p);
  const me = () => A.me();
  const isMember = () => !!A.isMember && A.isMember();
  const isStaff = () => { const m = me(); return !!m && (m.role === 'admin' || m.role === 'author'); };
  const isAdmin = () => { const m = me(); return !!m && m.role === 'admin'; };
  const content = () => X.content;
  const boardOf = id => C.boards.find(b => b.id === id);
  const canWriteBoard = b => !!b && (!(b.staff || b.id === 'notice') || isStaff());
  const busy = async (btn, fn) => { if (btn) btn.disabled = true; try { return await fn(); } finally { if (btn) btn.disabled = false; } };
  const errLine = (el, e) => { const l = el.querySelector('.err-line'); if (l) l.textContent = '⚠ ' + (e && e.message || e); else alertBox(e.message || e, '오류', '⚠️'); };
  const REASON = { post: '글쓰기', comment: '댓글', checkin: '출석체크', shop: '상점', staff: '운영진', market: '장터', formation: '편성제보', qna: '질문 채택', exam: '덕력 검정' };

  /* ---------- 닉네임 꾸미기 (등급 아이콘 · 칭호 · 색) ---------- */
  async function loadProfiles() { try { pmap = await A.profileMap(); } catch (e) { pmap = new Map(); } return pmap; }
  function infoOf(id, nick) {
    const p = id && pmap.get(id);
    if (p) return p;
    for (const v of pmap.values()) if (v.nick === nick) return v;
    return null;
  }
  function gradeIcon(points) { const g = A.gradeOf(points); return g ? `<span class="cm-gr" title="${esc(g.name)} (Lv.${g.lv})">${g.icon}</span>` : ''; }
  function nickHtml(nick, id, opt) {
    opt = opt || {};
    const p = infoOf(id, nick);
    if (!nick) return '-';
    const role = p ? p.role : '';
    const mark = role === 'admin' ? '👑 ' : role === 'author' ? '✍ ' : '';
    const color = p && /^#[0-9a-f]{6}$/i.test(p.nameColor) ? ` style="color:${p.nameColor}"` : '';
    const cert = (window.Exam ? window.Exam.badge(id || (p && p.id)) : '') + (window.Stamp ? window.Stamp.badge(id || (p && p.id)) : '');
    const inner = `${p ? gradeIcon(p.exp) : ''}${mark}<b class="cm-nick"${color}>${esc(nick)}</b>${cert}${p && p.title && !opt.noTitle ? ` <span class="cm-title">${esc(p.title)}</span>` : ''}`;
    return opt.noLink || !p ? `<span class="cm-who" translate="no">${inner}</span>` : `<a class="cm-who" translate="no" href="#/user/${encodeURIComponent(nick)}">${inner}</a>`;
  }

  /* ---------- 로그인이 필요할 때 ---------- */
  function loginNeeded(title, why) {
    X.setAddr('', title);
    content().innerHTML = `<h2 class="page-title">${esc(title)}</h2><div class="panel raised" style="text-align:center;padding:24px">
      <p>🔒 ${esc(why || '로그인한 회원만 쓸 수 있어요.')}</p>
      <p style="margin-top:12px"><button class="btn primary" type="button" data-login>🔑 로그인</button> <button class="btn" type="button" data-signup>회원가입</button></p></div>`;
    $('[data-login]', content()).onclick = () => (A.pending && A.pending() ? window.Member.complete() : window.Member.open('login'));
    $('[data-signup]', content()).onclick = () => (A.pending && A.pending() ? window.Member.complete() : window.Member.open('signup'));
  }
  const guard = (title, why) => { if (isMember()) return true; loginNeeded(title, why); return false; };

  /* ---------- 신고 창 ---------- */
  function reportDialog(kind, id, label) {
    if (!isMember()) { window.Member.open('login'); return; }
    const w = openWin({ title: '🚨 신고하기', width: 380, html: `<form class="mb-form" style="padding:14px">
      <p class="mb-lead">${esc(label || '')}</p>
      <div class="field"><label for="rp-r">이유</label><select class="input" id="rp-r" name="reason">${(C.reportReasons || ['기타']).map(r => `<option>${esc(r)}</option>`).join('')}</select></div>
      <div class="field"><label for="rp-n">자세한 설명 <small>(선택)</small></label><textarea class="input" id="rp-n" name="note" maxlength="500" rows="3"></textarea></div>
      <div class="err-line" role="alert"></div>
      <div class="dlg-btns"><button class="btn primary" type="submit">신고</button><button class="btn" type="button" data-x>취소</button></div></form>` });
    const f = w.el.querySelector('form');
    f.querySelector('[data-x]').onclick = () => w.close();
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
      try { await A.contentReport(kind, id, f.reason.value, f.note.value); w.close(); alertBox('신고를 접수했어요. 운영진이 확인할게요.', '신고', '✅'); }
      catch (x) { errLine(f, x); }
    }); };
  }

  /* ---------- 글쓰기 · 수정 ---------- */
  const toLocalInput = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  async function viewWrite(board, editId) {
    if (!guard(editId ? '✏️ 글 수정' : '✏️ 글쓰기', '글은 로그인한 회원만 쓸 수 있어요.')) return;
    const m = me();
    if (m.suspendedUntil && new Date(m.suspendedUntil) > new Date()) {
      content().innerHTML = `<div class="msg err">⛔ 이용이 정지된 계정이에요. (${fmtDate(m.suspendedUntil)}까지)${m.suspendReason ? '<br>이유: ' + esc(m.suspendReason) : ''}</div>`; return;
    }
    const boards = C.boards.filter(canWriteBoard);
    let p = { board: canWriteBoard(boardOf(board)) ? board : (boards.find(b => !b.staff) || boards[0]).id, title: '', body: '', tags: [], pinned: false };
    if (editId) {
      p = await A.getPost(editId, false);
      if (!p) return X.notFound();
      if (!isAdmin() && p.authorId !== m.id) { content().innerHTML = '<div class="msg err">내가 쓴 글만 고칠 수 있어요.</div>'; return; }
    }
    const PX = window.PostExtras, linked = PX && editId ? await PX.linkedOf(editId) : null;
    const draftKey = 'deokjil_mdraft_' + (editId || 'new');
    if (!editId) { try { const d = JSON.parse(localStorage.getItem(draftKey) || 'null'); if (d && (d.title || d.body)) p = Object.assign(p, d); } catch (e) {} }
    X.buildTree('board:' + p.board);
    X.setAddr('', editId ? '글 수정' : '글쓰기');
    content().innerHTML = `
      <h2 class="page-title">${editId ? '✏️ 글 수정' : '✏️ 글쓰기'}</h2>
      <form id="ef">
        <div class="row" style="align-items:flex-end;flex-wrap:wrap">
          <div class="field" style="flex:1;min-width:150px"><label for="eb">게시판</label><select class="input" id="eb" name="board">${boards.map(b => `<option value="${esc(b.id)}"${b.id === p.board ? ' selected' : ''}>${b.icon} ${esc(b.name)}</option>`).join('')}</select></div>
          ${isStaff() ? `<div class="field"><label for="ep">⏰ 예약 발행 <small>(비우면 바로)</small></label><input class="input" type="datetime-local" id="ep" name="publishAt" value="${p.publishAt ? toLocalInput(p.publishAt) : ''}"></div>` : ''}
          ${isAdmin() ? `<div class="field"><label class="check"><input type="checkbox" name="pinned"${p.pinned ? ' checked' : ''}> 📌 상단 고정</label></div>` : ''}
        </div>
        <div class="field"><label for="et">제목</label><input class="input" id="et" name="title" maxlength="100" value="${esc(p.title)}" required></div>
        <div class="field"><label for="eg">태그 <small>(쉼표로 구분, 최대 8개)</small></label><input class="input" id="eg" name="tags" value="${esc((p.tags || []).join(', '))}" placeholder="예: 탑사기, 인천, 노선버스"></div>
        <div class="field ed-area"><label for="ec">내용</label>
          <div class="ed-tools">
            <button class="btn sm" type="button" data-t="bold"><b>B</b> 굵게</button><button class="btn sm" type="button" data-t="h2">제목</button><button class="btn sm" type="button" data-t="italic"><i>I</i></button><button class="btn sm" type="button" data-t="strike"><s>S</s></button><button class="btn sm" type="button" data-t="gyo" title="고른 글자를 서울교덕체로"><span class="f-gyo">교덕체</span></button><button class="btn sm" type="button" data-t="quote">❝ 인용</button><button class="btn sm" type="button" data-t="ul">• 목록</button><button class="btn sm" type="button" data-t="link">🔗 링크</button><button class="btn sm" type="button" data-t="table">▦ 표</button><button class="btn sm" type="button" data-t="hr">구분선</button>
            <button class="btn sm" type="button" data-t="upload">📤 사진 올리기</button><button class="btn sm" type="button" data-t="img">🖼 사진 주소</button><button class="btn sm" type="button" data-t="yt">▶ 유튜브</button><button class="btn sm" type="button" data-t="emo"><img class="emo" src="images/logo.png" alt=""></button>
            <button class="btn sm" type="button" id="pvBtn">👁 미리보기</button>
            <input type="file" id="fileIn" accept="image/*" multiple hidden> <small id="upMsg"></small></div>
          <textarea class="input" id="ec" name="body" required style="min-height:320px">${esc(p.body)}</textarea>
          <div class="preview-box sunken post-body" id="pv" hidden></div>
          <div class="hint">사진은 <b>📤 사진 올리기</b>, <b>붙여넣기(Ctrl+V)</b>, <b>끌어다 놓기</b>로 올려요 (한 장 5MB 이하, 자동으로 줄여 줘요). 사진·유튜브 주소를 한 줄에 붙여 넣기만 해도 돼요. 쓰는 법은 <a href="#/about">덕질역 소개</a>에 있어요.</div></div>
        ${PX ? PX.fieldsHtml(p, linked) : ''}
        ${window.QnA ? window.QnA.writeField() : ''}
        <div class="err-line" role="alert"></div>
        <div class="row"><button class="btn primary" type="submit">💾 ${editId ? '수정 저장' : '올리기'}</button><a class="btn" href="${editId ? '#/post/' + esc(editId) : '#/board/' + esc(p.board)}">취소</a>
          ${editId ? '' : '<small class="hint">제목·내용은 이 브라우저에 자동 임시저장돼요.</small>'}</div>
      </form>`;
    const f = $('#ef'), ta = f.body, upMsg = $('#upMsg'), fileIn = $('#fileIn');
    if (window.QnA) window.QnA.bindWrite(f, editId);
    const ins = (before, after = '', ph = '') => { const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || ph; ta.setRangeText(before + sel + after, s, e, 'end'); ta.focus(); ta.dispatchEvent(new Event('input')); };
    const lineIns = t => { const s = ta.selectionStart, pre = ta.value.slice(0, s), nl = pre === '' || pre.endsWith('\n') ? '' : '\n'; ta.setRangeText(nl + t, s, ta.selectionEnd, 'end'); ta.focus(); ta.dispatchEvent(new Event('input')); };
    let uploading = false;
    const uploadFiles = async files => {
      files = [...files].filter(x => /^image\//.test(x.type));
      if (!files.length || uploading) return;
      if (A.mode !== 'supabase') { await alertBox('데모 모드에서는 사진을 올릴 수 없어요. 사진 주소를 붙여 넣어 주세요.', '데모 모드', 'ℹ️'); return; }
      uploading = true; let ok = 0;
      try {
        for (let i = 0; i < files.length; i++) {
          upMsg.textContent = `업로드 중… (${i + 1}/${files.length})`;
          try { const url = await A.uploadImage(await prepareImage(files[i])); lineIns('\n[img 70%]' + url + '\n'); ok++; }
          catch (e) { await alertBox(`${files[i].name || '사진'}: ${e.message || '업로드에 실패했어요.'}`, '사진 올리기 실패', '⚠️'); }
        }
      } finally { uploading = false; upMsg.textContent = ok ? `✅ ${ok}장 올렸어요` : ''; }
    };
    fileIn.onchange = () => { uploadFiles(fileIn.files); fileIn.value = ''; };
    ta.addEventListener('paste', e => { const fs = [...(e.clipboardData && e.clipboardData.files || [])].filter(x => /^image\//.test(x.type)); if (fs.length) { e.preventDefault(); uploadFiles(fs); } });
    ta.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    ta.addEventListener('drop', e => { const fs = e.dataTransfer && e.dataTransfer.files; if (fs && fs.length) { e.preventDefault(); uploadFiles(fs); } });
    content().querySelectorAll('[data-t]').forEach(b => b.onclick = async () => {
      const t = b.dataset.t;
      if (t === 'upload') fileIn.click();
      else if (t === 'bold') ins('**', '**', '굵게');
      else if (t === 'h2') lineIns('## ');
      else if (t === 'italic') ins('*', '*', '기울임');
      else if (t === 'strike') ins('~~', '~~', '취소선');
      else if (t === 'gyo') ins('[교덕체]', '[/교덕체]', '글자');
      else if (t === 'quote') lineIns('> ');
      else if (t === 'ul') lineIns('- ');
      else if (t === 'link') { const u = await askText('링크 넣기', '주소 (https://…)'); if (u) ins('[', '](' + u + ')', '링크 글자'); }
      else if (t === 'table') lineIns('\n| 제목1 | 제목2 |\n|---|---|\n| 내용 | 내용 |\n');
      else if (t === 'hr') lineIns('\n---\n');
      else if (t === 'img') { const u = await askText('사진 넣기', '사진 주소 (https://…)'); if (u) lineIns('\n[img]' + u + '\n'); }
      else if (t === 'yt') { const u = await askText('유튜브 넣기', '유튜브 영상 주소'); if (u) lineIns('\n' + u + '\n'); }
      else if (t === 'emo') ins(':deokjil:', '', '');
    });
    const pv = $('#pv'), pvBtn = $('#pvBtn');
    pvBtn.onclick = () => { const on = pv.hidden; pv.hidden = !on; ta.hidden = on; pvBtn.textContent = on ? '✏ 편집으로' : '👁 미리보기'; if (on) pv.innerHTML = renderBody(ta.value) || '<div class="empty">내용이 비어 있어요</div>'; };
    if (!editId) f.addEventListener('input', () => { try { localStorage.setItem(draftKey, JSON.stringify({ board: f.board.value, title: f.title.value, body: f.body.value })); } catch (e) {} });
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
      f.querySelector('.err-line').textContent = '';
      const tags = [...new Set(f.tags.value.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean))].slice(0, 8);
      try {
        const d = { id: editId || undefined, board: f.board.value, title: f.title.value, body: f.body.value, tags, pinned: f.pinned ? f.pinned.checked : !!p.pinned };
        if (f.publishAt) d.publishAt = f.publishAt.value ? new Date(f.publishAt.value).toISOString() : null;
        if (f.license) d.license = f.license.value;
        const saved = await A.savePost(d);
        const note = PX ? await PX.afterSave(saved, f, linked) : '';
        if (window.QnA) await window.QnA.afterSave(saved, f);
        if (note) await alertBox(note, '사진 갤러리', '📸');
        try { localStorage.removeItem(draftKey); } catch (x) {}
        if (A.refresh) await A.refresh();
        location.hash = '#/post/' + encodeURIComponent(saved.id);
      } catch (x) { errLine(f, x); }
    }); };
    f.title.focus();
  }

  /* ---------- 회원 프로필 ---------- */
  function makeAvatar(file) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const S = 160, c = document.createElement('canvas'); c.width = c.height = S;
        const k = Math.max(S / img.width, S / img.height), w = img.width * k, h = img.height * k;
        c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h); URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 읽지 못했어요.')); };
      img.src = url;
    });
  }
  const avatarHtml = (pr, big) => pr.avatar ? `<img class="cm-av${big ? ' big' : ''}" src="${esc(pr.avatar)}" alt="">` : `<span class="cm-av${big ? ' big' : ''} none">${esc((pr.nick || '?').slice(0, 1))}</span>`;
  /* exp: 지금까지 모은 포인트(등급 기준), points: 지금 쓸 수 있는 포인트 */
  function gradeBar(exp, points) {
    exp = exp || 0;
    const g = A.gradeOf(exp), n = A.nextGrade(exp);
    const pct = n ? Math.round(((exp - g.min) / (n.min - g.min)) * 100) : 100;
    return `<div class="cm-gbar"><div class="cm-gtxt">${g.icon} <b>Lv.${g.lv} ${esc(g.name)}</b> · 누적 ${exp.toLocaleString()} P${points != null ? ` · 쓸 수 있는 포인트 <b>${(points || 0).toLocaleString()} P</b>` : ''}${n ? ` <small>(다음 ${n.icon} ${esc(n.name)}까지 ${(n.min - exp).toLocaleString()} P)</small>` : ' <small>(최고 등급!)</small>'}</div><div class="cm-meter"><i style="width:${pct}%"></i></div></div>`;
  }
  async function viewUser(nick) {
    await loadProfiles();
    const pr = await A.getProfile(nick);
    if (!pr) return X.notFound();
    X.buildTree(''); X.setAddr('', pr.nick + '님의 프로필');
    const m = me(), mine = !!m && m.id === pr.id;
    const blocked = m ? (await A.blockList()).includes(pr.id) : false;
    const posts = (await A.listPosts()).filter(p => p.authorId === pr.id || (!p.authorId && p.author === pr.nick));
    const susp = pr.suspendedUntil && new Date(pr.suspendedUntil) > new Date();
    content().innerHTML = `
      <div class="panel raised cm-prof">
        <div class="cm-av-wrap">${avatarHtml(pr, true)}</div>
        <div class="cm-prof-main">
          <h2 class="cm-prof-nick">${nickHtml(pr.nick, pr.id, { noLink: true })}</h2>
          ${gradeBar(pr.exp, mine ? pr.points : null)}
          <div class="cm-stats"><span>📝 글 <b>${pr.stats.posts || 0}</b></span><span>💬 댓글 <b>${pr.stats.comments || 0}</b></span><span>📅 출석 <b>${pr.stats.checkins || 0}</b>일</span><span>🚉 가입 ${fmtShort(pr.joined)}</span></div>
          ${susp ? `<div class="msg err" style="margin-top:8px">⛔ 이용 정지 중 (${fmtDate(pr.suspendedUntil)}까지)</div>` : ''}
          <div class="row" style="margin-top:10px;flex-wrap:wrap">
            ${mine ? `<label class="btn sm">📷 사진 바꾸기<input type="file" id="avIn" accept="image/*" hidden></label>${pr.avatar ? '<button class="btn sm" type="button" id="avDel">사진 지우기</button>' : ''}<a class="btn sm" href="#/me">⚙ 내 정보</a>`
              : `<button class="btn sm primary" type="button" id="dmBtn">✉ 쪽지 보내기</button><button class="btn sm" type="button" id="blkBtn">${blocked ? '🔓 차단 풀기' : '🚫 차단'}</button><button class="btn sm" type="button" id="repBtn">🚨 신고</button>`}
            ${isAdmin() && !mine ? `<a class="btn sm" href="admin.html#/members">🛠 관리</a>` : ''}
          </div>
        </div>
      </div>
      <div class="sub-title"><span>📄 자기소개</span>${mine ? '<a href="javascript:void 0" id="bioEdit" role="button">✏ 고치기</a>' : ''}</div>
      <div class="panel raised post-body" id="bioBox">${pr.bio ? renderBody(pr.bio) : `<div class="empty">${mine ? '자기소개를 써 보세요. 좋아하는 노선, 자주 타는 열차…' : '아직 자기소개가 없어요.'}</div>`}</div>
      <div class="sub-title"><span>📝 쓴 글 ${posts.length}</span></div>
      ${X.postsTable(posts, posts.length, true)}`;
    if (mine) {
      $('#avIn').onchange = async e => { const fl = e.target.files[0]; if (!fl) return; try { await A.saveAvatar(await makeAvatar(fl)); X.route(); } catch (x) { alertBox(x.message, '오류', '⚠️'); } };
      const ad = $('#avDel'); if (ad) ad.onclick = async () => { try { await A.clearAvatar(); X.route(); } catch (x) { alertBox(x.message, '오류', '⚠️'); } };
      $('#bioEdit').onclick = () => {
        const box = $('#bioBox');
        box.classList.remove('post-body');
        box.innerHTML = `<form class="mb-form"><textarea class="input" name="bio" maxlength="3000" style="min-height:200px">${esc(pr.bio)}</textarea>
          <div class="hint">글쓰기와 같은 꾸미기(굵게·제목·사진 주소 등)를 쓸 수 있어요. 3000자까지.</div><div class="err-line" role="alert"></div>
          <div class="row"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-x>취소</button></div></form>`;
        const f = box.querySelector('form'); f.bio.focus();
        f.querySelector('[data-x]').onclick = () => X.route();
        f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => { try { await A.saveBio(f.bio.value); X.route(); } catch (x) { errLine(f, x); } }); };
      };
    } else {
      $('#dmBtn').onclick = () => { if (!isMember()) return window.Member.open('login'); location.hash = '#/messages/' + encodeURIComponent(pr.nick); };
      $('#blkBtn').onclick = async () => {
        if (!isMember()) return window.Member.open('login');
        try {
          if (blocked) await A.blockDel(pr.id);
          else { if (!(await confirmBox(`${pr.nick}님을 차단할까요?\n이 회원의 글·댓글이 안 보이고, 나에게 쪽지를 보낼 수 없어요.`, '차단', '차단', '취소'))) return; await A.blockAdd(pr.id); }
          X.route();
        } catch (x) { alertBox(x.message, '오류', '⚠️'); }
      };
      $('#repBtn').onclick = () => reportDialog('user', pr.id, `회원 ${pr.nick}님을 신고해요.`);
    }
  }

  /* ---------- 알림 ---------- */
  const KIND = { comment: '💬', reply: '↪', dm: '✉', inquiry: '📮', system: '📢', market: '🛒', train: '🚄', qna: '✅' };
  async function viewNotifications() {
    if (!guard('🔔 알림')) return;
    X.buildTree(''); X.setAddr('', '알림');
    const [list, prefs] = await Promise.all([A.notifList(), A.notifPrefsGet()]);
    content().innerHTML = `<h2 class="page-title">🔔 알림</h2>
      <div class="row" style="margin-bottom:10px"><button class="btn sm" type="button" id="nAll">✓ 모두 읽음</button><button class="btn sm" type="button" id="nClr">🗑 모두 지우기</button></div>
      ${list.length ? `<div class="cm-list">${list.map(n => `<a class="cm-item${n.read ? '' : ' new'}" href="${esc(n.link || '#/notifications')}" data-id="${esc(n.id)}">
        <span class="cm-ic">${KIND[n.kind] || '🔔'}</span><span class="cm-txt"><b>${esc(n.actor)}</b> ${n.kind === 'comment' ? '님이 댓글을 달았어요' : n.kind === 'reply' ? '님이 답글을 달았어요' : n.kind === 'dm' ? '님이 쪽지를 보냈어요' : ''}<br><small>${esc(n.text)}</small></span><span class="cm-date">${fmtDate(n.created)}</span></a>`).join('')}</div>`
        : '<div class="empty">새 알림이 없어요.</div>'}
      <div class="sub-title"><span>⚙ 알림 받을 것</span></div>
      <form class="panel raised" id="nPref">${[['comment', '내 글에 달린 댓글'], ['reply', '내 댓글에 달린 답글'], ['dm', '쪽지'], ['inquiry', '문의 답변'], ['market', '장터 소식'], ['qna', '답변 채택']].map(([k, t]) => `<label class="check" style="margin-right:14px"><input type="checkbox" name="${k}"${prefs[k] !== false ? ' checked' : ''}> ${t}</label>`).join('')}</form>`;
    $('#nAll').onclick = async () => { await A.notifRead(); X.route(); X.refreshBadges(); };
    $('#nClr').onclick = async () => { if (await confirmBox('알림을 모두 지울까요?', '알림')) { await A.notifClear(); X.route(); X.refreshBadges(); } };
    content().querySelectorAll('.cm-item').forEach(a => a.addEventListener('click', () => { A.notifRead(isNaN(+a.dataset.id) ? a.dataset.id : +a.dataset.id).then(X.refreshBadges).catch(() => {}); }));
    const pf = $('#nPref');
    pf.onchange = async () => { const o = {}; pf.querySelectorAll('input').forEach(i => { o[i.name] = i.checked; }); try { await A.notifPrefsSet(o); } catch (x) { alertBox(x.message, '오류', '⚠️'); } };
  }

  /* ---------- 쪽지 ---------- */
  async function viewMessages(other) {
    if (!guard('✉ 쪽지')) return;
    X.buildTree(''); X.setAddr('', '쪽지');
    await loadProfiles();
    const all = await A.dmAll();
    const threads = new Map();
    all.forEach(d => { const t = threads.get(d.other) || { nick: d.other, id: d.otherId, last: null, unread: 0 }; t.last = d; if (!d.mine && !d.readAt) t.unread++; threads.set(d.other, t); });
    const list = [...threads.values()].sort((a, b) => new Date(b.last.created) - new Date(a.last.created));
    if (!other) {
      content().innerHTML = `<h2 class="page-title">✉ 쪽지</h2>
        <form class="row" id="dmNew" style="margin-bottom:12px"><input class="input" name="nick" placeholder="받는 사람 닉네임" maxlength="10" style="max-width:220px" required><button class="btn primary" type="submit">새 쪽지</button></form>
        ${list.length ? `<div class="cm-list">${list.map(t => `<a class="cm-item${t.unread ? ' new' : ''}" href="#/messages/${encodeURIComponent(t.nick)}"><span class="cm-ic">✉</span><span class="cm-txt">${nickHtml(t.nick, t.id, { noLink: true })}${t.unread ? ` <span class="cm-badge">${t.unread}</span>` : ''}<br><small>${t.last.mine ? '나: ' : ''}${esc(t.last.body.slice(0, 60))}</small></span><span class="cm-date">${fmtDate(t.last.created)}</span></a>`).join('')}</div>`
          : '<div class="empty">주고받은 쪽지가 없어요. 회원 프로필에서 <b>✉ 쪽지 보내기</b>를 눌러도 돼요.</div>'}`;
      $('#dmNew').onsubmit = e => { e.preventDefault(); location.hash = '#/messages/' + encodeURIComponent(e.target.nick.value.trim()); };
      return;
    }
    const msgs = all.filter(d => d.other.toLowerCase() === other.toLowerCase());
    const oid = (msgs[0] && msgs[0].otherId) || (infoOf(null, other) ? [...pmap.entries()].find(([, v]) => v.nick === other)[0] : null);
    if (oid && msgs.some(d => !d.mine && !d.readAt)) { try { await A.dmRead(oid); X.refreshBadges(); } catch (e) {} }
    content().innerHTML = `<h2 class="page-title">✉ ${nickHtml(other, oid, { noLink: false })}님과의 쪽지</h2>
      <a class="btn sm" href="#/messages">← 쪽지함</a>
      <div class="cm-chat" id="chat">${msgs.length ? msgs.map(d => `<div class="cm-msg${d.mine ? ' me' : ''}" data-id="${esc(d.id)}"><div class="cm-bub">${esc(d.body).replace(/\n/g, '<br>')}</div><small>${fmtDate(d.created)}${d.mine && d.readAt ? ' · 읽음' : ''} <a href="javascript:void 0" data-del role="button">지우기</a></small></div>`).join('') : '<div class="empty">첫 쪽지를 보내 보세요.</div>'}</div>
      <form class="cmt-form raised" id="dmForm"><textarea class="input" name="body" maxlength="1000" placeholder="${esc(other)}님에게 보낼 쪽지" required></textarea>
        <div class="err-line" role="alert"></div><div class="row"><small class="hint">Enter로 보내고, Shift+Enter로 줄을 바꿔요.</small><button class="btn primary sm" type="submit">보내기</button></div></form>`;
    const chat = $('#chat'); chat.scrollTop = chat.scrollHeight;
    const f = $('#dmForm');
    if (dmDraft) { f.body.value = dmDraft; dmDraft = ''; }
    f.body.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } });
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => { try { await A.dmSend(other, f.body.value); X.route(); } catch (x) { errLine(f, x); } }); };
    chat.querySelectorAll('[data-del]').forEach(a => a.onclick = async () => {
      if (!(await confirmBox('이 쪽지를 내 쪽지함에서 지울까요?', '쪽지 지우기'))) return;
      const id = a.closest('.cm-msg').dataset.id; try { await A.dmDelete(isNaN(+id) ? id : +id); X.route(); } catch (x) { alertBox(x.message, '오류', '⚠️'); }
    });
    f.body.focus();
  }

  /* ---------- 스크랩 ---------- */
  async function viewBookmarks() {
    if (!guard('🔖 스크랩')) return;
    X.buildTree(''); X.setAddr('', '스크랩');
    const [ids, posts] = await Promise.all([A.bookmarkIds(), A.listPosts()]);
    const list = ids.map(id => posts.find(p => String(p.id) === String(id))).filter(Boolean);
    content().innerHTML = `<h2 class="page-title">🔖 스크랩한 글</h2><p class="hint">글 아래 <b>🔖 스크랩</b> 버튼으로 모아 둔 글이에요. 나만 볼 수 있어요.</p>${X.postsTable(list, list.length, true)}`;
  }

  /* ---------- 출석체크 ---------- */
  async function viewCheckin() {
    if (!guard('📅 출석체크')) return;
    X.buildTree('checkin'); X.setAddr('', '출석체크');
    const st = await A.checkInStatus();
    const now = new Date(Date.now() + 9 * 36e5), y = now.getUTCFullYear(), mo = now.getUTCMonth();
    const first = new Date(Date.UTC(y, mo, 1)).getUTCDay(), days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    const done = new Set(st.days), today = now.toISOString().slice(0, 10);
    const cells = Array.from({ length: first }, () => '<i></i>').concat(Array.from({ length: days }, (_, i) => {
      const d = `${y}-${String(mo + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
      return `<i class="${done.has(d) ? 'on' : ''}${d === today ? ' today' : ''}">${i + 1}${done.has(d) ? '<b>🎫</b>' : ''}</i>`;
    }));
    const next = st.streak + (st.done ? 0 : 1);
    content().innerHTML = `<h2 class="page-title">📅 출석체크</h2>
      <div class="panel raised" style="text-align:center">
        <p>연속 출석 <b style="font-size:1.4em">${st.streak}</b>일 · 이번 달 <b>${st.days.filter(d => d.slice(0, 7) === today.slice(0, 7)).length}</b>일</p>
        <p class="hint">하루 5P, 연속 출석하면 하루마다 +1P(최대 +5P), 7일마다 보너스 +20P!</p>
        <button class="btn primary" type="button" id="ckBtn"${st.done ? ' disabled' : ''}>${st.done ? '✅ 오늘 출석 완료' : `🎫 출석하기 (+${5 + Math.min(next - 1, 5) + (next % 7 === 0 ? 20 : 0)}P)`}</button>
      </div>
      <div class="sub-title"><span>🗓 ${y}년 ${mo + 1}월</span></div>
      <div class="cm-cal"><b>일</b><b>월</b><b>화</b><b>수</b><b>목</b><b>금</b><b>토</b>${cells.join('')}</div>`;
    const b = $('#ckBtn');
    if (!st.done) b.onclick = () => busy(b, async () => {
      try { const r = await A.checkIn(); await alertBox(r.already ? '오늘은 이미 출석했어요.' : `출석 완료! +${r.points}P (연속 ${r.streak}일)`, '출석체크', '🎫'); X.refreshUser(); X.route(); }
      catch (x) { alertBox(x.message, '오류', '⚠️'); }
    });
  }

  /* ---------- 상점 ---------- */
  async function viewShop() {
    X.buildTree('shop'); X.setAddr('', '상점');
    const { points, items } = await A.listShop();
    const m = me();
    const card = it => `<div class="cm-shop raised${it.equipped ? ' on' : ''}">
      <b>${esc(it.name)}</b><small>${esc(it.desc)}</small>
      <div class="cm-prev">${it.kind === 'color' ? `<b style="color:${esc(it.value)}">${esc(m && m.nick || '닉네임')}</b>` : `<span class="cm-title">${esc(it.value)}</span>`}</div>
      <div class="row">${it.owned ? (it.equipped ? `<button class="btn sm" type="button" data-off="${it.kind}">빼기</button>` : `<button class="btn sm primary" type="button" data-eq="${esc(it.id)}">쓰기</button>`) : `<button class="btn sm primary" type="button" data-buy="${esc(it.id)}">${it.price.toLocaleString()} P 사기</button>`}</div></div>`;
    content().innerHTML = `<h2 class="page-title">🛍 상점</h2>
      <div class="panel raised">${isMember() ? `내 포인트 <b>${points.toLocaleString()} P</b> · <a href="#/grades">포인트 모으는 법</a>` : '🔒 로그인하면 포인트로 칭호와 닉네임 색을 살 수 있어요.'}</div>
      <div class="sub-title"><span>🏷 칭호</span></div><div class="cm-shops">${items.filter(i => i.kind === 'title').map(card).join('')}</div>
      <div class="sub-title"><span>🎨 닉네임 색</span></div><div class="cm-shops">${items.filter(i => i.kind === 'color').map(card).join('')}</div>`;
    const need = () => { if (!isMember()) { window.Member.open('login'); return false; } return true; };
    content().querySelectorAll('[data-buy]').forEach(b => b.onclick = () => need() && busy(b, async () => {
      const it = items.find(i => i.id === b.dataset.buy);
      if (!(await confirmBox(`'${it.name}'을(를) ${it.price}P에 살까요?`, '상점', '사기', '취소'))) return;
      try { await A.buyItem(it.id); await A.equipItem(it.id); X.refreshUser(); X.route(); } catch (x) { alertBox(x.message, '구매 실패', '⚠️'); }
    }));
    content().querySelectorAll('[data-eq]').forEach(b => b.onclick = () => need() && busy(b, async () => { try { await A.equipItem(b.dataset.eq); X.route(); } catch (x) { alertBox(x.message, '오류', '⚠️'); } }));
    content().querySelectorAll('[data-off]').forEach(b => b.onclick = () => need() && busy(b, async () => { try { await A.clearTitle(b.dataset.off); X.route(); } catch (x) { alertBox(x.message, '오류', '⚠️'); } }));
  }

  /* ---------- 등급 · 포인트 ---------- */
  async function viewGrades() {
    X.buildTree('grades'); X.setAddr('', '등급 안내');
    const m = me();
    let log = [];
    if (isMember()) { try { log = await A.pointLog(30); } catch (e) {} }
    content().innerHTML = `<h2 class="page-title">🎖 등급 · 포인트</h2>
      ${isMember() ? `<div class="panel raised">${gradeBar(m.exp, m.points)}</div>` : ''}
      <div class="sub-title"><span>🪜 등급</span></div>
      <table class="tbl"><thead><tr><th style="width:60px">등급</th><th>이름</th><th style="width:120px">누적 포인트</th></tr></thead><tbody>${A.grades().map(g => `<tr><td class="c">Lv.${g.lv}</td><td>${g.icon} ${esc(g.name)}</td><td class="c">${g.min.toLocaleString()} P</td></tr>`).join('')}</tbody></table>
      <div class="sub-title"><span>💰 포인트 모으는 법</span></div>
      <div class="panel sunken"><p>• 글쓰기 +10P (하루 5번까지)</p><p>• 댓글 +2P (하루 20번까지)</p><p>• 출석체크 하루 5P + 연속 보너스 (<a href="#/checkin">출석하러 가기</a>)</p><p>• 모은 포인트로 <a href="#/shop">상점</a>에서 칭호와 닉네임 색을 살 수 있어요. 등급은 <b>지금까지 모은 포인트(누적)</b> 기준이라, 상점에서 써도 등급은 내려가지 않아요.</p></div>
      ${log.length ? `<div class="sub-title"><span>🧾 최근 포인트 내역</span></div><table class="tbl"><tbody>${log.map(l => `<tr><td style="width:140px">${fmtDate(l.created)}</td><td>${esc(REASON[l.reason] || l.reason)}${l.reason === 'staff' && l.ref ? ' · ' + esc(l.ref) : ''}</td><td class="c" style="width:80px;color:${l.delta > 0 ? 'var(--blue)' : '#e5484d'}">${l.delta > 0 ? '+' : ''}${l.delta}</td></tr>`).join('')}</tbody></table>` : ''}`;
  }

  /* ---------- 방명록 ---------- */
  async function viewGuestbook() {
    X.buildTree('guestbook'); X.setAddr('', '방명록');
    content().innerHTML = `<h2 class="page-title">📖 방명록</h2><p class="hint">덕질역에 다녀간 흔적을 남겨 주세요. (로그인한 회원만 쓸 수 있어요)</p><div id="cbox"></div>`;
    await loadProfiles();
    await X.mountComments($('#cbox'), 'guestbook', { guest: true });
  }

  /* ---------- 문의 · 건의 ---------- */
  async function viewInquiry() {
    if (!guard('📮 문의·건의')) return;
    X.buildTree('inquiry'); X.setAddr('', '문의·건의');
    const list = await A.inqMine();
    const ST = { open: '⏳ 답변 대기', answered: '✅ 답변 완료', closed: '📁 닫힘' };
    content().innerHTML = `<h2 class="page-title">📮 문의·건의</h2>
      <form class="panel raised mb-form" id="inqF">
        <div class="row" style="flex-wrap:wrap"><div class="field" style="width:140px"><label for="iq-c">종류</label><select class="input" id="iq-c" name="category">${(C.inquiryCategories || ['문의']).map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
        <div class="field" style="flex:1;min-width:180px"><label for="iq-t">제목</label><input class="input" id="iq-t" name="title" maxlength="60" required></div></div>
        <div class="field"><label for="iq-b">내용</label><textarea class="input" id="iq-b" name="body" maxlength="3000" rows="5" required></textarea></div>
        <div class="hint">운영진만 볼 수 있어요. 답변이 달리면 🔔 알림으로 알려 드려요. (하루 5개까지)</div>
        <div class="err-line" role="alert"></div><button class="btn primary" type="submit">보내기</button></form>
      <div class="sub-title"><span>🗂 내 문의</span></div>
      ${list.length ? list.map(q => `<div class="panel raised"><div class="row" style="justify-content:space-between"><b>[${esc(q.category)}] ${esc(q.title)}</b><small>${ST[q.status] || q.status} · ${fmtDate(q.created)}</small></div>
        <div style="white-space:pre-wrap;margin-top:6px">${esc(q.body)}</div>
        ${q.reply ? `<div class="panel sunken" style="margin-top:8px"><b>💬 운영진 답변</b> <small>${fmtDate(q.replied)}</small><div style="white-space:pre-wrap">${esc(q.reply)}</div></div>` : ''}</div>`).join('') : '<div class="empty">보낸 문의가 없어요.</div>'}`;
    const f = $('#inqF');
    f.onsubmit = e => { e.preventDefault(); busy(f.querySelector('[type=submit]'), async () => {
      try { await A.inqSubmit({ category: f.category.value, title: f.title.value, body: f.body.value }); await alertBox('문의를 보냈어요. 답변이 달리면 알림으로 알려 드릴게요.', '문의', '📮'); X.route(); }
      catch (x) { errLine(f, x); }
    }); };
  }

  /* ---------- 운영정책 ---------- */
  function viewPolicy() {
    X.buildTree(''); X.setAddr('', '운영정책');
    content().innerHTML = `<h2 class="page-title">📜 덕질역 운영정책</h2>
      <div class="panel raised post-body">
        <h2>1. 함께 쓰는 곳이에요</h2>
        <p>덕질역은 버스·철도를 좋아하는 사람들이 함께 쓰는 커뮤니티예요. 가입한 회원은 누구나 글·댓글을 쓰고, 공감하고, 쪽지를 주고받을 수 있어요. 공지사항은 운영진만 써요.</p>
        <h2>2. 이런 글은 안 돼요</h2>
        <ul><li>욕설·비하·혐오 표현, 특정인을 괴롭히는 글</li><li>광고·스팸·도배, 같은 글 반복</li><li>다른 사람의 개인정보(얼굴, 연락처, 주소 등)를 허락 없이 올리는 글</li>
        <li>선로·차량기지 무단 출입, 운행 방해 등 위험하거나 불법인 출사를 자랑하거나 권하는 글</li><li>남의 사진·글을 출처 없이 옮긴 글</li><li>장터에서 사기, 거래 금지 물품(승차권 위조품, 철도 부품 무단 반출품 등)</li></ul>
        <h2>3. 운영진이 하는 일</h2>
        <p>신고가 들어오거나 규칙을 어긴 글·댓글은 지울 수 있어요. 여러 번 어기면 기간을 정해 <b>이용 정지</b>(글·댓글·쪽지·공감을 못 해요)를 해요. 정지되면 알림으로 이유를 알려 드려요.</p>
        <h2>4. 신고와 문의</h2>
        <p>문제가 있는 글·댓글·회원은 <b>🚨 신고</b> 버튼으로 알려 주세요. 신고한 사람은 공개되지 않아요. 그 밖의 의견은 <a href="#/inquiry">문의·건의</a>로 보내 주세요.</p>
        <h2>5. 포인트와 등급</h2>
        <p>글·댓글·출석으로 포인트를 모으고 등급이 올라가요. 포인트를 노린 도배는 포인트 회수와 정지 대상이에요. 자세한 건 <a href="#/grades">등급 안내</a>를 보세요.</p>
        <h2>6. 개인정보</h2>
        <p>개인정보는 <a href="privacy.html">개인정보처리방침</a>에 따라 다뤄요. 회원 탈퇴는 <a href="#/me">내 정보</a>에서 할 수 있어요.</p>
      </div>`;
  }

  /* ---------- 내 정보(#/me)에 붙는 커뮤니티 칸 ---------- */
  async function mePanel(host) {
    const m = me(); if (!m || !host) return;
    const [cnt, blocked] = await Promise.all([A.unreadCounts().catch(() => ({ notif: 0, dm: 0 })), A.blockedProfiles().catch(() => [])]);
    host.innerHTML = `<div class="panel raised">${gradeBar(m.exp, m.points)}${m.title ? `<div style="margin-top:6px">칭호 <span class="cm-title">${esc(m.title)}</span></div>` : ''}</div>
      <div class="board-grid">
        <a class="bcard raised" href="#/user/${encodeURIComponent(m.nick)}"><b>🪪 내 프로필</b><small>사진·자기소개·쓴 글</small></a>
        <a class="bcard raised" href="#/notifications"><b>🔔 알림${cnt.notif ? ` (${cnt.notif})` : ''}</b><small>댓글·답글·답변 소식</small></a>
        <a class="bcard raised" href="#/messages"><b>✉ 쪽지${cnt.dm ? ` (${cnt.dm})` : ''}</b><small>회원끼리 주고받기</small></a>
        <a class="bcard raised" href="#/bookmarks"><b>🔖 스크랩</b><small>모아 둔 글</small></a>
        <a class="bcard raised" href="#/checkin"><b>📅 출석체크</b><small>매일 포인트</small></a>
        <a class="bcard raised" href="#/shop"><b>🛍 상점</b><small>칭호·닉네임 색</small></a>
        <a class="bcard raised" href="#/inquiry"><b>📮 문의·건의</b><small>운영진에게</small></a>
        <a class="bcard raised" href="#/grades"><b>🎖 등급·포인트</b><small>포인트 내역</small></a>
      </div>
      <div class="sub-title"><span>🚫 차단한 회원</span></div>
      ${blocked.length ? `<div>${blocked.map(b => `<span class="chip">${esc(b.nick)} <a href="javascript:void 0" role="button" data-unblock="${esc(b.id)}">✕</a></span>`).join(' ')}</div>` : '<div class="hint">차단한 회원이 없어요.</div>'}`;
    host.querySelectorAll('[data-unblock]').forEach(a => a.onclick = async () => { try { await A.blockDel(a.dataset.unblock); mePanel(host); } catch (x) { alertBox(x.message, '오류', '⚠️'); } });
  }

  /* ---------- 라우터 ---------- */
  async function route(p, a, b) {
    if (p === 'write') return viewWrite(a, null);
    if (p === 'edit') return viewWrite(null, a);
    if (p === 'user') return viewUser(a);
    if (p === 'notifications') return viewNotifications();
    if (p === 'messages') return viewMessages(a);
    if (p === 'bookmarks') return viewBookmarks();
    if (p === 'checkin') return viewCheckin();
    if (p === 'shop') return viewShop();
    if (p === 'grades') return viewGrades();
    if (p === 'guestbook') return viewGuestbook();
    if (p === 'inquiry') return viewInquiry();
    if (p === 'policy') return viewPolicy();
  }

  window.Community = { init: ctx => { X = ctx; }, setDmDraft: t => { dmDraft = String(t || ''); }, handles, route, nickHtml, loadProfiles, reportDialog, mePanel, canWriteBoard, avatarHtml };
})();
