/* ==========================================================
   alarm.js — ⏰ 발차 알람 (#/alarm)
   알람 = 내가 운전할 열차. 시각이 되면 화면이 발차 표시기로 바뀌고 발차 멜로디·벨·안내 방송이 울려요.
   "지연 +0:23"이 계속 올라가고, 미션(👉 지적확인 / 🎚 마스콘 / 🔢 열차번호 계산)을 끝내야 "출발 진행!"으로 꺼져요.
   1분 안에 끄면 정시 발차 ✅, 늦으면 지연 기록. 운전 정리(5분 미루기)는 3번까지, 지연은 처음 시각부터 계속 쌓여요.
   · 저장: localStorage 'deokjil_alarm' {alarms:[{id,on,time,days[],train,dest,mission}], log[], fired{}, snooze}
   · 웹이라 덕질역이 열려 있어야 울려요 → 🛌 승무 대기 모드(화면 꺼짐 막기 Wake Lock + 큰 시계), 다른 탭이면 브라우저 알림.
   · 소리는 WebAudio로 직접 만들어요(파일 없음). 브라우저 정책상 페이지를 한 번이라도 누른 뒤에야 소리가 나요.
   ========================================================== */
(function () {
  'use strict';
  const K = window.Common;
  const { esc, alertBox, confirmBox } = K;
  const KEY = 'deokjil_alarm';
  const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
  const MISSIONS = { point: ['👉', '지적확인', '순서대로 환호 4번'], mascon: ['🎚', '마스콘', '출입문 닫고 P4로 40km/h까지'], math: ['🔢', '열차번호 계산', '곱셈 3문제'] };
  const ON_TIME = 60, SNOOZE_MIN = 5, SNOOZE_MAX = 3;
  let X = null, ring = null, standby = null, pageTimer = null;

  /* ---------- 저장 ---------- */
  const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { alarms: s.alarms || [], log: s.log || [], fired: s.fired || {}, snooze: s.snooze || null }; } catch (e) { return { alarms: [], log: [], fired: {}, snooze: null }; } };
  let S = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  const dayKey = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const pad = n => String(n).padStart(2, '0');
  const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const schedOf = (a, base) => { const [h, m] = a.time.split(':').map(Number); const d = new Date(base); d.setHours(h, m, 0, 0); return d; };
  const dur = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`; };
  const ago = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${m % 60}분`; };
  function nextOf(a, now = new Date()) {
    for (let i = 0; i < 8; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i); const t = schedOf(a, d);
      if (t <= now) continue;
      if (!a.days.length || a.days.includes(t.getDay())) return t;
    }
    return null;
  }
  function nextAll() {
    let best = null;
    S.alarms.filter(a => a.on).forEach(a => { const t = nextOf(a); if (t && (!best || t < best.t)) best = { a, t }; });
    if (S.snooze) { const t = new Date(S.snooze.at), a = S.alarms.find(x => x.id === S.snooze.id); if (a && (!best || t < best.t)) best = { a, t, snz: true }; }
    return best;
  }

  /* ---------- 소리 ---------- */
  let ac = null;
  const audio = () => { try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) {} return ac; };
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, audio, { once: true, capture: true }));
  let VOL = 0.8;
  function tone(f, t0, len, type = 'triangle', vol = 0.22) {
    const c = audio(); if (!c) return; vol *= VOL * 1.25;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; o.connect(g); g.connect(c.destination);
    const t = c.currentTime + t0;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.start(t); o.stop(t + len + 0.05);
  }
  const N = n => 440 * Math.pow(2, (n - 69) / 12);
  // 덕질역 발차 멜로디 (직접 만든 곡) — 도솔미솔 라솔도레 …
  const MELODY = [[72, .18], [79, .18], [76, .18], [79, .18], [81, .18], [79, .18], [84, .36], [86, .18], [84, .18], [81, .18], [79, .18], [76, .18], [79, .18], [84, .54]];
  function melody() { let t = 0; MELODY.forEach(([n, l]) => { tone(N(n), t, l * 1.6, 'triangle', .2); tone(N(n - 12), t, l * 1.6, 'sine', .08); t += l; }); return t; }
  function bell(sec = 2.5) { for (let t = 0; t < sec; t += 0.07) tone(t % 0.14 < 0.07 ? 1320 : 1100, t, 0.06, 'square', 0.07); }
  function buzzer(sec = 1.2) { tone(220, 0, sec, 'sawtooth', 0.12); tone(223, 0, sec, 'square', 0.06); }
  function horn() { [[0, 1.1], [1.4, 0.5], [2.1, 1.6]].forEach(([t, l]) => { tone(311, t, l, 'sawtooth', .13); tone(392, t, l, 'sawtooth', .1); tone(466, t, l, 'square', .04); }); return 3.8; }
  function chime() { [[76, 0], [72, .45], [74, .9], [67, 1.35], [67, 2.1], [74, 2.55], [76, 3], [72, 3.45]].forEach(([n, t]) => { tone(N(n), t, 1.1, 'sine', .25); tone(N(n + 12), t, .5, 'sine', .05); }); return 4.2; }
  function doorBuzz() { for (let i = 0; i < 3; i++) buzzer(0.7), setTimeout(() => buzzer(0.7), i * 900); return 2.8; }
  // 알람 소리: 고르기 · 내 파일(IndexedDB 'deokjil_alarm_snd')
  const SOUNDS = { melody: ['🎶', '발차 멜로디', () => melody()], bell: ['🔔', '발차벨', () => (bell(3), 3)], horn: ['📯', '기적', horn], chime: ['🎐', '안내 차임', chime], door: ['🚪', '출입문 부저', doorBuzz] };
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('deokjil_alarm_snd', 1); r.onupgradeneeded = () => r.result.createObjectStore('snd'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function sndPut(id, rec) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('snd', 'readwrite'); t.objectStore('snd').put(rec, id); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
  async function sndGet(id) { try { const d = await idb(); return await new Promise(res => { const r = d.transaction('snd').objectStore('snd').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch (e) { return null; } }
  async function sndDel(id) { try { const d = await idb(); d.transaction('snd', 'readwrite').objectStore('snd').delete(id); } catch (e) {} }
  let fileAu = null, fileTok = 0, fileBusy = false;
  async function playFile(id, loop) {
    stopFile(); const tok = fileTok; const r = await sndGet(id); if (!r || tok !== fileTok) return false;
    const au = new Audio(URL.createObjectURL(r.blob)); au.loop = !!loop; au.volume = Math.min(1, VOL); fileAu = au;
    try { await au.play(); if (tok !== fileTok) { au.pause(); return false; } return true; } catch (e) { return false; }
  }
  function stopFile() { fileTok++; fileBusy = false; if (fileAu) { try { fileAu.pause(); URL.revokeObjectURL(fileAu.src); } catch (e) {} fileAu = null; } }
  async function preview(snd, vol) { VOL = vol; stopFile(); if (String(snd).startsWith('file:')) { if (!(await playFile(snd.slice(5), false))) alertBox('소리 파일을 틀지 못했어요.', '미리 듣기', '🎵'); setTimeout(stopFile, 6000); } else (SOUNDS[snd] || SOUNDS.melody)[2](); }
  function say(text) {
    try { const sy = window.speechSynthesis; if (!sy) return; sy.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 1.05; sy.speak(u); } catch (e) {}
  }

  /* ---------- 울리기 ---------- */
  function tick() {
    if (ring) return;
    const now = new Date();
    if (S.snooze && now >= new Date(S.snooze.at)) {
      const a = S.alarms.find(x => x.id === S.snooze.id), sn = S.snooze; S.snooze = null; save();
      if (a) fire(a, new Date(sn.sched), sn.n);
      return;
    }
    for (const a of S.alarms) {
      if (!a.on) continue;
      const t = schedOf(a, now), fk = dayKey(now) + ' ' + a.time;
      if (now < t || now - t > 3 * 60e3 || S.fired[a.id] === fk) continue;
      if (a.days.length && !a.days.includes(now.getDay())) continue;
      S.fired[a.id] = fk; if (!a.days.length) a.on = false; save();
      fire(a, t, 0); return;
    }
  }
  function fire(a, sched, snoozes, test) {
    if (ring) return;
    VOL = a.vol == null ? 0.8 : a.vol;
    const notify = () => {
      if (!document.hidden && !test) return;
      const late = Math.round((Date.now() - sched) / 1000);
      const body = `${a.train} 열차 ${a.dest}행 · ${hm(sched)} 발차${late > ON_TIME ? ` · 지연 +${dur(late)}` : ''}\n누르고 미션을 끝내야 출발해요!`;
      const opt = { body, icon: 'images/logo.png', badge: 'images/icon-192.png', tag: 'deokjil-alarm', renotify: true, requireInteraction: true, vibrate: [400, 200, 400, 200, 800], data: { url: 'main.html#/alarm' } };
      try {
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(r => r.showNotification('⏰ 발차 시각! ' + a.train, opt)).catch(() => new Notification('⏰ 발차 시각! ' + a.train, opt));
        else { const n = new Notification('⏰ 발차 시각! ' + a.train, opt); n.onclick = () => { window.focus(); n.close(); }; }
      } catch (e) {}
    };
    if (standby) standby.close();
    ring = { a, sched, snoozes, test, el: null, loop: null, step: 0 };
    const el = document.createElement('div'); el.className = 'al-ring'; ring.el = el;
    el.innerHTML = `<div class="al-led"><span class="al-blink">● 발차</span><b>${esc(a.train)}</b><span>${esc(a.dest)}행</span><span>${hm(sched)}</span></div>
      <div class="al-clock" id="alClk">--:--:--</div>
      <div class="al-late" id="alLate">발차 대기</div>
      <div class="al-ms" id="alMs"></div>
      <div class="al-foot">${snoozes < SNOOZE_MAX && !test ? `<button type="button" class="al-snz" id="alSnz">😴 운전 정리 (${SNOOZE_MIN}분 지연 · ${SNOOZE_MAX - snoozes}번 남음)</button>` : ''}${test ? '<button type="button" class="al-snz" id="alX">시험 발차 끝내기</button>' : ''}</div>`;
    document.body.appendChild(el); document.body.classList.add('al-lock');
    const loop = () => {
      const late = (Date.now() - sched) / 1000;
      { const d = new Date(); el.querySelector('#alClk').textContent = `${hm(d)}:${pad(d.getSeconds())}`; }
      const lt = el.querySelector('#alLate');
      lt.textContent = late <= 0 ? '정시 발차까지 ' + dur(-late) : (late <= ON_TIME ? '⏱ 정시 발차 ' + dur(ON_TIME - late) + ' 남음' : '⚠ 지연 +' + dur(late));
      lt.className = 'al-late' + (late > ON_TIME ? ' bad' : '');
      document.title = (Math.floor(Date.now() / 700) % 2 ? '⏰ 발차! ' : '🚨 지연 ') + a.train;
    };
    let cyc = 0;
    const snd = a.sound || 'melody', isFile = snd.startsWith('file:');
    const sound = () => {
      const k = cyc++ % 3;
      const voice = k === 2 && a.voice !== false;
      if (isFile) {
        if (!fileAu && !fileBusy) { fileBusy = true; playFile(snd.slice(5), true).then(ok => { fileBusy = false; if (!ok && ring) melody(); }); }
        if (voice && fileAu) { fileAu.volume = Math.min(1, VOL) * 0.3; setTimeout(() => { if (fileAu) fileAu.volume = Math.min(1, VOL); }, 5500); }
      } else if (!voice) (SOUNDS[snd] || SOUNDS.melody)[2]();
      if (voice) say(`${a.train} 열차, ${a.dest}행. ${sched.getHours()}시 ${sched.getMinutes() ? sched.getMinutes() + '분' : '정각'} 발차 시각입니다. 승무원은 즉시 출발 준비 바랍니다.`);
      try { navigator.vibrate && navigator.vibrate([400, 200, 400, 200, 800]); } catch (e) {}
    };
    loop(); sound(); notify();
    ring.loop = setInterval(loop, 250); ring.snd = setInterval(sound, 4200); ring.noti = setInterval(notify, 30000);
    const snz = el.querySelector('#alSnz');
    if (snz) snz.onclick = () => {
      S.snooze = { id: a.id, sched: sched.toISOString(), at: Date.now() + SNOOZE_MIN * 60e3, n: snoozes + 1 }; save();
      stopRing(); toast(`😴 ${SNOOZE_MIN}분 뒤에 다시 울려요. 지연은 계속 쌓여요!`);
    };
    const xb = el.querySelector('#alX'); if (xb) xb.onclick = () => stopRing();
    mission(a.mission || 'point', el.querySelector('#alMs'), () => depart());
  }
  function closeNoti() { try { navigator.serviceWorker && navigator.serviceWorker.getRegistration().then(r => r && r.getNotifications({ tag: 'deokjil-alarm' }).then(ns => ns.forEach(n => n.close()))).catch(() => {}); } catch (e) {} }
  function stopRing() {
    if (!ring) return;
    clearInterval(ring.loop); clearInterval(ring.snd); clearInterval(ring.noti); stopFile(); closeNoti();
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    ring.el.remove(); document.body.classList.remove('al-lock'); document.title = '덕질역';
    ring = null; if (X && location.hash.startsWith('#/alarm')) view();
  }
  function depart() {
    const r = ring; if (!r) return;
    clearInterval(r.snd); clearInterval(r.noti); stopFile(); closeNoti();
    buzzer(1.1); setTimeout(() => say('출발 진행!'), 1100);
    const delay = Math.max(0, Math.round((Date.now() - r.sched) / 1000));
    const ok = delay <= ON_TIME && !r.snoozes;
    if (!r.test) { S.log.unshift({ train: r.a.train, dest: r.a.dest, sched: r.sched.toISOString(), done: new Date().toISOString(), delay, snoozes: r.snoozes }); S.log = S.log.slice(0, 120); save(); }
    const st = stats();
    r.el.querySelector('#alMs').innerHTML = `<div class="al-done ${ok ? 'ok' : 'bad'}">
        <div class="al-big">${ok ? '🟢' : '🟠'}</div>
        <h2>${ok ? '정시 발차!' : '지연 발차'}</h2>
        <p>${ok ? `발차 시각 뒤 ${delay}초 만에 출발했어요. 오늘도 칼같이 운행!` : `지연 <b>+${dur(delay)}</b>${r.snoozes ? ` · 운전 정리 ${r.snoozes}번` : ''}. 다음엔 정시 발차해요!`}</p>
        ${r.test ? '<p class="al-dim">시험 발차라 기록하지 않았어요.</p>' : `<p class="al-dim">연속 정시 ${st.streak}번 · 정시율 ${st.rate}%</p>`}
        <button type="button" class="al-go" id="alEnd">🚆 오늘 운행 시작</button></div>`;
    r.el.querySelector('.al-foot').innerHTML = '';
    r.el.querySelector('#alEnd').onclick = () => stopRing();
  }

  /* ---------- 미션 ---------- */
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function mission(kind, box, done) {
    const a = ring.a, t = hm(ring.sched);
    if (kind === 'math') {
      let n = 0; const draw = () => {
        const x = 12 + Math.floor(Math.random() * 78), y = 3 + Math.floor(Math.random() * 7);
        box.innerHTML = `<div class="al-q">🔢 열차번호 확인 ${n + 1}/3</div><div class="al-prob">${x} × ${y} = ?</div>
          <form class="al-row" id="alF"><input class="al-in" id="alA" inputmode="numeric" autocomplete="off" aria-label="답"><button class="al-go">확인</button></form><div class="al-msg" id="alM"></div>`;
        const inp = box.querySelector('#alA'); inp.focus();
        box.querySelector('#alF').onsubmit = e => { e.preventDefault(); if (+inp.value === x * y) { tone(1046, 0, .12); if (++n >= 3) done(); else draw(); } else { box.querySelector('#alM').textContent = '❌ 틀렸어요. 정신 차리고 다시!'; inp.value = ''; tone(160, 0, .3, 'square', .1); } };
      };
      draw(); return;
    }
    if (kind === 'mascon') {
      const NOT = ['EB', 'B', 'N', 'P1', 'P2', 'P3', 'P4'];
      box.innerHTML = `<div class="al-q">🎚 출입문을 닫고 마스콘을 P4로! 40km/h까지</div>
        <button type="button" class="al-go" id="alDoor">🚪 출입문 닫기</button>
        <div class="al-mc" hidden id="alMc"><div class="al-spd"><b id="alV">0</b> km/h<div class="al-bar"><i id="alBar"></i></div></div>
          <input type="range" min="0" max="6" step="1" value="0" id="alNotch" aria-label="마스콘"><div class="al-notch" id="alNt">EB</div></div><div class="al-msg" id="alM"></div>`;
      box.querySelector('#alDoor').onclick = e => {
        buzzer(.8); e.currentTarget.disabled = true; e.currentTarget.textContent = '🚪 출입문 닫힘 ✔';
        box.querySelector('#alMc').hidden = false; box.querySelector('#alM').textContent = '마스콘을 끝까지 당기세요!';
        let v = 0; const nt = box.querySelector('#alNotch');
        const iv = setInterval(() => {
          if (!ring) return clearInterval(iv);
          const k = +nt.value; box.querySelector('#alNt').textContent = NOT[k];
          v = k >= 3 ? v + (k - 2) * 0.35 : Math.max(0, v - (k === 0 ? 2 : k === 1 ? 0.8 : 0.1));
          box.querySelector('#alV').textContent = Math.floor(v); box.querySelector('#alBar').style.width = Math.min(100, v / 40 * 100) + '%';
          if (v >= 40) { clearInterval(iv); done(); }
        }, 100);
      };
      return;
    }
    // 지적확인: 순서대로 눌러야 해요. 틀리면 처음부터, 버튼은 누를 때마다 섞여요.
    const steps = ['출발 신호 진행!', '출입문 닫힘 확인!', '진로 개통 확인!', `발차 ${t} 정시!`];
    let i = 0;
    const draw = msg => {
      box.innerHTML = `<div class="al-q">👉 지적확인 환호 — 순서대로 눌러요 (${i}/4)</div>
        <ol class="al-steps">${steps.map((s, k) => `<li class="${k < i ? 'ok' : k === i ? 'now' : ''}">${k < i ? '✔' : k + 1} ${esc(s)}</li>`).join('')}</ol>
        <div class="al-btns">${shuffle(steps.map((s, k) => k)).map(k => `<button type="button" class="al-pt" data-k="${k}">👉 ${esc(steps[k])}</button>`).join('')}</div><div class="al-msg">${msg || ''}</div>`;
      box.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
        if (+b.dataset.k === i) { tone(988, 0, .1); tone(1318, .1, .15); say(steps[i]); if (++i >= 4) return done(); draw(); }
        else { i = 0; tone(160, 0, .35, 'square', .1); draw('❌ 순서가 틀렸어요! 처음부터 다시 환호!'); }
      });
    };
    draw();
  }

  /* ---------- 기록 ---------- */
  function stats() {
    const L = S.log, ok = x => x.delay <= ON_TIME && !x.snoozes;
    let streak = 0; for (const x of L) { if (ok(x)) streak++; else break; }
    let best = 0, cur = 0; [...L].reverse().forEach(x => { cur = ok(x) ? cur + 1 : 0; best = Math.max(best, cur); });
    const r = L.slice(0, 30);
    return { streak, best, n: L.length, rate: r.length ? Math.round(r.filter(ok).length / r.length * 100) : 0, avg: r.length ? Math.round(r.reduce((s, x) => s + x.delay, 0) / r.length) : 0 };
  }
  function toast(t) { const d = document.createElement('div'); d.className = 'al-toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 3500); }

  /* ---------- 승무 대기 모드 ---------- */
  async function openStandby() {
    audio();
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} }
    const el = document.createElement('div'); el.className = 'al-stand';
    el.innerHTML = `<div class="al-clock" id="sbC"></div><div class="al-next" id="sbN"></div>
      <p class="al-dim">🛌 승무 대기 중 · 화면이 꺼지지 않게 해 두었어요. 충전기에 꽂고 이 화면 그대로 주무세요.</p>
      <button type="button" class="al-snz" id="sbX">대기 끝내기</button>`;
    document.body.appendChild(el);
    let lock = null;
    const getLock = async () => { try { if ('wakeLock' in navigator && !document.hidden) lock = await navigator.wakeLock.request('screen'); } catch (e) {} };
    const vis = () => { if (!document.hidden) getLock(); };
    getLock(); document.addEventListener('visibilitychange', vis);
    const up = () => {
      el.querySelector('#sbC').textContent = hm(new Date());
      const n = nextAll();
      el.querySelector('#sbN').innerHTML = n ? `다음 발차 <b>${esc(n.a.train)}</b> ${esc(n.a.dest)}행 · ${hm(n.t)} <small>(${ago(n.t - Date.now())} 후)</small>` : '켜진 알람이 없어요';
    };
    up(); const iv = setInterval(up, 5000);
    standby = { close() { clearInterval(iv); document.removeEventListener('visibilitychange', vis); try { lock && lock.release(); } catch (e) {} el.remove(); standby = null; } };
    el.querySelector('#sbX').onclick = () => standby.close();
  }

  /* ---------- 편집 ---------- */
  function edit(a) {
    const isNew = !a;
    a = a || { id: 'a' + Date.now().toString(36), on: true, time: hm(new Date(Date.now() + 8 * 3600e3)).replace(/:\d\d$/, ':00'), days: [1, 2, 3, 4, 5], train: 'K' + (1000 + Math.floor(Math.random() * 9000)), dest: '학교', mission: 'point', sound: 'melody', voice: true, vol: 0.8 };
    const snd0 = a.sound || 'melody';
    const w = K.openWin({
      title: isNew ? '＋ 새 열차 편성' : '✏ 열차 편성 고치기', width: 360, html: `<form class="al-form" id="alEd">
        <label>발차 시각<input class="input" type="time" name="time" value="${a.time}" required></label>
        <div class="al-two"><label>열차번호<input class="input" name="train" maxlength="8" value="${esc(a.train)}" required></label>
          <label>행선<input class="input" name="dest" maxlength="10" value="${esc(a.dest)}" placeholder="학교·회사…" required></label></div>
        <div class="al-lbl">운행 요일 <small>(안 고르면 한 번만)</small></div>
        <div class="al-days">${DAYS.map((d, i) => `<label class="chip${a.days.includes(i) ? ' on' : ''}"><input type="checkbox" name="d" value="${i}"${a.days.includes(i) ? ' checked' : ''} hidden>${d}</label>`).join('')}
          <button type="button" class="btn sm" data-p="12345">평일</button><button type="button" class="btn sm" data-p="0123456">매일</button></div>
        <div class="al-lbl">🎵 알람 소리</div>
        <div class="al-snd"><select class="input" name="sound">${Object.entries(SOUNDS).map(([k, [ic, nm]]) => `<option value="${k}"${snd0 === k ? ' selected' : ''}>${ic} ${nm}</option>`).join('')}${snd0.startsWith('file:') ? `<option value="${esc(snd0)}" selected>📁 ${esc(a.soundName || '내 소리')}</option>` : ''}<option value="__up">📁 내 소리 파일 올리기…</option></select>
          <button type="button" class="btn sm" data-pre>▶ 미리 듣기</button><input type="file" accept="audio/*" hidden data-file></div>
        <label class="al-inl">볼륨 <input type="range" name="vol" min="0.1" max="1" step="0.1" value="${a.vol == null ? 0.8 : a.vol}"></label>
        <label class="al-inl"><input type="checkbox" name="voice"${a.voice === false ? '' : ' checked'}> 📢 안내 방송도 (열차번호·행선·발차 시각)</label>
        <div class="al-lbl">끄는 미션</div>
        <div class="al-mis">${Object.entries(MISSIONS).map(([k, [ic, nm, ds]]) => `<label class="al-mo${a.mission === k ? ' on' : ''}"><input type="radio" name="mission" value="${k}"${a.mission === k ? ' checked' : ''} hidden><b>${ic} ${nm}</b><small>${ds}</small></label>`).join('')}</div>
        <div class="dlg-btns">${isNew ? '' : '<button type="button" class="btn" data-del>🗑 폐차</button>'}<button class="btn primary">${isNew ? '편성 완료' : '저장'}</button></div></form>` });
    const f = w.el.querySelector('#alEd');
    const syncChips = () => { f.querySelectorAll('.al-days .chip').forEach(c => c.classList.toggle('on', c.querySelector('input').checked)); f.querySelectorAll('.al-mo').forEach(c => c.classList.toggle('on', c.querySelector('input').checked)); };
    f.addEventListener('change', syncChips);
    f.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { f.querySelectorAll('input[name=d]').forEach(c => c.checked = b.dataset.p.includes(c.value)); syncChips(); });
    let soundName = a.soundName || '';
    const sel = f.sound, fin = f.querySelector('[data-file]');
    sel.onchange = () => { if (sel.value === '__up') fin.click(); };
    fin.onchange = async () => {
      const fl = fin.files[0]; if (!fl) { sel.value = snd0; return; }
      if (fl.size > 8 * 1048576) { sel.value = snd0; return alertBox('8MB보다 작은 소리 파일로 골라 주세요.', '알람 소리', '🎵'); }
      const id = 'f' + Date.now().toString(36);
      try { await sndPut(id, { name: fl.name, blob: fl }); } catch (e) { sel.value = snd0; return alertBox('소리 파일을 저장하지 못했어요.', '알람 소리', '🎵'); }
      soundName = fl.name.replace(/\.[^.]+$/, '').slice(0, 20);
      const o = document.createElement('option'); o.value = 'file:' + id; o.textContent = '📁 ' + soundName; sel.insertBefore(o, sel.lastElementChild); sel.value = o.value;
    };
    f.querySelector('[data-pre]').onclick = () => { audio(); if (sel.value !== '__up') preview(sel.value, +f.vol.value); };
    const del = f.querySelector('[data-del]');
    if (del) del.onclick = async () => { if (!(await confirmBox(`${a.train} 열차를 폐차할까요?`, '폐차', '폐차', '취소'))) return; S.alarms = S.alarms.filter(x => x.id !== a.id); if (S.snooze && S.snooze.id === a.id) S.snooze = null; save(); w.close(); view(); };
    f.onsubmit = e => {
      e.preventDefault(); audio();
      Object.assign(a, { time: f.time.value, train: f.train.value.trim() || 'K0000', dest: f.dest.value.trim() || '어딘가', days: [...f.querySelectorAll('input[name=d]:checked')].map(c => +c.value), mission: (f.querySelector('input[name=mission]:checked') || {}).value || 'point', on: true, sound: sel.value === '__up' ? 'melody' : sel.value, soundName, voice: f.voice.checked, vol: +f.vol.value });
      if (snd0.startsWith('file:') && snd0 !== a.sound && !S.alarms.some(x => x !== a && x.sound === snd0)) sndDel(snd0.slice(5));
      stopFile();
      if (isNew) S.alarms.push(a);
      delete S.fired[a.id]; save(); w.close(); view();
      const n = nextOf(a); if (n) toast(`🚆 ${a.train} 열차 편성 완료 · ${ago(n - Date.now())} 뒤 발차`);
    };
  }

  /* ---------- 화면 ---------- */
  function view() {
    if (!X) return;
    X.setAddr && X.setAddr('', '발차 알람');
    clearInterval(pageTimer);
    const st = stats(), list = [...S.alarms].sort((p, q) => p.time.localeCompare(q.time));
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    X.content.innerHTML = `<div class="al-page">
      <div class="al-hero raised">
        <div class="al-led small"><span class="al-blink">●</span><b>발차 알람</b><span>⏰</span></div>
        <h2>정시 발차하세요, 기관사님</h2>
        <p>알람이 울리면 화면이 <b>발차 표시기</b>로 바뀌고 발차 멜로디·벨·안내 방송이 나와요. <b>지적확인·마스콘·열차번호 계산</b> 미션을 끝내야 출발 진행으로 꺼져요. 1분 안에 끄면 <b>정시 발차</b>!</p>
        <div class="al-nextbig" id="alNext"></div>
        <div class="al-acts"><button type="button" class="btn primary" data-new>＋ 새 열차 편성</button><button type="button" class="btn" data-stand>🛌 승무 대기 모드</button><button type="button" class="btn" data-test>🔔 시험 발차</button>
          ${perm === 'default' ? '<button type="button" class="btn" data-perm>🔔 알림 허용</button>' : ''}</div>
        <p class="hint">💡 웹사이트라서 <b>덕질역이 열려 있어야</b> 울려요. 잘 때는 <b>승무 대기 모드</b>를 켜고 충전기에 꽂아 두세요(화면이 꺼지지 않아요). 다른 탭을 보고 있으면 브라우저 알림도 와요.${perm === 'denied' ? ' (브라우저 알림이 막혀 있어요)' : ''}</p>
      </div>
      <h3 class="al-h">🚆 내 열차 ${list.length ? `<small>${list.filter(a => a.on).length}/${list.length} 운행</small>` : ''}</h3>
      ${list.length ? `<div class="al-list">${list.map(a => { const n = a.on && nextOf(a); return `<div class="al-card raised${a.on ? '' : ' off'}" data-id="${a.id}">
          <div class="al-ct"><b class="al-time">${a.time}</b><span class="al-tn">${esc(a.train)} <em>${esc(a.dest)}행</em></span></div>
          <div class="al-cm"><span>${a.days.length === 7 ? '매일' : a.days.length ? (a.days.join() === '1,2,3,4,5' ? '평일' : a.days.map(d => DAYS[d]).join('·')) : '한 번만'}</span><span>${MISSIONS[a.mission || 'point'][0]} ${MISSIONS[a.mission || 'point'][1]}</span>${n ? `<span class="al-soon">${ago(n - Date.now())} 뒤</span>` : ''}</div>
          <div class="al-cb"><button type="button" class="btn sm" data-edit>✏</button><label class="al-sw"><input type="checkbox" data-on${a.on ? ' checked' : ''}><i></i></label></div></div>`; }).join('')}</div>`
        : '<div class="al-empty raised">아직 편성된 열차가 없어요. <b>＋ 새 열차 편성</b>으로 첫 알람을 만들어요!</div>'}
      <h3 class="al-h">📊 운행 기록</h3>
      <div class="al-stats"><div class="raised"><b>${st.rate}%</b><small>정시율 (최근 30)</small></div><div class="raised"><b>${st.streak}</b><small>연속 정시 · 최고 ${st.best}</small></div><div class="raised"><b>${st.n ? dur(st.avg) : '-'}</b><small>평균 지연</small></div><div class="raised"><b>${st.n}</b><small>총 운행</small></div></div>
      ${S.log.length ? `<table class="al-log"><thead><tr><th>날짜</th><th>열차</th><th>발차</th><th>결과</th></tr></thead><tbody>${S.log.slice(0, 14).map(x => { const d = new Date(x.sched), ok = x.delay <= ON_TIME && !x.snoozes; return `<tr><td>${d.getMonth() + 1}/${d.getDate()}(${DAYS[d.getDay()]})</td><td>${esc(x.train)}</td><td>${hm(d)}</td><td class="${ok ? 'ok' : 'bad'}">${ok ? '🟢 정시' : `🟠 +${dur(x.delay)}${x.snoozes ? ` 😴${x.snoozes}` : ''}`}</td></tr>`; }).join('')}</tbody></table>
        <div class="row" style="justify-content:flex-end"><button type="button" class="btn sm" data-clear>기록 지우기</button></div>` : '<p class="hint">알람을 끄면 여기에 정시 발차 기록이 쌓여요.</p>'}
    </div>`;
    const c = X.content;
    c.querySelector('[data-new]').onclick = () => edit(null);
    c.querySelector('[data-stand]').onclick = () => { if (!S.alarms.some(a => a.on)) return alertBox('켜진 알람이 없어요. 먼저 열차를 편성해 주세요.', '승무 대기', '🛌'); openStandby(); };
    c.querySelector('[data-test]').onclick = () => { audio(); const a = list[0] || { id: 'test', train: 'K0000', dest: '시험', mission: 'point' }; fire({ ...a }, new Date(), 0, true); };
    const pm = c.querySelector('[data-perm]'); if (pm) pm.onclick = async () => { try { await Notification.requestPermission(); } catch (e) {} view(); };
    const cl = c.querySelector('[data-clear]'); if (cl) cl.onclick = async () => { if (await confirmBox('운행 기록을 모두 지울까요?', '기록 지우기', '지우기', '취소')) { S.log = []; save(); view(); } };
    c.querySelectorAll('.al-card').forEach(card => {
      const a = S.alarms.find(x => x.id === card.dataset.id);
      card.querySelector('[data-edit]').onclick = () => edit(a);
      card.querySelector('[data-on]').onchange = e => { a.on = e.target.checked; delete S.fired[a.id]; if (!a.on && S.snooze && S.snooze.id === a.id) S.snooze = null; save(); audio(); view(); };
    });
    const nx = c.querySelector('#alNext');
    const upd = () => {
      if (!document.body.contains(nx)) return clearInterval(pageTimer);
      const n = nextAll();
      nx.innerHTML = n ? `<small>${n.snz ? '😴 운전 정리 후 다시' : '다음 발차'}</small><b>${hm(n.t)}</b><span>${esc(n.a.train)} ${esc(n.a.dest)}행 · ${dur((n.t - Date.now()) / 1000)} 남음</span>` : '<small>다음 발차</small><b>--:--</b><span>켜진 알람이 없어요</span>';
    };
    upd(); pageTimer = setInterval(upd, 1000);
  }

  function init(x) { X = x; setInterval(tick, 1000); document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); }); }
  window.Alarm = { init, view, fire, stats, _state: () => S, _reload: () => { S = load(); } };
})();
