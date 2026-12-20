/* ==========================================================
   tripnav.js — 🧭 길 안내 (길찾기 결과의 '안내 시작')
   · 걷기 → 타기 → (갈아타기) → 내리기를 단계로 나눠 화면 아래 안내판으로 보여 줘요.
   · GPS(watchPosition)로 지금 단계를 따라가요: 걷기는 남은 거리, 타는 중엔 지나간 정류장·역을 세서
     2정거장 전 · 다음 정거장 · 도착 때 알림(브라우저 알림 + 진동 + 음성).
   · 지하에서 GPS가 끊기면(45초 넘게 소식 없음·정확도 300m 넘음) 탄 뒤 지난 시간으로 어림해요.
   · 페이지가 열려 있어야 동작해요(화면 켜짐 유지 Wake Lock). 다른 화면으로 가도 안내판은 남아요.
   window.TripNav.start(p, deps) — deps: { busStops(l), waitInfo(l) }
   ========================================================== */
(function () {
  'use strict';
  const esc = s => window.Common ? window.Common.esc(s) : String(s);
  const dist = (a, b) => { const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const has = q => q && q.lat != null && q.lng != null && isFinite(q.lat) && isFinite(q.lng);
  const SKEY = 'deokjil_nav_voice';
  let N = null;   // 지금 안내

  /* ---------- 단계 만들기 ---------- */
  async function steps(p, deps) {
    const out = [];
    if (p.kind === 'walk' || !p.legs || !p.legs.length) { out.push({ k: 'walk', to: p.B, last: true, text: `<b>${esc(p.B.n)}</b>까지 걸어가세요` }); return out; }
    const rides = p.legs.filter(l => l.k !== 'walk');
    const unit = l => l.k === 'bus' || l.k === 'car' ? '정류장' : '역';
    out.push({ k: 'walk', to: rides[0].f, text: `<b>${esc(rides[0].f.n)}</b>${rides[0].k === 'bus' ? ' 정류장' : ''}으로 걸어가세요` });
    for (const [i, l] of rides.entries()) {
      if (i) out.push({ k: 'walk', to: l.f, xfer: true, text: `<b>${esc(rides[i - 1].t.n)}</b>에서 내려 <b>${esc(l.f.n)}</b>(으)로 갈아타러 가세요` });
      let stops = null;
      if (l.nodes) stops = l.nodes.map(n => ({ n: n.name, lat: n.ll[0], lng: n.ll[1] }));
      else if (l.list) stops = l.list.map(x => ({ n: x.n || x.name, lat: x.lat, lng: x.lng, tm: x.tm }));
      else if (l.k === 'bus' && deps.busStops) stops = await deps.busStops(l).catch(() => null);
      if (!stops || stops.length < 2) stops = [{ n: l.f.n, lat: l.f.lat, lng: l.f.lng }, { n: l.t.n, lat: l.t.lat, lng: l.t.lng }];
      const nm = l.alts && l.alts.length > 1 ? l.alts.map(a => a.nm).join('·') : l.nm;
      out.push({ k: 'ride', l, mode: l.k, nm, color: l.color || '#3182f6', unit: unit(l), stops, min: Math.max(1, l.min || 1),
        icon: l.k === 'bus' ? '🚌' : l.k === 'train' ? '🚆' : l.k === 'car' ? '🚕' : '🚇',
        toward: [l.toward ? (/(방면|순환|행)$/.test(l.toward) ? l.toward : l.toward + ' 방면') : '', l.nodes && l.nodes[1] ? '다음 역 ' + l.nodes[1].name : ''].filter(Boolean).join(' · ') });
    }
    const last = rides[rides.length - 1];
    if (!has(last.t) || !has(p.B) || dist(last.t, p.B) > 80) out.push({ k: 'walk', to: p.B, last: true, text: `<b>${esc(last.t.n)}</b>에서 <b>${esc(p.B.n)}</b>까지 걸어가세요` });
    return out;
  }

  /* ---------- 알림 ---------- */
  async function notify(title, body, strong) {
    if (!N) return;
    N.msg = { title, body, t: Date.now(), strong }; paint();
    try { navigator.vibrate && navigator.vibrate(strong ? [300, 120, 300, 120, 500] : 200); } catch (e) {}
    if (N.voice && window.speechSynthesis) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(title.replace(/[^\p{L}\p{N}\s.,·]/gu, '') + '. ' + body); u.lang = 'ko-KR'; speechSynthesis.speak(u); } catch (e) {} }
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!document.hidden && !strong) return;
    const opt = { body, tag: 'deokjil-nav', renotify: true, requireInteraction: !!strong, icon: 'images/icon-192.png', badge: 'images/icon-192.png', vibrate: strong ? [300, 120, 300] : [200], data: { url: location.href } };
    try { const r = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (r) { await r.showNotification(title, opt); return; } } catch (e) {}
    try { new Notification(title, opt); } catch (e) {}
  }
  const once = (k, f) => { if (N.sent.has(k)) return; N.sent.add(k); f(); };

  /* ---------- 진행 ---------- */
  function go(i) {
    if (!N) return;
    N.si = Math.max(0, Math.min(N.steps.length, i));
    const s = N.steps[N.si];
    if (s && s.k === 'ride') { s.ri = s.ri || 0; s.board = s.board || 0; }
    if (!s) { if (!N.quiet) notify('🏁 도착했어요', `${N.p.B.n}에 도착했어요. 안내를 마칠게요.`, true); setTimeout(() => N && N.si >= N.steps.length && stop(), 15000); }
    paint(); if (s && s.k === 'ride' && !s.board) wait(s);
  }
  function arriveWalk(s) {
    const nx = N.steps[N.si + 1];
    if (s.last) { go(N.steps.length); return; }
    if (nx && nx.k === 'ride') once('at' + N.si, () => notify(`${nx.mode === 'bus' ? '🚏' : '🚉'} ${nx.l.f.n} 도착`, `${nx.nm}${nx.mode === 'bus' ? '번' : ''} 타세요${nx.toward ? ' · ' + nx.toward : ''}`, false));
    go(N.si + 1);
  }
  function board(s) { if (!s.board) { s.board = Date.now(); paint(); } }
  function setRi(s, j) {
    const L = s.stops.length - 1; j = Math.max(s.ri, Math.min(L, j)); if (j === s.ri && s.ri) return;
    s.ri = j; if (j > 0) board(s);
    const left = L - j, end = s.stops[L].n;
    if (left === 2) once('r2-' + N.si, () => notify(`${s.icon} 2${s.unit} 뒤 내려요`, `${end}에서 내리세요.`, false));
    if (left === 1) once('r1-' + N.si, () => notify(`🔔 다음 ${s.unit}에서 내리세요`, `${end} — 내릴 준비 하세요.`, true));
    if (left === 0) {
      const nx = N.steps[N.si + 1];
      once('off' + N.si, () => notify(`🚪 지금 내리세요 · ${end}`, nx ? nx.text.replace(/<[^>]+>/g, '') : '도착했어요. 안내를 마칠게요.', true));
      if (!nx) N.quiet = true;
      go(N.si + 1); return;
    }
    paint();
  }
  function onPos(pos) {
    if (!N) return;
    const c = { lat: pos.coords.latitude, lng: pos.coords.longitude }, acc = pos.coords.accuracy || 999;
    N.pos = c; N.acc = acc; N.fix = Date.now();
    const s = N.steps[N.si]; if (!s) { paint(); return; }
    if (s.k === 'walk') {
      if (!has(s.to)) { paint(); return; }
      s.left = dist(c, s.to);
      if (s.left < Math.max(45, Math.min(acc, 120))) arriveWalk(s); else paint();
      return;
    }
    // 타는 중: 정확도가 괜찮을 때만 정류장·역 세기 (뒤로는 안 감)
    if (acc > 300 || !s.stops.every(has)) { paint(); return; }
    const L = s.stops.length - 1, R = s.mode === 'train' ? 1200 : s.mode === 'sub' ? 450 : 200;
    let bj = -1, bd = 1e9;
    for (let j = s.ri; j <= L; j++) { const d = dist(c, s.stops[j]); if (d < bd) { bd = d; bj = j; } }
    if (!s.board && dist(c, s.stops[0]) > 350) board(s);   // 출발 정류장에서 벗어났으면 탄 걸로
    if (bj > s.ri && bd < R) setRi(s, bj); else paint();
  }
  // GPS가 없거나 끊기면 탄 뒤 지난 시간으로 어림 (지하철은 지하라서 거의 이쪽)
  function tick() {
    if (!N) return;
    const s = N.steps[N.si];
    if (s && s.k === 'ride' && s.board) {
      const stale = !N.fix || Date.now() - N.fix > 45000 || N.acc > 300 || !s.stops.every(has);
      const L = s.stops.length - 1, el = (Date.now() - s.board) / 60000;
      if (stale) { const est = Math.min(L, Math.floor(L * el / s.min)); if (est > s.ri && (est < L || el >= s.min)) setRi(s, est); }
    }
    paint();
  }
  function wait(s) {
    if (!N || !N.deps.waitInfo) return;
    const si = N.si;
    N.deps.waitInfo(s.l).then(h => { if (N && N.si === si) { s.wait = h; paint(); } }).catch(() => {});
  }

  /* ---------- 화면 ---------- */
  const clk = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const mtxt = m => m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';
  function paint() {
    if (!N) return;
    const el = N.el, s = N.steps[N.si], tot = N.steps.length;
    let body = '';
    if (!s) body = `<div class="tn-main"><span class="tn-ic" style="--c:#12a46b">🏁</span><div class="tn-tx"><b>${esc(N.p.B.n)} 도착</b><small>수고했어요! 안내를 마칠게요.</small></div></div>`;
    else if (s.k === 'walk') {
      const left = s.left != null ? s.left : has(N.pos) && has(s.to) ? dist(N.pos, s.to) : null;
      body = `<div class="tn-main"><span class="tn-ic" style="--c:#8b95a1">🚶</span><div class="tn-tx"><b>${s.text}</b><small>${left != null ? `직선으로 ${mtxt(left)} 남음 · 걸어서 약 ${Math.max(1, Math.round(left * 1.3 / 70))}분` : '위치를 찾는 중…'}</small></div></div>`;
    } else {
      const L = s.stops.length - 1, left = L - s.ri, nx = s.stops[Math.min(L, s.ri + 1)];
      const head = s.board ? `${esc(s.nm)}${s.mode === 'bus' ? '번' : ''} 타고 가는 중 · <em>${left}${s.unit} 남음</em>` : `<b>${esc(s.l.f.n)}</b>에서 ${esc(s.nm)}${s.mode === 'bus' ? '번' : ''} 타세요`;
      const sub = s.board ? `다음 ${esc(nx.n)} · 내릴 곳 <b>${esc(s.stops[L].n)}</b>` : `${s.toward ? esc(s.toward) + ' · ' : ''}${L}${s.unit} 가서 <b>${esc(s.stops[L].n)}</b>에서 내려요`;
      const dots = L <= 30 ? `<div class="tn-dots" style="--c:${esc(s.color)}">${s.stops.map((x, j) => `<i class="${j < s.ri ? 'done' : j === s.ri ? 'now' : ''}${j === L ? ' end' : ''}" title="${esc(x.n)}"></i>`).join('')}</div>`
        : `<div class="tn-bar" style="--c:${esc(s.color)}"><i style="width:${Math.round(100 * s.ri / L)}%"></i></div>`;
      body = `<div class="tn-main"><span class="tn-ic" style="--c:${esc(s.color)}">${s.icon}</span><div class="tn-tx"><b>${head}</b><small>${sub}</small></div></div>${dots}
        ${!s.board ? `${s.wait ? `<div class="tn-wait">${s.wait}</div>` : ''}<button type="button" class="btn primary tn-board" data-a="board">탔어요 ▶</button>` : ''}`;
    }
    const gps = !N.fix ? '📍 위치 찾는 중' : Date.now() - N.fix > 45000 ? '📍 위치 끊김 · 시간으로 어림' : `📍 정확도 ${Math.round(N.acc)}m`;
    const m = N.msg && Date.now() - N.msg.t < 20000 ? `<div class="tn-msg${N.msg.strong ? ' strong' : ''}"><b>${esc(N.msg.title)}</b> ${esc(N.msg.body)}</div>` : '';
    el.innerHTML = `<div class="tn-head"><b>🧭 길 안내</b><span>${Math.min(N.si + 1, tot)}/${tot}단계 · ${esc(N.p.B.n)} ${clk(N.eta)} 도착 예정</span>
        <button type="button" data-a="voice" title="음성 안내" aria-pressed="${N.voice}">${N.voice ? '🔊' : '🔇'}</button><button type="button" data-a="min" title="접기">${N.min ? '▴' : '▾'}</button><button type="button" data-a="end" title="안내 끝내기">✕</button></div>
      ${N.min ? '' : `${m}${body}<div class="tn-foot"><button type="button" class="btn sm" data-a="prev"${N.si ? '' : ' disabled'}>◀ 이전</button><small>${gps}${N.perm === 'denied' ? ' · 🔕 알림 꺼짐' : ''}</small><button type="button" class="btn sm" data-a="next"${s ? '' : ' disabled'}>다음 ▶</button></div>`}`;
    el.classList.toggle('min', !!N.min);
  }
  function onClick(e) {
    const b = e.target.closest('[data-a]'); if (!b || !N) return;
    const a = b.dataset.a, s = N.steps[N.si];
    if (a === 'end') stop();
    else if (a === 'min') { N.min = !N.min; paint(); }
    else if (a === 'voice') { N.voice = !N.voice; try { localStorage.setItem(SKEY, N.voice ? '1' : '0'); } catch (x) {} paint(); }
    else if (a === 'board' && s) board(s);
    else if (a === 'prev') { const p = N.steps[N.si - 1]; if (p && p.k === 'ride') { p.ri = 0; p.board = 0; } go(N.si - 1); }
    else if (a === 'next') { if (s && s.k === 'ride' && !s.board) board(s); else go(N.si + 1); }
  }

  /* ---------- 시작 · 끝 ---------- */
  async function wake() { try { if (N && navigator.wakeLock && !document.hidden) N.lock = await navigator.wakeLock.request('screen'); } catch (e) {} }
  function onVis() { if (!document.hidden) { wake(); tick(); } }
  async function start(p, deps) {
    stop(true);
    if (!navigator.geolocation) { alert('이 브라우저는 위치를 알 수 없어서 안내를 할 수 없어요.'); return; }
    const el = document.createElement('section'); el.className = 'tn'; el.setAttribute('aria-live', 'polite'); el.setAttribute('aria-label', '길 안내');
    el.innerHTML = '<div class="tn-head"><b>🧭 길 안내</b><span>준비 중…</span></div>';
    document.body.appendChild(el); document.documentElement.classList.add('tn-on');
    let voice = true; try { voice = localStorage.getItem(SKEY) !== '0'; } catch (e) {}
    N = { p, deps, el, si: 0, steps: [], sent: new Set(), voice, eta: new Date(Date.now() + ((p.leave || 0) + p.total) * 60000), perm: 'Notification' in window ? Notification.permission : 'denied' };
    el.addEventListener('click', onClick);
    if ('Notification' in window && Notification.permission === 'default') { try { N.perm = await Notification.requestPermission(); } catch (e) {} }
    const me = N;
    me.steps = await steps(p, deps || {});
    if (N !== me) return;
    N.watch = navigator.geolocation.watchPosition(onPos, err => { if (N && err.code === 1) { N.msg = { title: '위치 권한이 없어요', body: '위치를 허용해야 내릴 곳을 알려 줄 수 있어요. ◀ ▶로 직접 넘길 수 있어요.', t: Date.now() + 1e9 }; paint(); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    N.timer = setInterval(tick, 5000);
    document.addEventListener('visibilitychange', onVis);
    wake(); go(0);
  }
  function stop(silent) {
    if (!N) return;
    try { navigator.geolocation.clearWatch(N.watch); } catch (e) {}
    clearInterval(N.timer); document.removeEventListener('visibilitychange', onVis);
    try { N.lock && N.lock.release(); } catch (e) {}
    try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) {}
    N.el.remove(); document.documentElement.classList.remove('tn-on'); N = null;
  }
  window.TripNav = { start, stop, active: () => !!N };
})();
