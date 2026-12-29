/* 덕톡 음성·영상·화면 공유: 브라우저끼리 바로(WebRTC 메시), 신호는 비공개 방송 채널 tk:v:<채널>(음성 접속 권한)
   누가 어디 있는지는 tk:online presence(v=채널, mu/de=마이크·헤드셋, vid/scr=카메라·화면) */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, P = TK.P, $ = TK.$, $$ = TK.$$, esc = TK.esc;
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
  const V = TK.voice = {
    cid: null, muted: localStorage.getItem('tk_mute') === '1', deaf: false, cam: false, screen: false,
    speaking: new Set(), local: null, video: null, peers: new Map(), sig: null,
    vols: JSON.parse(localStorage.getItem('tk_vols') || '{}'), lmute: new Set()
  };
  let actx = null, meters = new Map(), meterT = null, conn = 'idle';
  const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());

  V.init = () => { window.addEventListener('beforeunload', () => { if (V.cid) V.leave(true); }); };
  V.vol = uid => V.vols[uid] != null ? V.vols[uid] : 1;
  V.isLocalMuted = uid => V.lmute.has(uid);
  V.localMute = uid => { V.lmute.has(uid) ? V.lmute.delete(uid) : V.lmute.add(uid); applyAudio(); };
  V.volDialog = uid => {
    const m = TK.modal({ title: `${(TK.user(uid) || {}).name} 볼륨`, html: `<input type="range" min="0" max="200" value="${Math.round(V.vol(uid) * 100)}" style="width:100%"><div class="hint" style="text-align:center"><b id="vv">${Math.round(V.vol(uid) * 100)}</b>%</div>` });
    const r = $('input', m.el); r.oninput = () => { V.vols[uid] = r.value / 100; $('#vv').textContent = r.value; localStorage.setItem('tk_vols', JSON.stringify(V.vols)); applyAudio(); };
  };

  /* ---------- 들어가기·나가기 ---------- */
  V.join = async (cid, opt = {}) => {
    const c = S.ch.get(cid); if (!c) return;
    if (V.cid === cid) { if (opt.video && !V.cam) V.toggleCam(); return; }
    if (!TK.can(cid, P.CONNECT)) return TK.toast('이 채널에 들어갈 권한이 없어요.', true);
    if (c.server) { const n = TK.voiceOf(cid).length; if (n >= 12) return TK.toast('음성 채널이 꽉 찼어요 (브라우저끼리 연결이라 12명까지).', true); }
    if (V.cid) V.leave(true);
    try {
      V.local = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: localStorage.getItem('tk_mic') || undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (e) { return TK.toast('🎙️ 마이크를 쓸 수 없어요: ' + (e.name === 'NotAllowedError' ? '브라우저에서 마이크를 허용해 주세요.' : e.message), true); }
    V.cid = cid; conn = 'connecting';
    if (!TK.can(cid, P.SPEAK)) V.muted = true;
    applyMute();
    meter(S.uid, V.local);
    V.sig = TK.sb.channel('tk:v:' + cid, { config: { private: true, broadcast: { self: false } } });
    V.sig.on('broadcast', { event: 'sig' }, ({ payload }) => onSig(payload).catch(e => console.warn('sig', e)));
    V.sig.on('broadcast', { event: 'hello' }, ({ payload }) => { if (payload && payload.u !== S.uid && V.cid) peer(payload.u); });
    await new Promise(res => V.sig.subscribe(st => { if (st === 'SUBSCRIBED') res(); if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { TK.toast('음성 연결에 실패했어요.', true); res(); } }));
    if (V.cid !== cid) return;
    await TK.track({ v: cid, mu: V.muted, de: V.deaf, vid: false, scr: false });
    V.sig.send({ type: 'broadcast', event: 'hello', payload: { u: S.uid } });
    conn = 'ok'; joinSound(true);
    V.onPresence();
    if (opt.video) V.toggleCam();
    if (!c.server) { const o = TK.dmOther(c); if (o && !TK.voiceOf(cid).some(x => x.uid === o)) ring(c); }
    refresh();
  };
  function ring(c) { TK.sb && TK.rpc('tk_send', { p_ch: c.id, p_content: '📞 음성 통화를 시작했어요. 채널 위 📞 버튼을 눌러 들어와요!' }).catch(() => { }); }
  V.leave = quiet => {
    if (!V.cid) return;
    for (const p of V.peers.values()) closePeer(p);
    V.peers.clear();
    if (V.local) V.local.getTracks().forEach(t => t.stop());
    if (V.video) V.video.getTracks().forEach(t => t.stop());
    V.local = V.video = null; V.cam = V.screen = false;
    if (V.sig) TK.sb.removeChannel(V.sig); V.sig = null;
    for (const m of meters.values()) try { m.src.disconnect(); } catch (e) { }
    meters.clear(); V.speaking.clear();
    V.cid = null; conn = 'idle';
    TK.track({ v: null, mu: false, de: false, vid: false, scr: false });
    if (!quiet) joinSound(false);
    refresh();
  };
  V.serverGone = sid => { const c = S.ch.get(V.cid); if (c && c.server === sid) V.leave(); };
  function joinSound(on) { try { const a = ac(), t = a.currentTime, o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(on ? 520 : 780, t); o.frequency.exponentialRampToValueAtTime(on ? 780 : 420, t + .18); g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .3); o.connect(g).connect(a.destination); o.start(t); o.stop(t + .3); } catch (e) { } }

  /* ---------- 연결 (perfect negotiation) ---------- */
  function send(to, data) { if (V.sig) V.sig.send({ type: 'broadcast', event: 'sig', payload: Object.assign({ from: S.uid, to }, data) }); }
  function peer(uid) {
    let p = V.peers.get(uid); if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    p = { uid, pc, polite: S.uid > uid, making: false, ignore: false, stream: new MediaStream(), audio: null, vsend: null, born: Date.now() };
    V.peers.set(uid, p);
    for (const t of V.local ? V.local.getAudioTracks() : []) pc.addTrack(t, V.local);
    if (V.video) p.vsend = pc.addTrack(V.video.getVideoTracks()[0], V.video);
    pc.onnegotiationneeded = async () => { try { p.making = true; await pc.setLocalDescription(); send(uid, { d: pc.localDescription }); } catch (e) { console.warn(e); } finally { p.making = false; } };
    pc.onicecandidate = e => { if (e.candidate) send(uid, { c: e.candidate }); };
    pc.ontrack = e => {
      const tr = e.track; p.stream.addTrack(tr);
      tr.onended = () => { p.stream.removeTrack(tr); renderView(); };
      if (tr.kind === 'audio') { if (!p.audio) { p.audio = new Audio(); p.audio.autoplay = true; p.audio.playsInline = true; } p.audio.srcObject = new MediaStream(p.stream.getAudioTracks()); p.audio.play().catch(() => { }); applyAudio(); meter(uid, p.stream); }
      renderView();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') { try { pc.restartIce(); } catch (e) { } }
      renderView();
    };
    // 8초 안에 안 이어지면 다시 시도
    p.retry = setTimeout(() => { if (V.peers.get(uid) === p && pc.connectionState !== 'connected') { try { pc.restartIce(); } catch (e) { } } }, 8000);
    return p;
  }
  function closePeer(p) { clearTimeout(p.retry); try { p.pc.close(); } catch (e) { } if (p.audio) { p.audio.srcObject = null; } const m = meters.get(p.uid); if (m) { try { m.src.disconnect(); } catch (e) { } meters.delete(p.uid); } }
  async function onSig(x) {
    if (!x || x.to !== S.uid || !V.cid) return;
    const p = peer(x.from), pc = p.pc;
    if (x.d) {
      const collision = x.d.type === 'offer' && (p.making || pc.signalingState !== 'stable');
      p.ignore = !p.polite && collision; if (p.ignore) return;
      await pc.setRemoteDescription(x.d);
      if (x.d.type === 'offer') { await pc.setLocalDescription(); send(x.from, { d: pc.localDescription }); }
    } else if (x.c) { try { await pc.addIceCandidate(x.c); } catch (e) { if (!p.ignore) console.warn(e); } }
  }
  V.onPresence = () => {
    if (V.cid) {
      const here = new Set(TK.voiceOf(V.cid).map(x => x.uid));
      for (const u of here) if (u !== S.uid && !V.peers.has(u)) peer(u);
      for (const [u, p] of [...V.peers]) if (!here.has(u) && Date.now() - p.born > 5000) { closePeer(p); V.peers.delete(u); }
      if (!here.has(S.uid) && conn === 'ok') TK.track({ v: V.cid, mu: V.muted, de: V.deaf, vid: V.cam, scr: V.screen });
    }
    refresh();
  };

  /* ---------- 마이크·헤드셋·카메라·화면 ---------- */
  function applyMute() { if (V.local) V.local.getAudioTracks().forEach(t => t.enabled = !V.muted && !V.deaf); }
  function applyAudio() { for (const p of V.peers.values()) if (p.audio) { p.audio.muted = V.deaf || V.lmute.has(p.uid); p.audio.volume = Math.min(1, V.vol(p.uid)); } }
  V.toggleMute = () => {
    if (V.cid && !TK.can(V.cid, P.SPEAK) && V.muted) return TK.toast('이 채널에서 말할 권한이 없어요.', true);
    if (V.deaf) { V.deaf = false; V.muted = false; } else V.muted = !V.muted;
    localStorage.setItem('tk_mute', V.muted ? '1' : '0');
    applyMute(); applyAudio(); if (V.cid) TK.track({ mu: V.muted, de: V.deaf }); refresh();
  };
  V.toggleDeaf = () => { V.deaf = !V.deaf; applyMute(); applyAudio(); if (V.cid) TK.track({ mu: V.muted, de: V.deaf }); refresh(); };
  async function setVideo(stream, kind) {
    if (V.video) V.video.getTracks().forEach(t => { t.onended = null; t.stop(); });
    V.video = stream; V.cam = kind === 'cam'; V.screen = kind === 'scr';
    const tr = stream && stream.getVideoTracks()[0];
    if (tr) tr.onended = () => { if (V.video === stream) setVideo(null); };
    for (const p of V.peers.values()) {
      if (tr) { if (p.vsend) await p.vsend.replaceTrack(tr); else p.vsend = p.pc.addTrack(tr, stream); }
      else if (p.vsend) { try { p.pc.removeTrack(p.vsend); } catch (e) { } p.vsend = null; }
    }
    TK.track({ vid: V.cam, scr: V.screen }); refresh();
  }
  V.toggleCam = async () => {
    if (!V.cid) return;
    if (V.cam) return setVideo(null);
    if (!TK.can(V.cid, P.VIDEO)) return TK.toast('영상 권한이 없어요.', true);
    try { setVideo(await navigator.mediaDevices.getUserMedia({ video: { deviceId: localStorage.getItem('tk_cam') || undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } } }), 'cam'); }
    catch (e) { TK.toast('📹 카메라를 쓸 수 없어요: ' + e.message, true); }
  };
  V.toggleScreen = async () => {
    if (!V.cid) return;
    if (V.screen) return setVideo(null);
    if (!TK.can(V.cid, P.VIDEO)) return TK.toast('화면 공유 권한이 없어요.', true);
    if (!navigator.mediaDevices.getDisplayMedia) return TK.toast('이 기기는 화면 공유를 지원하지 않아요.', true);
    try { setVideo(await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false }), 'scr'); }
    catch (e) { if (e.name !== 'NotAllowedError') TK.toast('화면 공유 실패: ' + e.message, true); }
  };

  /* ---------- 말하는 중 표시 ---------- */
  function meter(uid, stream) {
    if (!stream.getAudioTracks().length) return;
    try {
      const a = ac(); if (a.state === 'suspended') a.resume();
      const old = meters.get(uid); if (old) try { old.src.disconnect(); } catch (e) { }
      const src = a.createMediaStreamSource(new MediaStream(stream.getAudioTracks())), an = a.createAnalyser(); an.fftSize = 512; src.connect(an);
      meters.set(uid, { src, an, buf: new Uint8Array(an.fftSize), hold: 0 });
    } catch (e) { }
    if (!meterT) meterT = setInterval(tick, 100);
  }
  function tick() {
    if (!V.cid) { clearInterval(meterT); meterT = null; return; }
    let changed = false;
    for (const [uid, m] of meters) {
      m.an.getByteTimeDomainData(m.buf); let s = 0; for (const v of m.buf) s += (v - 128) * (v - 128);
      const rms = Math.sqrt(s / m.buf.length), on = rms > 4 && !(uid === S.uid && (V.muted || V.deaf));
      if (on) m.hold = 3; else if (m.hold > 0) m.hold--;
      const sp = m.hold > 0; if (sp !== V.speaking.has(uid)) { sp ? V.speaking.add(uid) : V.speaking.delete(uid); changed = true; }
    }
    if (changed) { $$('.vcu[data-u],.vt[data-u]').forEach(e => e.classList.toggle('spk', V.speaking.has(e.dataset.u))); }
  }

  /* ---------- 화면 ---------- */
  function refresh() { TK.renderSide(); TK.renderUserBar(); renderView(); }
  V.renderBar = () => {
    const el = $('#voiceBar'); if (!el) return;
    if (!V.cid) { el.innerHTML = ''; return; }
    const c = S.ch.get(V.cid) || {}, s = c.server && S.servers.get(c.server);
    const bad = [...V.peers.values()].some(p => ['failed', 'disconnected'].includes(p.pc.connectionState));
    el.innerHTML = `<div class="vbar"><div class="row"><div style="flex:1;min-width:0"><div class="st${bad || conn !== 'ok' ? ' bad' : ''}">${conn !== 'ok' ? '⏳ 연결 중…' : bad ? '⚠️ 연결이 불안정해요' : '📶 음성 연결됨'}</div><div class="wh" id="vbGo">${c.server ? `${c.kind === 'voice' ? '🔊' : '#'} ${esc(c.name)} / ${esc(s ? s.name : '')}` : `📞 ${esc(TK.dmTitle(c))}`}</div></div></div>
      <div class="btns"><button id="vbCam" class="${V.cam ? 'on' : ''}" title="카메라">📹</button><button id="vbScr" class="${V.screen ? 'on' : ''}" title="화면 공유">🖥️</button><button id="vbEnd" class="end" title="연결 끊기">📴</button></div></div>`;
    $('#vbGo').onclick = () => TK.go(c.server ? `#/s/${c.server}/${c.id}` : `#/@me/${c.id}`);
    $('#vbCam').onclick = V.toggleCam; $('#vbScr').onclick = V.toggleScreen; $('#vbEnd').onclick = () => V.leave();
  };
  function tile(uid, stream, big) {
    const p = S.pres.get(uid) || {}, me = uid === S.uid;
    const hasVid = me ? !!V.video : (p.vid || p.scr) && stream && stream.getVideoTracks().some(t => t.readyState === 'live');
    const sid = (S.ch.get(V.cid) || {}).server;
    return `<div class="vt${V.speaking.has(uid) ? ' spk' : ''}${big ? ' big' : ''}" data-u="${uid}">${hasVid ? `<video autoplay playsinline ${me ? 'muted' : 'muted'} data-v="${uid}"></video>` : TK.av(uid)}<div class="lb">${(me ? V.muted || V.deaf : p.mu || p.de) ? '🔇 ' : ''}${esc(TK.dn(uid, sid))}${(me ? V.screen : p.scr) ? ' · 🖥️ 화면 공유' : ''}</div></div>`;
  }
  function renderView() {
    TK.renderSide && V.renderBar();
    const el = $('#voiceView'); const c = S.ch.get(S.cur.c);
    if (el && c && c.kind === 'voice') return drawVoice(el, c);
    // 개인 메시지 통화: 채팅 위에 띠로
    const chat = $('#chat');
    if (chat && c && !c.server) {
      let band = $('#callBand');
      const inCall = TK.voiceOf(c.id);
      if (!inCall.length && V.cid !== c.id) { if (band) band.remove(); return; }
      if (!band) { band = document.createElement('div'); band.id = 'callBand'; band.className = 'voice'; band.style.cssText = 'flex:none;max-height:46vh'; chat.prepend(band); }
      drawVoice(band, c, true);
    }
  }
  V.renderView = renderView;
  function drawVoice(el, c, compact) {
    const here = TK.voiceOf(c.id).map(x => x.uid), inIt = V.cid === c.id;
    if (inIt && !here.includes(S.uid)) here.unshift(S.uid);
    const sharer = here.find(u => u === S.uid ? V.screen : (S.pres.get(u) || {}).scr);
    if (!here.length && !inIt) {
      el.innerHTML = `<div class="vgrid"><div class="vempty"><div class="e">🔊</div><h2>${esc(c.name || '')}</h2><p>아무도 없어요. 먼저 들어가서 친구를 기다려 보세요!</p></div></div><div class="vctl"><button class="join" id="vJoin">음성 채널 참여하기</button></div>`;
    } else {
      el.innerHTML = `<div class="vgrid" style="${compact ? 'padding:10px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))' : ''}">${sharer ? tile(sharer, streamOf(sharer), !compact) : ''}${here.filter(u => u !== sharer).map(u => tile(u, streamOf(u))).join('')}</div>
        <div class="vctl">${inIt ? `<button id="vMic" class="${V.muted || V.deaf ? 'off' : ''}" title="마이크">${V.muted || V.deaf ? '🔇' : '🎙️'}</button><button id="vDeaf" class="${V.deaf ? 'off' : ''}" title="헤드셋">${V.deaf ? '🙉' : '🎧'}</button><button id="vCam" class="${V.cam ? 'on' : ''}" title="카메라">📹</button><button id="vScr" class="${V.screen ? 'on' : ''}" title="화면 공유">🖥️</button><button id="vEnd" class="end" title="나가기">📴</button>` : `<button class="join" id="vJoin">${c.server ? '음성 채널 참여하기' : '통화 참여하기'}</button>`}</div>`;
    }
    $$('video[data-v]', el).forEach(v => { const s = v.dataset.v === S.uid ? V.video : streamOf(v.dataset.v); if (s && v.srcObject !== s) { v.srcObject = new MediaStream(s.getVideoTracks()); v.play().catch(() => { }); } });
    $$('.vt[data-u]', el).forEach(t => { t.ondblclick = () => { const v = $('video', t); if (v && v.requestFullscreen) v.requestFullscreen(); }; t.oncontextmenu = e => { e.preventDefault(); TK.userMenu(t.dataset.u, e, c.server); }; });
    const b = id => $(id, el);
    if (b('#vJoin')) b('#vJoin').onclick = () => V.join(c.id);
    if (b('#vMic')) { b('#vMic').onclick = V.toggleMute; b('#vDeaf').onclick = V.toggleDeaf; b('#vCam').onclick = V.toggleCam; b('#vScr').onclick = V.toggleScreen; b('#vEnd').onclick = () => V.leave(); }
  }
  const streamOf = uid => { const p = V.peers.get(uid); return p ? p.stream : null; };

  /* ---------- 설정 ---------- */
  let test = null;
  V.stopTest = () => { if (test) { test.s.getTracks().forEach(t => t.stop()); cancelAnimationFrame(test.raf); test = null; } };
  V.settings = async body => {
    body.innerHTML = '<h2>음성·영상</h2><p class="muted">장치를 불러오는 중…</p>';
    let devs = []; try { devs = await navigator.mediaDevices.enumerateDevices(); } catch (e) { }
    const opt = (kind, key) => devs.filter(d => d.kind === kind).map((d, i) => `<option value="${esc(d.deviceId)}"${localStorage.getItem(key) === d.deviceId ? ' selected' : ''}>${esc(d.label || (kind === 'audioinput' ? '마이크 ' : '카메라 ') + (i + 1))}</option>`).join('');
    body.innerHTML = `<h2>음성·영상</h2><label class="lbl">입력 장치 (마이크)</label><select class="in" id="vsMic"><option value="">기본 장치</option>${opt('audioinput', 'tk_mic')}</select>
      <label class="lbl">마이크 테스트</label><div class="row"><button class="b gray sm" id="vsTest">확인해 보기</button><div class="meter" style="flex:1"><i id="vsLv"></i></div></div><div class="hint">말하면 막대가 움직여요. 장치 이름이 안 보이면 테스트를 한 번 눌러 마이크를 허용해 주세요.</div>
      <label class="lbl">카메라</label><select class="in" id="vsCam"><option value="">기본 장치</option>${opt('videoinput', 'tk_cam')}</select>
      <p class="muted" style="margin-top:24px">🔒 음성·영상은 서버를 거치지 않고 브라우저끼리 바로(P2P) 이어져요. 한 채널에 12명까지 들어갈 수 있어요. 메아리 줄이기·잡음 줄이기는 늘 켜져 있어요.</p>`;
    $('#vsMic').onchange = e => localStorage.setItem('tk_mic', e.target.value); $('#vsCam').onchange = e => localStorage.setItem('tk_cam', e.target.value);
    $('#vsTest').onclick = async () => {
      if (test) { V.stopTest(); $('#vsTest').textContent = '확인해 보기'; $('#vsLv').style.width = 0; return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: $('#vsMic').value || undefined } }), a = ac(), an = a.createAnalyser(); a.createMediaStreamSource(s).connect(an);
        const buf = new Uint8Array(an.fftSize); test = { s };
        const loop = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); const lv = $('#vsLv'); if (!lv) return V.stopTest(); lv.style.width = Math.min(100, m * 1.6) + '%'; test.raf = requestAnimationFrame(loop); };
        loop(); $('#vsTest').textContent = '그만하기';
      } catch (e) { TK.toast('마이크를 쓸 수 없어요: ' + e.message, true); }
    };
  };
})();
