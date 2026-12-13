/* ==========================================================
   admin_stamp.js — 운영진 센터 > 🚉 스탬프 랠리 (#/stamps, 한 사람 #/stamps/<회원 id>)
   완주 신청(열차 사진·신청 역·시각) 승인/반려, 수상한 도장(오차 0·딱 떨어지는 좌표), 최근 도장,
   한 사람 동선(도장 사이 거리·시간·속도) 보기 · 도장 하나 지우기 · 모두 지우기(포인트 회수)+이용 막기 · 막기 풀기.
   데이터: api_stamp.js (서버 v50_stamp.sql)
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, alertBox, confirmBox, askText } = K;
  const fail = e => alertBox(e.message || String(e), '오류', '⚠️');
  const kst = t => t ? new Date(new Date(t).getTime() + 9 * 36e5).toISOString().slice(0, 16).replace('T', ' ') : '';
  if (!document.getElementById('asCss')) {
    const st = document.createElement('style'); st.id = 'asCss';
    st.textContent = '.as-claims{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;margin:8px 0 16px}.as-c{padding:10px;border-radius:10px}.as-c img{width:100%;max-height:220px;object-fit:cover;border-radius:8px;background:#0001;cursor:zoom-in}.as-c.pending{outline:2px solid #f5a200}.as-c p{margin:4px 0;font-size:13px}.as-flag{color:#e5484d;font-weight:700}.as-fast{color:#e5484d;font-weight:700}';
    document.head.appendChild(st);
  }

  async function view(main) {
    const uid = location.hash.replace(/^#\/?/, '').split('/')[1];
    if (uid) return userView(main, uid);
    const d = await A.stampAdmin(), s = d.stats || {};
    const vrow = v => `<tr><td>${esc(kst(v.at))}</td><td><a href="#/stamps/${esc(v.userId)}">${esc(v.nick || '?')}</a></td><td>${esc(v.station)}</td><td class="c">${v.dist}m</td><td class="c">±${v.acc}m</td><td class="c">${v.flag ? '<span class="as-flag">⚠ 수상</span>' : ''}</td></tr>`;
    const vtbl = list => list.length ? `<table class="tbl"><thead><tr><th>시각(KST)</th><th>회원</th><th>역</th><th>거리</th><th>오차</th><th></th></tr></thead><tbody>${list.map(vrow).join('')}</tbody></table>` : '<p class="hint">없어요.</p>';
    const claims = d.claims || [];
    main.innerHTML = `
      <h2 class="page-title">🚉 스탬프 랠리</h2>
      <p class="hint">완주 신청은 사진 속 열차(행선·차량)가 <b>신청 시각에 그 역에 실제로 들어온 열차</b>인지 보고 승인해 주세요. 예전 사진·남의 사진·AI 사진이면 반려하고, 조작이 분명하면 그 회원 기록을 모두 지워요. <a href="main.html#/stamp" target="_blank" rel="noopener">사이트에서 보기 ↗</a></p>
      <div class="cards"><div class="card raised"><div class="n">${s.visits || 0}</div><div class="l">전체 도장</div></div><div class="card raised"><div class="n">${s.people || 0}</div><div class="l">참가자</div></div>
        <div class="card raised"><div class="n">${s.today || 0}</div><div class="l">오늘 도장</div></div><div class="card raised"><div class="n"${claims.some(c => c.status === 'pending') ? ' style="color:#f5a200"' : ''}>${claims.filter(c => c.status === 'pending').length}</div><div class="l">확인 기다림</div></div></div>
      <div class="sub-title"><span>🏅 완주 신청</span></div>
      <div class="as-claims">${claims.map(c => `<div class="as-c raised ${esc(c.status)}" data-u="${esc(c.userId)}" data-l="${esc(c.line)}">
        ${c.photo ? `<a href="${esc(c.photo)}" target="_blank" rel="noopener"><img src="${esc(c.photo)}" alt="완주 신청 사진" loading="lazy"></a>` : ''}
        <p><b>${esc(c.line)}</b> · <a href="#/stamps/${esc(c.userId)}">${esc(c.nick || '?')}</a></p>
        <p>📍 ${esc(c.station)} (${c.dist}m) · 🕘 ${esc(kst(c.at))}</p>
        ${c.status === 'pending' ? '<div class="row" style="gap:6px"><button class="btn sm primary" type="button" data-ok>✅ 승인</button><button class="btn sm" type="button" data-no>❌ 반려</button></div>'
          : `<p>${c.status === 'ok' ? '✅ 승인' : '❌ 반려'} ${esc(kst(c.decided))} ${esc(c.note || '')}</p>`}</div>`).join('') || '<p class="hint">아직 신청이 없어요.</p>'}</div>
      <div class="sub-title"><span>⚠ 수상한 도장</span><span class="hint">위치 오차 0m, 소수점이 딱 떨어지는 좌표 등 (가짜 GPS일 수 있어요)</span></div>${vtbl(d.suspect || [])}
      <div class="sub-title"><span>🕘 최근 도장</span></div>${vtbl(d.recent || [])}
      <div class="sub-title"><span>🚫 이용 막은 회원</span></div>
      ${(d.bans || []).length ? `<table class="tbl"><tbody>${d.bans.map(b => `<tr><td><a href="#/stamps/${esc(b.userId)}">${esc(b.nick || '?')}</a></td><td>${esc(b.reason || '')}</td><td>${esc(kst(b.at))}</td><td class="c"><button class="btn sm" type="button" data-unban="${esc(b.userId)}">막기 풀기</button></td></tr>`).join('')}</tbody></table>` : '<p class="hint">없어요.</p>'}`;
    main.querySelectorAll('.as-c [data-ok], .as-c [data-no]').forEach(b => b.onclick = async () => {
      const c = b.closest('.as-c'), ok = b.hasAttribute('data-ok');
      try {
        let note = '';
        if (ok) { if (!(await confirmBox(`${c.dataset.l} 완주를 승인할까요? 배지와 보너스 포인트를 줘요.`, '승인', '승인', '취소'))) return; }
        else { note = await askText('반려 이유', '회원에게 알림으로 보내요.', '예: 사진 속 열차가 그 시각 열차와 달라요'); if (note == null) return; }
        await A.stampReview(c.dataset.u, c.dataset.l, ok, note); view(main);
      } catch (e) { fail(e); }
    });
    main.querySelectorAll('[data-unban]').forEach(b => b.onclick = async () => { try { await A.stampUnban(b.dataset.unban); view(main); } catch (e) { fail(e); } });
  }

  async function userView(main, uid) {
    const [list, sts] = await Promise.all([A.stampAdminUser(uid), A.stampStations()]);
    const by = new Map(sts.map(s => [s.id, s]));
    const m = (a, b) => { const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lng - a.lng) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(h)); };
    const rows = list.map((v, i) => {
      const p = i && list[i - 1], a = p && by.get(p.station), b = by.get(v.station);
      let gap = '';
      if (a && b) { const km = m(a, b), h = (new Date(v.at) - new Date(p.at)) / 36e5, sp = km / Math.max(h, 1 / 60);
        gap = `${km.toFixed(1)}km · ${h < 1 ? Math.round(h * 60) + '분' : h.toFixed(1) + '시간'} · <span class="${sp > 120 ? 'as-fast' : ''}">${Math.round(sp)}km/h</span>`; }
      return `<tr><td>${esc(kst(v.at))}</td><td>${esc(v.station)}</td><td class="c">${v.dist}m</td><td class="c">±${v.acc}m</td><td>${gap}</td><td class="c">${v.flag ? '<span class="as-flag">⚠</span>' : ''}</td><td class="c"><button class="btn sm" type="button" data-del="${esc(v.station)}">🗑</button></td></tr>`;
    }).join('');
    main.innerHTML = `<a class="btn sm" href="#/stamps">← 스탬프 랠리</a>
      <h2 class="page-title">🚉 회원 도장 기록 <small class="hint">${list.length}역</small></h2>
      <p class="hint">도장 사이 이동 속도가 시속 120km를 넘으면 빨간색이에요(서버는 300km 넘으면 막아요). 전철로 갈 수 없는 동선이면 조작을 의심해 보세요.</p>
      <div class="row" style="gap:6px;margin:8px 0"><button class="btn sm danger" type="button" id="asWipe">🧹 모두 지우기 + 포인트 회수</button><button class="btn sm danger" type="button" id="asBan">🚫 모두 지우고 랠리 막기</button></div>
      <table class="tbl"><thead><tr><th>시각(KST)</th><th>역</th><th>거리</th><th>오차</th><th>전 도장에서</th><th></th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="c">도장이 없어요.</td></tr>'}</tbody></table>`;
    main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!(await confirmBox(`${b.dataset.del}역 도장을 지울까요? (3P 회수)`, '도장 지우기', '지우기', '취소'))) return;
      try { await A.stampWipe(uid, b.dataset.del, false, ''); userView(main, uid); } catch (e) { fail(e); }
    });
    const wipe = async ban => {
      const why = await askText(ban ? '모두 지우고 막기' : '모두 지우기', '이유(회원에게 알림으로 가요)', '예: 위치 조작 확인'); if (why == null) return;
      try { const r = await A.stampWipe(uid, null, ban, why); await alertBox(`도장 ${r.removed}개를 지우고 ${r.points || 0}P를 회수했어요.`, '완료', '✅'); userView(main, uid); } catch (e) { fail(e); }
    };
    main.querySelector('#asWipe').onclick = () => wipe(false);
    main.querySelector('#asBan').onclick = () => wipe(true);
  }

  window.AdminStamp = { view, handles: p => p === 'stamps' };
})();
