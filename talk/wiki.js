/* 덕톡 📖 위키백과 읽기 (#/wiki, #/wiki/언어/제목) — 브라우저에서 바로 위키백과 REST API(CORS)를 불러 깨끗하게 걸러 보여 줌.
   편집·만들기·이동·삭제는 wikiedit.js(내 위키백과 OAuth 토큰 등록). 글은 CC BY-SA 4.0. */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, P = TK.P, $ = TK.$, $$ = TK.$$, esc = TK.esc;
  const LANGS = { ko: '한국어', en: 'English', ja: '日本語' };
  const W = S.wiki = { lang: localStorage.getItem('tk_wlang') || 'ko', cur: null, toc: [], cache: new Map(), sum: new Map() };
  const host = l => `https://${l}.wikipedia.org`;
  const enc = t => encodeURIComponent(String(t).replace(/ /g, '_'));
  const wikiUrl = (l, t) => `${host(l)}/wiki/${enc(t)}`;
  const recent = () => { try { return JSON.parse(localStorage.getItem('tk_wrecent') || '[]'); } catch { return []; } };
  const addRecent = (l, t, d) => localStorage.setItem('tk_wrecent', JSON.stringify([{ l, t, d }, ...recent().filter(x => !(x.l === l && x.t === t))].slice(0, 20)));
  const PICKS = [['🚆 철도', ['한국철도공사', '수도권 전철', '서울 지하철 2호선', 'KTX', '신칸센']], ['🚌 버스', ['서울특별시 시내버스', '광역버스', '굴절버스', '현대 일렉시티']], ['✈️ 항공', ['인천국제공항', '대한항공', '보잉 747', '에어버스 A380']]];

  async function getJson(url) { const r = await fetch(url); if (r.status === 404) return null; if (!r.ok) throw new Error('위키백과가 응답하지 않아요 (' + r.status + ')'); return r.json(); }
  async function summary(l, t) {
    const k = l + '|' + t; if (W.sum.has(k)) return W.sum.get(k);
    const p = getJson(`${host(l)}/api/rest_v1/page/summary/${enc(t)}`).catch(() => null); W.sum.set(k, p); return p;
  }

  /* ---------- 위키 HTML 거르기 (허락한 태그·속성만) ---------- */
  const DROP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'BASE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK', 'CANVAS', 'TITLE', 'HEAD']);
  const KEEP = new Set(['A', 'B', 'I', 'U', 'S', 'EM', 'STRONG', 'SMALL', 'BIG', 'SUB', 'SUP', 'BR', 'P', 'DIV', 'SPAN', 'SECTION', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION', 'COLGROUP', 'COL', 'FIGURE', 'FIGCAPTION', 'IMG', 'BLOCKQUOTE', 'PRE', 'CODE', 'ABBR', 'CITE', 'Q', 'HR', 'DEL', 'INS', 'MARK', 'RUBY', 'RT', 'RP', 'WBR', 'BDI', 'TIME', 'VAR', 'KBD', 'SAMP']);
  const CLS = /^(infobox.*|wikitable|sortable|thumb.*|tright|tleft|reference|reflist|references|mw-references-wrap|mw-cite-backlink|navbox.*|metadata|hatnote|dablink|ambox.*|mbox.*|ombox|tmbox|plainlist|hlist|toc|gallery.*|gallerybox|mw-file-element|mw-default-size|mw-halign-.*|noprint|mw-empty-elt|mw-heading.*|quotebox|sidebar.*|vertical-navbox|multiimage.*|trow|tsingle|thumbinner|thumbcaption|mwe-math-fallback-image-.*)$/;
  TK.wikiClean = (h, l, t) => clean(h, l, t);
  const okImg = u => /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(u);
  function absUrl(u) { u = String(u || '').trim(); return u.startsWith('//') ? 'https:' + u : u; }
  function clean(html, lang, title) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const body = doc.body, out = document.createElement('div');
    const walk = (src, dst) => {
      for (const n of [...src.childNodes]) {
        if (n.nodeType === 3) { dst.append(n.textContent); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName;
        if (DROP.has(tag)) continue;
        if (n.getAttribute('style') && /display\s*:\s*none/i.test(n.getAttribute('style'))) continue;
        if (!KEEP.has(tag)) { walk(n, dst); continue; }
        const e = document.createElement(tag === 'SECTION' ? 'div' : tag);
        const cls = (n.getAttribute('class') || '').split(/\s+/).filter(c => CLS.test(c));
        if (cls.length) e.className = cls.map(c => 'wk-' + c).join(' ');
        if (n.id) e.id = 'wk-' + n.id;
        for (const a of ['colspan', 'rowspan', 'title', 'alt']) if (n.hasAttribute(a)) e.setAttribute(a, n.getAttribute(a).slice(0, 300));
        if (tag === 'IMG') {
          const s = absUrl(n.getAttribute('src')); if (!okImg(s)) continue;
          e.src = s; e.loading = 'lazy'; e.decoding = 'async';
          const ss = (n.getAttribute('srcset') || '').split(',').map(x => x.trim()).filter(Boolean).map(x => { const [u, w] = x.split(/\s+/); return [absUrl(u), w]; }).filter(([u]) => okImg(u));
          if (ss.length) e.srcset = ss.map(([u, w]) => u + (w ? ' ' + w : '')).join(', ');
          for (const a of ['width', 'height']) { const v = +n.getAttribute(a); if (v > 0 && v < 4000) e.setAttribute(a, v); }
        }
        if (tag === 'A') link(n, e, lang, title);
        walk(n, e); dst.append(e);
      }
    };
    walk(body, out);
    return out;
  }
  function link(n, e, lang, title) {
    let h = (n.getAttribute('href') || '').trim();
    if (!h) return;
    if (h.startsWith('#')) { e.setAttribute('href', '#'); e.dataset.anc = 'wk-' + h.slice(1); return; }
    if (h.startsWith('./')) {
      const [path, frag] = h.slice(2).split('#'); let t;
      try { t = decodeURIComponent(path.split('?')[0]).replace(/_/g, ' '); } catch { return; }
      if (!t || t === title.replace(/_/g, ' ')) { e.setAttribute('href', '#'); if (frag) e.dataset.anc = 'wk-' + frag; return; }
      if (/^(File|파일|ファイル|Special|특수|特別|Media):/i.test(t) || n.classList.contains('mw-file-description')) { ext(e, wikiUrl(lang, t)); return; }
      e.setAttribute('href', `#/wiki/${lang}/${enc(t)}`); e.dataset.wk = '1'; if (n.classList.contains('new')) e.className = 'wk-new';
      return;
    }
    h = absUrl(h);
    const m = h.match(/^https:\/\/(ko|en|ja)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/);
    if (m) { e.setAttribute('href', `#/wiki/${m[1]}/${m[2]}`); return; }
    if (/^https?:\/\//i.test(h)) ext(e, h);
  }
  function ext(e, u) { e.setAttribute('href', u); e.target = '_blank'; e.rel = 'noopener noreferrer nofollow'; e.classList.add('wk-ext'); }

  /* ---------- 옆 칸: 목차·최근 본 문서 ---------- */
  TK.renderWikiSide = (head, list) => {
    head.innerHTML = `<div class="side-h"><span class="t">📖 위키백과</span></div>`;
    const r = recent();
    list.innerHTML = (W.cur && W.toc.length ? `<div class="cat"><span class="t">목차</span></div>${W.toc.map(x => `<div class="chi wk-toc${x.lv === 3 ? ' sub' : ''}" data-anc="${esc(x.id)}"><span class="nm">${esc(x.t)}</span></div>`).join('')}` : '')
      + `<div class="cat"><span class="t">최근 본 문서</span></div>` + (r.length ? r.map(x => `<div class="chi${W.cur && W.cur.l === x.l && W.cur.t === x.t ? ' on' : ''}" data-go="#/wiki/${x.l}/${enc(x.t)}"><span class="ic">${x.l === 'ko' ? '📄' : x.l.toUpperCase()}</span><span class="nm">${esc(x.t)}</span></div>`).join('') : '<div class="muted" style="padding:8px 10px">아직 없어요</div>');
    $$('[data-go]', list).forEach(d => d.onclick = () => TK.go(d.dataset.go));
    $$('[data-anc]', list).forEach(d => d.onclick = () => { document.body.classList.remove('nav-open'); jump(d.dataset.anc); });
  };
  function jump(id) { const t = document.getElementById(id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /* ---------- 본문 ---------- */
  TK.renderWiki = (el, path) => {
    const [l0, ...rest] = (path || '').split('/');
    let lang = LANGS[l0] ? l0 : W.lang, title = '';
    try { title = decodeURIComponent(rest.join('/')).replace(/_/g, ' '); } catch { }
    if (LANGS[l0]) { W.lang = lang; localStorage.setItem('tk_wlang', lang); }
    const q = title.startsWith('?') ? title.slice(1) : '';
    el.innerHTML = `<div class="mh" id="mhead"><button class="menu-btn" onclick="document.body.classList.toggle('nav-open')">☰</button><span class="ic">📖</span><span class="nm" id="wkHead">위키백과</span>
      <div class="acts wk-acts"><form id="wkF" class="wk-f"><input class="srch" id="wkQ" placeholder="🔍 위키백과 찾기" maxlength="200" autocomplete="off" value="${esc(q)}"><select id="wkL" title="언어">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === lang ? ' selected' : ''}>${v}</option>`).join('')}</select></form><div class="wk-ac" id="wkAc"></div></div></div>
      <div class="wiki" id="wiki"><div class="wk-in" id="wkIn"></div></div>`;
    $('#mhead .menu-btn').style.display = '';
    bindSearch();
    W.cur = null; W.toc = [];
    if (l0 === 'edit') { const l2 = LANGS[rest[0]] ? rest[0] : W.lang; let t2 = ''; try { t2 = decodeURIComponent(rest.slice(1).join('/')).replace(/_/g, ' '); } catch { } TK.renderWikiSide($('#sideHead'), $('#sideList')); return TK.wikiEditor($('#wkIn'), l2, t2); }
    if (q) return search(lang, q);
    if (!title) return home(lang);
    article(lang, title);
  };
  function bindSearch() {
    const f = $('#wkF'), inp = $('#wkQ'), ac = $('#wkAc'), L = $('#wkL');
    let seq = 0, items = [], idx = -1;
    const close = () => { ac.innerHTML = ''; ac.classList.remove('on'); items = []; idx = -1; };
    L.onchange = () => { W.lang = L.value; localStorage.setItem('tk_wlang', W.lang); if (!W.cur) TK.go(`#/wiki/${W.lang}`); else langSwitch(W.lang); };
    inp.oninput = TK.debounce(async () => {
      const v = inp.value.trim(), my = ++seq; if (!v) return close();
      try {
        const j = await getJson(`${host(L.value)}/w/rest.php/v1/search/title?q=${encodeURIComponent(v)}&limit=8`); if (my !== seq) return;
        items = (j && j.pages || []).map(p => ({ t: p.title, d: p.description || '' })); idx = -1;
        ac.innerHTML = items.map((x, i) => `<div class="wk-ai" data-i="${i}"><b>${esc(x.t)}</b>${x.d ? `<small>${esc(x.d)}</small>` : ''}</div>`).join('') + `<div class="wk-ai all" data-all="1">🔍 '${esc(v)}' 모든 결과 보기</div>`;
        ac.classList.add('on');
        $$('[data-i]', ac).forEach(d => d.onmousedown = e => { e.preventDefault(); close(); TK.go(`#/wiki/${L.value}/${enc(items[+d.dataset.i].t)}`); });
        $('[data-all]', ac).onmousedown = e => { e.preventDefault(); close(); TK.go(`#/wiki/${L.value}/${enc('?' + v)}`); };
      } catch { close(); }
    }, 220);
    inp.onkeydown = e => {
      const rows = $$('.wk-ai', ac); if (!rows.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; rows.forEach((r, i) => r.classList.toggle('sel', i === idx)); }
      else if (e.key === 'Escape') close();
    };
    inp.onblur = () => setTimeout(close, 150);
    f.onsubmit = e => {
      e.preventDefault(); const v = inp.value.trim(); if (!v) return;
      const sel = idx >= 0 ? $$('.wk-ai', ac)[idx] : null; close(); inp.blur();
      if (sel && sel.dataset.i != null) return TK.go(`#/wiki/${L.value}/${enc(items[+sel.dataset.i].t)}`);
      TK.go(`#/wiki/${L.value}/${enc('?' + v)}`);
    };
  }
  TK.wikiSetTitle = t => setTitle(t); TK.wikiCacheClear = () => W.cache.clear(); TK.wikiRefresh = () => { if (S.cur.s === 'wiki') TK.go(location.hash); };
  function setTitle(t) { S.wikiTitle = t; document.title = (t ? t + ' · ' : '') + '위키백과 · 덕톡 beta'; const h = $('#wkHead'); if (h) h.textContent = t || '위키백과'; }

  function home(lang) {
    setTitle(''); TK.renderWikiSide($('#sideHead'), $('#sideList'));
    const box = $('#wkIn');
    box.innerHTML = `<div class="wk-home"><div class="wk-logo">📖</div><h1>덕톡에서 위키백과 읽기</h1><p class="muted">철도·버스·항공, 궁금한 건 바로 찾아 읽고 채널에 공유해요. 위에서 찾거나 아래에서 골라 보세요.</p>
      <div class="wk-picks">${PICKS.map(([h, l]) => `<div class="wk-pick"><b>${h}</b>${l.map(t => `<a href="#/wiki/ko/${enc(t)}">${esc(t)}</a>`).join('')}</div>`).join('')}</div>
      <p><button class="b gray" id="wkRand">🎲 아무 문서나 읽기</button> <button class="b gray" id="wkNew">📝 새 문서 만들기</button></p>
      <div class="wk-acct" id="wkAcct"></div>
      <p class="muted wk-lic">글은 <a href="https://ko.wikipedia.org" target="_blank" rel="noopener">위키백과</a> 기여자들이 쓴 것이고 <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ko" target="_blank" rel="noopener">CC BY-SA 4.0</a>으로 이용할 수 있어요. 덕톡은 위키미디어 재단과 관계가 없어요.</p></div>`;
    $('#wkNew').onclick = () => TK.wikiNew(lang);
    const ac = $('#wkAcct'), u = TK.wikiUser();
    ac.innerHTML = u ? `✏️ 위키백과 <b>${esc(u)}</b> 계정으로 편집할 수 있어요. <a href="#" id="wkAu">계정 관리</a>` : `✏️ 내 위키백과 아이디를 등록하면 덕톡에서 문서를 <b>편집·만들기·이동·삭제</b>할 수 있어요. <a href="#" id="wkAu">아이디 등록</a>`;
    $('#wkAu').onclick = e => { e.preventDefault(); TK.wikiAuth(); };
    $('#wkRand').onclick = async () => { try { const j = await getJson(`${host(lang)}/api/rest_v1/page/random/summary`); if (j) TK.go(`#/wiki/${lang}/${enc(j.title)}`); } catch (e) { TK.fail(e); } };
  }

  async function search(lang, q) {
    setTitle(`'${q}' 찾기`); TK.renderWikiSide($('#sideHead'), $('#sideList'));
    const box = $('#wkIn'); box.innerHTML = '<div class="muted wk-load">찾는 중…</div>';
    try {
      const j = await getJson(`${host(lang)}/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=30`);
      const pages = (j && j.pages) || [];
      if (!$('#wkIn')) return;
      box.innerHTML = `<h2 class="wk-sh">'${esc(q)}' 찾기 결과 <small class="muted">${LANGS[lang]} 위키백과</small></h2>` + (pages.length ? pages.map(p => `<a class="wk-res" href="#/wiki/${lang}/${enc(p.title)}">${p.thumbnail && okImg(absUrl(p.thumbnail.url)) ? `<img src="${esc(absUrl(p.thumbnail.url))}" alt="" loading="lazy">` : ''}<div><b>${esc(p.title)}</b>${p.description ? `<small>${esc(p.description)}</small>` : ''}<p>${excerpt(p.excerpt)}</p></div></a>`).join('') : `<div class="empty"><div class="e">🔍</div><b>맞는 문서가 없어요</b><p>다른 말로 찾아보거나 언어를 바꿔 보세요.</p></div>`);
    } catch (e) { box.innerHTML = `<div class="empty"><div class="e">⚠️</div>${esc(e.message)}</div>`; }
  }
  const excerpt = h => esc(String(h || '').replace(/<span class="searchmatch">/g, '\u0001').replace(/<\/span>/g, '\u0002').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#0?39;/g, "'")).replace(/\u0001/g, '<b>').replace(/\u0002/g, '</b>');

  async function article(lang, title) {
    const box = $('#wkIn'); box.innerHTML = '<div class="muted wk-load">문서를 불러오는 중…</div>'; setTitle(title);
    const k = lang + '|' + title;
    try {
      let got = W.cache.get(k);
      if (!got) {
        const [r, sm] = await Promise.all([fetch(`${host(lang)}/api/rest_v1/page/html/${enc(title)}`), summary(lang, title)]);
        if (r.status === 404) { got = { missing: true }; }
        else if (!r.ok) throw new Error('위키백과가 응답하지 않아요 (' + r.status + ')');
        else got = { html: await r.text(), sm };
        if (W.cache.size > 30) W.cache.delete(W.cache.keys().next().value);
        W.cache.set(k, got);
      }
      if (!$('#wkIn') || S.cur.s !== 'wiki') return;
      if (got.missing) { box.innerHTML = `<div class="empty"><div class="e">📭</div><b>'${esc(title)}' 문서가 없어요</b><p><a href="#/wiki/${lang}/${enc('?' + title)}">비슷한 문서 찾아보기</a></p><p><a class="b" href="#/wiki/edit/${lang}/${enc(title)}">📝 이 문서 만들기</a></p></div>`; return; }
      const sm = got.sm || {}, real = (sm.titles && sm.titles.normalized) || sm.title || title;
      const disp = (sm.titles && sm.titles.display || real).replace(/<[^>]+>/g, '');
      const node = clean(got.html, lang, real);
      W.cur = { l: lang, t: real }; setTitle(disp); addRecent(lang, real, sm.description || '');
      box.innerHTML = `<div class="wk-top"><h1>${esc(disp)}</h1>${sm.description ? `<div class="wk-desc">${esc(sm.description)}</div>` : ''}
        <div class="wk-tools"><button class="b sm" id="wkShare">💬 채널에 공유</button><button class="b gray sm" id="wkCopy">🔗 링크 복사</button><span class="wk-langs" id="wkLangs"></span><span class="wk-ed" id="wkEd"></span><a class="b gray sm" href="${host(lang)}/w/index.php?title=${enc(real)}&action=history" target="_blank" rel="noopener">🕘 역사 ↗</a></div></div>
        <article class="wk-body" id="wkBody"></article>
        <div class="wk-lic muted">이 글은 ${LANGS[lang]} 위키백과의 「<a href="${wikiUrl(lang, real)}" target="_blank" rel="noopener">${esc(real)}</a>」 문서를 가져온 것이에요. 글쓴이는 <a href="${host(lang)}/w/index.php?title=${enc(real)}&action=history" target="_blank" rel="noopener">위키백과 기여자들</a>이고, <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ko" target="_blank" rel="noopener">CC BY-SA 4.0</a>에 따라 이용할 수 있어요.</div>`;
      $('#wkBody').append(node);
      W.toc = $$('#wkBody h2, #wkBody h3').filter(h => h.id && h.textContent.trim()).map(h => ({ id: h.id, t: h.textContent.trim().slice(0, 60), lv: h.tagName === 'H3' ? 3 : 2 }));
      TK.renderWikiSide($('#sideHead'), $('#sideList'));
      $('#wiki').scrollTop = 0;
      $('#wkShare').onclick = () => share(lang, real, disp);
      $('#wkCopy').onclick = () => { navigator.clipboard.writeText(wikiUrl(lang, real)); TK.toast('복사했어요.'); };
      langLinks(lang, real); TK.wikiTools($('#wkEd'), lang, real);
    } catch (e) { box.innerHTML = `<div class="empty"><div class="e">⚠️</div><b>불러오지 못했어요</b><p>${esc(e.message)}</p><p><a href="${wikiUrl(lang, title)}" target="_blank" rel="noopener">위키백과에서 열기 ↗</a></p></div>`; }
  }
  async function langLinks(lang, title) {
    try {
      const j = await getJson(`${host(lang)}/w/api.php?action=query&prop=langlinks&titles=${encodeURIComponent(title)}&lllimit=500&format=json&formatversion=2&origin=*`);
      const ll = ((j && j.query && j.query.pages && j.query.pages[0] && j.query.pages[0].langlinks) || []).filter(x => LANGS[x.lang] && x.lang !== lang);
      W.cur.ll = Object.fromEntries(ll.map(x => [x.lang, x.title]));
      const box = $('#wkLangs'); if (!box) return;
      box.innerHTML = ll.map(x => `<a class="b gray sm" href="#/wiki/${x.lang}/${enc(x.title)}" title="${esc(x.title)}">${LANGS[x.lang]}</a>`).join('');
    } catch { }
  }
  function langSwitch(l) {
    const t = W.cur && W.cur.ll && W.cur.ll[l];
    if (t) TK.go(`#/wiki/${l}/${enc(t)}`); else { TK.toast(`${LANGS[l]} 문서가 없어서 첫 화면으로 가요.`); TK.go(`#/wiki/${l}`); }
  }

  /* ---------- 채널에 공유 ---------- */
  function share(lang, title, disp) {
    const opts = [];
    for (const s of S.servers.values()) {
      const { top, cats } = TK.sortedChannels(s.id);
      for (const c of [...top, ...cats.flatMap(x => x.list)]) if (['text', 'announce'].includes(c.kind) && TK.can(c.id, P.VIEW | P.SEND) && (c.kind !== 'announce' || TK.can(c.id, P.MANAGE_MSG))) opts.push([c.id, `${s.name} › #${c.name}`]);
    }
    for (const c of S.ch.values()) if (!c.server && S.dm.has(c.id) && !((S.dm.get(c.id).get(S.uid) || {}).hidden)) opts.push([c.id, (c.kind === 'group' ? '👥 ' : '@') + TK.dmTitle(c)]);
    if (!opts.length) return TK.toast('메시지를 보낼 수 있는 채널이 없어요.', true);
    const last = localStorage.getItem('tk_wshare');
    const m = TK.modal({ title: '채널에 공유', html: `<label class="lbl">보낼 곳</label><select class="in" id="wsTo">${opts.map(([id, n]) => `<option value="${id}"${id === last ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <label class="lbl">덧붙일 말 <small class="muted">(안 써도 돼요)</small></label><textarea class="in" id="wsMsg" maxlength="1000" rows="3" placeholder="이 문서 같이 봐요!"></textarea>
      <div class="hint">📖 <b>${esc(disp)}</b> — ${esc(wikiUrl(lang, title))}</div>`, foot: `<button class="b ghost" data-n>취소</button><button class="b" data-y>보내기</button>` });
    $('[data-n]', m.el).onclick = m.close;
    $('[data-y]', m.el).onclick = async () => {
      const to = $('#wsTo', m.el).value, extra = $('#wsMsg', m.el).value.trim();
      try { await TK.rpc('tk_send', { p_ch: to, p_content: (extra ? extra + '\n' : '') + `📖 **${disp}** ${wikiUrl(lang, title)}`, p_reply: null, p_files: [] }); localStorage.setItem('tk_wshare', to); m.close(); TK.toast('보냈어요.'); }
      catch (e) { TK.fail(e); }
    };
  }

  /* ---------- 메시지 속 위키백과 링크 → 미리 보기 카드 ---------- */
  const RX = /https?:\/\/(ko|en|ja)\.(?:m\.)?wikipedia\.org\/wiki\/([^\s<>#?]+)/g;
  TK.wikiCards = text => {
    const seen = new Set(), out = [];
    for (const m of String(text || '').matchAll(RX)) {
      let t; try { t = decodeURIComponent(m[2].replace(/[).,!?]+$/, '')).replace(/_/g, ' '); } catch { continue; }
      const k = m[1] + '|' + t; if (seen.has(k) || out.length >= 3) continue; seen.add(k);
      out.push(`<a class="wk-card" href="#/wiki/${m[1]}/${enc(t)}" data-wl="${m[1]}" data-wt="${esc(t)}"><div class="tx"><small>📖 ${LANGS[m[1]]} 위키백과</small><b>${esc(t)}</b><p></p></div></a>`);
    }
    return out.join('');
  };
  async function fill(card) {
    card.dataset.done = '1';
    const j = await summary(card.dataset.wl, card.dataset.wt); if (!j) { card.querySelector('p').textContent = '문서를 미리 볼 수 없어요.'; return; }
    card.querySelector('b').textContent = (j.titles && j.titles.normalized) || j.title || card.dataset.wt;
    card.querySelector('p').textContent = (j.description ? j.description + ' — ' : '') + String(j.extract || '').slice(0, 220);
    const th = j.thumbnail && absUrl(j.thumbnail.source);
    if (th && okImg(th)) { const im = document.createElement('img'); im.src = th; im.alt = ''; im.loading = 'lazy'; card.append(im); }
  }
  new MutationObserver(() => { for (const c of document.querySelectorAll('.wk-card:not([data-done])')) fill(c); }).observe(document.documentElement, { childList: true, subtree: true });

  /* 메시지 본문의 위키백과 링크는 덕톡 안에서 열기 (Ctrl·⌘ 누르면 새 탭) */
  document.addEventListener('click', e => {
    const a = e.target.closest('a'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    if (a.dataset.anc) { e.preventDefault(); jump(a.dataset.anc); return; }
    if (!a.closest('.msg .ct')) return;
    const m = (a.getAttribute('href') || '').match(/^https?:\/\/(ko|en|ja)\.(?:m\.)?wikipedia\.org\/wiki\/([^\s#?]+)/);
    if (m) { e.preventDefault(); TK.go(`#/wiki/${m[1]}/${m[2]}`); }
  }, true);
})();
