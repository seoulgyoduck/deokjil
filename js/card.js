/* ==========================================================
   card.js — 💳 교통카드 잔액 (#/card, 앱이 읽어서 넘겨 주는 #/card/r/<base64url JSON>)
   · 카드 읽기는 안드로이드 앱(android/ CardActivity, NFC)만 해요. 웹·아이폰 브라우저는 NFC로 교통카드를 못 읽어요.
   · 앱이 넘겨 준 결과는 이 기기에만 저장(localStorage deokjil_card, 카드 10장) — 서버로 보내지 않아요.
   ========================================================== */
(function () {
  'use strict';
  const K = window.Common, esc = K ? K.esc : s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'deokjil_card';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
  const save = v => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 10))); } catch (e) {} };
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

  function cardHtml(c, i) {
    const hist = (c.hist || []).map((h, j, a) => {
      let amt = h.amt;
      if (c.k === 'kr') { const older = a[j + 1]; if (older) amt = h.bal - older.bal; else amt = null; }
      else if (amt != null) amt = -amt;   // 앱은 (이전 잔액 − 이번 잔액)을 넣어요 → 쓴 돈은 −
      const kind = c.k === 'jp' ? jpKind(h) : amt > 0 ? '💳 충전' : '🚇 승차·결제';
      return `<tr><td>${esc(h.d)}</td><td>${esc(kind)}</td><td class="cd-amt ${amt > 0 ? 'plus' : ''}">${amt == null ? '' : (amt > 0 ? '+' : '') + money(c, amt)}</td><td>${money(c, h.bal)}</td></tr>`;
    }).join('');
    return `<section class="cd-card ${c.k}">
      <div class="cd-face"><div class="cd-top"><b>${c.k === 'jp' ? '🇯🇵' : '🇰🇷'} ${esc(c.name || '교통카드')}</b><span>${esc(tail(c.id))}</span></div>
        <div class="cd-bal">${money(c, c.bal)}</div><div class="cd-at">${ago(c.at)} 읽음${i != null ? ` · <button class="cd-del" data-del="${i}">지우기</button>` : ''}</div></div>
      ${hist ? `<details class="cd-hist" ${i === 0 ? 'open' : ''}><summary>최근 이용 ${c.hist.length}건</summary><table><thead><tr><th>날짜</th><th>구분</th><th>금액</th><th>잔액</th></tr></thead><tbody>${hist}</tbody></table>
        ${c.k === 'jp' ? '<p class="cd-note">역 이름은 카드에 번호로만 들어 있어서 아직 안 보여요.</p>' : ''}</details>` : (c.k === 'kr' ? '<p class="cd-note">이 카드는 이용 기록을 읽지 못했어요 (잔액만).</p>' : '')}
    </section>`;
  }

  function view(a, b) {
    const content = document.getElementById('content');
    let list = load(), msg = '';
    if (a === 'r' && b) {
      try {
        const c = decode(b);
        if (c.err) msg = `<div class="cd-err">⚠️ ${esc(c.err)}</div>`;
        else {
          list = list.filter(x => !(x.k === c.k && x.id && x.id === c.id) && x.at !== c.at);
          list.unshift(c); save(list);
        }
      } catch (e) { msg = '<div class="cd-err">⚠️ 카드 정보를 못 알아봤어요. 다시 대 주세요.</div>'; }
      history.replaceState(null, '', location.pathname + location.search + '#/card');
    }
    const app = isApp();
    content.innerHTML = `<div class="cd-wrap">
      <h2 class="page-title">💳 교통카드 잔액</h2>
      ${msg}
      <div class="cd-how">${app
        ? '<b>📱 폰 뒷면 가운데에 카드를 대세요.</b><br>NFC가 꺼져 있으면 설정 → 연결 → NFC를 켜 주세요. 2초쯤 떼지 말고 대고 있으면 잔액이 떠요.'
        : '<b>카드 읽기는 덕질역 안드로이드 앱에서만 돼요.</b><br>브라우저(특히 아이폰)는 교통카드 NFC를 못 읽어요. <a href="#/app">📲 앱 설치</a> 뒤 앱을 켜고 카드를 대 보세요.'}
        <div class="cd-kinds"><span>🇰🇷 티머니 · 캐시비 · 레일플러스</span><span>🇯🇵 Suica · PASMO · ICOCA 등</span></div></div>
      ${list.length ? list.map((c, i) => cardHtml(c, i)).join('') : '<div class="empty">아직 읽은 카드가 없어요.</div>'}
      <p class="cd-note">읽은 잔액은 이 기기에만 저장돼요 (서버로 보내지 않아요). 후불·신용 교통카드는 잔액이 없어서 안 나와요.</p>
    </div>`;
    content.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', () => { const l = load(); l.splice(+btn.dataset.del, 1); save(l); view(); }));
  }
  window.Card = { view, _decode: decode };
})();
