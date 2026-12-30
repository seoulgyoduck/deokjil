/* ==========================================================
   app.js — 덕질역 공개 사이트
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, A = window.API;
  const $ = (s, r = document) => r.querySelector(s);
  const { emoji, esc, fmtDate, fmtShort, renderBody, openWin, alertBox, confirmBox } = window.Common;

  let me = null, settings = {}, visit = { today: 0, total: 0 };
  const content = $('#content');
  const boardOf = id => C.boards.find(b => b.id === id);
  /* 게시판을 카테고리별로 묶어요 (카테고리 없는 게시판이 먼저) */
  function groupedBoards() {
    const cats = C.categories || [];
    const groups = [{ cat: null, boards: C.boards.filter(b => !cats.some(c => c.id === b.cat)) }];
    cats.forEach(c => groups.push({ cat: c, boards: C.boards.filter(b => b.cat === c.id) }));
    return groups.filter(g => g.boards.length);
  }
  const sortPinned = l => [...l].sort((a, b) => (b.pinned - a.pinned) || (new Date(b.created) - new Date(a.created)));
  const isAdmin = () => !!me && me.role === 'admin';
  const isMember = () => !!A.isMember && A.isMember();
  const canEdit = p => isAdmin() || (!!me && !!p.authorId && p.authorId === me.id);
  const nickH = (nick, id, o) => window.Community ? window.Community.nickHtml(nick, id, o) : esc(nick);
  const roleMark = r => r === 'admin' ? '👑 ' : r === 'author' ? '✍ ' : '';
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
  const QUOTES = [
    '버스는 창가 맨 뒷자리가 진리.', '환승은 기다림이 아니라 설렘이다.', '막차를 놓친 날이 가장 오래 기억에 남는다.',
    '노선도를 보면 아직 안 가 본 길이 보인다.', '좋은 출사는 새벽 첫차에서 시작된다.', '배차 간격이 길수록 정류장 풍경이 또렷해진다.',
    '역 이름을 외우는 건 취미이자 특기.', '비 오는 날 차창 빗방울도 훌륭한 피사체.', '종점까지 가 본 사람만 아는 풍경이 있다.',
    '열차 소리는 어느 음악보다 마음이 편하다.'
  ];

  function errBox(e) { return `<div class="msg err">😵 문제가 생겼어요: ${esc(e && e.message || e)}</div>`; }
  function setAddr(path, title) {
    document.title = (title ? title + ' - ' : '') + C.name;
  }
  function setStatus() {}   /* 상태 표시줄은 없앴어요 */

  /* ---------- 왼쪽 트리 ---------- */
  /* 왼쪽 메뉴: 게시판은 카테고리별로 접고 펼 수 있고(이 브라우저에 기억), 나머지 기능은 아이콘 바로가기 칸으로 */
  const FOLD_KEY = 'deokjil_tree_fold';
  const folded = () => { try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY) || '[]')); } catch (e) { return new Set(); } };
  /* 디스코드 마스코트(Clyde) 얼굴을 픽셀로 그린 아이콘 */
  const DISCORD_PX = '<svg class="dc-px" viewBox="0 0 14 11" width="1.3em" height="1.02em" aria-hidden="true" shape-rendering="crispEdges"><path fill="#5865F2" d="M2 0h3v1h-3zM9 0h3v1h-3zM1 1h12v1h-12zM1 2h12v1h-12zM0 3h14v1h-14zM0 4h3v1h-3zM5 4h4v1h-4zM11 4h3v1h-3zM0 5h3v1h-3zM5 5h4v1h-4zM11 5h3v1h-3zM0 6h14v1h-14zM0 7h14v1h-14zM0 8h14v1h-14zM1 9h3v1h-3zM10 9h3v1h-3zM2 10h1v1h-1zM11 10h1v1h-1z"/></svg>';
  const QUICK = [
    ['#/trip', '🧭', '길찾기', 'trip'], ['#/jp', '🇯🇵', '일본 전철', 'jp'], ['#/air', '✈️', '항공', 'air'], ['#/card', '💳', '교통카드 잔액', 'card'], ['#/app', '📲', '앱 설치', 'app'], ['#/bus', '🚌', '수도권 버스', 'bus'], ['#/metro', '🚇', '지하철 실시간', 'metro'], ['#/metro/map', '🗺', '전철 노선도', 'metromap'], ['#/formation', '🚃', '편성정보', 'formation'], ['#/train', '🚄', '덕질호 승차권', 'train'], ['#/send', '⚡', '덕질전송', 'send'], ['#/todo', '✅', '할 일', 'todo'], ['#/alarm', '⏰', '발차 알람', 'alarm'], ['#/discord', '🛡', '디스코드 관리', 'discord'], ['#/stamp', '🚉', '스탬프 랠리', 'stamp'], ['#/exam', '🎓', '덕력 검정', 'exam'], ['#/bti', '🧬', '철BTI', 'bti'], ['#/guestbook', '📖', '방명록', 'guestbook'], ['#/market', '🛒', '장터', 'market'], ['#/checkin', '📅', '출석', 'checkin'],
    ['#/shop', '🛍', '상점', 'shop'], ['#/grades', '🎖', '등급', 'grades'], ['#/mymap', '🗺', '노선도', 'mymap'],
    ['#/tools', '🧰', '덕후 도구', 'tools'], ['#/showcase', '📸', '사진 갤러리', 'showcase'],
    ['#/games', '🎮', '게임', 'games'], ['#/links', '🌐', '링크', 'links'], ['#/about', 'ℹ️', '소개', 'about'],
    ['#/inquiry', '📮', '문의', 'inquiry'], ['#/policy', '📜', '운영정책', 'policy'], ['discord', DISCORD_PX, '디스코드', '']
  ];
  function buildTree(active) {
    const link = x => `<a class="ti${x.k === active ? ' on' : ''}" href="${x.h}"><span>${x.i}</span> ${esc(x.t)}</a>`;
    const bl = b => link({ h: '#/board/' + b.id, i: b.icon, t: b.name, k: 'board:' + b.id });
    const fold = folded();
    const tree = $('#tree');
    tree.innerHTML = link({ h: '#/', i: '<img class="emo" src="images/logo.png" alt="">', t: C.name, k: 'home' })
      + `<a class="ti ti-write${active === 'write' ? ' on' : ''}" href="#/write">✏️ 글쓰기</a>`
      + groupedBoards().map(g => {
        if (!g.cat) return g.boards.map(bl).join('');
        const here = g.boards.some(b => 'board:' + b.id === active), shut = fold.has(g.cat.id) && !here;
        return `<button class="ti-cat ti-fold" type="button" data-fold="${esc(g.cat.id)}" aria-expanded="${!shut}">${esc(g.cat.name)}<i aria-hidden="true">${shut ? '▸' : '▾'}</i></button>`
          + `<div class="ti-grp"${shut ? ' hidden' : ''}>${g.boards.map(bl).join('')}</div>`;
      }).join('')
      + '<div class="ti-cat ti-qh">바로가기</div>'
      + `<div class="ti-grid">${QUICK.filter(([h]) => h !== 'discord' || C.discord).map(([h, i, t, k]) => h === 'discord'
        ? `<a class="ti ti-tile ti-discord" href="${esc(C.discord)}" target="_blank" rel="noopener noreferrer" title="덕질역 공식 디스코드 (지철덕과 서울교덕의 공식 팬서버)"><b>${i}</b><span>${esc(t)}</span></a>`
        : `<a class="ti ti-tile${k === active ? ' on' : ''}" href="${h}" title="${esc(t)}"><b>${i}</b><span>${esc(t)}</span></a>`).join('')}</div>`;
    tree.querySelectorAll('[data-fold]').forEach(bt => bt.onclick = () => {
      const id = bt.dataset.fold, f = folded(), grp = bt.nextElementSibling, shut = !grp.hidden;
      grp.hidden = shut; bt.setAttribute('aria-expanded', String(!shut)); bt.querySelector('i').textContent = shut ? '▸' : '▾';
      if (shut) f.add(id); else f.delete(id);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...f])); } catch (e) {}
    });
  }


  /* ---------- 글 목록 표 ---------- */
  function postsTable(list, startNo, showBoard) {
    if (!list.length) return '<div class="empty">아직 글이 없어요. 곧 열차가 들어옵니다 <img class="emo" src="images/logo.png" alt=""></div>';
    return `<table class="tbl"><thead><tr><th class="hide-m" style="width:46px">번호</th><th>제목</th><th class="hide-m" style="width:110px">글쓴이</th><th style="width:90px">날짜</th><th class="hide-m" style="width:50px">조회</th><th style="width:44px">공감</th></tr></thead><tbody>${
      list.map((p, i) => `<tr><td class="c hide-m">${p.pinned ? '<span class="pin">📌</span>' : startNo - i}</td>
        <td class="t"><a href="#/post/${esc(p.id)}">${showBoard ? `<small>[${esc((boardOf(p.board) || {}).name || p.board)}]</small> ` : ''}${esc(p.title)}</a>${p.comments ? ` <span class="cnt">[${p.comments}]</span>` : ''}</td>
        <td class="c hide-m">${p.author ? nickH(p.author, p.authorId, { noTitle: true }) : '-'}</td>
        <td class="c">${fmtShort(p.created)}</td><td class="c hide-m">${p.views}</td><td class="c">${p.likes}</td></tr>`).join('')}</tbody></table>`;
  }
  const pager = (base, pg, pages) => pages <= 1 ? '' :
    `<div class="pager">${Array.from({ length: pages }, (_, i) => i + 1).map(n => n === pg ? `<b>${n}</b>` : `<a href="${base}/${n}">${n}</a>`).join('')}</div>`;

  /* ---------- 출발 안내 전광판 (최근 글) ---------- */
  const pad2 = n => String(n).padStart(2, '0');
  function depDate(iso) {
    const d = new Date(iso), n = new Date();
    return d.toDateString() === n.toDateString() ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
  }
  function boardLabel(p) {
    const b = boardOf(p.board);
    return b ? b.name : p.board;
  }
  function departureBoard(list) {
    if (!list.length) return '';
    const fresh = Date.now() - new Date(list[0].created) < 864e5;
    return `<div class="dep" aria-label="최근 글 출발 안내">
      <div class="dep-top"><span class="dep-clock">현재시간 <span id="depClock"></span></span><b class="dep-title">덕질 출발 안내</b><span class="dep-logo"><img class="emo" src="images/logo.png" alt=""> 덕질역</span></div>
      <div class="dep-row dep-h"><span>날짜</span><span>제목</span><span class="dep-b">게시판</span><span class="dep-n">공감수</span><span class="dep-n">댓글</span></div>
      ${list.map((p, i) => `<a class="dep-row${i === 0 && fresh ? ' new' : ''}" href="#/post/${esc(p.id)}"><span>${depDate(p.created)}</span><span class="dep-t">${i === 0 && fresh ? '[NEW] ' : ''}${esc(p.title)}</span><span class="dep-b">${esc(boardLabel(p))}</span><span class="dep-n">${p.likes || 0}</span><span class="dep-n">${p.comments || 0}건</span></a>`).join('')}
    </div>`;
  }
  let depTimer = null;
  function startDepClock() {
    clearInterval(depTimer);
    const tick = () => { const el = document.getElementById('depClock'); if (!el) { clearInterval(depTimer); return; } const d = new Date(); el.textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
    tick(); depTimer = setInterval(tick, 20000);
  }

  /* ---------- 홈 ---------- */
  async function viewHome() {
    setAddr('', '');
    const posts = await A.listPosts();
    const latest = posts.slice(0, 8);
    const top = [...posts].sort((a, b) => b.views - a.views).slice(0, 5);
    const counts = {}; posts.forEach(p => { counts[p.board] = (counts[p.board] || 0) + 1; });
    const tags = {}; posts.forEach(p => (p.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    const authors = {}; posts.forEach(p => { if (p.author) authors[p.author] = (authors[p.author] || 0) + 1; });
    const day = Math.floor(Date.now() / 864e5);
    const digits = String(visit.total).padStart(6, '0').split('').map(d => `<i>${d}</i>`).join('');
    content.innerHTML = `
      <h2 class="page-title"><img class="emo" src="images/logo.png" alt=""> ${esc(C.name)} — <span class="nb">${esc(C.subtitle)}</span></h2>
      <div id="phStrip"></div>
      <div class="led" aria-label="안내 전광판"><span>${esc(settings.marquee)}${posts[0] ? ' ▶ 새 글: ' + esc(posts[0].title) : ''}</span></div>
      ${departureBoard(posts.slice(0, 6))}
      <div class="panel raised">
        <b>Since. ${esc(C.since)} · 버스·철도를 좋아하는 사람들의 커뮤니티</b>
        <div style="margin-top:6px">${esc(settings.intro).replace(/\n/g, '<br>')}</div>
      </div>
      <div id="mlHome"></div>
      <a class="tp-home" href="#/train"><span class="tp-home-ic">🚄</span><span><b>덕질호 승차권</b><small>회원 모두가 한 열차에! 내 좌석과 승차권을 확인하고 승무원이 되어 보세요.</small></span><span class="tp-home-go">내 자리 찾기 ▶</span></a>
      <div class="cols">
        <div>
          <div class="sub-title"><span>📋 최근 글</span><span><a href="#/write">✏️ 글쓰기</a> · <a href="#/board/${esc(C.boards[1] ? C.boards[1].id : 'daily')}">더 보기</a></span></div>
          ${postsTable(latest, posts.length, true)}
        </div>
        <div>
          <div class="sub-title"><span>👀 방문자</span></div>
          <div class="panel raised" style="text-align:center">
            <div class="odo" aria-label="전체 방문자 ${visit.total}명">${digits}</div>
            <div style="margin-top:6px">오늘 <b>${visit.today}</b> · 전체 <b>${visit.total}</b></div>
          </div>
          <div class="sub-title"><span>🔥 인기 글 TOP5</span></div>
          <div class="panel sunken" style="padding:6px 8px">${top.length ? top.map((p, i) => `<div>${i + 1}. <a href="#/post/${esc(p.id)}">${esc(p.title)}</a> <small>(${p.views})</small></div>`).join('') : '아직 없어요'}</div>
          ${Object.keys(authors).length ? `<div class="sub-title"><span>✍ 많이 쓴 회원</span></div><div class="panel raised">${Object.keys(authors).sort((a, b) => authors[b] - authors[a]).slice(0, 8).map(n => `<div>${nickH(n, (posts.find(p => p.author === n) || {}).authorId)} <small>(${authors[n]}개)</small></div>`).join('')}</div>` : ''}
          <div class="sub-title"><span>🎲 오늘의 덕질 한마디</span></div>
          <div class="panel raised">“${esc(QUOTES[day % QUOTES.length])}”</div>
        </div>
      </div>
      <div class="sub-title"><span>🚏 승강장 안내 (게시판)</span></div>
      ${groupedBoards().map(g => (g.cat ? `<div class="cat-h">📁 ${esc(g.cat.name)}</div>` : '') + `<div class="board-grid">${g.boards.map(b => `<a class="bcard raised" href="#/board/${b.id}"><b>${b.icon} ${esc(b.name)}</b><small>${esc(b.desc)} · ${counts[b.id] || 0}개</small></a>`).join('')}</div>`).join('')}
      ${Object.keys(tags).length ? `<div class="sub-title"><span>🏷️ 태그</span></div><div>${Object.keys(tags).sort((a, b) => tags[b] - tags[a]).slice(0, 24).map(t => `<a class="tag" href="#/tag/${encodeURIComponent(t)}">#${esc(t)} (${tags[t]})</a>`).join('')}</div>` : ''}`;
    startDepClock();
    if (window.Tools) window.Tools.afterHome(posts);
    setStatus(`글 ${posts.length}개`, `오늘 ${visit.today} / 전체 ${visit.total}`);
  }

  /* ---------- 게시판 ---------- */
  async function viewBoard(id, page) {
    const b = boardOf(id); if (!b) return notFound();
    setAddr('게시판\\' + b.name, b.name);
    const list = sortPinned((await A.listPosts()).filter(p => p.board === id));
    const ps = C.pageSize, pages = Math.max(1, Math.ceil(list.length / ps)), pg = Math.min(Math.max(1, +page || 1), pages);
    content.innerHTML = `
      <h2 class="page-title">${b.icon} ${esc(b.name)}</h2>
      <div class="row" style="margin-bottom:8px;justify-content:space-between"><span class="hint">${esc(b.desc)}</span>${!window.Community || window.Community.canWriteBoard(b) ? `<a class="btn primary sm" href="#/write/${esc(b.id)}">✏️ 글쓰기</a>` : ''}</div>
      ${postsTable(list.slice((pg - 1) * ps, pg * ps), list.length - (pg - 1) * ps, false)}
      ${pager('#/board/' + id, pg, pages)}`;
    if (window.QnA) window.QnA.decorateBoard(id, content);
    setStatus(`${list.length}개 개체`, '');
  }

  /* ---------- 검색/태그 ---------- */
  async function viewSearch(q, mode) {
    const low = (q || '').toLowerCase();
    const list = sortPinned((await A.listPosts()).filter(p => mode === 'tag' ? (p.tags || []).includes(q) :
      (p.title + ' ' + p.body + ' ' + (p.tags || []).join(' ')).toLowerCase().includes(low)));
    setAddr((mode === 'tag' ? '태그\\' : '검색\\') + q, (mode === 'tag' ? '#' : '검색: ') + q);
    content.innerHTML = `<h2 class="page-title">${mode === 'tag' ? '🏷️ #' : '🔍 검색: '}${esc(q)}</h2>${postsTable(list, list.length, true)}`;
    setStatus(`${list.length}개 개체`, '');
  }

  /* ---------- 글 보기 ---------- */
  async function viewPost(id) {
    const p = await A.getPost(id, true);
    if (!p) return notFound();
    const b = boardOf(p.board) || { id: p.board, name: p.board, icon: '📄' };
    buildTree('board:' + p.board);
    setAddr(`게시판\\${b.name}\\${p.title}`, p.title);
    const same = sortPinned((await A.listPosts()).filter(x => x.board === p.board)).sort((x, y) => new Date(y.created) - new Date(x.created));
    const idx = same.findIndex(x => x.id === p.id);
    const newer = same[idx - 1], older = same[idx + 1];
    content.innerHTML = `
      <div class="post-head">
        <a href="#/board/${esc(b.id)}">${b.icon} ${esc(b.name)}</a>
        <h1 class="post-title">${p.pinned ? '<span class="pin">📌</span> ' : ''}${esc(p.title)}</h1>
        <div class="post-meta">${p.author ? `<span>✍ ${nickH(p.author, p.authorId)}</span>` : ''}<span>🕒 ${fmtDate(p.created)}${p.updated ? ' (수정 ' + fmtShort(p.updated) + ')' : ''}</span><span>👁 조회 <span id="pv">${p.views}</span></span>
          ${canEdit(p) ? `<a href="#/edit/${esc(p.id)}">✏ 수정</a> <a href="javascript:void 0" role="button" id="delPost">🗑 삭제</a>` : ''}</div>
      </div>
      <div class="post-body">${renderBody(p.body)}</div>
      ${window.PostExtras ? window.PostExtras.licenseBox(p) : ''}
      ${(p.tags || []).length ? `<div style="margin-top:12px">${p.tags.map(t => `<a class="tag" href="#/tag/${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</div>` : ''}
      <div class="like-wrap"><button class="btn primary" id="likeBtn" type="button"></button> <button class="btn" id="bmBtn" type="button">🔖 스크랩</button> <button class="btn" id="copyBtn" type="button">🔗 주소 복사</button>${me && p.authorId !== me.id ? ' <button class="btn" id="repBtn" type="button">🚨 신고</button>' : ''}</div>
      <div id="cbox"></div>
      <div class="navrows">
        ${newer ? `<div>▲ 다음 글: <a href="#/post/${esc(newer.id)}">${esc(newer.title)}</a></div>` : ''}
        ${older ? `<div>▼ 이전 글: <a href="#/post/${esc(older.id)}">${esc(older.title)}</a></div>` : ''}
      </div>
      <a class="btn" href="#/board/${esc(b.id)}">📋 목록으로</a>`;
    const likeBtn = $('#likeBtn');
    const drawLike = q => { likeBtn.textContent = (q.liked ? '💙 공감함 ' : '🤍 공감 ') + q.likes; likeBtn.classList.toggle('on', q.liked); };
    drawLike(p);
    likeBtn.onclick = async () => { if (!isMember()) return window.Member.open('login'); try { drawLike(await A.toggleLike(p.id)); } catch (e) { alertBox(e.message, '오류', '⚠️'); } };
    const bmBtn = $('#bmBtn');
    const drawBm = on => { bmBtn.textContent = on ? '🔖 스크랩함' : '🔖 스크랩'; bmBtn.classList.toggle('on', on); };
    if (isMember() && A.bookmarkIds) A.bookmarkIds().then(ids => drawBm(ids.map(String).includes(String(p.id)))).catch(() => {});
    bmBtn.onclick = async () => { if (!isMember()) return window.Member.open('login'); try { drawBm(await A.toggleBookmark(p.id)); } catch (e) { alertBox(e.message, '오류', '⚠️'); } };
    const rp = $('#repBtn'); if (rp) rp.onclick = () => window.Community.reportDialog('post', p.id, `「${p.title}」 글을 신고해요.`);
    const dp = $('#delPost'); if (dp) dp.onclick = async () => {
      if (!(await confirmBox(`"${p.title}" 글을 삭제할까요?\n되돌릴 수 없어요.`, '글 삭제', '삭제', '취소'))) return;
      try { await A.deletePost(p.id); location.hash = '#/board/' + encodeURIComponent(p.board); } catch (e) { alertBox(e.message, '오류', '⚠️'); }
    };
    $('#copyBtn').onclick = async () => {
      try { await navigator.clipboard.writeText(location.href); alertBox('주소를 복사했어요. 퍼 가실 땐 출처를 밝혀 주세요!', '복사 완료', '✅'); }
      catch (e) { alertBox(location.href, '주소', '🔗'); }
    };
    await mountComments($('#cbox'), p.id, {});
    if (window.QnA) window.QnA.mountPost(p, $('#cbox'));
    setStatus(`조회 ${p.views} · 공감 ${p.likes}`, '');
  }

  /* ---------- 댓글 ---------- */
  function mountComments(box, target, opts) {
    const word = opts.guest ? '방명록' : '댓글';
    async function draw() {
      let list;
      try { list = await A.listComments(target); } catch (e) { box.innerHTML = errBox(e); return; }
      const roots = list.filter(c => !c.parentId), kids = id => list.filter(c => c.parentId === id);
      const visible = list.filter(c => c.status === 'ok').length;
      const item = (c, reply) => `<div class="cmt${reply ? ' reply' : ''}" data-id="${esc(c.id)}" data-nick="${esc(c.nick)}" data-uid="${esc(c.userId || '')}">
        <div class="cmt-h"><span class="nick">${c.userId ? nickH(c.nick, c.userId) : esc(c.nick)}</span><span class="date">${fmtDate(c.created)}</span>
          ${c.status === 'pending' ? '<span class="pending-tag">🕓 검토 대기 중 (관리자에게만 보여요)</span>' : ''}
          <span class="acts">${isMember() ? '<a data-act="reply" role="button" tabindex="0">답글</a>' : ''}${isAdmin() || (me && c.userId && c.userId === me.id) ? '<a data-act="del" role="button" tabindex="0">삭제</a>' : ''}${me && c.userId !== me.id ? '<a data-act="rep" role="button" tabindex="0">신고</a>' : ''}</span></div>
        <div class="cmt-b">${emoji(esc(c.body))}</div></div>`;
      box.innerHTML = `<div class="cmt-head">💬 ${word} ${visible}</div>
        ${roots.length ? roots.map(r => item(r, false) + kids(r.id).map(k => item(k, true)).join('')).join('') : `<div class="empty">첫 ${word}을 남겨 보세요!</div>`}
        <div data-form-slot>${isMember() ? formHtml(null) : `<div class="cmt-form raised" style="text-align:center">🔒 ${word}은 로그인한 회원만 쓸 수 있어요. <button class="btn primary sm" type="button" data-login>로그인</button></div>`}</div>`;
      bindForm(box.querySelector('[data-form-slot]'), null);
      const lg = box.querySelector('[data-login]'); if (lg) lg.onclick = () => window.Member.open('login');
    }
    function formHtml(parentNick) {
      return `<form class="cmt-form raised${parentNick ? ' inline' : ''}">
        <label for="cb-t" style="font-weight:bold">${parentNick ? '↪ ' + esc(parentNick) + '님에게 답글' : esc(me.nick) + ' 이름으로 ' + word + ' 쓰기'}</label>
        <textarea class="input" maxlength="${C.commentMax}" ${parentNick ? '' : 'id="cb-t"'} name="body" placeholder="${opts.guest ? '다녀가신 흔적을 남겨 주세요 :)' : '따뜻한 한마디를 남겨 주세요 :)'}" required></textarea>
        <div class="row"><small class="cnt-ind" style="color:#555">0 / ${C.commentMax}</small><span class="row">${parentNick ? '<button class="btn sm" type="button" data-cancel>취소</button>' : ''}<button class="btn primary sm" type="submit">등록</button></span></div>
        <small style="color:#777">댓글 +2P · 운영정책에 맞지 않는 댓글은 지워질 수 있어요.</small><div class="err-line" role="alert"></div></form>`;
    }
    function bindForm(slot, parentId) {
      const f = slot.querySelector('form'); if (!f) return;
      const ind = f.querySelector('.cnt-ind');
      f.body.addEventListener('input', () => { ind.textContent = f.body.value.length + ' / ' + C.commentMax; });
      const cancel = f.querySelector('[data-cancel]'); if (cancel) cancel.onclick = () => slot.remove();
      f.onsubmit = async e => {
        e.preventDefault();
        const btn = f.querySelector('[type=submit]'); btn.disabled = true;
        try {
          const c = await A.addComment(target, parentId, f.body.value);
          if (A.refresh) A.refresh().then(refreshUser).catch(() => {});
          if (c.status === 'pending') await alertBox('표현을 확인하기 위해 운영진 검토 후에 표시돼요.', '검토 대기', '🕓');
          await draw();
        } catch (x) { f.querySelector('.err-line').textContent = '⚠ ' + x.message; btn.disabled = false; }
      };
    }
    box.addEventListener('click', async e => {
      const a = e.target.closest('[data-act]'); if (!a) return;
      const cm = a.closest('.cmt'), id = cm.dataset.id;
      if (a.dataset.act === 'rep') { window.Community.reportDialog('comment', id, '댓글을 신고해요: ' + (cm.querySelector('.cmt-b') || {}).textContent.slice(0, 40)); return; }
      if (a.dataset.act === 'del') {
        if (!(await confirmBox('이 댓글을 삭제할까요?\n(달린 답글도 함께 지워져요)', '삭제 확인'))) return;
        try { await A.deleteComment(id); await draw(); } catch (x) { alertBox(x.message, '오류', '⚠️'); }
      } else if (a.dataset.act === 'reply') {
        const old = box.querySelector('[data-reply-slot]'); if (old) old.remove();
        // 대댓글은 1단계: 답글의 답글은 원댓글 아래에 붙고 @닉네임을 앞에 붙여 줘요
        let last = cm; while (last.nextElementSibling && last.nextElementSibling.classList.contains('reply')) last = last.nextElementSibling;
        if (!cm.classList.contains('reply') || true) {
          const slot = document.createElement('div'); slot.dataset.replySlot = '1'; slot.innerHTML = formHtml(cm.dataset.nick);
          last.after(slot); bindForm(slot, id);
          const ta = slot.querySelector('textarea');
          if (cm.classList.contains('reply')) ta.value = '@' + cm.dataset.nick + ' ';
          ta.focus();
        }
      }
    });
    box.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-act]')) { e.preventDefault(); e.target.click(); } });
    box.__redraw = draw;
    return draw();
  }


  /* ---------- 링크/소개 ---------- */
  function viewLinks() {
    setAddr('링크 모음', '링크 모음');
    const L = settings.links || {};
    const people = [['서울교덕', 'seoul'], ['지철덕', 'ji']];
    const sites = [['Youtube', '▶️', '유튜브 채널', '영상으로 보는 덕질'], ['Instagram', '📸', '인스타그램', '사진·일상']];
    content.innerHTML = `<h2 class="page-title">🌐 링크 모음</h2>` + people.map(([nick, k]) =>
      `<div class="sub-title"><span>🧑 ${esc(nick)}</span><a href="#/author/${encodeURIComponent(nick)}">글 보기</a></div>
       <div class="board-grid">${sites.map(([s, ic, t, d]) => {
        const u = safeUrl(L[k + s]);
        return u ? `<a class="bcard raised" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><b>${ic} ${t}</b><small>${d}</small></a>`
          : `<div class="bcard raised" style="color:#777"><b>${ic} ${t}</b><small>준비 중이에요</small></div>`;
      }).join('')}</div>`).join('');
    setStatus('링크 모음', '');
  }
  function viewAbout() {
    setAddr('덕질역 소개', '덕질역 소개');
    content.innerHTML = `<h2 class="page-title">ℹ️ 덕질역 소개</h2>
      <div class="panel raised"><b>${esc(C.name)}</b> — ${esc(C.subtitle)}<br>Since. ${esc(C.since)} — 버스와 철도를 좋아하는 사람들이 함께 쓰는 커뮤니티예요. 운영진은 서울교덕·지철덕이에요.</div>
      <div class="sub-title"><span>🚏 이용 안내</span></div>
      <div class="panel sunken">
        <p>• 덕질역은 버스·철도를 좋아하는 사람들이 함께 쓰는 커뮤니티예요. 글은 누구나 읽을 수 있어요.</p>
        <p>• 글쓰기·댓글·공감·쪽지·장터·미니게임 랭킹은 <b>로그인한 회원</b>만 할 수 있어요. 가입은 이메일·Google·GitHub로 해요.</p>
        <p>• 공지사항은 운영진만 쓰고, 나머지 게시판은 회원 누구나 쓸 수 있어요. 닉네임을 누르면 그 회원의 프로필과 쓴 글을 볼 수 있어요.</p>
        <p>• 글·댓글·출석으로 포인트를 모아 등급을 올리고, 상점에서 칭호와 닉네임 색을 살 수 있어요. (<a href="#/grades">등급 안내</a>)</p>
        <p>• 심한 욕설이 포함된 댓글은 운영자가 확인할 때까지 보류돼요. 문제가 있는 글은 🚨 신고해 주세요. (<a href="#/policy">운영정책</a>)</p>
        <p>• 글을 퍼 가실 땐 출처만 밝혀 주세요.</p>
      </div>
      <div class="sub-title"><span>⌨️ 글 쓰는 법</span></div>
      <div class="panel sunken">
        <p><b># 큰 제목</b> · <b>## 작은 제목</b> · <b>**굵게**</b> · <b>*기울임*</b> · <b>~~취소선~~</b> · <b>==강조==</b> · <b>\`코드\`</b></p>
        <p><b>&gt; 인용</b> · <b>- 목록</b> · <b>1. 번호 목록</b> · <b>- [ ] 체크리스트</b> · <b>---</b> 구분선 · <b>[글자](주소)</b> 링크</p>
        <p>표는 <b>| 제목 | 제목 |</b> 아래 줄에 <b>|---|---|</b>, 코드 블록은 <b>\`\`\`</b> 로 감싸요. 사진·유튜브 주소는 한 줄에 붙여 넣기만 하면 돼요.</p>
      </div>`;
    setStatus('', '');
  }
  async function viewAuthor(nick) {
    if (window.Community) { location.replace('#/user/' + encodeURIComponent(nick)); return; }
    const list = sortPinned((await A.listPosts()).filter(p => p.author === nick));
    setAddr('글쓴이\\' + nick, nick + '의 글');
    content.innerHTML = `<h2 class="page-title">✍ ${esc(nick)}의 글</h2>${postsTable(list, list.length, true)}`;
    setStatus(`${list.length}개 개체`, '');
  }
  function notFound() {
    setAddr('없는 페이지', '찾을 수 없음');
    content.innerHTML = `<div class="msg err">🚧 이 승강장은 아직 공사 중이에요. 글이 지워졌거나 주소가 잘못됐어요.</div><a class="btn" href="#/">🏠 홈으로</a>`;
  }

  /* ---------- 라우터 ---------- */
  async function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').map(s => { try { return decodeURIComponent(s); } catch (e) { return s; } });
    const [p, a, b, c] = parts;
    document.documentElement.classList.toggle('r-home', !p || p === 'home');
    if (window.AdminGames) window.AdminGames.stop();
    if (window.Formation) window.Formation.stop();
    if (window.Japan) window.Japan.stop();
    if (window.Air) window.Air.stop();
    content.innerHTML = '<div class="loading">⏳ 열차 들어오는 중…</div>';
    try {
      if (window.Community) await window.Community.loadProfiles();
      if (window.Exam) await window.Exam.loadCerts();
      if (window.Stamp) await window.Stamp.loadHolders();
      if (!p || p === 'home') { buildTree('home'); await viewHome(); if (window.Photos) window.Photos.homeStrip(document.getElementById('phStrip')); if (window.MetroLive) window.MetroLive.homeBoard(document.getElementById('mlHome')); }
      else if (p === 'board') { buildTree('board:' + a); await viewBoard(a, b); }
      else if (p === 'post') await viewPost(a);
      else if (p === 'author') { buildTree(''); await viewAuthor(a); }
      else if (p === 'search') { buildTree(''); await viewSearch(a, 'q'); }
      else if (p === 'tag') { buildTree(''); await viewSearch(a, 'tag'); }
      else if (p === 'photos') { location.replace('#/showcase'); return; }   // 예전 '사진 모아보기' 주소
      else if (p === 'showcase') { buildTree('showcase'); setAddr('', '사진 갤러리'); await window.Showcase.route(a, b); }
      else if (p === 'games') {
        buildTree('games'); setAddr('', '미니게임');
        if ((a === 'line' || a === 'chain') && window.MetroGame) { setAddr('', a === 'line' ? '지하철 게임' : '역 끝말잇기'); await window.MetroGame.view(a); }
        else if (a === 'subway') { content.innerHTML = '<a class="btn" href="#/games">← 미니게임 목록</a><div id="gmHost"></div>'; window.AdminGames.subway(document.getElementById('gmHost')); }
        else content.innerHTML = `<h2 class="page-title">🎮 미니게임</h2><p class="hint">덕질역 승강장에서 잠깐 쉬어 가요. 누구나 플레이할 수 있고, <b>로그인한 회원</b>의 기록은 가입한 닉네임으로 랭킹에 올라가요.</p>
          <div class="gm-cards"><a class="gm-card" href="#/games/subway"><span class="gm-ic">🚇</span><b>지하철 운전 시뮬레이터</b><small>3호선 양재→수서 · ATC·DSD·PSD까지 실제처럼! 일시정지(P)·랭킹 지원</small></a><a class="gm-card" href="games/metro3d.html"><span class="gm-ic">🎥</span><b>지하철 운전 3D</b><small>Three.js 실사풍 — 실시간 그림자·PBR 재질·안개·반사광, 운전실/옆/앞/승강장 시점</small></a>${window.MetroGame ? window.MetroGame.cards() : ''}</div>`;
      }
      else if (p === 'signup') { location.hash = '#/'; if (!isMember()) window.Member.open('signup'); return; }
      else if (p === 'me') { buildTree(''); setAddr('', '내 정보'); window.Member.page(content); }
      else if (window.Community && window.Community.handles(p)) { if (!['user', 'write', 'edit'].includes(p)) buildTree(p); await window.Community.route(p, a, b); }
      else if (p === 'market' && window.Market) { buildTree('market'); await window.Market.route(a, b); }
      else if (p === 'alarm' && window.Alarm) { buildTree('alarm'); window.Alarm.view(); }
      else if (p === 'discord' && window.DPanel) { buildTree('discord'); await window.DPanel.view(a, b); }
      else if (p === 'send' && window.Xfer) { buildTree('send'); window.Xfer.view(a); }
      else if (p === 'formation' && window.Formation) { buildTree('formation'); if (window.Metro && window.Metro.stop) window.Metro.stop(); await window.Formation.view(a, b); }
      else if (p === 'todo' && window.Todo) { buildTree('todo'); await window.Todo.view(); }
      else if (p === 'bti' && window.ChulBTI) { buildTree('bti'); window.ChulBTI.view(a); }
      else if (p === 'stamp' && window.Stamp) { buildTree('stamp'); await window.Stamp.view(a, b, c, parts[4]); }
      else if (p === 'exam' && window.Exam) { buildTree('exam'); await window.Exam.view(a); }
      else if (p === 'train' && window.TrainPass) { buildTree('train'); await window.TrainPass.view(a); }
      else if (p === 'metro' && a === 'map' && window.MetroMap) { buildTree('metromap'); if (window.Metro && window.Metro.stop) window.Metro.stop(); await window.MetroMap.view(b); }
      else if (p === 'metro' && window.Metro) { buildTree('metro'); await window.Metro.route(a); }
      else if (p === 'app' && window.AppShell) { buildTree('app'); setAddr('', '앱 설치'); await window.AppShell.view(content); }
      else if (p === 'card' && window.Card) { buildTree('card'); window.Card.view(a, b); }
      else if (p === 'air' && window.Air) { buildTree('air'); if (window.Metro && window.Metro.stop) window.Metro.stop(); await window.Air.view(a, b); }
      else if (p === 'jp' && window.Japan) { buildTree('jp'); if (window.Metro && window.Metro.stop) window.Metro.stop(); await window.Japan.view(a, b); }
      else if (p === 'trip' && window.Trip) { buildTree('trip'); if (window.Metro && window.Metro.stop) window.Metro.stop(); await window.Trip.view(); }
      else if (p === 'bus' && window.Bus) { buildTree('bus'); await window.Bus.route(a, b, c); }
      else if (p === 'mymap' && window.MyMap) { buildTree('mymap'); setAddr('', '나의 노선도'); await window.MyMap.route(a); }
      else if (window.Tools && window.Tools.handles(p)) { buildTree('tools'); await window.Tools.route(p, a, b); }
      else if (p === 'links') { buildTree('links'); viewLinks(); }
      else if (p === 'about') { buildTree('about'); viewAbout(); }
      else { buildTree(''); notFound(); }
      if (window.Ads) window.Ads.place(content, p, a);
      content.scrollTop = 0;
      if (window.Motion) window.Motion.kick();
      refreshBadges();
    } catch (e) { console.error(e); content.innerHTML = errBox(e); }
  }

  /* ---------- 로그인 상태 · 방문자 · 랜덤 글 ---------- */
  async function refreshBadges() {
    const n = $('#bNotif'), d = $('#bDm'); if (!n || !d) return;
    n.hidden = d.hidden = !isMember(); if (!isMember() || !A.unreadCounts) return;
    try {
      const c = await A.unreadCounts();
      const put = (el, k) => { const b = el.querySelector('.cm-badge'); b.hidden = !c[k]; b.textContent = c[k] > 99 ? '99+' : c[k]; };
      put(n, 'notif'); put(d, 'dm');
      const t = (c.notif || 0) + (c.dm || 0); document.title = document.title.replace(/^\(\d+\+?\) /, '');
      if (t) document.title = `(${t > 99 ? '99+' : t}) ` + document.title;
    } catch (e) {}
  }
  function refreshUser() {
    me = A.me();
    refreshBadges();
    $('#trayVisit').textContent = `오늘 ${visit.today} / 전체 ${visit.total}`;
    const mb = $('#meBtn');
    if (mb) {
      mb.hidden = false;
      if (isMember()) { const g = A.gradeOf ? A.gradeOf(me.exp) : null; mb.textContent = (isAdmin() ? '👑 ' : g ? g.icon + ' ' : '👤 ') + me.nick; mb.title = '내 정보'; mb.onclick = () => { location.hash = '#/me'; }; }
      else if (A.pending && A.pending()) { mb.textContent = '✋ 가입 마무리'; mb.title = '가입을 마저 끝내요'; mb.onclick = () => window.Member.complete(); }
      else { mb.textContent = '🔑 로그인'; mb.title = '로그인 · 회원가입'; mb.onclick = () => window.Member.open('login'); }
    }
  }
  async function randomPost() {
    const l = await A.listPosts(); if (!l.length) return alertBox('아직 글이 없어요.');
    location.hash = '#/post/' + l[Math.floor(Math.random() * l.length)].id;
  }
  /* 왼쪽에서 나오는 서랍 메뉴 (모든 화면) */
  const drawerEl = () => $('#drawer') || $('#tree');
  function setMenu(open) {
    const btn = $('#menuBtn'), dr = drawerEl(), scrim = $('#menuScrim'); if (!btn || !dr) return;
    open = !!open;
    document.body.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open)); btn.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
    if (scrim) scrim.hidden = false;
    dr.setAttribute('aria-hidden', String(!open)); dr.inert = !open;
    if (open) { const f = dr.querySelector('#tree .ti.on, #tree .ti, a'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 50); }
  }
  function bindMenu() {
    const btn = $('#menuBtn'); if (!btn) return;
    const dr = drawerEl();
    btn.onclick = () => { const open = !document.body.classList.contains('menu-open'); setMenu(open); if (!open) btn.focus(); };
    $('#menuScrim').onclick = () => { setMenu(false); btn.focus(); };
    dr.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); btn.focus(); } });
    window.addEventListener('hashchange', () => setMenu(false));
    let x0 = null;   // 왼쪽으로 밀면 닫혀요
    dr.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    dr.addEventListener('touchend', e => { if (x0 != null && x0 - e.changedTouches[0].clientX > 70) setMenu(false); x0 = null; }, { passive: true });
    setMenu(false);
  }
  /* 휴대폰 머리줄: '덕질역' 글자가 들어갈 자리가 있을 때만 보여 줌 */
  function fitTitle() {
    const top = document.querySelector('.site-top'), t = top && top.querySelector('.site-title'); if (!t) return;
    let busy = false;
    const fit = () => {
      if (busy) return; busy = true;
      t.classList.remove('st-tight'); top.classList.remove('st-tight2');
      if (top.scrollWidth > top.clientWidth) t.classList.add('st-tight');              // 1) '덕질역' 글자 빼기
      if (top.scrollWidth > top.clientWidth) top.classList.add('st-tight2');           // 2) 그래도 넘치면 서버 시각 빼기
      requestAnimationFrame(() => { busy = false; });
    };
    new MutationObserver(ms => { if (ms.some(m => !(m.target.closest ? m.target : m.target.parentElement).closest('#srvClock'))) requestAnimationFrame(fit); }).observe(top, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    fit();
  }
  /* 머리줄 서버 시각: 사이트 서버 응답의 Date로 내 기기 시계 오차를 고쳐 한국 시간으로 */
  function srvClock() {
    const el = $('#srvClock'); if (!el) return;
    const d = el.querySelector('.srv-d'), t = el.querySelector('.srv-t');
    let off = 0;
    const sync = async () => {
      try {
        const t0 = Date.now(), r = await fetch('manifest.webmanifest?t=' + t0, { method: 'HEAD', cache: 'no-store' }), t1 = Date.now();
        const h = r.headers.get('Date'); if (h) off = new Date(h).getTime() + 500 - (t0 + t1) / 2;
      } catch (e) {}
    };
    const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const tick = () => { const [a, b] = fmt.format(new Date(Date.now() + off)).split(' '); if (d.textContent !== a) d.textContent = a; t.textContent = b; };
    sync().then(tick); tick(); setInterval(tick, 1000); setInterval(sync, 10 * 60 * 1000);
  }
  function bindChrome() {
    bindMenu(); srvClock(); fitTitle();
    $('#mRandom').onclick = randomPost;
    $('#sform').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) location.hash = '#/search/' + encodeURIComponent(q); };
  }

  /* ---------- 시작 ---------- */
  (async function init() {
    if (window.Community) window.Community.init({ content, buildTree, setAddr, notFound, postsTable, mountComments, route: () => route(), refreshUser, refreshBadges, errBox });
    if (window.Market) window.Market.init({ content, buildTree, setAddr, notFound, route: () => route(), errBox });
    if (window.MyMap) window.MyMap.init({ content, setAddr, errBox });
    if (window.Bus) window.Bus.init({ content, setAddr, errBox });
    if (window.MetroMap) window.MetroMap.init({ content, setAddr, errBox });
    if (window.Trip) window.Trip.init({ content, setAddr, errBox, toast: window.Common && window.Common.toast });
    if (window.TrainPass) window.TrainPass.init({ content, setAddr, errBox, refreshUser });
    if (window.Todo) window.Todo.init({ content, setAddr, errBox });
    if (window.Formation) window.Formation.init({ content, setAddr, errBox });
    if (window.Xfer) window.Xfer.init({ content, setAddr, errBox });
    if (window.Alarm) window.Alarm.init({ content, setAddr });
    if (window.DPanel) window.DPanel.init({ content, setAddr });
    if (window.Stamp) window.Stamp.init({ content, setAddr, errBox });
    if (window.Exam) window.Exam.init({ content, setAddr, errBox, refreshUser });
    if (window.ChulBTI) window.ChulBTI.init({ content, setAddr });
    if (window.MetroGame) window.MetroGame.init({ content, setAddr, errBox });
    if (window.Metro) window.Metro.init({ content, setAddr, errBox });
    if (window.Tools) window.Tools.init({ content, setAddr, postsTable, errBox });
    bindChrome(); buildTree('home');
    try {
      await A.init(); me = A.me();
      settings = await A.getSettings();
      C.boards = settings.boards; C.categories = settings.categories;
      // 🌐 한국어가 아니면 운영진 센터에서 정한 언어별 게시판·카테고리 이름 (settings.boardI18n)
      const LG = window.I18n && window.I18n.lang, T = settings.boardI18n;
      if (LG && LG !== 'ko' && T) {
        C.boards = C.boards.map(b => { const t = (T.b || {})[b.id] || {}; return t[LG] || t[LG + '_d'] ? { ...b, name: t[LG] || b.name, desc: t[LG + '_d'] || b.desc, nameKo: b.name } : b; });
        C.categories = (C.categories || []).map(c => { const t = (T.c || {})[c.id] || {}; return t[LG] ? { ...c, name: t[LG], nameKo: c.name } : c; });
      }
      if (window.Ads) window.Ads.setup(settings);
      if (settings.customCss) { const st = document.createElement('style'); st.id = 'customCss'; st.textContent = String(settings.customCss).replace(/<\/style/gi, ''); document.head.appendChild(st); }
      visit = await A.hitVisit();
    } catch (e) {
      console.error(e); content.innerHTML = errBox(e) + '<div class="msg info">config.js의 Supabase 설정을 확인해 주세요. 비워 두면 로컬 데모 모드로 열려요.</div>';
      refreshUser(); return;
    }
    if (A.fallback) console.warn('Supabase 라이브러리를 불러오지 못해 로컬 데모 모드로 열었어요.');
    refreshUser();
    setInterval(() => { if (!document.hidden) refreshBadges(); }, 60000);
    window.addEventListener('hashchange', route);
    route();
    if (A.authError) alertBox('로그인하지 못했어요: ' + A.authError, '로그인', '⚠️');
    else if (A.pending && A.pending()) window.Member.complete();
    else if (A.wikiDone && A.wikiDone.mode === 'link') alertBox(`위키백과 ${A.wikiDone.name} 계정을 연동했어요.\n다음부터 '위키백과로 로그인'으로 들어올 수 있어요.`, '연동 완료', '✅');
  })();

  /* ---------- 사진 확대 보기 ---------- */
  document.addEventListener('click', e => {
    const im = e.target.closest && e.target.closest('.post-body img:not(.emo), img.zoomable');
    if (!im || im.closest('a')) return;
    const src = im.currentSrc || im.src; if (!src) return;
    const imgs = [...document.querySelectorAll('.post-body img:not(.emo)')].map(x => x.currentSrc || x.src);
    let i = Math.max(0, imgs.indexOf(src));
    const box = document.createElement('div');
    box.className = 'lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '사진 크게 보기');
    const draw = () => { box.innerHTML = `<img src="${esc(imgs.length ? imgs[i] : src)}" alt=""><button type="button" class="lb-x" aria-label="닫기">✕</button>${imgs.length > 1 ? '<button type="button" class="lb-n prev" aria-label="이전">‹</button><button type="button" class="lb-n next" aria-label="다음">›</button><span class="lb-c">' + (i + 1) + ' / ' + imgs.length + '</span>' : ''}`; };
    const close = () => { box.remove(); document.removeEventListener('keydown', key); };
    const go = d => { if (imgs.length > 1) { i = (i + d + imgs.length) % imgs.length; draw(); } };
    const key = ev => { if (ev.key === 'Escape') close(); else if (ev.key === 'ArrowLeft') go(-1); else if (ev.key === 'ArrowRight') go(1); };
    if (!imgs.length) imgs.push(src);
    draw();
    box.addEventListener('click', ev => { const t = ev.target; if (t.classList.contains('prev')) go(-1); else if (t.classList.contains('next')) go(1); else if (t.tagName !== 'IMG') close(); else close(); });
    document.addEventListener('keydown', key);
    document.body.appendChild(box);
  });

  /* ---------- 다크 모드 ---------- */
  const themeBtn = document.getElementById('themeBtn');
  if (themeBtn) {
    const apply = d => { document.documentElement.setAttribute('data-theme', d ? 'dark' : 'light'); themeBtn.textContent = d ? '☀️' : '🌙'; themeBtn.setAttribute('aria-pressed', d ? 'true' : 'false'); themeBtn.title = d ? '밝은 모드로' : '어두운 모드로'; };
    apply(document.documentElement.getAttribute('data-theme') === 'dark');
    themeBtn.onclick = () => { const d = document.documentElement.getAttribute('data-theme') !== 'dark'; apply(d); try { localStorage.setItem('deokjil_theme', d ? 'dark' : 'light'); } catch (e) {} };
  }

  /* ---------- RSS 주소 (Supabase 함수) ---------- */
  (function () {
    const u = (window.SITE_CONFIG || {}).supabaseUrl; if (!u) return;
    const rss = u.replace(/\/$/, '') + '/functions/v1/rss';
    const a = document.getElementById('rssLink'); if (a) { a.href = rss; a.target = '_blank'; a.rel = 'noopener'; a.hidden = false; }
    const l = document.createElement('link'); l.rel = 'alternate'; l.type = 'application/rss+xml'; l.title = '덕질역 새 글'; l.href = rss; document.head.appendChild(l);
  })();
})();