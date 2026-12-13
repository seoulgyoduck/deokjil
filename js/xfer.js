/* ==========================================================
   xfer.js — ⚡ 덕질전송 (#/send · 받기 #/send/123456)
   파일을 서버에 올리지 않고 브라우저끼리 바로(WebRTC P2P) 보내요. 같은 와이파이면 공유기 속도 그대로.
   · 보내는 사람(회원): 파일 고르기 → 6자리 번호·QR·링크 (10분, 보내는 중이면 늘어남)
   · 받는 사람(누구나): 번호 넣기 → 바로 받기 (여러 명이 동시에 받을 수도 있어요, 최대 5명)
   · 연결 맞추기(신호)는 Supabase Realtime 방송 채널 'xfer-번호'(로컬 데모는 같은 브라우저 탭끼리 BroadcastChannel)
   · 직접 연결이 안 되는 망(일부 회사·학교 와이파이)이면 받는 쪽이 '서버 거쳐 받기'를 누르면
     보내는 쪽이 저장소 'xfer' 버킷(파일마다 50MB, 1시간 뒤 자동 삭제, v48)에 올려서 넘겨줘요.
   CSS 접두어 xf-
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common, C = window.SITE_CONFIG || {};
  const { esc, alertBox, confirmBox } = K;
  let X = null;

  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
  const READ = 4 * 1024 * 1024, HIGH = 8 * 1024 * 1024, LOW = 2 * 1024 * 1024;   // 크롬 보내기 대기열은 16MB까지
  const LANES = 4, HDR = 12, WBATCH = 8 * 1024 * 1024;   // v2: 받는 사람마다 연결 4개를 동시에 (조각 머리 12바이트 = 파일 번호 u32 + 위치 f64), 디스크엔 8MB씩 묶어 쓰기
  const TTL = 10 * 60e3, MAX_PEERS = 5, P2P_WAIT = 15000;
  const RELAY_FILE = 50 * 1024 * 1024, RELAY_TOTAL = 200 * 1024 * 1024;
  const MEM_WARN = 1.5 * 1024 ** 3;
  const BOX_FILE = 50 * 1024 * 1024, BOX_TOTAL = 200 * 1024 * 1024, BOX_COUNT = 300;   // ☁️ 서버 보관 (v49, 무료 요금제 한도)
  const QR_JS = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';

  const sbOf = () => (A._x && A._x.sb) || null;
  const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const sleep = ms => new Promise(ok => setTimeout(ok, ms));
  const size = n => n < 1024 ? n + ' B' : n < 1024 ** 2 ? (n / 1024).toFixed(1) + ' KB' : n < 1024 ** 3 ? (n / 1024 ** 2).toFixed(1) + ' MB' : (n / 1024 ** 3).toFixed(2) + ' GB';
  const speed = b => size(b) + '/s';
  const eta = s => !isFinite(s) || s <= 0 ? '' : s < 60 ? Math.ceil(s) + '초' : s < 3600 ? Math.floor(s / 60) + '분 ' + Math.ceil(s % 60) + '초' : Math.floor(s / 3600) + '시간 ' + Math.floor(s % 3600 / 60) + '분';
  const icon = (name, type) => /^image\//.test(type) ? '🖼' : /^video\//.test(type) ? '🎞' : /^audio\//.test(type) ? '🎵' : /\.(zip|7z|rar|tar|gz|alz|egg)$/i.test(name) ? '🗜' : /\.(pdf|hwp|hwpx|docx?|xlsx?|pptx?|txt|md)$/i.test(name) ? '📄' : /\.(apk|exe|msi|dmg|ipa)$/i.test(name) ? '📦' : '📁';
  const $ = s => document.querySelector(s);
  const pathOf = f => f._path || f.webkitRelativePath || f.name;   // 폴더로 고른 파일은 '폴더/하위/이름'
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const LIST_SIG = 300, LIST_PART = 300, MAX_FILES = 10000;

  /* CRC32 + 압축 안 하는 ZIP (받는 쪽이 폴더에 바로 못 쓸 때 폴더 구조 그대로 묶기, 4GB·65535개까지) */
  const CRC_T = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
  function crc32(c, u8) { c = ~c; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c; }
  function makeZip(items) {
    const enc = new TextEncoder(), parts = [], cen = [];
    const d = new Date(), dt = ((d.getFullYear() - 1980) << 25) | ((d.getMonth() + 1) << 21) | (d.getDate() << 16) | (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    let off = 0;
    for (const it of items) {
      const name = enc.encode(it.name), h = new DataView(new ArrayBuffer(30));
      const crc = (it.crc || 0) >>> 0;
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, dt & 0xffff, 2], [12, dt >>> 16, 2], [14, crc, 4], [18, it.size, 4], [22, it.size, 4], [26, name.length, 2], [28, 0, 2]]
        .forEach(([o, v, n]) => n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
      parts.push(h.buffer, name, it.blob);
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, dt & 0xffff, 2], [14, dt >>> 16, 2], [16, crc, 4], [20, it.size, 4], [24, it.size, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
        .forEach(([o, v, n]) => n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
      cen.push(c.buffer, name);
      off += 30 + name.length + it.size;
    }
    const cenSize = cen.reduce((n, b) => n + b.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, items.length, 2], [10, items.length, 2], [12, cenSize, 4], [16, off, 4], [20, 0, 2]]
      .forEach(([o, v, n]) => n === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
    return new Blob([...parts, ...cen, e.buffer], { type: 'application/zip' });
  }
  const zipOk = items => items.length < 65535 && items.reduce((n, it) => n + it.size + 80, 0) < 4 * 1024 ** 3 - 1e6;

  /* 끌어다 놓은 폴더를 파일 목록으로 (하위 폴더까지) */
  async function filesFromDrop(dt) {
    const entries = [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!entries.length || !entries.some(e => e.isDirectory)) return [...dt.files];
    const out = [];
    const walk = async e => {
      if (out.length >= MAX_FILES) return;
      if (e.isFile) { const f = await new Promise((ok, no) => e.file(ok, no)); f._path = e.fullPath.replace(/^\//, ''); out.push(f); }
      else if (e.isDirectory) {
        const rd = e.createReader();
        for (;;) { const list = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!list.length) break; for (const x of list) await walk(x); }
      }
    };
    for (const e of entries) await walk(e);
    return out;
  }
  const linkOf = code => location.origin + location.pathname + '#/send/' + code;

  /* ---------- 신호(연결 맞추기) 채널 ---------- */
  async function signal(code, me, onMsg) {
    const sb = sbOf();
    const handle = m => { if (!m || m.from === me || (m.to && m.to !== me)) return; onMsg(m); };
    if (sb && sb.channel) {
      const ch = sb.channel('xfer-' + code, { config: { broadcast: { self: false }, presence: { key: me } } });
      ch.on('broadcast', { event: 'm' }, ({ payload }) => handle(payload));
      await new Promise((ok, no) => {
        const t = setTimeout(() => no(new Error('연결 서버에 닿지 않아요. 잠시 뒤 다시 해 주세요.')), 12000);
        ch.subscribe(st => {
          if (st === 'SUBSCRIBED') { clearTimeout(t); ok(); }
          else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { clearTimeout(t); no(new Error('연결 서버 오류 (' + st + ')')); }
        });
      });
      return {
        send: p => ch.send({ type: 'broadcast', event: 'm', payload: { ...p, from: me } }),
        track: m => ch.track(m), state: () => ch.presenceState(),
        close: () => { try { sb.removeChannel(ch); } catch (e) {} },
      };
    }
    if (!window.BroadcastChannel) throw new Error('이 브라우저에선 쓸 수 없어요.');
    const bc = new BroadcastChannel('deokjil-xfer-' + code);   // 로컬 데모: 같은 브라우저의 다른 탭끼리
    bc.onmessage = e => handle(e.data);
    return { send: p => bc.postMessage({ ...p, from: me }), track: async () => {}, state: () => ({}), close: () => bc.close() };
  }

  /* 연결 종류 (같은 망 / 인터넷 직접) */
  async function routeOf(pc) {
    try {
      const st = await pc.getStats(); let pair = null; const c = {};
      st.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); c[r.id] = r; });
      if (!pair) st.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = r; });
      if (!pair) return '';
      const l = c[pair.localCandidateId] || {}, r = c[pair.remoteCandidateId] || {};
      if (l.candidateType === 'relay' || r.candidateType === 'relay') return '🛰 중계 서버 경유';
      return l.candidateType === 'host' && r.candidateType === 'host' ? '📶 같은 네트워크 직접 연결 (가장 빨라요)' : '🌐 인터넷 직접 연결 (P2P)';
    } catch (e) { return ''; }
  }

  /* 속도 재기 */
  function meter() {
    const pts = [];
    return { add(total) { const t = performance.now(); pts.push([t, total]); while (pts.length > 2 && t - pts[0][0] > 2000) pts.shift(); },
      rate() { if (pts.length < 2) return 0; const a = pts[0], b = pts[pts.length - 1]; return b[0] > a[0] ? (b[1] - a[1]) / ((b[0] - a[0]) / 1000) : 0; } };
  }

  /* 보내고 받는 동안 화면이 꺼지지 않게 (휴대폰은 화면이 꺼지면 전송이 멈춰요) */
  let lock = null;
  const busyNow = () => (S && S.code) || (R && ['connecting', 'recv', 'ask'].includes(R.state)) || (U && ['prep', 'up'].includes(U.state)) || (H && H.state === 'down');
  async function wake() { try { if (busyNow() && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (e) {} }
  function sleepOk() { if (!busyNow() && lock) { lock.release().catch(() => {}); lock = null; } }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });

  /* ====================== 보내기 ====================== */
  let S = null;   // { files, code, me, sig, peers: Map, expires, relay: {urls|promise}, timer }
  let picked = [];

  async function startSend() {
    if (!picked.length) return;
    const me = rid();
    const files = picked.slice(); picked = [];
    const total = files.reduce((n, f) => n + f.size, 0);
    S = { files, total, me, code: '', sig: null, peers: new Map(), expires: Date.now() + TTL, relay: null, done: 0, list: files.map(f => ({ name: pathOf(f), size: f.size, type: f.type })) };
    draw();
    try {
      for (let i = 0; i < 6; i++) {
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const sig = await signal(code, me, onSendMsg);
        await sig.track({ role: 's', at: Date.now() });
        await sleep(sbOf() ? 600 : 0);
        const st = sig.state();
        if (Object.entries(st).some(([k, v]) => k !== me && (v || []).some(m => m.role === 's'))) { sig.close(); continue; }   // 누가 이미 쓰는 번호
        if (!S || S.me !== me) { sig.close(); return; }
        S.code = code; S.sig = sig; break;
      }
      if (!S.code) throw new Error('번호를 만들지 못했어요. 다시 해 주세요.');
    } catch (e) { S = null; draw(); return alertBox(e.message || String(e), '덕질전송', '⚠️'); }
    S.timer = setInterval(tickSend, 1000);
    wake(); draw();
  }

  function stopSend(silent) {
    if (!S) return;
    const s = S; S = null;
    clearInterval(s.timer);
    try { s.sig && s.sig.send({ t: 'gone' }); } catch (e) {}
    for (const p of s.peers.values()) closePeer(p);
    setTimeout(() => s.sig && s.sig.close(), 300);
    if (s.relay && s.relay.paths && sbOf()) sbOf().storage.from('xfer').remove(s.relay.paths).catch(() => {});
    sleepOk(); if (!silent) draw();
  }

  function tickSend() {
    if (!S) return;
    const busy = [...S.peers.values()].some(p => p.state === 'sending' || p.state === 'connecting' || p.state === 'relay');
    if (busy) S.expires = Math.max(S.expires, Date.now() + 60e3);
    if (Date.now() > S.expires) { stopSend(); alertBox('번호가 만료됐어요. 다시 보내려면 파일을 다시 골라 주세요.', '덕질전송', '⌛'); return; }
    const el = $('#xfLeft'); if (el) { const s = Math.max(0, Math.round((S.expires - Date.now()) / 1000)); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
    for (const p of S.peers.values()) drawPeer(p);
  }

  function onSendMsg(m) {
    if (!S) return;
    const p = S.peers.get(m.from);
    if (m.t === 'hello') {
      if (!p && S.peers.size >= MAX_PEERS) return S.sig.send({ t: 'full', to: m.from });
      S.expires = Math.max(S.expires, Date.now() + TTL / 2);
      S.sig.send({ t: 'info', to: m.from, files: S.list.slice(0, LIST_SIG), count: S.list.length, total: S.total, nick: (A.me() && A.me().nick) || '', v: 2 });
      if (p) closePeer(p);
      newPeer(m.from);
    } else if (!p) return;
    else if (m.t === 'answer') { const L = laneOf(p, m.l); if (L) L.pc.setRemoteDescription(m.sdp).then(() => flushQ(L)).catch(e => { if (!m.l) fail(p, e); }); }
    else if (m.t === 'ice') { const L = laneOf(p, m.l); if (L) (L.pc.remoteDescription ? L.pc.addIceCandidate(m.c) : Promise.resolve(L.q.push(m.c))).catch(() => {}); }
    else if (m.t === 'relay') sendRelay(p);
    else if (m.t === 'done') { p.state = 'done'; p.sent = S.total; S.done++; drawPeer(p); }
    else if (m.t === 'bye') { if (p.state !== 'done') p.state = 'left'; closePeer(p); drawPeer(p); }
  }

  async function newPeer(to) {
    const p = { id: to, pc: new RTCPeerConnection({ iceServers: ICE }), dc: null, q: [], extra: [], state: 'connecting', sent: 0, m: meter(), route: '', n: S.peers.size + 1 };
    S.peers.set(to, p);
    drawPeers();
    const pc = p.pc;
    p.dc = pc.createDataChannel('f', { ordered: true });
    p.dc.binaryType = 'arraybuffer';
    p.dc.bufferedAmountLowThreshold = LOW;
    pc.onicecandidate = e => { if (e.candidate && S) S.sig.send({ t: 'ice', to, c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && p.state === 'connecting') { p.state = 'nop2p'; drawPeer(p); } };
    p.dc.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m.t === 'go') { if (m.v === 2) pump2(p, Math.max(1, Math.min(LANES, m.lanes || 1))); else pump(p); } else if (m.t === 'done') onSendMsg({ t: 'done', from: to }); };
    p.dc.onclose = () => { p.closed = true; if (p.wake) p.wake(); if (p.state === 'sending') { p.state = 'left'; drawPeer(p); } };
    p.dc.onopen = async () => {   // 파일 목록 전체 (신호 채널엔 앞의 300개만 보냄)
      if (!S) return;
      for (let i = 0; i < S.list.length; i += LIST_PART) p.dc.send(JSON.stringify({ t: 'list', files: S.list.slice(i, i + LIST_PART) }));
      p.dc.send(JSON.stringify({ t: 'listend' }));
      p.state = 'ready'; p.route = await routeOf(pc); drawPeer(p);
    };
    try {
      await pc.setLocalDescription(await pc.createOffer());
      S.sig.send({ t: 'offer', to, sdp: pc.localDescription.toJSON() });
    } catch (e) { fail(p, e); }
  }
  const flushQ = p => { for (const c of p.q.splice(0)) p.pc.addIceCandidate(c).catch(() => {}); };
  function fail(p, e) { p.state = 'error'; p.err = e.message || String(e); drawPeer(p); }
  function closePeer(p) {
    p.closed = true; if (p.wake) p.wake();
    for (const L of [p, ...(p.extra || [])]) { if (!L) continue; if (L !== p && L.wake) L.wake(); try { L.dc && L.dc.close(); } catch (e) {} try { L.pc && L.pc.close(); } catch (e) {} }
  }
  const laneOf = (p, l) => l ? (p.extra || [])[l - 1] : p;

  /* v2: 연결 여러 개로 나눠 보내기. 파일을 4MB 덩어리로 잘라 비어 있는 연결이 다음 덩어리를 가져가요
     (연결 하나는 인터넷 구간에서 혼잡 제어 때문에 속도가 잘 안 올라가서, 여러 개면 회선을 더 꽉 채워요) */
  async function pump2(p, n) {
    if (p.state === 'sending' || !S) return;
    p.state = 'sending'; p.sent = 0; p.t0 = performance.now(); p.cur = { i: 0, off: 0 }; p.active = 0; p.ended = false;
    lane(p, p);
    for (let k = 1; k < n; k++) addLane(p, k);
  }
  function nextBlock(p) {
    const files = S ? S.files : [];
    while (p.cur.i < files.length && p.cur.off >= files[p.cur.i].size) { p.cur.i++; p.cur.off = 0; }
    if (p.cur.i >= files.length) return null;
    const f = files[p.cur.i], b = { i: p.cur.i, f, off: p.cur.off, end: Math.min(f.size, p.cur.off + READ) };
    p.cur.off = b.end; return b;
  }
  function addLane(p, k) {
    const L = { pc: new RTCPeerConnection({ iceServers: ICE }), q: [], k }, pc = L.pc, to = p.id;
    p.extra[k - 1] = L;
    L.dc = pc.createDataChannel('f' + k, { ordered: true }); L.dc.binaryType = 'arraybuffer';
    pc.onicecandidate = e => { if (e.candidate && S) S.sig.send({ t: 'ice', to, l: k, c: e.candidate.toJSON() }); };
    L.dc.onopen = () => { if (p.state === 'sending' && !p.closed) lane(p, L); };
    L.dc.onclose = () => { L.closed = true; if (L.wake) L.wake(); };
    pc.createOffer().then(o => pc.setLocalDescription(o)).then(() => S && S.sig.send({ t: 'offer', to, l: k, sdp: pc.localDescription.toJSON() })).catch(() => {});
  }
  async function lane(p, L) {
    const dc = L.dc; p.active++;
    const mx = (L.pc.sctp && L.pc.sctp.maxMessageSize) || 65536, PAY = Math.max(16384, Math.min(262144, mx)) - HDR;
    dc.bufferedAmountLowThreshold = LOW;
    const drained = () => new Promise(ok => { const w = () => { dc.onbufferedamountlow = null; L.wake = null; ok(); }; L.wake = w; dc.onbufferedamountlow = w; });
    try {
      for (let b; (b = nextBlock(p));) {
        const buf = new Uint8Array(await b.f.slice(b.off, b.end).arrayBuffer());
        for (let o = 0; o < buf.length; o += PAY) {
          if (dc.bufferedAmount > HIGH) await drained();
          if (p.closed || L.closed) throw new Error('연결이 끊겼어요.');
          const n = Math.min(PAY, buf.length - o), msg = new Uint8Array(HDR + n), v = new DataView(msg.buffer);
          v.setUint32(0, b.i); v.setFloat64(4, b.off + o); msg.set(buf.subarray(o, o + n), HDR);
          dc.send(msg);
        }
        p.sent += buf.length; p.m.add(p.sent);
      }
    } catch (e) { p.active--; if (!p.closed) { fail(p, e); closePeer(p); } return; }
    p.active--;
    if (!p.active && !p.ended && !p.closed) { p.ended = true; try { p.dc.send(JSON.stringify({ t: 'end' })); p.state = 'flush'; } catch (e) { fail(p, e); } }
  }

  async function pump(p) {
    if (p.state === 'sending' || !S) return;
    const files = S.files, dc = p.dc;
    p.state = 'sending'; p.sent = 0; p.t0 = performance.now();
    const mx = (p.pc.sctp && p.pc.sctp.maxMessageSize) || 65536, CHUNK = Math.max(16384, Math.min(262144, mx));   // 두 브라우저가 받을 수 있는 가장 큰 조각
    const drained = () => new Promise(ok => { p.wake = ok; dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; p.wake = null; ok(); }; });
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        dc.send(JSON.stringify({ t: 'file', i }));
        for (let off = 0; off < f.size;) {
          const buf = await f.slice(off, off + READ).arrayBuffer();
          for (let o = 0; o < buf.byteLength; o += CHUNK) {
            if (dc.bufferedAmount > HIGH) await drained();
            if (p.closed) return;
            dc.send(new Uint8Array(buf, o, Math.min(CHUNK, buf.byteLength - o)));
          }
          off += buf.byteLength; p.sent += buf.byteLength; p.m.add(p.sent);
        }
      }
      dc.send(JSON.stringify({ t: 'end' }));
      p.state = 'flush';
    } catch (e) { if (!p.closed) { fail(p, e); closePeer(p); } }
  }

  /* 직접 연결이 안 될 때: 저장소에 올려서 주소를 넘김 (보낸 파일은 한 번만 올림) */
  async function sendRelay(p) {
    const sb = sbOf();
    if (!sb) return S.sig.send({ t: 'relayfail', to: p.id, error: '로컬 데모 모드에선 서버를 거칠 수 없어요.' });
    const big = S.files.find(f => f.size > RELAY_FILE);
    if (big) return S.sig.send({ t: 'relayfail', to: p.id, error: `서버를 거칠 땐 파일마다 50MB까지예요 (${pathOf(big)} ${size(big.size)}). 같은 와이파이에서 다시 해 보세요.` });
    if (S.files.length > LIST_SIG) return S.sig.send({ t: 'relayfail', to: p.id, error: `서버를 거칠 땐 ${LIST_SIG}개까지예요.` });
    if (S.total > RELAY_TOTAL) return S.sig.send({ t: 'relayfail', to: p.id, error: '서버를 거칠 땐 모두 합쳐 200MB까지예요.' });
    closePeer(p); p.closed = false;
    p.state = 'relay'; p.sent = 0; drawPeer(p);
    try {
      if (!S.relay) S.relay = { promise: (async () => {
        const me = A.me(); if (!me) throw new Error('보내는 사람이 로그인해 있지 않아요.');
        const uid = (await sb.auth.getUser()).data.user.id, dir = `${uid}/${S.code}-${rid()}`;
        const urls = [], paths = [];
        for (let i = 0; i < S.files.length; i++) {
          const f = S.files[i], path = `${dir}/${i}`;
          const r = await sb.storage.from('xfer').upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
          if (r.error) throw new Error('올리기 실패: ' + r.error.message);
          paths.push(path); urls.push(sb.storage.from('xfer').getPublicUrl(path).data.publicUrl);
          S.relay.up = i + 1; for (const q of S.peers.values()) if (q.state === 'relay') drawPeer(q);
        }
        S.relay.paths = paths;
        return urls;
      })() };
      const urls = await S.relay.promise;
      if (!S) return;
      S.sig.send({ t: 'relayurls', to: p.id, urls });
      p.state = 'relaysent'; drawPeer(p);
    } catch (e) { if (S) { S.relay = null; S.sig.send({ t: 'relayfail', to: p.id, error: e.message || String(e) }); fail(p, e); } }
  }

  /* ====================== 받기 ====================== */
  let R = null;   // { code, me, sig, info, pc, dc, got, cur, items, state, m, writer, dir }

  async function startRecv(code) {
    if (R) stopRecv(true);
    const me = rid();
    R = { code, me, state: 'finding', got: 0, items: [], m: meter(), q: [] };
    draw();
    try { R.sig = await signal(code, me, onRecvMsg); }
    catch (e) { R.state = 'error'; R.err = e.message; return draw(); }
    const hello = () => R && R.me === me && !R.info && R.sig.send({ t: 'hello' });
    hello(); setTimeout(hello, 1500); setTimeout(hello, 4000);
    setTimeout(() => { if (R && R.me === me && !R.info && R.state === 'finding') { R.state = 'error'; R.err = `${code} 번호로 보내는 사람이 없어요. 번호가 맞는지, 만료되진 않았는지 확인해 보세요.`; draw(); } }, 8000);
  }

  function stopRecv(silent) {
    if (!R) return;
    const r = R; R = null;
    try { r.sig && r.sig.send({ t: 'bye' }); } catch (e) {}
    try { r.dc && r.dc.close(); } catch (e) {} try { r.pc && r.pc.close(); } catch (e) {}
    for (const L of r.lanes || []) { if (!L) continue; try { L.dc && L.dc.close(); } catch (e) {} try { L.pc.close(); } catch (e) {} }
    setTimeout(() => r.sig && r.sig.close(), 300);
    sleepOk(); if (!silent) draw();
  }

  function onRecvMsg(m) {
    if (!R) return;
    if (m.t === 'info') {
      if (R.info) return;
      R.info = m; R.from = m.from; R.state = 'connecting'; R.v2 = m.v === 2; R.lanes = []; R.lq = {};
      R.items = m.files.map(f => ({ ...f, got: 0, url: '' })); R.list = [];
      if (!m.count) m.count = m.files.length;
      draw();
      R.p2pTimer = setTimeout(() => { if (R && R.state === 'connecting') { R.state = 'nop2p'; drawRecv(); } }, P2P_WAIT);
    } else if (m.from !== R.from && m.t !== 'full') return;
    else if (m.t === 'offer' && m.l) answerLane(m).catch(() => {});
    else if (m.t === 'offer') answer(m).catch(e => { R.state = 'error'; R.err = e.message; drawRecv(); });
    else if (m.t === 'ice' && m.l) { const L = R.lanes[m.l - 1]; if (L && L.pc.remoteDescription) L.pc.addIceCandidate(m.c).catch(() => {}); else (R.lq[m.l] = R.lq[m.l] || []).push(m.c); }
    else if (m.t === 'ice') { if (R.pc && R.pc.remoteDescription) R.pc.addIceCandidate(m.c).catch(() => {}); else R.q.push(m.c); }
    else if (m.t === 'full') { if (!R.info) { R.state = 'error'; R.err = '이미 5명이 받고 있어요. 잠시 뒤 다시 해 주세요.'; draw(); } }
    else if (m.t === 'gone') { if (!['done', 'saving', 'recv'].includes(R.state)) { R.state = 'error'; R.err = '보내는 사람이 전송을 그만뒀어요.'; drawRecv(); } }
    else if (m.t === 'relayurls') relayDown(m.urls);
    else if (m.t === 'relayfail') { R.state = 'error'; R.err = m.error; drawRecv(); }
  }

  async function answer(m) {
    const pc = R.pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = e => { if (e.candidate && R) R.sig.send({ t: 'ice', to: R.from, c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (R && pc.connectionState === 'failed' && R.state === 'connecting') { R.state = 'nop2p'; drawRecv(); } };
    pc.ondatachannel = e => setupDc(e.channel);
    await pc.setRemoteDescription(m.sdp);
    for (const c of R.q.splice(0)) pc.addIceCandidate(c).catch(() => {});
    await pc.setLocalDescription(await pc.createAnswer());
    R.sig.send({ t: 'answer', to: R.from, sdp: pc.localDescription.toJSON() });
  }

  async function answerLane(m) {   // v2: 덧붙는 연결
    const r = R, k = m.l, pc = new RTCPeerConnection({ iceServers: ICE }), L = r.lanes[k - 1] = { pc };
    pc.onicecandidate = e => { if (e.candidate && R === r) r.sig.send({ t: 'ice', to: r.from, l: k, c: e.candidate.toJSON() }); };
    pc.ondatachannel = e => {
      const dc = L.dc = e.channel; dc.binaryType = 'arraybuffer';
      dc.onmessage = ev => onData(ev.data);
      dc.onclose = () => { if (R === r && r.state === 'recv') { r.state = 'error'; r.err = '연결이 끊겼어요. 다시 받아 주세요.'; drawRecv(); } };
    };
    await pc.setRemoteDescription(m.sdp);
    for (const c of (r.lq[k] || []).splice(0)) pc.addIceCandidate(c).catch(() => {});
    await pc.setLocalDescription(await pc.createAnswer());
    if (R === r) r.sig.send({ t: 'answer', to: r.from, l: k, sdp: pc.localDescription.toJSON() });
  }

  function setupDc(dc) {
    R.dc = dc; dc.binaryType = 'arraybuffer';
    dc.onopen = async () => {
      if (!R) return;
      clearTimeout(R.p2pTimer);
      R.route = await routeOf(R.pc);
      if (R.listed) decide(); else R.wantDecide = true;   // 목록을 다 받으면 decide()
    };
    dc.onclose = () => { if (R && R.state === 'recv') { R.state = 'error'; R.err = '연결이 끊겼어요. 다시 받아 주세요.'; drawRecv(); } };
    dc.onmessage = e => onData(e.data);
  }

  const hasDirs = () => R.items.some(it => it.name.includes('/'));
  function decide() {
    R.wantDecide = false;
    // 아주 크거나(메모리에 못 담음) 폴더면 → 폴더에 바로 쓰기를 물어봄 (못 쓰는 브라우저면 폴더는 ZIP 으로)
    if (R.info.total > MEM_WARN || (hasDirs() && window.showDirectoryPicker)) { R.state = 'ask'; drawRecv(); }
    else go(null);
  }
  function go(dir) {
    R.dir = dir; R.state = 'recv'; R.t0 = performance.now(); R.got = 0;
    R.zip = !dir && hasDirs() && zipOk(R.items);   // 폴더 구조는 ZIP 으로 묶어서
    R.dc.send(JSON.stringify(R.v2 ? { t: 'go', v: 2, lanes: LANES } : { t: 'go' }));
    wake(); drawRecv();
  }

  const seg = x => x.replace(/[\\:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+$/, '_').slice(0, 200) || '_';
  async function openFile(it) {
    it.parts = []; it.crc = 0;
    if (R.dir) {
      const p = it.name.split('/').filter(Boolean).map(seg); let d = R.dir;
      for (const x of p.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true });
      it.w = await (await d.getFileHandle(p[p.length - 1] || 'file', { create: true })).createWritable();
    }
  }
  async function finishFile(it) {
    if (it.pp) {   // v2: 위치 순서대로 맞추기
      it.pp.sort((a, b) => a[0] - b[0]); it.parts = it.pp.map(x => x[1]); it.pp = null;
      if (R.zip) { let c = 0; for (const x of it.parts) c = crc32(c, x); it.crc = c; }
    }
    if (it.w) { await flushW(it); await it.w.close(); it.w = null; it.saved = true; }
    else {
      it.blob = new Blob(it.parts, { type: it.type || 'application/octet-stream' });
      it.parts = null; it.url = URL.createObjectURL(it.blob);
      if (!R.zip && R.items.length <= 10) download(it);
    }
    it.done = true;
  }
  const baseName = n => n.split('/').pop() || 'file';
  const download = (it, url, name) => { const a = document.createElement('a'); a.href = url || it.url; a.download = name || baseName(it.name); document.body.appendChild(a); a.click(); a.remove(); };
  function finishAll() {
    R.state = 'done'; R.got = R.info.total; sleepOk();
    if (R.zip) {
      const tops = new Set(R.items.map(it => it.name.split('/')[0]));
      R.zipName = (tops.size === 1 && R.items[0].name.includes('/') ? [...tops][0] : '덕질전송-' + R.code) + '.zip';
      R.zipUrl = URL.createObjectURL(makeZip(R.items));
      download(null, R.zipUrl, R.zipName);
    }
  }

  /* 받은 조각은 하나씩 차례대로 (파일 열기·디스크 쓰기를 기다리는 동안 다음 조각이 먼저 처리되지 않게) */
  let lastDraw = 0;
  function onData(d) {
    const r = R; if (!r) return;
    r.chain = (r.chain || Promise.resolve()).then(() => R === r && handleData(d)).catch(e => { if (R === r) { R.state = 'error'; R.err = '저장 실패: ' + (e.message || e); drawRecv(); } });
  }
  async function handleData(d) {
    if (typeof d === 'string') {
      let m; try { m = JSON.parse(d); } catch (e) { return; }
      if (m.t === 'list') R.list.push(...m.files);
      else if (m.t === 'listend') { R.items = R.list.map(f => ({ ...f, got: 0, url: '' })); R.list = []; R.listed = true; if (R.wantDecide) decide(); }
      else if (m.t === 'file') {
        R.cur = R.items[m.i];
        await openFile(R.cur);
        if (R.cur.size === 0) await finishFile(R.cur);
      } else if (m.t === 'end' && R.v2) { R.ended = true; await maybeDone();
      } else if (m.t === 'end') {
        finishAll();
        try { R.dc.send(JSON.stringify({ t: 'done' })); } catch (e) {}
        drawRecv();
      }
      return;
    }
    if (R.v2) return handleV2(d);
    const it = R.cur; if (!it) return;
    if (R.zip) it.crc = crc32(it.crc, new Uint8Array(d));
    if (it.w) await it.w.write(d); else it.parts.push(d);
    it.got += d.byteLength; R.got += d.byteLength; R.m.add(R.got);
    if (it.got >= it.size) await finishFile(it);
    const t = performance.now(); if (t - lastDraw > 200 || it.done) { lastDraw = t; drawRecv(); }
  }

  /* v2: 조각마다 붙은 (파일 번호, 위치)대로. 디스크엔 이어지는 조각을 묶어서 한 번에 */
  async function handleV2(d) {
    const v = new DataView(d, 0, HDR), it = R.items[v.getUint32(0)], pos = v.getFloat64(4), data = new Uint8Array(d, HDR);
    if (!it || it.done) return;
    if (!it.opened) { it.opened = true; await openFile(it); it.pp = it.w ? null : []; }
    if (it.w) await putW(it, pos, data); else it.pp.push([pos, data]);
    it.got += data.byteLength; R.got += data.byteLength; R.m.add(R.got);
    if (it.got >= it.size) await finishFile(it);
    await maybeDone();
    const t = performance.now(); if (t - lastDraw > 200 || it.done) { lastDraw = t; drawRecv(); }
  }
  async function putW(it, pos, data) {
    const pd = it.pend;
    if (pd && pd.pos + pd.len === pos && pd.len < WBATCH) { pd.list.push(data); pd.len += data.byteLength; return; }
    await flushW(it);
    it.pend = { pos, list: [data], len: data.byteLength };
  }
  async function flushW(it) {
    const pd = it.pend; if (!pd || !it.w) return;
    it.pend = null;
    await it.w.write({ type: 'write', position: pd.pos, data: new Blob(pd.list) });
  }
  async function maybeDone() {
    if (!R.ended || R.got < R.info.total || R.state === 'done') return;
    for (const it of R.items) if (!it.done) { if (!it.opened) { it.opened = true; await openFile(it); it.pp = it.w ? null : []; } await finishFile(it); }
    finishAll();
    try { R.dc.send(JSON.stringify({ t: 'done' })); } catch (e) {}
    drawRecv();
  }

  async function relayDown(urls) {
    R.state = 'recv'; R.route = '☁️ 서버 거쳐 받는 중'; R.t0 = performance.now(); R.got = 0; R.zip = hasDirs() && zipOk(R.items); drawRecv();
    try {
      for (let i = 0; i < urls.length; i++) {
        const it = R.items[i]; R.cur = it; it.parts = []; it.crc = 0;
        const res = await fetch(urls[i]); if (!res.ok) throw new Error('받기 실패 (' + res.status + ')');
        const rd = res.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; if (R.zip) it.crc = crc32(it.crc, value); it.parts.push(value); it.got += value.byteLength; R.got += value.byteLength; R.m.add(R.got); drawRecv(); }
        await finishFile(it);
      }
      finishAll(); R.sig.send({ t: 'done', to: R.from }); drawRecv();
    } catch (e) { if (R) { R.state = 'error'; R.err = e.message; drawRecv(); } }
  }

  /* ====================== ☁️ 서버 보관 (최대 24시간, 8자리 번호) ====================== */
  let mode = 'p2p';
  try { mode = localStorage.getItem('deokjil_xfer_mode') === 'box' ? 'box' : 'p2p'; } catch (e) {}
  let U = null;      // 올리기 { files, total, share, up, state: prep|up|done|error, err }
  let H = null;      // 받기  { code, state: finding|ready|down|done|error, info, items, got }
  let mine = null;   // 내 보관함
  const base = () => (C.supabaseUrl || '').replace(/\/$/, '');
  const boxCheck = list => {
    const tot = list.reduce((n, f) => n + f.size, 0), big = list.filter(f => f.size > BOX_FILE);
    return big.length ? `50MB가 넘는 파일이 ${big.length}개 있어요 (${esc(pathOf(big[0]))} ${size(big[0].size)}). 큰 파일은 ⚡ 바로 보내기로 보내 주세요.`
      : tot > BOX_TOTAL ? `서버 보관은 한 번에 200MB까지예요 (지금 ${size(tot)}). 큰 파일은 ⚡ 바로 보내기로 보내 주세요.`
      : list.length > BOX_COUNT ? `서버 보관은 한 번에 ${BOX_COUNT}개까지예요.` : '';
  };
  const left = iso => { const s = Math.max(0, (Date.parse(iso) - Date.now()) / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}시간 ${Math.floor(s % 3600 / 60)}분` : `${Math.ceil(s / 60)}분`; };
  const rpcx = async (name, args) => { const r = await sbOf().rpc(name, args); if (r.error) throw new Error(r.error.message); if (r.data && r.data.error) throw new Error(r.data.error); return r.data; };

  function putFile(path, file, token, onp) {
    return new Promise((ok, no) => {
      const x = new XMLHttpRequest();
      x.open('POST', `${base()}/storage/v1/object/xshare/${path}`);
      x.setRequestHeader('Authorization', 'Bearer ' + token);
      x.setRequestHeader('apikey', C.supabaseAnonKey);
      x.setRequestHeader('x-upsert', 'false');
      x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      x.upload.onprogress = e => onp(e.loaded);
      x.onload = () => x.status < 300 ? ok() : no(new Error(`올리기 실패 (${x.status}) ${(() => { try { return JSON.parse(x.responseText).message || ''; } catch (e) { return ''; } })()}`));
      x.onerror = () => no(new Error('네트워크 오류로 올리지 못했어요.'));
      x.send(file);
    });
  }

  async function startUpload() {
    const files = picked.slice(), msg = boxCheck(files);
    if (!files.length) return;
    if (msg) return alertBox(msg.replace(/<[^>]+>/g, ''), '☁️ 서버 보관', '⚠️');
    const hours = +(($('#xfHours') || {}).value || 24);
    U = { files, total: files.reduce((n, f) => n + f.size, 0), up: 0, state: 'prep', m: meter() };
    draw(); wake();
    try {
      U.share = await rpcx('xfer_share_create', { p_files: files.map(f => ({ name: pathOf(f), size: f.size, type: f.type || '' })), p_hours: hours });
      U.state = 'up'; drawUp();
      const token = await A.accessToken();
      if (!token) throw new Error('로그인이 끝났어요. 다시 로그인해 주세요.');
      let done = 0;
      for (let i = 0; i < files.length; i++) {
        U.i = i;
        await putFile(`${U.share.id}/${i}`, files[i], token, n => { U.up = done + n; U.m.add(U.up); drawUp(); });
        done += files[i].size; U.up = done;
      }
      await rpcx('xfer_share_ready', { p_id: U.share.id });
      U.state = 'done'; picked = [];
    } catch (e) {
      U.state = 'error'; U.err = e.message || String(e);
      if (U.share) rpcx('xfer_share_delete', { p_id: U.share.id }).catch(() => {});
    }
    sleepOk(); draw(); loadMine();
  }
  const upPct = () => U.total ? Math.min(100, Math.floor(U.up / U.total * 100)) : 100;
  function drawUp() {
    const el = $('#xfUp'); if (!el || !U) return;
    const r = U.m.rate();
    el.innerHTML = `<b>${U.state === 'prep' ? '⏳ 보관함 만드는 중…' : `☁️ 올리는 중 ${upPct()}%`}</b>
      <small>${U.state === 'up' ? `${(U.i || 0) + 1}/${U.files.length}번째 · ${size(U.up)} / ${size(U.total)}${r ? ' · ' + speed(r) + ' · ' + eta((U.total - U.up) / r) + ' 남음' : ''}` : ''}</small>
      <div class="xf-bar big"><i style="width:${upPct()}%"></i></div>`;
  }

  async function loadMine() {
    if (!sbOf() || !A.me() || !A.isMember()) return;
    try { mine = await rpcx('xfer_share_mine', {}); } catch (e) { mine = { error: e.message }; }
    drawMine();
  }
  function drawMine() {
    const el = $('#xfMine'); if (!el) return;
    if (!mine) { el.innerHTML = '<div class="loading">⏳ 내 보관함 불러오는 중…</div>'; return; }
    if (mine.error) { el.innerHTML = `<p class="xf-err">⚠️ ${esc(mine.error)}</p>`; return; }
    const gauge = (v, max, label) => `<div class="xf-gauge"><span>${label}</span><div class="xf-bar"><i style="width:${Math.min(100, v / max * 100)}%"></i></div><small>${size(v)} / ${size(max)}</small></div>`;
    el.innerHTML = `<h4 class="xf-h">📦 내 보관함 <small>${mine.shares.length}/10건</small></h4>
      ${mine.shares.length ? mine.shares.map(x => `<div class="xf-box" data-id="${esc(x.id)}">
        <div class="xf-fn"><b><code>${esc(x.code)}</code> ${esc(x.first || '')}${x.count > 1 ? ` 외 ${x.count - 1}개` : ''}</b>
          <small>${size(x.total)} · ${x.ready ? `⏳ ${left(x.expires_at)} 남음 · 받은 사람 ${x.downloads}번` : '⚠️ 다 못 올림'}</small></div>
        <span class="xf-acts">${x.ready ? `<button class="btn sm" type="button" data-bcopy="${esc(x.code)}">🔗</button>` : ''}<button class="btn sm danger" type="button" data-bdel="${esc(x.id)}" data-n="${x.count}">🗑</button></span></div>`).join('') : '<p class="hint">보관 중인 파일이 없어요.</p>'}
      ${gauge(mine.mine, 300 * 1024 * 1024, '내 보관함')}${gauge(mine.site, 700 * 1024 * 1024, '덕질역 전체')}${gauge(mine.egress, 3 * 1024 ** 3, '이번 달 받기')}`;
    el.querySelectorAll('[data-bcopy]').forEach(b => b.onclick = () => copy(linkOf(b.dataset.bcopy), '링크를 복사했어요.'));
    el.querySelectorAll('[data-bdel]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('이 보관을 지울까요? 받는 사람도 더는 못 받아요.', '☁️ 서버 보관', '지우기', '그만두기')) return;
      const id = b.dataset.bdel, n = +b.dataset.n;
      try {
        await rpcx('xfer_share_delete', { p_id: id });
        sbOf().storage.from('xshare').remove([...Array(n)].map((_, i) => `${id}/${i}`)).catch(() => {});
        if (U && U.share && U.share.id === id) U = null;
      } catch (e) { alertBox(e.message, '☁️ 서버 보관', '⚠️'); }
      draw(); loadMine();
    });
  }

  /* 8자리 번호로 받기 */
  async function startBox(code) {
    R && stopRecv(true);
    H = { code, state: 'finding', got: 0, m: meter() };
    draw();
    try {
      if (!sbOf()) throw new Error('서버 보관은 실제 덕질역 사이트에서만 쓸 수 있어요 (로컬 데모 모드).');
      const info = await rpcx('xfer_share_get', { p_code: code });
      if (!H || H.code !== code) return;
      H.info = info; H.items = info.files.map(f => ({ ...f, got: 0 })); H.state = 'ready';
    } catch (e) { if (H) { H.state = 'error'; H.err = e.message; } }
    drawBox();
  }
  async function fetchItem(i, zip) {
    const it = H.items[i];
    await rpcx('xfer_share_dl', { p_id: H.info.id, p_idx: i });
    const tok = (await A.accessToken()) || C.supabaseAnonKey;
    const res = await fetch(`${base()}/storage/v1/object/authenticated/xshare/${H.info.id}/${i}`, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + tok } });
    if (!res.ok) throw new Error(res.status === 400 || res.status === 404 ? '보관 시간이 끝났거나 지워진 파일이에요.' : '받기 실패 (' + res.status + ')');
    const parts = []; let crc = 0, got = 0; const rd = res.body.getReader();
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      parts.push(value); got += value.byteLength; if (zip) crc = crc32(crc, value);
      it.got = got; H.got += value.byteLength; H.m.add(H.got); drawBoxProg();
    }
    it.crc = crc; it.blob = new Blob(parts, { type: it.type || 'application/octet-stream' }); it.url = URL.createObjectURL(it.blob); it.done = true;
  }
  async function boxAll() {
    const zip = H.items.some(it => it.name.includes('/')) && zipOk(H.items);
    H.state = 'down'; H.got = 0; H.t0 = performance.now(); wake(); drawBox();
    try {
      for (let i = 0; i < H.items.length; i++) if (!H.items[i].done || zip) { H.items[i].got = 0; await fetchItem(i, zip); } else H.got += H.items[i].size;
      H.state = 'done';
      if (zip) {
        const tops = new Set(H.items.map(it => it.name.split('/')[0]));
        H.zipName = (tops.size === 1 && H.items[0].name.includes('/') ? [...tops][0] : '덕질전송-' + H.code) + '.zip';
        H.zipUrl = URL.createObjectURL(makeZip(H.items)); download(null, H.zipUrl, H.zipName);
      } else if (H.items.length <= 10) for (const it of H.items) { download(it); await sleep(300); }
    } catch (e) { H.state = 'error'; H.err = e.message; }
    sleepOk(); drawBox();
  }
  async function boxOne(i) {
    try { H.state = 'down'; drawBox(); const it = H.items[i]; if (!it.done) { it.got = 0; await fetchItem(i, false); } download(it); H.state = H.items.every(x => x.done) ? 'done' : 'ready'; }
    catch (e) { H.state = 'error'; H.err = e.message; }
    drawBox();
  }
  function drawBoxProg() {
    const el = $('#xfBoxProg'); if (!el || !H) return;
    const tot = H.info.total, pct = tot ? Math.min(100, Math.floor(H.got / tot * 100)) : 100, r = H.m.rate();
    el.innerHTML = `<small>${pct}% · ${size(H.got)} / ${size(tot)}${r ? ' · ' + speed(r) + ' · ' + eta((tot - H.got) / r) + ' 남음' : ''}</small><div class="xf-bar big"><i style="width:${pct}%"></i></div>`;
  }
  function drawBox() {
    const el = $('#xfRecv'); if (!el || !H) return;
    if (H.state === 'finding') el.innerHTML = `<div class="loading">🔎 <b>${esc(H.code)}</b> 찾는 중…</div>`;
    else if (!H.info) el.innerHTML = `<p class="xf-err">⚠️ ${esc(H.err || '오류')}</p><p><button class="btn" type="button" data-again>다른 번호 넣기</button></p>`;
    else {
      const i = H.info, dirs = H.items.some(it => it.name.includes('/'));
      el.innerHTML = `<div class="xf-from">☁️ ${i.nick ? `<b>${esc(i.nick)}</b>님이 보관한 ` : ''}${dirs ? '📁 폴더 · ' : ''}${H.items.length}개 · ${size(i.total)}</div>
        <div class="xf-state ${H.state}"><b>${{ ready: '⬇ 받을 준비 됐어요', down: '☁️ 받는 중', done: '✅ 다 받았어요!', error: '⚠️ ' + esc(H.err || '') }[H.state] || ''}</b>
          <small>⏳ ${left(i.expires_at)} 뒤 지워져요 · 받은 사람 ${i.downloads}번</small></div>
        <div id="xfBoxProg"></div>
        ${H.state !== 'down' ? `<p class="xf-row"><button class="btn primary" type="button" data-ball>${dirs && zipOk(H.items) ? '🗜 모두 받기 (ZIP, 폴더 그대로)' : H.items.length > 1 ? '⬇ 모두 받기' : '⬇ 받기'}</button></p>` : ''}
        <div class="xf-files">${H.items.slice(0, 200).map((f, k) => `<div class="xf-file"><span class="xf-ic">${icon(f.name, f.type)}</span><div class="xf-fn"><b>${nameHtml(f.name)}</b><small>${size(f.size)}${f.got && !f.done ? ' · ' + Math.floor(f.got / Math.max(1, f.size) * 100) + '%' : ''}</small></div>
          <span class="xf-fa">${f.done ? `<a class="btn sm" href="${f.url}" download="${esc(baseName(f.name))}">💾 저장</a>` : H.state === 'down' ? '' : `<button class="btn sm" type="button" data-bone="${k}">⬇</button>`}</span></div>`).join('')}</div>
        ${H.zipUrl ? `<p class="xf-row"><a class="btn primary" href="${H.zipUrl}" download="${esc(H.zipName)}">🗜 ${esc(H.zipName)} 저장</a></p>` : ''}
        ${H.state === 'done' ? H.items.filter(it => it.url && /^image\//.test(it.type)).slice(0, 12).map(it => `<img class="xf-thumb" src="${it.url}" alt="${esc(it.name)}">`).join('') : ''}
        <p class="xf-row"><button class="btn" type="button" data-again>다른 번호 받기</button></p>`;
      if (H.state === 'down') drawBoxProg();
    }
    const on = (q, f) => { const b = el.querySelector(q); if (b) b.onclick = f; };
    on('[data-again]', () => { H = null; location.hash = '#/send'; });
    on('[data-ball]', () => boxAll());
    el.querySelectorAll('[data-bone]').forEach(b => b.onclick = () => boxOne(+b.dataset.bone));
  }

  /* ====================== 화면 ====================== */
  const SHOW = 200;
  const nameHtml = n => { const i = n.lastIndexOf('/'); return i < 0 ? esc(n) : `<em class="xf-dir">${esc(n.slice(0, i + 1))}</em>${esc(n.slice(i + 1))}`; };
  function fileRows(list, withGot) {
    const more = list.length > SHOW ? `<div class="xf-more">… 그리고 ${(list.length - SHOW).toLocaleString('ko-KR')}개 더</div>` : '';
    return list.slice(0, SHOW).map((f, i) => `<div class="xf-file" data-i="${i}"><span class="xf-ic">${icon(f.name, f.type)}</span>
      <div class="xf-fn"><b>${nameHtml(f.name)}</b><small>${size(f.size)}${withGot && f.size ? ` · <span class="xf-fp">${Math.floor((f.got || 0) / f.size * 100)}%</span>` : ''}</small></div>
      ${withGot ? `<span class="xf-fa">${f.url ? `<a class="btn sm" href="${f.url}" download="${esc(f.name)}">💾 저장</a>` : f.saved ? '✅ 저장됨' : ''}</span>` : `<button class="btn sm" type="button" data-rm="${i}" title="빼기">✕</button>`}</div>`).join('') + more;
  }

  function draw() {
    if (!X || !X.content || !document.getElementById('xfRoot')) return;
    const root = $('#xfRoot');
    const canSend = !sbOf() || (A.me() && A.isMember());
    root.innerHTML = `
      <div class="xf-grid">
        <section class="panel raised xf-card xf-send">
          <h3>📤 보내기</h3>
          ${S || U ? '' : `<div class="xf-tabs" role="tablist"><button type="button" role="tab" data-mode="p2p" class="${mode === 'p2p' ? 'on' : ''}">⚡ 바로 보내기<small>크기 제한 없음 · 둘 다 켜 두기</small></button><button type="button" role="tab" data-mode="box" class="${mode === 'box' ? 'on' : ''}">☁️ 서버 보관<small>최대 24시간 · 200MB까지</small></button></div>`}
          ${S ? sendBox() : U ? upBox() : !canSend ? `<p>🔒 보내기는 로그인한 회원만 할 수 있어요. 받기는 누구나 돼요.</p><p><button class="btn primary" type="button" data-login>🔑 로그인</button></p>`
            : mode === 'box' && !sbOf() ? '<p class="hint">☁️ 서버 보관은 실제 덕질역 사이트에서만 쓸 수 있어요 (로컬 데모 모드).</p>' : pickBox()}
          ${mode === 'box' && !S && sbOf() && canSend ? '<div id="xfMine"></div>' : ''}
        </section>
        <section class="panel raised xf-card xf-recv">
          <h3>📥 받기</h3>
          ${R || H ? '<div id="xfRecv"></div>' : `<form class="xf-codeform"><input class="input xf-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="번호" aria-label="6자리 또는 8자리 번호"><button class="btn primary">받기</button></form>
            <p class="hint">보내는 사람 화면의 번호를 넣거나, 링크·QR로 들어오면 바로 받아요.<br><b>6자리</b> = ⚡ 바로 보내기 · <b>8자리</b> = ☁️ 서버 보관</p>`}
        </section>
      </div>`;
    bind();
    if (H) drawBox(); else if (R) drawRecv();
    if (S) { drawPeers(); qr(S.code); tickSend(); }
    if (U) { drawUp(); if (U.state === 'done') qr(U.share.code); }
    if ($('#xfMine')) { drawMine(); if (!mine) loadMine(); }
  }

  function pickBox() {
    const total = picked.reduce((n, f) => n + f.size, 0);
    return `<input type="file" webkitdirectory multiple hidden id="xfPickDir">
      <label class="xf-drop" tabindex="0"><input type="file" multiple hidden id="xfPick">
        <span class="xf-dic">${mode === 'box' ? '☁️' : '⚡'}</span><b>파일을 끌어다 놓거나 눌러서 고르기</b><small>${mode === 'box' ? '파일마다 50MB · 한 번에 200MB · 받는 사람이 나중에 8자리 번호로 받아요' : '여러 개 · 폴더째 끌어다 놓기 · 크기 제한 없음 · Ctrl+V 붙여 넣기'}</small><span class="xf-prep">⏳ 휴대폰이 파일을 준비하는 중… 큰 영상은 몇 분 걸려요.<br><small>아이폰은 고른 파일을 먼저 복사해서 남은 저장 공간이 그만큼 있어야 해요. 한 번에 1~2개씩 고르면 빨라요.</small></span></label>
      <p class="xf-row xf-c xf-pickrow"><button class="btn" type="button" data-pickdir>📁 폴더 고르기</button>${IOS ? '<small class="hint">아이폰은 iOS 18.4 이상 · 폴더 안에서 \'열기\'</small>' : ''}</p>
      ${picked.length ? `<div class="xf-files">${fileRows(picked.map(f => ({ name: pathOf(f), size: f.size, type: f.type })))}</div>
        <div class="xf-row"><span>${picked.length.toLocaleString('ko-KR')}개${folders(picked)} · <b>${size(total)}</b></span><button class="btn" type="button" data-clear>모두 빼기</button>${mode === 'box' ? `<select class="input xf-hours" id="xfHours" aria-label="보관 시간"><option value="1">1시간</option><option value="6">6시간</option><option value="24" selected>24시간</option></select><button class="btn primary" type="button" data-upload ${boxCheck(picked) ? 'disabled' : ''}>☁️ 올리고 번호 받기</button>` : '<button class="btn primary" type="button" data-start>⚡ 번호 만들기</button>'}</div>
        ${mode === 'box' && boxCheck(picked) ? `<p class="xf-err">⚠️ ${boxCheck(picked)}</p>` : ''}` : ''}`;
  }
  function upBox() {
    if (U.state === 'error') return `<p class="xf-err">⚠️ ${esc(U.err)}</p><p class="xf-row"><button class="btn primary" type="button" data-uretry>다시 하기</button><button class="btn" type="button" data-unew>처음으로</button></p>`;
    if (U.state !== 'done') return `<div id="xfUp" class="xf-state"></div><p class="hint">다 올라갈 때까지 이 창을 닫지 마세요.</p>`;
    const c = U.share.code;
    return `<div class="xf-show"><p class="xf-ok">✅ 올렸어요! 이 번호로 받을 수 있어요.</p>
        <div class="xf-big b8">${c.split('').map(x => `<span>${x}</span>`).join('')}</div>
        <div class="xf-qr" id="xfQr"></div>
        <div class="xf-row xf-c"><button class="btn" type="button" data-ucopy>🔗 링크 복사</button>${navigator.share ? '<button class="btn" type="button" data-ushare>📲 공유</button>' : ''}<button class="btn" type="button" data-ucode>번호 복사</button></div>
        <p class="hint">${U.files.length}개 · ${size(U.total)} · <b>${left(U.share.expires_at)}</b> 뒤 자동으로 지워져요. 이 창을 닫아도 돼요.</p>
        <p class="xf-row xf-c"><button class="btn primary" type="button" data-unew>☁️ 다른 파일 보관하기</button></p></div>`;
  }

  const folders = list => { const n = new Set(list.map(f => pathOf(f).split('/')[0]).filter((x, i, a) => pathOf(list[i]).includes('/'))).size; return n ? ` (폴더 ${n}개)` : ''; };
  function sendBox() {
    if (!S.code) return '<div class="loading">⏳ 번호 만드는 중…</div>';
    return `<div class="xf-show">
        <div class="xf-big">${S.code.split('').map(c => `<span>${c}</span>`).join('')}</div>
        <div class="xf-qr" id="xfQr"></div>
        <div class="xf-row xf-c"><button class="btn" type="button" data-copy>🔗 링크 복사</button>${navigator.share ? '<button class="btn" type="button" data-share>📲 공유</button>' : ''}<button class="btn" type="button" data-copycode>번호 복사</button></div>
        <p class="hint">받는 사람이 <b>덕질역 → ⚡ 덕질전송</b>에서 번호를 넣으면 바로 받아요. 남은 시간 <b id="xfLeft"></b> · 이 창을 닫으면 전송이 끊겨요.</p>
      </div>
      <div class="xf-files">${fileRows(S.list, false).replace(/<button[^>]*data-rm[^>]*>✕<\/button>/g, '')}</div>
      <div class="xf-row"><span>${S.files.length.toLocaleString('ko-KR')}개${folders(S.files)} · <b>${size(S.total)}</b></span><button class="btn danger" type="button" data-stop>그만 보내기</button></div>
      <h4 class="xf-h">받는 사람</h4><div id="xfPeers" class="xf-peers"></div>`;
  }

  function drawPeers() {
    const el = $('#xfPeers'); if (!el || !S) return;
    if (!S.peers.size) { el.innerHTML = '<p class="hint xf-wait">⏳ 받는 사람을 기다리는 중…</p>'; return; }
    el.innerHTML = [...S.peers.values()].map(p => `<div class="xf-peer" data-p="${p.id}"></div>`).join('');
    for (const p of S.peers.values()) drawPeer(p);
  }
  const ST = { connecting: '🔄 연결하는 중', ready: '🤝 연결됨 · 받는 사람 준비 중', sending: '⚡ 보내는 중', flush: '⚡ 마무리 중', done: '✅ 다 보냈어요', left: '👋 받는 사람이 나갔어요', error: '⚠️ 오류', nop2p: '🧱 직접 연결이 안 돼요 · 받는 사람이 서버 거쳐 받기를 고를 수 있어요', relay: '☁️ 서버에 올리는 중', relaysent: '☁️ 서버로 넘겨줬어요 · 받는 중' };
  function drawPeer(p) {
    const el = document.querySelector(`.xf-peer[data-p="${p.id}"]`); if (!el || !S) return drawPeers();
    const pct = S.total ? Math.min(100, Math.floor(p.sent / S.total * 100)) : 100, r = p.m.rate();
    const extra = p.state === 'sending' ? ` · ${speed(r)}${r ? ' · ' + eta((S.total - p.sent) / r) + ' 남음' : ''}` : p.state === 'relay' && S.relay ? ` (${S.relay.up || 0}/${S.files.length})` : p.state === 'error' ? ' ' + esc(p.err || '') : '';
    el.innerHTML = `<div class="xf-pt"><b>받는 사람 ${p.n}</b><small>${ST[p.state] || p.state}${extra}</small></div>
      ${['sending', 'flush', 'done'].includes(p.state) ? `<div class="xf-bar"><i style="width:${p.state === 'done' ? 100 : pct}%"></i></div>` : ''}
      ${p.route ? `<small class="xf-route">${p.route}</small>` : ''}`;
  }

  function drawRecv() {
    const el = $('#xfRecv'); if (!el || !R) return;
    if (R.state === 'finding') { el.innerHTML = `<div class="loading">🔎 <b>${esc(R.code)}</b> 찾는 중…</div><p><button class="btn" type="button" data-cancel>그만두기</button></p>`; return bindRecv(el); }
    if (R.state === 'error' && !R.info) { el.innerHTML = `<p class="xf-err">⚠️ ${esc(R.err)}</p><p><button class="btn" type="button" data-again>다른 번호 넣기</button></p>`; return bindRecv(el); }
    const tot = R.info.total, pct = tot ? Math.min(100, Math.floor(R.got / tot * 100)) : 100, r = R.m.rate();
    const head = { connecting: '🔄 보내는 사람과 연결하는 중…', ask: tot > MEM_WARN ? '📦 파일이 아주 커요' : '📁 폴더를 어떻게 받을까요?', recv: '⚡ 받는 중', done: '✅ 다 받았어요!', error: '⚠️ ' + esc(R.err || '오류'), nop2p: '🧱 직접 연결이 안 되는 네트워크예요' }[R.state] || R.state;
    const cnt = R.info.count || R.items.length, dirs = hasDirs();
    el.innerHTML = `<div class="xf-from">${R.info.nick ? `<b>${esc(R.info.nick)}</b>님이 보내는 ` : ''}${dirs ? '📁 폴더 · ' : ''}${cnt.toLocaleString('ko-KR')}개 · ${size(tot)}</div>
      <div class="xf-state ${R.state}"><b>${head}</b>${R.state === 'recv' ? `<small>${pct}% · ${speed(r)}${r ? ' · ' + eta((tot - R.got) / r) + ' 남음' : ''}</small>` : ''}${R.state === 'done' && R.t0 ? `<small>${((performance.now() - R.t0) / 1000).toFixed(1)}초 · 평균 ${speed(tot / Math.max(0.001, (performance.now() - R.t0) / 1000))}</small>` : ''}</div>
      ${['recv', 'done'].includes(R.state) ? `<div class="xf-bar big"><i style="width:${R.state === 'done' ? 100 : pct}%"></i></div>` : ''}
      ${R.route ? `<small class="xf-route">${R.route}</small>` : ''}
      ${R.state === 'nop2p' ? `<p class="hint">회사·학교 와이파이처럼 막힌 망이면 직접 연결이 안 될 수 있어요. 같은 와이파이에 붙거나 휴대폰 데이터로 바꿔 보세요.<br>아니면 <b>서버를 거쳐</b> 받을 수 있어요 (파일마다 50MB, 모두 200MB까지, 1시간 뒤 서버에서 지워져요).</p>
        <p class="xf-row"><button class="btn primary" type="button" data-relay>☁️ 서버 거쳐 받기</button><button class="btn" type="button" data-wait>조금 더 기다리기</button></p>` : ''}
      ${R.state === 'ask' ? `<p class="hint">${tot > MEM_WARN ? `모두 ${size(tot)}라 브라우저 메모리에 담기 어려워요.${window.showDirectoryPicker ? ' 저장할 폴더를 고르면 거기에 바로 써요.' : ' 이 브라우저는 폴더에 바로 쓰기를 못 해서, PC 크롬·엣지로 받는 걸 추천해요.'}` : '저장할 곳을 고르면 하위 폴더까지 그대로 만들어 써요. 아니면 ZIP 하나로 받을 수 있어요.'}</p>
        <p class="xf-row">${window.showDirectoryPicker ? '<button class="btn primary" type="button" data-dir>📂 폴더 골라서 받기</button>' : ''}<button class="btn" type="button" data-mem>${dirs && zipOk(R.items) ? '🗜 ZIP으로 받기' : '그냥 받기'}</button></p>` : ''}
      <div class="xf-files">${fileRows(R.items, true)}</div>
      ${R.state === 'done' && R.zipUrl ? `<p class="xf-row"><a class="btn primary" href="${R.zipUrl}" download="${esc(R.zipName)}">🗜 ${esc(R.zipName)} 저장 (폴더 그대로)</a></p>` : ''}
      ${R.state === 'done' && R.dir ? `<p class="hint">📂 고른 폴더에 모두 저장했어요.</p>` : ''}
      ${R.state === 'done' && !R.zipUrl && R.items.length > 1 && R.items.some(it => it.url) ? '<p class="xf-row"><button class="btn" type="button" data-all>💾 모두 저장</button></p>' : ''}
      ${R.state === 'done' ? R.items.filter(it => it.url && /^image\//.test(it.type)).slice(0, 12).map(it => `<img class="xf-thumb" src="${it.url}" alt="${esc(it.name)}">`).join('') : ''}
      <p class="xf-row">${R.state === 'done' || R.state === 'error' ? '<button class="btn" type="button" data-again>다른 번호 받기</button>' : '<button class="btn" type="button" data-cancel>그만 받기</button>'}</p>`;
    bindRecv(el);
  }

  function bindRecv(el) {
    const on = (s, f) => { const b = el.querySelector(s); if (b) b.onclick = f; };
    on('[data-cancel]', async () => { if (R && R.state === 'recv' && !await confirmBox('받는 중이에요. 그만둘까요?', '덕질전송', '그만두기', '계속 받기')) return; stopRecv(); location.hash = '#/send'; });
    on('[data-again]', () => { stopRecv(); location.hash = '#/send'; });
    on('[data-relay]', () => { R.state = 'connecting'; R.route = '☁️ 보내는 사람이 서버에 올리는 중…'; try { R.pc && R.pc.close(); } catch (e) {} R.pc = null; R.sig.send({ t: 'relay', to: R.from }); drawRecv(); });
    on('[data-wait]', () => { R.state = 'connecting'; drawRecv(); R.p2pTimer = setTimeout(() => { if (R && R.state === 'connecting') { R.state = 'nop2p'; drawRecv(); } }, P2P_WAIT); });
    on('[data-dir]', async () => { try { go(await window.showDirectoryPicker({ mode: 'readwrite' })); } catch (e) { /* 취소 */ } });
    on('[data-mem]', () => go(null));
    on('[data-all]', async () => { for (const it of R.items) if (it.url) { download(it); await sleep(400); } });
  }

  function addFiles(list) {
    const arr = [...(list || [])].filter(f => f && f.size >= 0);
    if (!arr.length || S || U) return;
    picked = picked.concat(arr).slice(0, MAX_FILES);
    draw();
  }

  function bind() {
    const root = $('#xfRoot'); if (!root) return;
    const on = (s, f) => { const b = root.querySelector(s); if (b) b.onclick = f; };
    // 아이폰은 '열기'를 누르면 고른 파일(폴더)을 통째로 복사한 뒤에야 넘겨줘요 (큰 영상은 몇 분) → 그동안 '준비 중' 표시
    const busy = v => { const d = root.querySelector('.xf-drop'); if (d) d.classList.toggle('xf-loading', v); };
    const wire = inp => {
      if (!inp) return;
      let waiting = false;
      inp.onclick = () => {
        waiting = true;
        const back = () => setTimeout(() => { if (waiting) busy(true); }, 600);
        window.addEventListener('focus', back, { once: true });
        document.addEventListener('visibilitychange', function v() { if (document.visibilityState === 'visible') { back(); document.removeEventListener('visibilitychange', v); } });
      };
      inp.addEventListener('cancel', () => { waiting = false; busy(false); });
      inp.onchange = () => { waiting = false; busy(false); addFiles(inp.files); };
    };
    const pdir = root.querySelector('#xfPickDir'), pick = root.querySelector('#xfPick');
    wire(pdir); wire(pick);
    on('[data-pickdir]', () => pdir && pdir.click());
    const drop = root.querySelector('.xf-drop');
    if (drop) drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } };
    root.querySelectorAll('[data-rm]').forEach(b => b.onclick = e => { e.preventDefault(); picked.splice(+b.dataset.rm, 1); draw(); });
    on('[data-clear]', () => { picked = []; draw(); });
    on('[data-start]', () => startSend());
    on('[data-upload]', () => startUpload());
    root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; try { localStorage.setItem('deokjil_xfer_mode', mode); } catch (e) {} draw(); });
    on('[data-unew]', () => { U = null; draw(); });
    on('[data-uretry]', () => { picked = U.files; U = null; startUpload(); });
    on('[data-ucopy]', () => copy(linkOf(U.share.code), '링크를 복사했어요.'));
    on('[data-ucode]', () => copy(U.share.code, '번호를 복사했어요.'));
    on('[data-ushare]', () => navigator.share({ title: '덕질전송', text: `덕질전송 보관 번호 ${U.share.code}`, url: linkOf(U.share.code) }).catch(() => {}));
    on('[data-stop]', async () => { if ([...S.peers.values()].some(p => p.state === 'sending') && !await confirmBox('보내는 중이에요. 그만둘까요?', '덕질전송', '그만두기', '계속 보내기')) return; stopSend(); });
    on('[data-copy]', () => copy(linkOf(S.code), '링크를 복사했어요.'));
    on('[data-copycode]', () => copy(S.code, '번호를 복사했어요.'));
    on('[data-share]', () => navigator.share({ title: '덕질전송', text: `덕질전송 번호 ${S.code}`, url: linkOf(S.code) }).catch(() => {}));
    on('[data-login]', () => window.Member && window.Member.open('login'));
    const f = root.querySelector('.xf-codeform');
    if (f) {
      const inp = f.code;
      let t = null;   // 8자리면 바로, 6자리면 조금 기다렸다가(8자리를 치는 중일 수도)
      inp.oninput = () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 8); clearTimeout(t); if (inp.value.length === 8) f.requestSubmit(); else if (inp.value.length === 6) t = setTimeout(() => inp.value.length === 6 && f.requestSubmit(), 1200); };
      f.onsubmit = e => { e.preventDefault(); clearTimeout(t); const c = inp.value.replace(/\D/g, ''); if (c.length !== 6 && c.length !== 8) return inp.focus(); location.hash = '#/send/' + c; };
    }
  }
  async function copy(t, msg) {
    try { await navigator.clipboard.writeText(t); } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    const el = document.createElement('div'); el.className = 'xf-toast'; el.textContent = msg; document.body.appendChild(el); setTimeout(() => el.remove(), 1800);
  }

  let qrLoad = null;
  async function qr(code) {
    const el = $('#xfQr'); if (!el || !code) return;
    try {
      if (!window.qrcode) qrLoad = qrLoad || new Promise((ok, no) => { const s = document.createElement('script'); s.src = QR_JS; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
      await qrLoad;
      const q = window.qrcode(0, 'M'); q.addData(linkOf(code)); q.make();
      el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) { el.remove(); }
  }

  /* 페이지 어디에 끌어다 놓아도, 붙여 넣어도 */
  function globalDrop() {
    if (globalDrop.on) return; globalDrop.on = true;
    const here = () => !!document.getElementById('xfRoot') && !S && !U;
    document.addEventListener('dragover', e => { if (here() && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); document.body.classList.add('xf-dragging'); } });
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('xf-dragging'); });
    document.addEventListener('drop', e => { document.body.classList.remove('xf-dragging'); if (here() && e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); if (!sbOf() || (A.me() && A.isMember())) filesFromDrop(e.dataTransfer).then(addFiles).catch(x => alertBox('폴더를 읽지 못했어요: ' + (x.message || x), '덕질전송', '⚠️')); } });
    document.addEventListener('paste', e => { if (here() && e.clipboardData && e.clipboardData.files.length && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); addFiles(e.clipboardData.files); } });
    window.addEventListener('beforeunload', e => {
      const busy = (S && [...S.peers.values()].some(p => ['sending', 'flush', 'relay'].includes(p.state))) || (R && R.state === 'recv') || (U && ['prep', 'up'].includes(U.state)) || (H && H.state === 'down');
      if (busy) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  function view(code) {
    X.setAddr('', '덕질전송');
    globalDrop();
    X.content.innerHTML = `<h2 class="page-title">⚡ 덕질전송</h2>
      <p class="hint xf-lead"><b>⚡ 바로 보내기</b>는 서버를 거치지 않고 기기끼리 보내요(크기 제한 없음, 같은 와이파이면 공유기 최고 속도). <b>☁️ 서버 보관</b>은 최대 24시간 맡겨 두고 받는 사람이 나중에 받아요.</p>
      <div id="xfRoot"></div>
      <details class="xf-how"><summary>어떻게 빠른가요?</summary><p class="hint">WebRTC(P2P)로 보내는 기기와 받는 기기가 직접 이어져요. 파일은 덕질역 서버를 거치지 않고, 연결은 암호화(DTLS)돼요. 덕질역 서버는 처음에 두 기기를 서로 찾아 주는 일만 해요. 받는 사람마다 연결을 4개 열어 파일을 나눠 동시에 보내서 회선을 꽉 채워요. 그래도 가장 느린 쪽(보통 보내는 쪽 업로드 속도)보다 빠를 수는 없어서, 여러 명이 동시에 받으면 속도를 나눠 써요. 회사·학교처럼 막힌 망에서만 서버를 거쳐 받는 방법(50MB까지)을 쓸 수 있어요.</p></details>`;
    if (code && /^\d{8}$/.test(code)) { if (!(H && H.code === code)) startBox(code); }
    else if (code && /^\d{6}$/.test(code) && !(R && R.code === code)) { H = null; if (S && S.code === code) { /* 내 번호 */ } else startRecv(code); }
    else if (!code) { if (R && ['done', 'error'].includes(R.state)) stopRecv(true); if (H && H.state !== 'down') H = null; }
    draw();
  }

  window.Xfer = { init(x) { X = x; }, view, _state: () => ({ S, R, U, H, picked }) };
})();
