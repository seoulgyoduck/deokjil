/* ==========================================================
   extras.js — 편의 기능
   · 단축키: / 검색 · ? 도움말 · g 다음 h/w/m/s/n/c/p (홈·글쓰기·장터·상점·알림·출석·내 정보) · t 맨 위로 · d 밝게/어둡게
   · 최근 본 글 (홈 화면, 이 브라우저에만 저장)
   없어도 사이트가 동작하도록, 실패하면 조용히 넘어가요.
   ========================================================== */
(function () {
  'use strict';
  const K = window.Common || {};
  const $ = s => document.querySelector(s);
  const esc = K.esc || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const typing = el => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

  /* ---------- 단축키 ---------- */
  const GO = { h: ['#/', '홈'], w: ['#/write', '글쓰기'], m: ['#/market', '덕질 장터'], s: ['#/shop', '상점'], n: ['#/notifications', '알림'], c: ['#/checkin', '출석체크'], p: ['#/me', '내 정보'] };
  let gWait = 0;
  function helpDialog() {
    if (!K.openWin) return;
    const rows = [['/', '글 검색창으로'], ['?', '이 도움말']].concat(Object.entries(GO).map(([k, v]) => ['g ' + k, v[1]])).concat([['t', '맨 위로'], ['d', '밝게/어둡게']]);
    const w = K.openWin({ title: '⌨️ 키보드 단축키', width: 360, html: `<div style="padding:14px"><table class="tbl kbd-help"><tbody>${rows.map(([k, t]) => `<tr><td>${k.split(' ').map(x => `<kbd>${esc(x)}</kbd>`).join(' 다음 ')}</td><td>${esc(t)}</td></tr>`).join('')}</tbody></table>
      <div class="dlg-btns"><button class="btn primary" type="button" data-ok>닫기</button></div></div>` });
    const ok = w.el.querySelector('[data-ok]'); if (ok) ok.onclick = () => w.close();
  }
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (typing(e.target) || document.querySelector('.overlay, .lightbox, .sc-ov')) return;
    const k = e.key;
    if (gWait && Date.now() < gWait) { gWait = 0; if (GO[k]) { e.preventDefault(); location.hash = GO[k][0]; return; } }
    if (k === '/') { const q = $('#q'); if (q) { e.preventDefault(); q.focus(); q.select(); } }
    else if (k === '?') { e.preventDefault(); helpDialog(); }
    else if (k === 'g') gWait = Date.now() + 1200;
    else if (k === 't') window.scrollTo({ top: 0, behavior: 'smooth' });
    else if (k === 'd') { const b = $('#themeBtn'); if (b) b.click(); }
  });

  /* ---------- 최근 본 글 ---------- */
  const content = $('#content');
  const RK = 'deokjil_recent';
  const readRecent = () => { try { return JSON.parse(store.get(RK, '[]')) || []; } catch (e) { return []; } };
  function noteRecent() {
    const m = location.hash.match(/^#\/post\/([^/?]+)/); if (!m) return;
    const id = decodeURIComponent(m[1]);
    const t = content && content.querySelector('.post-title'); if (!t) return;
    const title = t.textContent.replace(/^\s*📌\s*/, '').trim(); if (!title) return;
    const list = readRecent().filter(x => x.id !== id); list.unshift({ id, t: title.slice(0, 80) });
    store.set(RK, JSON.stringify(list.slice(0, 8)));
  }
  function paintRecent() {
    if (!content || (location.hash && location.hash !== '#/' && location.hash !== '#')) return;
    if (content.querySelector('.recent-wrap')) return;
    const col = content.querySelector('.cols > div:last-child'); if (!col) return;
    const list = readRecent(); if (!list.length) return;
    const box = document.createElement('div'); box.className = 'recent-wrap';
    box.innerHTML = `<div class="sub-title"><span>🕘 최근 본 글</span><a href="javascript:void 0" id="recentClear">지우기</a></div>
      <div class="panel sunken" style="padding:6px 8px">${list.map(x => `<div><a href="#/post/${encodeURIComponent(x.id)}">${esc(x.t)}</a></div>`).join('')}</div>`;
    col.prepend(box);
    box.querySelector('#recentClear').onclick = () => { store.del(RK); box.remove(); };
  }
  if (content) {
    let busy = false;
    new MutationObserver(() => {
      if (busy) return; busy = true;
      try { noteRecent(); paintRecent(); } catch (e) {}
      busy = false;
    }).observe(content, { childList: true });
  }

  window.DJExtras = { helpDialog };
})();
