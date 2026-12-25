/* ==========================================================
   card.js — 💳 교통카드 잔액 (#/card, 앱이 읽어서 넘겨 주는 #/card/r/<base64url JSON>)
   · 카드 읽기는 안드로이드 앱(android/ CardActivity, NFC)만 해요. 웹·아이폰 브라우저는 NFC로 교통카드를 못 읽어요.
   · 앱이 넘겨 준 결과는 이 기기(localStorage deokjil_card, 카드 10장)에 저장하고, 로그인했고 '서버에도 저장'이 켜져 있으면
     v58 card_save로 카드번호 해시와 함께 서버에도 → 아이폰 등에선 카드번호를 넣어 마지막 잔액을 조회(card_lookup, 회원만).
   ========================================================== */
(function () {
  'use strict';
  const K = window.Common, esc = K ? K.esc : s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'deokjil_card';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
  const save = v => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 10))); } catch (e) {} };
  const SYNC = 'deokjil_card_sync', NOS = 'deokjil_card_nos';
  const syncOn = () => localStorage.getItem(SYNC) !== '0';
  const loadNos = () => { try { return JSON.parse(localStorage.getItem(NOS)) || []; } catch (e) { return []; } };
  const digits = v => String(v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const fmtNo = v => digits(v).replace(/(.{4})(?=.)/g, '$1-');
  const member = () => !!(window.API && API.isMember && API.isMember());
  const isApp = () => document.documentElement.classList.contains('app') || /android/.test(localStorage.getItem('deokjil_app') || '');
  const money = (c, n) => { const v = Math.abs(Number(n)).toLocaleString(), m = Number(n) < 0 ? '−' : ''; return c.k === 'jp' ? `${m}¥${v}` : `${m}${v}원`; };
  const tail = id => id ? '····' + String(id).slice(-4) : '';
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : new Date(t).toLocaleDateString('ko-KR'); };

  function decode(b64) {
    const s = b64.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
  }

  // 일본 교통 IC 이력 종류
  const JP_PROC = { 1: '운임', 2: '충전', 3: '표 구입', 4: '정산', 5: '정산', 6: '창구 처리', 7: '신규 발급', 8: '공제', 13: '버스', 15: '버스', 17: '재발행', 19: '신칸센', 20: '자동 충전', 31: '버스 충전', 70: '물품 구매', 72: '포인트 충전', 73: '물품 구매(현금 병용)', 75: '입장 정산' };
  function jpKind(h) {
    if (h.term === 0xC7 || h.term === 0xC8) return '🏪 물품 구매';
    if (h.term === 0x05) return '🚌 버스';
    const p = JP_PROC[h.proc] || '이용';
    return (p === '운임' ? '🚃 ' : /충전/.test(p) ? '💴 ' : '') + p;
  }

  function cardHtml(c, i, o) {
    o = o || {};
    const hist = (c.hist || []).map((h, j, a) => {
      let amt = h.amt;
      if (c.k === 'kr') { const older = a[j + 1]; if (older) amt = h.bal - older.bal; else amt = null; }
      else if (amt != null) amt = -amt;   // 앱은 (이전 잔액 − 이번 잔액)을 넣어요 → 쓴 돈은 −
      const kind = c.k === 'jp' ? jpKind(h) : amt > 0 ? '💳 충전' : '🚇 승차·결제';
      return `<tr><td>${esc(h.d)}</td><td>${esc(kind)}</td><td class="cd-amt ${amt > 0 ? 'plus' : ''}">${amt == null ? '' : (amt > 0 ? '+' : '') + money(c, amt)}</td><td>${money(c, h.bal)}</td></tr>`;
    }).join('');
    return `<section class="cd-card ${c.k}">
      <div class="cd-face"><div class="cd-top"><b>${c.k === 'jp' ? '🇯🇵' : '🇰🇷'} ${esc(c.name || '교통카드')}</b><span>${esc(i != null ? fmtNo(c.id) : tail(c.id))}</span></div>
        <div class="cd-bal">${money(c, c.bal)}</div><div class="cd-at">${o.server ? `📱 ${ago(c.at)} 덕질역 앱으로 읽은 잔액` : `${ago(c.at)} 읽음`}${i != null ? ` · <button class="cd-del" data-del="${i}">지우기</button>` : ''}${o.server ? ` · <button class="cd-del" data-forget="${esc(c.id)}">서버에서 지우기</button>` : ''}</div></div>
      ${hist ? `<details class="cd-hist" ${i === 0 || o.server ? 'open' : ''}><summary>최근 이용 ${c.hist.length}건</summary><table><thead><tr><th>날짜</th><th>구분</th><th>금액</th><th>잔액</th></tr></thead><tbody>${hist}</tbody></table>
        ${c.k === 'jp' ? '<p class="cd-note">역 이름은 카드에 번호로만 들어 있어서 아직 안 보여요.</p>' : ''}</details>` : (c.k === 'kr' ? '<p class="cd-note">이 카드는 이용 기록을 읽지 못했어요 (잔액만).</p>' : '')}
    </section>`;
  }

  function lookHtml() {
    const nos = loadNos();
    return `<section class="cd-look"><h3>🔎 카드번호로 조회 <small>아이폰·PC에서도</small></h3>
      <form class="cd-lf"><input id="cdNo" inputmode="numeric" autocomplete="off" maxlength="24" placeholder="카드 뒷면 번호 16자리" aria-label="카드 번호"><button class="btn primary">조회</button></form>
      ${nos.length ? `<div class="cd-nos">${nos.map(x => `<button type="button" data-no="${esc(x.no)}">${esc(x.name || '카드')} ····${esc(x.no.slice(-4))}</button>`).join('')}</div>` : ''}
      <p class="cd-note">안드로이드 덕질역 앱으로 <b>한 번이라도 읽은 카드</b>만 나와요. 실시간이 아니라 <b>마지막으로 앱으로 읽었을 때의 잔액</b>이에요. ${member() ? '' : '<b>로그인한 회원만 조회할 수 있어요.</b>'}</p>
      <div id="cdLookRes"></div></section>`;
  }

  async function lookup(no) {
    const box = document.getElementById('cdLookRes'); if (!box) return;
    no = digits(no);
    if (!member()) { box.innerHTML = '<div class="cd-err">로그인한 회원만 조회할 수 있어요. <a href="#/login">로그인</a></div>'; return; }
    if (no.length < 8) { box.innerHTML = '<div class="cd-err">카드 번호를 끝까지 적어 주세요.</div>'; return; }
    box.innerHTML = '<div class="empty">조회 중…</div>';
    try {
      const c = await API.cardLookup(no);
      if (!c) { box.innerHTML = `<div class="cd-err">이 카드(····${esc(no.slice(-4))})는 아직 덕질역 앱으로 읽은 기록이 없어요.<br>안드로이드 폰에서 덕질역 앱을 켜고 카드를 한 번 대면 여기서 보여요.</div>`; return; }
      const nos = loadNos().filter(x => x.no !== no); nos.unshift({ no, name: c.name }); try { localStorage.setItem(NOS, JSON.stringify(nos.slice(0, 5))); } catch (e) {}
      box.innerHTML = cardHtml(c, null, { server: true });
      box.querySelector('[data-forget]')?.addEventListener('click', async () => {
        if (!confirm('서버에 저장된 이 카드의 잔액·이용 기록을 지울까요?')) return;
        try { await API.cardForget(no); try { localStorage.setItem(NOS, JSON.stringify(loadNos().filter(x => x.no !== no))); } catch (e) {} view(); } catch (e) { alert(e.message); }
      });
    } catch (e) { box.innerHTML = `<div class="cd-err">⚠️ ${esc(e.message)}</div>`; }
  }

  function view(a, b) {
    const content = document.getElementById('content');
    let list = load(), msg = '', fresh = null;
    if (a === 'r' && b) {
      try {
        const c = decode(b);
        if (c.err) msg = `<div class="cd-err">⚠️ ${esc(c.err)}</div>`;
        else {
          list = list.filter(x => !(x.k === c.k && x.id && x.id === c.id) && x.at !== c.at);
          list.unshift(c); save(list); fresh = c;
        }
      } catch (e) { msg = '<div class="cd-err">⚠️ 카드 정보를 못 알아봤어요. 다시 대 주세요.</div>'; }
      history.replaceState(null, '', location.pathname + location.search + '#/card');
    }
    const app = isApp();
    content.innerHTML = `<div class="cd-wrap">
      <h2 class="page-title">💳 교통카드 잔액</h2>
      ${msg}<div id="cdSync"></div>
      <div class="cd-how">${app
        ? '<b>📱 폰 뒷면 가운데에 카드를 대세요.</b><br>NFC가 꺼져 있으면 설정 → 연결 → NFC를 켜 주세요. 2초쯤 떼지 말고 대고 있으면 잔액이 떠요.'
        : '<b>카드를 직접 읽는 건 덕질역 안드로이드 앱에서만 돼요.</b><br>아이폰·PC는 아래 <b>카드번호로 조회</b>를 쓰세요 — 앱으로 읽은 적 있는 카드의 마지막 잔액이 나와요. <a href="#/app">📲 앱 설치</a>'}
        <div class="cd-kinds"><span>🇰🇷 티머니 · 캐시비 · 레일플러스</span><span>🇯🇵 Suica · PASMO · ICOCA · はやかけん · nimoca · SUGOCA · manaca · Kitaca 등</span></div></div>
      ${app ? '' : lookHtml()}
      ${list.length ? list.map((c, i) => cardHtml(c, i)).join('') : (app ? '<div class="empty">아직 읽은 카드가 없어요.</div>' : '')}
      ${app ? lookHtml() : ''}
      <label class="cd-sync"><input type="checkbox" id="cdSyncOn" ${syncOn() ? 'checked' : ''}> ☁️ 앱으로 읽은 카드를 서버에도 저장 (아이폰에서 카드번호로 조회)</label>
      <p class="cd-note">서버엔 카드번호 대신 그 해시와 잔액·최근 이용 기록만 저장하고, 90일 동안 안 읽으면 지워요. 카드번호를 아는 회원은 조회할 수 있으니 카드 번호는 남에게 보여 주지 마세요. 후불·신용 교통카드는 잔액이 없어서 안 나와요.</p>
    </div>`;
    content.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', () => { const l = load(); l.splice(+btn.dataset.del, 1); save(l); view(); }));
    content.querySelector('#cdSyncOn').addEventListener('change', e => { try { localStorage.setItem(SYNC, e.target.checked ? '1' : '0'); } catch (x) {} });
    const f = content.querySelector('.cd-lf'), inp = content.querySelector('#cdNo');
    inp.addEventListener('input', () => { const d = digits(inp.value); if (/^\d+$/.test(d)) inp.value = fmtNo(d); });
    f.addEventListener('submit', e => { e.preventDefault(); lookup(inp.value); });
    content.querySelectorAll('[data-no]').forEach(btn => btn.addEventListener('click', () => { inp.value = fmtNo(btn.dataset.no); lookup(btn.dataset.no); }));
    if (fresh && fresh.id && syncOn()) {
      const box = content.querySelector('#cdSync');
      if (!member()) box.innerHTML = '<div class="cd-ok">로그인하면 이 카드를 아이폰에서도 카드번호로 조회할 수 있어요.</div>';
      else API.cardSave(fresh).then(() => { box.innerHTML = `<div class="cd-ok">☁️ 서버에도 저장했어요 — 아이폰에서 카드번호(····${esc(String(fresh.id).slice(-4))})로 조회할 수 있어요.</div>`; })
        .catch(e => { box.innerHTML = `<div class="cd-err">서버 저장 실패: ${esc(e.message)}</div>`; });
    }
  }
  window.Card = { view, _decode: decode };
})();
