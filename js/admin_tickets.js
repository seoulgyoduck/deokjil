/* ==========================================================
   admin_tickets.js — 운영진 센터 > 🎫 승차권 (#/tickets)
   덕질호 승차권(train_tickets)을 보고 개찰 처리·개찰 취소·좌석 옮기기·반환(포인트 돌려주기 선택),
   탑승 전 승차권 모두 반환·전체 초기화, 승무원 역할 해제를 해요.
   데이터: API.trainPassengers / API.trainAdmin(action, {id, car, seat, giveBack, uid}) · 서버: v36_train_admin.sql
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, fmtDate, alertBox, confirmBox, askText } = K;
  const ROWS = 15, PER = 60, FIRST = 2, MIN_CARS = 8;
  const f = { q: '', st: '', car: '', sort: 'new' };
  const fail = e => alertBox(e.message || String(e), '오류', '⚠️');
  const busy = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { fail(e); } finally { b.disabled = false; } };

  async function view(main) {
    const d = await A.trainPassengers();
    const nick = new Map(d.members.map(m => [m.id, m.nick]));
    const T = (d.tickets || []).map(t => Object.assign({}, t, { nick: nick.get(t.userId) || '(탈퇴)' }));
    const roles = (d.roles || []).filter(r => r.role).map(r => Object.assign({}, r, { nick: nick.get(r.userId) || '(탈퇴)' }));
    const maxCar = T.reduce((a, t) => Math.max(a, t.car), 0), cars = Math.max(MIN_CARS, maxCar);
    const riders = new Set(T.map(t => t.userId)).size, boarded = T.filter(t => t.boarded).length, spent = T.reduce((a, t) => a + (t.fare || 0), 0);
    const perCar = c => T.filter(t => t.car === c).length;

    let list = T.filter(t => (!f.q || t.nick.toLowerCase().includes(f.q.toLowerCase()) || String(t.ticketNo).includes(f.q))
      && (!f.st || (f.st === 'wait' ? !t.boarded : !!t.boarded)) && (!f.car || t.car === +f.car));
    list.sort(f.sort === 'seat' ? (a, b) => a.car - b.car || parseInt(a.seat) - parseInt(b.seat) || a.seat.localeCompare(b.seat) : (a, b) => (b.ticketNo || 0) - (a.ticketNo || 0));

    main.innerHTML = `
      <h2 class="page-title">🎫 덕질호 승차권</h2>
      <div class="cards">
        <div class="card raised"><div class="n">${riders}</div><div class="l">승객(회원)</div></div>
        <div class="card raised"><div class="n">${T.length}</div><div class="l">발권 좌석</div></div>
        <div class="card raised"><div class="n">${boarded}</div><div class="l">탑승</div></div>
        <div class="card raised"><div class="n">${T.length - boarded}</div><div class="l">탑승 전</div></div>
        <div class="card raised"><div class="n">${spent}P</div><div class="l">쓴 포인트</div></div>
        <div class="card raised"><div class="n">${roles.length}</div><div class="l">승무원</div></div>
      </div>
      <div class="sub-title"><span>🚃 호차별 좌석</span><span><a href="main.html#/train" target="_blank" rel="noopener">사이트에서 보기 ↗</a></span></div>
      <div class="at-cars">${Array.from({ length: cars }, (_, i) => i + 1).map(c => `<button type="button" class="at-car${String(c) === f.car ? ' on' : ''}" data-car="${c}">
        <b>${c}호차</b><small>${c <= FIRST ? '특실' : '일반실'}</small><i><em style="width:${Math.round(perCar(c) / PER * 100)}%"></em></i><small>${perCar(c)}/${c === 9 ? PER - 1 : PER}</small></button>`).join('')}</div>
      <div class="sub-title"><span>📋 승차권 ${list.length}장${list.length !== T.length ? ` <small>(전체 ${T.length})</small>` : ''}</span></div>
      <form class="row at-filter" id="atF" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <input class="input" name="q" placeholder="닉네임·승차권 번호" value="${esc(f.q)}" style="width:170px">
        <select class="input" name="st" style="width:auto"><option value="">상태 전체</option><option value="wait"${f.st === 'wait' ? ' selected' : ''}>탑승 전</option><option value="in"${f.st === 'in' ? ' selected' : ''}>탑승</option></select>
        <select class="input" name="car" style="width:auto"><option value="">호차 전체</option>${Array.from({ length: cars }, (_, i) => `<option value="${i + 1}"${String(i + 1) === f.car ? ' selected' : ''}>${i + 1}호차</option>`).join('')}</select>
        <select class="input" name="sort" style="width:auto"><option value="new">최근 발권 순</option><option value="seat"${f.sort === 'seat' ? ' selected' : ''}>좌석 순</option></select>
        <button class="btn sm primary">🔍 보기</button>${f.q || f.st || f.car ? '<button class="btn sm" type="button" id="atClr">✕ 거르기 풀기</button>' : ''}
      </form>
      ${list.length ? `<div style="overflow:auto"><table class="tbl"><thead><tr><th>No.</th><th>승객</th><th>좌석</th><th class="hide-m">도착역</th><th>요금</th><th class="hide-m">발권</th><th>개찰</th><th>작업</th></tr></thead><tbody>
        ${list.map(t => `<tr data-id="${esc(t.id)}">
          <td><small>${String(t.ticketNo || 0).padStart(6, '0')}</small></td>
          <td style="white-space:nowrap"><a href="main.html#/train/${encodeURIComponent(t.nick)}" target="_blank" rel="noopener">${esc(t.nick)}</a></td>
          <td style="white-space:nowrap"><b>${t.car}-${esc(t.seat)}</b>${t.car <= FIRST ? ' <small class="hide-m">특실</small>' : ''}</td>
          <td class="hide-m">${esc(t.dest)}</td>
          <td>${t.fare ? t.fare + 'P' : '<small>무료</small>'}</td>
          <td class="hide-m"><small>${fmtDate(t.paid)}</small></td>
          <td>${t.boarded ? `<span style="color:#13804a">✅ <small class="hide-m">${fmtDate(t.boarded)}</small></span>` : '<small>탑승 전</small>'}</td>
          <td style="white-space:nowrap">${t.boarded ? '<button class="btn sm" type="button" data-a="unboard">개찰 취소</button>' : '<button class="btn sm" type="button" data-a="board">개찰 처리</button>'}
            <button class="btn sm" type="button" data-a="move">옮기기</button>
            <button class="btn sm danger" type="button" data-a="refund">반환</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">승차권이 없어요.</div>'}
      <div class="sub-title"><span>🧑‍✈️ 승무원 역할</span></div>
      ${roles.length ? `<div class="panel raised">${roles.map(r => `<span class="at-role">${esc(r.nick)} · <b>${esc(r.role)}</b> <button class="btn sm" type="button" data-role="${esc(r.userId)}" data-nick="${esc(r.nick)}">해제</button></span>`).join('')}</div>` : '<div class="empty">역할을 고른 회원이 없어요.</div>'}
      <div class="sub-title"><span>⚠️ 한꺼번에</span></div>
      <div class="panel raised row" style="flex-wrap:wrap;gap:8px">
        <button class="btn sm" type="button" id="atWait">🧹 탑승 전 승차권 모두 반환 (${T.length - boarded}장)</button>
        <button class="btn sm danger" type="button" id="atAll">🗑 모든 승차권 지우기 (${T.length}장)</button>
        <small class="hint">한꺼번에 반환할 땐 승객에게 알림이 가지 않아요.</small>
      </div>
      <style>
        .at-cars{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}
        .at-car{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:92px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--face);color:var(--ink);cursor:pointer;font:inherit}
        .at-car.on{border-color:var(--brand);box-shadow:0 0 0 2px var(--brand-lt)}
        .at-car small{font-size:11px;color:var(--ink2)}
        .at-car i{display:block;width:100%;height:6px;border-radius:3px;background:var(--line2);overflow:hidden}
        .at-car em{display:block;height:100%;background:var(--brand)}
        .at-role{display:inline-flex;align-items:center;gap:6px;margin:0 12px 6px 0}
      </style>`;

    const re = () => view(main);
    const fm = main.querySelector('#atF');
    fm.onsubmit = e => { e.preventDefault(); const v = new FormData(fm); f.q = String(v.get('q') || '').trim(); f.st = v.get('st'); f.car = v.get('car'); f.sort = v.get('sort'); re(); };
    const clr = main.querySelector('#atClr'); if (clr) clr.onclick = () => { f.q = ''; f.st = ''; f.car = ''; re(); };
    main.querySelectorAll('[data-car]').forEach(b => { b.onclick = () => { f.car = f.car === b.dataset.car ? '' : b.dataset.car; re(); }; });

    main.querySelectorAll('[data-a]').forEach(b => b.onclick = () => busy(b, async () => {
      const id = b.closest('tr').dataset.id, t = T.find(x => String(x.id) === id); if (!t) return;
      const tid = isNaN(+t.id) ? t.id : +t.id, a = b.dataset.a;
      if (a === 'board' || a === 'unboard') await A.trainAdmin(a, { id: tid });
      else if (a === 'move') {
        const v = await askText('좌석 옮기기', `${t.nick} · ${t.car}호차 ${t.seat} → 새 좌석 (예: 5-12C 또는 5호차 12C)`, '5-12C'); if (v === null) return;
        const m = String(v).toUpperCase().match(/(\d{1,2})\s*(?:호차|-|\s)\s*(\d{1,2}[A-D])/);
        if (!m) throw new Error('좌석을 "호차-좌석" 모양으로 적어 주세요. (예: 5-12C)');
        await A.trainAdmin('move', { id: tid, car: +m[1], seat: m[2] });
      } else if (a === 'refund') {
        if (!(await confirmBox(`${t.nick}님의 ${t.car}호차 ${t.seat} 승차권을 반환할까요? 승객에게 알림이 가요.`, '승차권 반환', '반환', '취소'))) return;
        const giveBack = t.fare > 0 && await confirmBox(`쓴 포인트 ${t.fare}P를 돌려줄까요?`, '포인트', '돌려주기', '안 돌려주기');
        await A.trainAdmin('refund', { id: tid, giveBack });
      }
      await re();
    }));
    main.querySelectorAll('[data-role]').forEach(b => b.onclick = () => busy(b, async () => {
      if (!(await confirmBox(`${b.dataset.nick}님의 승무원 역할을 해제할까요?`, '역할 해제', '해제', '취소'))) return;
      await A.trainAdmin('clear_role', { uid: b.dataset.role }); await re();
    }));
    const bulk = async (action, msg, cnt, typed) => {
      if (!cnt) { alertBox('지울 승차권이 없어요.', '알림', 'ℹ️'); return; }
      if (typed) { const v = await askText('모든 승차권 지우기', `정말 지우려면 "초기화"라고 적어 주세요. (${cnt}장)`); if (v === null) return; if (v.trim() !== '초기화') throw new Error('"초기화"라고 적어야 지워져요.'); }
      else if (!(await confirmBox(msg, '한꺼번에 반환', '반환', '취소'))) return;
      const giveBack = await confirmBox('승객들이 쓴 포인트도 돌려줄까요?', '포인트', '돌려주기', '안 돌려주기');
      const n = await A.trainAdmin(action, { giveBack });
      await alertBox(`${n}장을 처리했어요.`, '완료', '✅'); await re();
    };
    main.querySelector('#atWait').onclick = e => busy(e.currentTarget, () => bulk('refund_waiting', `탑승 전 승차권 ${T.length - boarded}장을 모두 반환할까요?`, T.length - boarded));
    main.querySelector('#atAll').onclick = e => busy(e.currentTarget, () => bulk('reset_all', '', T.length, true));
  }

  window.AdminTickets = { view, handles: p => p === 'tickets' };
})();
