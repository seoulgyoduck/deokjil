/* 덕질역 광고 칸 — 설정은 site_settings.data.ads (운영진 센터 💰 광고)
   { on, count(1~3), pc, pw, ph, mobile, mw, mh, pages:[home, board, post, search, showcase, games, tools] }
   광고 코드는 ad.html을 sandbox iframe으로 열어 그 안에서만 돌려요(사이트 화면 이동·로그인 정보 접근 막음). */
(function () {
  'use strict';
  const PAGES = { home: '홈', board: '게시판 글 목록', post: '글 보기', search: '검색·태그', showcase: '사진 갤러리', games: '미니게임 목록', tools: '덕후 도구' };
  let cfg = null;

  const enc = s => {
    const u = new TextEncoder().encode(String(s)); let b = '';
    for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const num = (v, d, lo, hi) => { v = parseInt(v, 10); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

  function frame(code, w, h) {
    const f = document.createElement('iframe');
    f.className = 'ad-frame'; f.title = '광고'; f.loading = 'lazy';
    f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    f.setAttribute('scrolling', 'no');
    f.style.width = '100%'; f.style.maxWidth = num(w, 728, 100, 1200) + 'px'; f.style.height = num(h, 90, 30, 700) + 'px';
    f.src = (window.ADS_BASE || '') + 'ad.html#' + enc(code);
    return f;
  }
  function pick() {
    if (!cfg || !cfg.on) return null;
    const mob = window.matchMedia('(max-width: 760px)').matches;
    if (mob && cfg.mobile) return { code: cfg.mobile, w: cfg.mw || 320, h: cfg.mh || 50 };
    if (cfg.pc) return { code: cfg.pc, w: cfg.pw || 728, h: cfg.ph || 90 };
    return null;
  }
  function pageKey(p, a) {
    if (!p || p === 'home') return 'home';
    if (p === 'tag' || p === 'search') return 'search';
    if (p === 'games') return a ? '' : 'games';
    if (p === 'board' || p === 'post' || p === 'showcase') return p;
    if (window.Tools && window.Tools.handles && window.Tools.handles(p)) return 'tools';
    return '';
  }
  function clear() { document.querySelectorAll('.ad-slot').forEach(e => e.remove()); }
  function slot() {
    const ad = pick(); if (!ad) return null;
    const box = document.createElement('aside');
    box.className = 'ad-slot'; box.setAttribute('aria-label', '광고');
    box.innerHTML = '<span class="ad-label">광고</span>';
    box.appendChild(frame(ad.code, ad.w, ad.h));
    return box;
  }
  /* 화면을 그린 뒤 부름: 광고 켠 화면이면 위·가운데·아래에 최대 cfg.count(1~3)칸 */
  function place(content, p, a) {
    clear();
    const key = pageKey(p, a);
    if (!key || !pick() || !(cfg.pages || []).includes(key) || !content) return;
    const n = num(cfg.count, 3, 1, 3);
    content.appendChild(slot());                               // 1. 맨 아래
    if (n >= 2) {                                              // 2. 위 (제목 바로 아래)
      const t = content.querySelector(':scope > .page-title, :scope > h2, :scope > .post-head, :scope > article');
      const at = t && t.tagName !== 'ARTICLE' ? t.nextSibling : content.firstChild;
      content.insertBefore(slot(), at);
    }
    if (n >= 3) {                                              // 3. 가운데 (글 본문 아래 · 목록 가운데)
      const body = content.querySelector('.post-body');
      const rows = content.querySelectorAll('.tbl tbody tr');
      const kids = [...content.children].filter(e => !e.classList.contains('ad-slot'));
      if (body) body.after(slot());
      else if (rows.length >= 8) { const tbl = rows[0].closest('table'); tbl.after(slot()); }
      else if (kids.length >= 4) content.insertBefore(slot(), kids[Math.floor(kids.length / 2)]);
      else content.appendChild(slot());
    }
  }
  function setup(settings) { cfg = (settings && settings.ads) || null; }

  window.Ads = { setup, place, frame, clear, PAGES };
})();
