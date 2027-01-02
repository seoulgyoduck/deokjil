/* 덕톡 — 덕질역 채팅·음성 커뮤니티 (deokjil.xyz/talk/)
   데이터는 Supabase tk_* 표(v59_deoktalk.sql), 쓰기는 모두 tk_* RPC. 로그인 상태는 덕질역과 같이 씀(같은 주소). */
(() => {
  'use strict';
  const C = window.SITE_CONFIG || {}, MD = window.TalkMD, esc = MD.esc;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const P = { VIEW: 1, SEND: 2, MANAGE_MSG: 4, MANAGE_CH: 8, MANAGE_ROLES: 16, KICK: 32, BAN: 64, INVITE: 128, MANAGE_SERVER: 256, ADMIN: 512, EVERYONE: 1024, ATTACH: 2048, REACT: 4096, CONNECT: 8192, SPEAK: 16384, NICK: 32768, MANAGE_NICK: 65536, TIMEOUT: 131072, VIDEO: 262144 };
  const ALL = 524287, DM_PERMS = 1 | 2 | 2048 | 4096 | 8192 | 16384 | 262144;
  const MAX_FILE = 25 * 1024 * 1024;
  const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 21c0-4.4 3.6-8 8-8h20c4.4 0 8 3.6 8 8v14c0 4.4-3.6 8-8 8H31l-10 8v-8c-3.9-.1-7-3.6-7-8z" fill="currentColor"/><text x="32" y="34.5" text-anchor="middle" font-size="15" font-weight="900" fill="var(--bg0)" font-family="Pretendard,sans-serif">덕</text></svg>`;
  const LOGO_BIG = `<svg class="logo" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="#3d84ff"/><path d="M14 21c0-4.4 3.6-8 8-8h20c4.4 0 8 3.6 8 8v14c0 4.4-3.6 8-8 8H31l-10 8v-8c-3.9-.1-7-3.6-7-8z" fill="#fff"/><text x="32" y="34.5" text-anchor="middle" font-size="15" font-weight="900" fill="#3d84ff" font-family="Pretendard,sans-serif">덕</text></svg>`;
  const VERSION = '1.0';
  const TK = window.TK = { P, ALL, DM_PERMS, $, $$, esc, LOGO, LOGO_BIG, VERSION };
  let sb = null;
  const S = TK.S = {
    uid: null, me: null, session: null,
    servers: new Map(), ch: new Map(), roles: new Map() /* sid → [role] */, ow: new Map() /* cid → [ow] */,
    mem: new Map() /* sid → Map(uid → {nick, timeout_until, joined_at, roles:Set}) */, memLoaded: new Set(),
    users: new Map(), dm: new Map() /* cid → Map(uid → {hidden}) */, friends: new Map() /* uid → {status, requester} */, blocks: new Set(),
    unread: new Map() /* cid → {n, m} */, reads: new Map(), msgs: new Map() /* cid → {list, more, loading} */, msgIdx: new Map() /* id → msg */,
    pres: new Map() /* uid → meta */, typing: new Map() /* cid → Map(uid → until) */,
    cur: { s: '@me', c: null }, friendsTab: 'online', reply: null, files: [], labels: new Map(),
    showMembers: localStorage.getItem('tk_members') !== '0', collapsed: new Set(JSON.parse(localStorage.getItem('tk_col') || '[]')),
    prefs: Object.assign({ compact: false, notif: true, sound: true, fs: 'm', enterSend: true }, JSON.parse(localStorage.getItem('tk_prefs') || '{}'))
  };
  const savePrefs = () => localStorage.setItem('tk_prefs', JSON.stringify(S.prefs));
  TK.savePrefs = savePrefs;

  /* ---------- 작은 도구 ---------- */
  const cleanErr = m => String(m || '알 수 없는 오류').replace(/^.*?ERROR:\s*/, '').replace(/^P0001:\s*/, '');
  async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw new Error(cleanErr(error.message)); return data; }
  async function sel(q) { const { data, error } = await q; if (error) throw new Error(cleanErr(error.message)); return data || []; }
  function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), err ? 4200 : 2600); }
  const fail = e => { console.warn(e); toast('⚠ ' + (e && e.message || e), true); };
  const hashColor = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return `hsl(${Math.abs(h) % 360} 55% 48%)`; };
  const initials = n => { n = String(n || '?').trim(); const w = n.split(/\s+/); return w.length > 1 ? (w[0][0] + w[1][0]).toUpperCase() : [...n].slice(0, 2).join(''); };
  const fmtTime = d => new Date(d).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  const dayKey = d => { d = new Date(d); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); };
  function fmtWhen(iso) {
    const d = new Date(iso), n = new Date(), z = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), diff = Math.round((z(n) - z(d)) / 864e5);
    return diff === 0 ? '오늘 ' + fmtTime(d) : diff === 1 ? '어제 ' + fmtTime(d) : d.toLocaleDateString('ko-KR') + ' ' + fmtTime(d);
  }
  const fmtDay = d => new Date(d).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  const fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  Object.assign(TK, { rpc, sel, toast, fail, fmtWhen, fmtTime, fmtSize, hashColor, debounce, cleanErr });

  /* ---------- 사람·역할·권한 ---------- */
  const user = id => S.users.get(id);
  const roleById = id => { for (const rs of S.roles.values()) { const r = rs.find(x => x.id === id); if (r) return r; } return null; };
  const rolesOf = sid => (S.roles.get(sid) || []).slice().sort((a, b) => b.pos - a.pos);
  const memberOf = (sid, uid) => S.mem.get(sid) && S.mem.get(sid).get(uid);
  const myRoleSet = sid => (memberOf(sid, S.uid) || {}).roles || new Set();
  function dn(uid, sid) { const m = sid && memberOf(sid, uid), u = user(uid); return (m && m.nick) || (u ? u.name : '알 수 없는 사용자'); }
  function memberRoles(sid, uid) { const m = memberOf(sid, uid); if (!m) return []; return rolesOf(sid).filter(r => !r.everyone && m.roles.has(r.id)); }
  function roleColor(uid, sid) { if (!sid) return ''; const r = memberRoles(sid, uid).find(x => x.color); return r ? r.color : ''; }
  function srvPerms(sid, uid = S.uid) {
    const s = S.servers.get(sid); if (!s) return 0;
    if (s.owner === uid) return ALL;
    const m = memberOf(sid, uid); if (!m) return 0;
    let p = 0; for (const r of S.roles.get(sid) || []) if (r.everyone || m.roles.has(r.id)) p |= Number(r.perms);
    if (m.pending) return p & 1;
    return p & P.ADMIN ? ALL : p;
  }
  function chPerms(cid, uid = S.uid) {
    const c = S.ch.get(cid); if (!c) return 0;
    if (!c.server) return DM_PERMS;
    if (c.kind === 'post') { let b = c.parent ? chPerms(c.parent, uid) : 0; if (c.closed && !(b & 4)) b &= ~2; return b; }
    let base = srvPerms(c.server, uid); if (!base || base === ALL) return base;
    const own = S.ow.get(cid), src = own && own.length ? own : (c.parent ? S.ow.get(c.parent) || [] : []);
    const rs = (memberOf(c.server, uid) || {}).roles || new Set();
    let ea = 0, ed = 0, ra = 0, rd = 0;
    for (const o of src) { const r = roleById(o.role); if (!r) continue; if (r.everyone) { ea |= +o.allow; ed |= +o.deny; } else if (rs.has(o.role)) { ra |= +o.allow; rd |= +o.deny; } }
    base = (base & ~ed) | ea; base = (base & ~rd) | ra;
    if (!(base & 1)) return 0;
    const m = memberOf(c.server, uid); if (m && m.timeout_until && new Date(m.timeout_until) > new Date()) base &= ~(2 | 4096 | 8192 | 16384 | 262144);
    return base;
  }
  const chIc = c => ({ voice: '🔊', announce: '📢', forum: '🗂️', post: '💬', category: '' })[c.kind] ?? '#';
  TK.chIc = chIc;
  const can = (cid, p) => (chPerms(cid) & p) === p, scan = (sid, p) => (srvPerms(sid) & p) === p;
  const topPos = (sid, uid) => { const s = S.servers.get(sid); if (s && s.owner === uid) return 1e6; return Math.max(0, ...memberRoles(sid, uid).map(r => r.pos)); };
  const status = uid => { if (uid === S.uid) return S.me.status === 'invisible' ? 'invisible' : (S.idle && S.me.status === 'online' ? 'idle' : S.me.status); const p = S.pres.get(uid); if (p) return p.s || 'online'; const u = S.users.get(uid); return u && u.bot && u.seen_at && Date.now() - new Date(u.seen_at) < 90000 ? 'online' : 'offline'; };
  const STATUS_KO = { online: '온라인', idle: '자리 비움', dnd: '방해 금지', offline: '오프라인', invisible: '오프라인 표시' };
  function av(uid, opt = {}) {
    const u = user(uid) || {}, nm = opt.name || u.name || '?';
    const img = opt.src !== undefined ? opt.src : u.avatar;
    const inner = img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ini',textContent:'${esc(initials(nm)).replace(/'/g, '')}'}))">` : `<span class="ini">${esc(initials(nm))}</span>`;
    return `<span class="av${opt.cls ? ' ' + opt.cls : ''}" data-user="${esc(uid || '')}" style="${img ? '' : 'background:' + hashColor(uid || nm) + ';'}${opt.size ? `width:${opt.size}px;height:${opt.size}px;font-size:${Math.round(opt.size * .38)}px` : ''}">${inner}${opt.dot ? `<i class="dot ${status(uid)}"></i>` : ''}</span>`;
  }
  const srvIcon = (s, cls = '') => s.icon ? `<img src="${esc(s.icon)}" alt="" class="${cls}">` : `<span class="${cls}">${esc(initials(s.name))}</span>`;
  Object.assign(TK, { user, roleById, rolesOf, memberOf, myRoleSet, dn, memberRoles, roleColor, srvPerms, chPerms, can, scan, topPos, status, STATUS_KO, av, srvIcon });

  // 모르는 사람 불러오기 (모아서 한 번에)
  const needQ = new Set(); let needT = null;
  function needUser(id) { if (!id || S.users.has(id) || needQ.has(id)) return; needQ.add(id); clearTimeout(needT); needT = setTimeout(flushUsers, 30); }
  async function flushUsers() { const ids = [...needQ]; needQ.clear(); if (!ids.length) return; await ensureUsers(ids); rerenderMsgs(); renderMembers(); renderSide(); }
  async function ensureUsers(ids) {
    ids = [...new Set(ids)].filter(x => x && !S.users.has(x)); if (!ids.length) return;
    for (let i = 0; i < ids.length; i += 100) for (const u of await sel(sb.from('tk_users').select('*').in('id', ids.slice(i, i + 100)))) S.users.set(u.id, u);
  }
  TK.ensureUsers = ensureUsers;

  /* ---------- 처음 시작 ---------- */
  async function boot() {
    const app = $('#app');
    if (!window.supabase || !C.supabaseUrl) { app.innerHTML = gateCard(`${LOGO_BIG}<h1>덕톡에 연결하지 못했어요</h1><p>인터넷 연결을 확인하고 새로고침해 주세요.</p><button class="b" onclick="location.reload()">새로고침</button>`); return; }
    sb = TK.sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } });
    const pendingInvite = (location.hash.match(/^#\/invite\/([\w-]+)/) || [])[1];
    if (pendingInvite) sessionStorage.setItem('tk_invite', pendingInvite);
    let { data: { session } } = await sb.auth.getSession();
    if (/[?&](code|error)=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
    sb.auth.onAuthStateChange((ev, ss) => {
      if (ev === 'SIGNED_OUT') { location.hash = ''; location.reload(); }
      if (ss && ss.access_token && sb.realtime) sb.realtime.setAuth(ss.access_token);
    });
    if (!session) return loginGate(pendingInvite);
    S.session = session; S.uid = session.user.id;
    try { S.me = await rpc('tk_me'); } catch (e) { S.me = null; }
    if (!S.me || !S.me.id) return setupGate(session);
    await start();
  }
  TK.boot = boot;
  const gateCard = html => `<div class="gate"><div class="gate-card">${html}</div></div>`;

  async function loginGate(code) {
    const next = encodeURIComponent(location.hash || '');
    let inv = null;
    if (code) try { inv = await rpc('tk_invite_info', { p_code: code }); } catch (e) { }
    const head = inv ? `<div class="inv-ic">${inv.icon ? `<img src="${esc(inv.icon)}" style="width:72px;height:72px;border-radius:22px;object-fit:cover">` : `<div class="av" style="width:72px;height:72px;border-radius:22px;font-size:26px;background:${hashColor(inv.server)}"><span class="ini" style="border-radius:22px">${esc(initials(inv.name))}</span></div>`}</div>
      <p style="margin:14px 0 2px">${esc(inv.inviter || '누군가')}님이 초대했어요</p><h1 style="margin-top:0">${esc(inv.name)}</h1><p>👥 멤버 ${inv.members}명${inv.description ? '<br>' + esc(inv.description) : ''}</p>`
      : `${LOGO_BIG}<h1>덕톡에 오신 걸 환영해요</h1><p>철도·버스·항공, 무슨 덕질이든 다 같이 🚆🚌✈️<br>서버·채널·음성 통화·화면 공유까지 모두 무료예요.</p>`;
    $('#app').innerHTML = gateCard(`${head}
      <a class="b dj" href="../auth/?client=talk&next=${next}"><img src="../images/logo.png" alt="">덕질역 계정으로 로그인</a>
      <button class="b google" data-p="google"><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Google로 로그인</button>
      <button class="b github" data-p="github"><svg width="18" height="18" viewBox="0 0 16 16" fill="#fff"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>GitHub로 로그인</button>
      <button class="b discord" data-p="discord"><svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.1.246.198.373.292a.077.077 0 0 1-.007.128 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.331c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.332-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.332-.946 2.418-2.157 2.418z"/></svg>Discord로 로그인</button>
      <div class="err" id="gErr"></div>
      <div class="gate-foot">덕질역에 이미 로그인돼 있으면 바로 들어와요 · <a href="../main.html">덕질역 가기</a></div>`);
    fetch(C.supabaseUrl.replace(/\/$/, '') + '/auth/v1/settings', { headers: { apikey: C.supabaseAnonKey } }).then(r => r.ok ? r.json() : null).then(j => { if (j && j.external) $$('[data-p]').forEach(b => { if (j.external[b.dataset.p] === false) b.remove(); }); }).catch(() => { });
    $$('[data-p]').forEach(b => b.onclick = async () => {
      try { localStorage.setItem('tk_oauth', Date.now()); const { error } = await sb.auth.signInWithOAuth({ provider: b.dataset.p, options: { redirectTo: location.origin + '/talk/' } }); if (error) throw error; }
      catch (e) { $('#gErr').textContent = '⚠ ' + cleanErr(e.message); }
    });
  }

  async function setupGate(session) {
    let sg = {}; try { sg = await rpc('tk_suggest') || {}; } catch (e) { }
    const meta = sg.meta || {}, email = session.user.email || '';
    const name = (sg.nick || meta.name || email.split('@')[0] || '').slice(0, 32);
    let handle = (meta.user_name || email.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 32);
    if (handle.length < 2 || /^[0-9a-f]{20,}$/.test(handle)) handle = '';
    const avatar = sg.avatar || meta.avatar || '';
    const via = sg.nick ? 'deokjil' : (sg.provider || 'email');
    $('#app').innerHTML = gateCard(`${LOGO_BIG}<h1>덕톡 프로필 만들기</h1><p>${sg.nick ? `덕질역 <b>${esc(sg.nick)}</b>님, 반가워요!<br>` : ''}덕톡에서 쓸 이름을 정해 주세요. 나중에 바꿀 수 있어요.</p>
      <form id="sf">
        <label class="lbl">표시 이름</label><input class="in" name="name" maxlength="32" required value="${esc(name)}" placeholder="다른 사람에게 보이는 이름">
        <label class="lbl">사용자명</label><input class="in" name="handle" maxlength="32" required value="${esc(handle)}" placeholder="영어 소문자·숫자·_·." pattern="[a-z0-9_.]{2,32}" autocapitalize="off" spellcheck="false">
        <div class="hint">친구 추가에 쓰여요. 겹치면 안 돼요. 예) deok_fan</div>
        <button class="b">시작하기</button><div class="err" id="sErr"></div>
      </form><div class="gate-foot"><a href="#" id="sOut">다른 계정으로 로그인</a></div>`);
    const f = $('#sf');
    f.handle.oninput = () => { f.handle.value = f.handle.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''); };
    $('#sOut').onclick = e => { e.preventDefault(); sb.auth.signOut(); };
    f.onsubmit = async e => {
      e.preventDefault(); const btn = f.querySelector('.b'); btn.disabled = true;
      try { S.me = await rpc('tk_setup', { p_handle: f.handle.value, p_name: f.name.value, p_avatar: avatar || null, p_via: via }); await start(); }
      catch (x) { $('#sErr').textContent = '⚠ ' + x.message; btn.disabled = false; }
    };
  }

  /* ---------- 데이터 불러오기 ---------- */
  async function loadAll() {
    const uid = S.uid;
    const [servers, chans, roles, ows, myMem, myRoles, dms, friends, blocks, reads, unread] = await Promise.all([
      sel(sb.from('tk_servers').select('*')), sel(sb.from('tk_channels').select('*')), sel(sb.from('tk_roles').select('*')), sel(sb.from('tk_overwrites').select('*')),
      sel(sb.from('tk_members').select('*').eq('uid', uid)), sel(sb.from('tk_member_roles').select('*').eq('uid', uid)),
      sel(sb.from('tk_dm').select('*')), sel(sb.from('tk_friends').select('*')), sel(sb.from('tk_blocks').select('*')), sel(sb.from('tk_reads').select('*')),
      rpc('tk_unread').catch(() => [])
    ]);
    S.servers = new Map(servers.map(s => [s.id, s]));
    S.ch = new Map(chans.map(c => [c.id, c]));
    S.roles = new Map(); for (const r of roles) { if (!S.roles.has(r.server)) S.roles.set(r.server, []); S.roles.get(r.server).push(r); }
    S.ow = new Map(); for (const o of ows) { if (!S.ow.has(o.channel)) S.ow.set(o.channel, []); S.ow.get(o.channel).push(o); }
    S.mem = new Map(); S.memLoaded = new Set();
    for (const m of myMem) S.mem.set(m.server, new Map([[uid, { ...m, roles: new Set(myRoles.filter(x => x.server === m.server).map(x => x.role)) }]]));
    S.joinOrder = myMem.sort((a, b) => a.joined_at.localeCompare(b.joined_at)).map(m => m.server);
    S.dm = new Map(); for (const d of dms) { if (!S.dm.has(d.channel)) S.dm.set(d.channel, new Map()); S.dm.get(d.channel).set(d.uid, d); }
    S.friends = new Map(friends.map(f => [f.a === uid ? f.b : f.a, f]));
    S.blocks = new Set(blocks.map(b => b.target));
    S.reads = new Map(reads.map(r => [r.channel, +r.last_id]));
    S.unread = new Map((unread || []).map(u => [u.channel, { n: u.n, m: u.mentions }]));
    S.users.set(uid, S.me);
    await ensureUsers([...dms.map(d => d.uid), ...S.friends.keys(), ...S.blocks]);
    if (TK.loadEmojis) await TK.loadEmojis().catch(() => { });
    if (TK.loadNotif) await TK.loadNotif().catch(() => { });
  }
  async function loadMembers(sid, force) {
    if (S.memLoaded.has(sid) && !force) return;
    const [mems, mrs] = await Promise.all([sel(sb.from('tk_members').select('*').eq('server', sid)), sel(sb.from('tk_member_roles').select('*').eq('server', sid))]);
    const map = new Map(); for (const m of mems) map.set(m.uid, { ...m, roles: new Set() });
    for (const r of mrs) { const m = map.get(r.uid); if (m) m.roles.add(r.role); }
    S.mem.set(sid, map); S.memLoaded.add(sid);
    await ensureUsers(mems.map(m => m.uid));
  }
  TK.loadMembers = loadMembers;
  const reloadServer = (() => {
    const pend = new Set(); let t = null;
    return sid => { pend.add(sid); clearTimeout(t); t = setTimeout(async () => {
      const ids = [...pend]; pend.clear();
      for (const id of ids) {
        if (!S.servers.has(id)) continue;
        try {
          const [chans, roles, ows] = await Promise.all([sel(sb.from('tk_channels').select('*').eq('server', id)), sel(sb.from('tk_roles').select('*').eq('server', id)), sel(sb.from('tk_overwrites').select('*'))]);
          for (const [k, c] of [...S.ch]) if (c.server === id) S.ch.delete(k);
          for (const c of chans) S.ch.set(c.id, c);
          S.roles.set(id, roles);
          S.ow = new Map(); for (const o of ows) { if (!S.ow.has(o.channel)) S.ow.set(o.channel, []); S.ow.get(o.channel).push(o); }
          await loadMembers(id, true).catch(() => { });
        } catch (e) { console.warn(e); }
      }
      if (S.cur.s !== '@me' && S.cur.c && !S.ch.has(S.cur.c)) return route();
      renderAll(true);
    }, 250); };
  })();
  TK.reloadServer = reloadServer;

  async function start() {
    $('#app').innerHTML = `<div class="loading">${LOGO_BIG}</div>`;
    try { await loadAll(); } catch (e) { $('#app').innerHTML = gateCard(`${LOGO_BIG}<h1>불러오지 못했어요</h1><p>${esc(e.message)}</p><button class="b" onclick="location.reload()">다시 시도</button>`); return; }
    applyPrefs();
    $('#app').innerHTML = `<div class="tk"><nav class="rail" id="rail" aria-label="서버"></nav><aside class="side" id="side"><div id="sideHead"></div><div class="side-l" id="sideList"></div><div id="voiceBar"></div><div class="ubar" id="userBar"></div></aside><main class="main" id="main"></main><aside class="mems" id="mems"></aside></div>`;
    $('#scrim').onclick = () => document.body.classList.remove('nav-open', 'mem-open');
    subscribe();
    window.addEventListener('hashchange', route);
    const inv = sessionStorage.getItem('tk_invite'); sessionStorage.removeItem('tk_invite');
    if (inv && !/^#\/invite\//.test(location.hash)) location.hash = '#/invite/' + inv; else route();
    setupIdle(); keys();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) markRead(); });
    window.addEventListener('focus', () => markRead());
    if (TK.voice) TK.voice.init();
  }
  function applyPrefs() { document.body.classList.toggle('fs-s', S.prefs.fs === 's'); document.body.classList.toggle('fs-l', S.prefs.fs === 'l'); document.body.classList.toggle('compact', !!S.prefs.compact); }
  TK.applyPrefs = applyPrefs;

  /* ---------- 실시간 ---------- */
  let dbCh = null, onlineCh = null, chatCh = null;
  function subscribe() {
    if (S.session) sb.realtime.setAuth(S.session.access_token);
    dbCh = sb.channel('tk-db');
    const on = (table, fn) => dbCh.on('postgres_changes', { event: '*', schema: 'public', table }, p => { try { fn(p); } catch (e) { console.warn(e); } });
    on('tk_messages', onMsg); on('tk_reactions', onReact); on('tk_channels', onChannel); on('tk_servers', onServer);
    on('tk_members', onMember); on('tk_member_roles', onMemberRole); on('tk_roles', onRole); on('tk_overwrites', onOw);
    on('tk_friends', onFriend); on('tk_dm', onDm);
    on('tk_poll_votes', p => TK.onPollVote && TK.onPollVote(p)); on('tk_emojis', p => TK.onEmoji && TK.onEmoji(p));
    dbCh.subscribe(st => { if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setTimeout(() => { sb.removeChannel(dbCh); subscribe(); }, 4000); });
    joinOnline();
  }
  function joinOnline() {
    onlineCh = sb.channel('tk:online', { config: { private: true, presence: { key: S.uid } } });
    onlineCh.on('presence', { event: 'sync' }, () => {
      const st = onlineCh.presenceState(); S.pres = new Map();
      for (const [k, arr] of Object.entries(st)) { const m = arr.slice().sort((a, b) => (b.t || 0) - (a.t || 0)); const v = m.find(x => x.v) || m[0]; S.pres.set(k, { ...m[0], v: v.v, mu: v.mu, de: v.de, vid: v.vid, scr: v.scr }); }
      for (const [k, p] of [...S.pres]) if (p.s === 'offline' && !p.v) S.pres.delete(k);
      const ids = [...S.pres.keys()].filter(k => !S.users.has(k)); if (ids.length) ensureUsers(ids).then(renderPresence);
      renderPresence(); if (TK.voice) TK.voice.onPresence();
    });
    onlineCh.subscribe(st => { if (st === 'SUBSCRIBED') track(); });
  }
  TK.track = function track(extra) {
    if (!onlineCh) return;
    if (extra) S.vstate = Object.assign(S.vstate || {}, extra);
    const s = S.me.status === 'invisible' ? 'offline' : (S.idle && S.me.status === 'online' ? 'idle' : S.me.status);
    return onlineCh.track(Object.assign({ s, t: Date.now() }, S.vstate || {}));
  };
  const track = TK.track;
  // 봇은 presence가 없어서 seen_at(봇 API 부른 때)으로 온라인을 봄 — 1분마다 아는 봇만 다시 읽음
  setInterval(async () => {
    if (document.hidden || !S.uid) return; const ids = [...S.users.values()].filter(u => u.bot).map(u => u.id); if (!ids.length) return;
    try { const { data } = await sb.from('tk_users').select('id,seen_at').in('id', ids.slice(0, 200)); let ch = false;
      for (const r of data || []) { const u = S.users.get(r.id); if (u && u.seen_at !== r.seen_at) { u.seen_at = r.seen_at; ch = true; } } if (ch) renderPresence(); } catch (_) {}
  }, 60000);
  const renderPresence = debounce(() => { renderMembers(); renderSide(); renderUserBar(); if (S.cur.s === '@me' && !S.cur.c) renderMain(); else renderHeader(); }, 120);
  TK.renderPresence = renderPresence;
  function setupIdle() {
    let last = Date.now();
    const act = () => { last = Date.now(); if (S.idle) { S.idle = false; track(); renderUserBar(); } };
    ['mousemove', 'keydown', 'touchstart', 'focus'].forEach(e => window.addEventListener(e, act, { passive: true }));
    setInterval(() => { if (!S.idle && Date.now() - last > 10 * 60e3) { S.idle = true; track(); renderUserBar(); } }, 30e3);
  }

  function onMsg(p) {
    if (p.eventType === 'DELETE') { const id = +p.old.id; const m = S.msgIdx.get(id); if (!m) return; S.msgIdx.delete(id); const st = S.msgs.get(m.channel); if (st) { st.list = st.list.filter(x => x.id !== id); if (m.channel === S.cur.c) rerenderMsgs(); } return; }
    const m = p.new; m.id = +m.id;
    if (p.eventType === 'UPDATE') { const old = S.msgIdx.get(m.id); if (!old) return; Object.assign(old, m); if (m.channel === S.cur.c) patchMsg(old); return; }
    // 새 메시지
    const c = S.ch.get(m.channel);
    if (!c) { if (!m.channel) return; return loadDmChannel(m.channel).then(() => onMsg(p)); }
    c.last_msg = Math.max(+c.last_msg || 0, m.id);
    const tmap = S.typing.get(m.channel); if (tmap && tmap.delete(m.author) && m.channel === S.cur.c) renderTyping();
    if (m.author) needUser(m.author);
    const st = S.msgs.get(m.channel);
    if (st && !S.msgIdx.has(m.id)) { m.rx = new Map(); st.list.push(m); S.msgIdx.set(m.id, m); if (m.channel === S.cur.c) { const pend = $(`.msg.pending[data-nonce]`); appendMsg(m); } }
    if (c.server === null && S.dm.has(c.id)) { const me = S.dm.get(c.id).get(S.uid); if (me) me.hidden = false; }
    const mine = m.author === S.uid;
    const viewing = m.channel === S.cur.c && !document.hidden && atBottom();
    if (!mine && !viewing && !(c.kind === 'post' && c.owner !== S.uid && !mentionsMe(m, c))) {
      const u = S.unread.get(m.channel) || { n: 0, m: 0 }; u.n++;
      const ment = mentionsMe(m, c); if (ment) u.m++;
      S.unread.set(m.channel, u);
      const lv = TK.notifLevel ? TK.notifLevel(c.id) : (c.server ? 'mention' : 'all');
      if (m.kind === 'default' && (lv === 'all' || (lv === 'mention' && ment))) notify(m, c);
    } else if (viewing) markRead();
    renderRail(); renderSide(); updateTitle();
  }
  function mentionsMe(m, c) {
    if (!c.server) return true;
    const t = m.content || '';
    if (t.includes('<@' + S.uid + '>')) return true;
    if (/(^|[^\u200b])@(everyone|here)/.test(t)) return true;
    for (const r of myRoleSet(c.server)) if (t.includes('<@&' + r + '>')) return true;
    return false;
  }
  async function loadDmChannel(cid) {
    const [c] = await sel(sb.from('tk_channels').select('*').eq('id', cid)); if (!c) return;
    S.ch.set(c.id, c);
    if (!c.server) { const ds = await sel(sb.from('tk_dm').select('*').eq('channel', cid)); S.dm.set(cid, new Map(ds.map(d => [d.uid, d]))); await ensureUsers(ds.map(d => d.uid)); }
    renderSide(); renderRail();
  }
  function onReact(p) {
    const r = p.eventType === 'DELETE' ? p.old : p.new, m = S.msgIdx.get(+r.msg); if (!m) return;
    if (!m.rx) m.rx = new Map();
    if (!m.rx.has(r.emoji)) m.rx.set(r.emoji, new Set());
    const set = m.rx.get(r.emoji);
    if (p.eventType === 'DELETE') { set.delete(r.uid); if (!set.size) m.rx.delete(r.emoji); } else set.add(r.uid);
    if (m.channel === S.cur.c) patchMsg(m);
  }
  function onChannel(p) {
    if (p.eventType === 'DELETE') { const c = S.ch.get(p.old.id); S.ch.delete(p.old.id); if (c && c.kind === 'post') { if (TK.forumChanged) TK.forumChanged(c.parent); if (c.thread_of) renderSide(); if (S.cur.c === p.old.id) TK.go(`#/s/${c.server}/${c.parent}`); return; } if (c && c.server) reloadServer(c.server); if (S.cur.c === p.old.id) route(); else renderSide(); return; }
    const c = p.new, old = S.ch.get(c.id);
    if (!old && !c.server && !S.dm.has(c.id)) return loadDmChannel(c.id);
    S.ch.set(c.id, Object.assign(old || {}, c));
    if (c.kind === 'post') { if (TK.forumChanged) TK.forumChanged(c.parent); if (c.id === S.cur.c) { renderHeader(); renderComposer(); } if (c.thread_of) { renderSide(); if (TK.threadChanged) TK.threadChanged(S.ch.get(c.id)); } return; }
    if (c.server && (!old || old.parent !== c.parent)) reloadServer(c.server);
    renderSide(); if (c.id === S.cur.c) renderHeader();
  }
  function onServer(p) {
    if (p.eventType === 'DELETE') { if (S.servers.delete(p.old.id)) { toast('서버가 사라졌어요.'); if (S.cur.s === p.old.id) location.hash = '#/@me'; renderAll(); } return; }
    if (!S.servers.has(p.new.id)) return;
    S.servers.set(p.new.id, p.new); renderRail(); if (S.cur.s === p.new.id) { renderSide(); renderMembers(); }
  }
  function onMember(p) {
    const r = p.eventType === 'DELETE' ? p.old : p.new;
    if (r.uid === S.uid) {
      if (p.eventType === 'DELETE') { if (S.servers.has(r.server)) { const s = S.servers.get(r.server); S.servers.delete(r.server); if (TK.voice) TK.voice.serverGone(r.server); toast(`'${s.name}' 서버에서 나왔어요.`); if (S.cur.s === r.server) location.hash = '#/@me'; renderAll(); } return; }
      if (p.eventType === 'INSERT' && !S.servers.has(r.server)) return addServer(r.server);
      const m = memberOf(r.server, S.uid); if (m) { Object.assign(m, r, { roles: m.roles }); renderAll(true); renderComposer(true); }
      return;
    }
    const map = S.mem.get(r.server); if (!map || !S.memLoaded.has(r.server)) return;
    if (p.eventType === 'DELETE') map.delete(r.uid);
    else { const m = map.get(r.uid); if (m) Object.assign(m, r, { roles: m.roles }); else { map.set(r.uid, { ...r, roles: new Set() }); needUser(r.uid); } }
    if (S.cur.s === r.server) renderMembers();
  }
  function onMemberRole(p) {
    const r = p.eventType === 'DELETE' ? p.old : p.new;
    const sid = r.server || (roleById(r.role) || {}).server; if (!sid) return;
    const m = memberOf(sid, r.uid); if (!m) return;
    if (p.eventType === 'DELETE') m.roles.delete(r.role); else m.roles.add(r.role);
    if (r.uid === S.uid) reloadServer(sid); else if (S.cur.s === sid) { renderMembers(); rerenderMsgs(); }
  }
  function onRole(p) { const r = p.eventType === 'DELETE' ? p.old : p.new; const sid = r.server || (roleById(r.id) || {}).server; if (sid) reloadServer(sid); }
  function onOw(p) { const r = p.eventType === 'DELETE' ? p.old : p.new; const c = S.ch.get(r.channel); if (c && c.server) reloadServer(c.server); else for (const sid of S.servers.keys()) if (sid === S.cur.s) reloadServer(sid); }
  function onFriend(p) {
    const r = p.eventType === 'DELETE' ? p.old : p.new, other = r.a === S.uid ? r.b : r.a;
    if (p.eventType === 'DELETE') S.friends.delete(other);
    else { const was = S.friends.get(other); S.friends.set(other, r); needUser(other); if (!was && r.status === 'pending' && r.requester !== S.uid) { notifyRaw('친구 요청', `${(user(other) || {}).name || '누군가'}님이 친구 요청을 보냈어요.`); } }
    renderRail(); if (S.cur.s === '@me') { renderSide(); if (!S.cur.c) renderMain(); }
  }
  function onDm(p) {
    const r = p.eventType === 'DELETE' ? p.old : p.new;
    if (p.eventType === 'DELETE') { const map = S.dm.get(r.channel); if (map) map.delete(r.uid); if (r.uid === S.uid) { S.dm.delete(r.channel); S.ch.delete(r.channel); if (S.cur.c === r.channel) location.hash = '#/@me'; } renderSide(); return; }
    if (!S.dm.has(r.channel)) return loadDmChannel(r.channel);
    S.dm.get(r.channel).set(r.uid, r); needUser(r.uid); renderSide();
  }
  async function addServer(sid) {
    const [s] = await sel(sb.from('tk_servers').select('*').eq('id', sid)); if (!s) return;
    S.servers.set(sid, s); if (!S.joinOrder.includes(sid)) S.joinOrder.push(sid);
    const [chans, roles, ows] = await Promise.all([sel(sb.from('tk_channels').select('*').eq('server', sid)), sel(sb.from('tk_roles').select('*').eq('server', sid)), sel(sb.from('tk_overwrites').select('*'))]);
    for (const c of chans) S.ch.set(c.id, c);
    S.roles.set(sid, roles);
    S.ow = new Map(); for (const o of ows) { if (!S.ow.has(o.channel)) S.ow.set(o.channel, []); S.ow.get(o.channel).push(o); }
    await loadMembers(sid, true);
    renderRail();
  }
  TK.addServer = addServer;

  // 입력 중 표시·음성 신호: 지금 보는 채널의 방송 채널
  function joinChat(cid) {
    if (chatCh) { sb.removeChannel(chatCh); chatCh = null; }
    if (!cid) return;
    chatCh = sb.channel('tk:c:' + cid, { config: { private: true, broadcast: { self: false } } });
    chatCh.on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (!payload || payload.u === S.uid) return;
      if (!S.typing.has(cid)) S.typing.set(cid, new Map());
      S.typing.get(cid).set(payload.u, Date.now() + 6000); needUser(payload.u); renderTyping();
    });
    chatCh.subscribe();
  }
  let lastTyping = 0;
  function sendTyping() { if (!chatCh || Date.now() - lastTyping < 3500) return; lastTyping = Date.now(); chatCh.send({ type: 'broadcast', event: 'typing', payload: { u: S.uid } }); }
  setInterval(() => { const m = S.typing.get(S.cur.c); if (m && [...m.values()].some(t => t < Date.now())) { for (const [k, t] of m) if (t < Date.now()) m.delete(k); renderTyping(); } }, 1000);

  /* ---------- 알림 ---------- */
  let actx = null;
  function blip() {
    if (!S.prefs.sound) return;
    try { actx = actx || new AudioContext(); const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1318, t + .08); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.15, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + .25); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + .26); } catch (e) { }
  }
  TK.blip = blip;
  function notify(m, c) {
    if (S.me.status === 'dnd') return;
    blip();
    if (!S.prefs.notif || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
    const s = c.server ? S.servers.get(c.server) : null;
    const who = whOf(m) ? whOf(m).name : dn(m.author, c.server);
    const title = c.server ? `${who} (#${c.name}, ${s ? s.name : ''})` : dn(m.author);
    const body = MD.plain(m.content, mdCtx(c.server)) || (m.attachments && m.attachments.length ? '📎 파일' : '');
    try { const n = new Notification(title, { body: body.slice(0, 200), icon: (user(m.author) || {}).avatar || '../images/logo.png', tag: 'tk-' + c.id }); n.onclick = () => { window.focus(); location.hash = c.server ? `#/s/${c.server}/${c.id}` : `#/@me/${c.id}`; n.close(); }; } catch (e) { }
  }
  function notifyRaw(title, body) { if (S.me.status === 'dnd') return; blip(); if (S.prefs.notif && 'Notification' in window && Notification.permission === 'granted' && document.hidden) try { new Notification(title, { body, icon: '../images/logo.png' }); } catch (e) { } }
  function updateTitle() {
    let n = 0; for (const [cid, u] of S.unread) { const c = S.ch.get(cid); if (c && (u.m || !c.server)) n += c.server ? u.m : u.n; }
    const fr = [...S.friends.values()].filter(f => f.status === 'pending' && f.requester !== S.uid).length;
    n += fr; document.title = (n ? `(${n}) ` : '') + (S.cur.s === 'wiki' && S.wikiTitle ? S.wikiTitle + ' · 위키백과 · ' : '') + '덕톡';
  }

  /* ---------- 길 (주소) ---------- */
  function sortedChannels(sid) {
    const all = [...S.ch.values()].filter(c => c.server === sid && c.kind !== 'post');
    const cats = all.filter(c => c.kind === 'category').sort((a, b) => a.pos - b.pos);
    const ord = c => (c.kind === 'voice' ? 1 : 0);
    const kids = p => all.filter(c => c.kind !== 'category' && (c.parent || null) === p && (p === null || cats.some(k => k.id === p))).sort((a, b) => ord(a) - ord(b) || a.pos - b.pos);
    const orphan = all.filter(c => c.kind !== 'category' && c.parent && !cats.some(k => k.id === c.parent));
    return { top: [...kids(null), ...orphan], cats: cats.map(k => ({ cat: k, list: kids(k.id) })) };
  }
  TK.sortedChannels = sortedChannels;
  function firstText(sid) {
    const { top, cats } = sortedChannels(sid);
    const last = localStorage.getItem('tk_last_' + sid); if (last && S.ch.has(last) && can(last, P.VIEW)) return last;
    const all = [...top, ...cats.flatMap(x => x.list)];
    for (const c of all) if (c.kind !== 'voice' && c.kind !== 'forum' && can(c.id, P.VIEW)) return c.id;
    for (const c of all) if (c.kind === 'forum' && can(c.id, P.VIEW)) return c.id;
    return null;
  }
  function route() {
    const h = location.hash.replace(/^#\/?/, '').split('/');
    document.body.classList.remove('nav-open', 'mem-open');
    if (h[0] === 'invite' && h[1]) return TK.invitePage(h[1]);
    if (h[0] === 'wiki' && TK.renderWiki) {
      if (S.cur.s !== 'wiki' || S.cur.c) joinChat(null);
      S.cur = { s: 'wiki', c: null }; S.wikiPath = h.slice(1).join('/');
      renderAll(); return;
    }
    let sid = '@me', cid = null;
    if (h[0] === 's' && S.servers.has(h[1]) && h[2] && !S.ch.has(h[2]) && !S.postTried?.has(h[2])) {
      (S.postTried = S.postTried || new Set()).add(h[2]);
      sel(sb.from('tk_channels').select('*').eq('id', h[2])).then(([c]) => { if (c) S.ch.set(c.id, c); route(); }).catch(() => route()); return;
    }
    if (h[0] === 's' && S.servers.has(h[1])) {
      sid = h[1]; cid = h[2] && S.ch.has(h[2]) && S.ch.get(h[2]).server === sid && can(h[2], P.VIEW) ? h[2] : firstText(sid);
      if (cid && h[2] !== cid) { history.replaceState(null, '', `#/s/${sid}/${cid}`); }
      if (cid) localStorage.setItem('tk_last_' + sid, cid);
      if (h[3] && /^\d+$/.test(h[3])) { S.jumpTo = +h[3]; history.replaceState(null, '', `#/s/${sid}/${cid}`); }
      loadMembers(sid).then(() => { if (S.cur.s === sid) { renderMembers(); rerenderMsgs(); renderSide(); } }).catch(fail);
    } else if (h[0] === '@me' && h[1] && S.ch.has(h[1]) && !S.ch.get(h[1]).server) { cid = h[1]; if (h[2] && /^\d+$/.test(h[2])) { S.jumpTo = +h[2]; history.replaceState(null, '', `#/@me/${cid}`); } }
    else if (h[0] && h[0] !== '@me') { history.replaceState(null, '', '#/@me'); }
    const changed = S.cur.c !== cid || S.cur.s !== sid;
    S.cur = { s: sid, c: cid };
    const chatty = cid && !['voice', 'forum'].includes(S.ch.get(cid).kind);
    if (changed) { S.reply = null; S.labels = new Map(); joinChat(chatty ? cid : null); }
    renderAll();
    if (chatty) { if (changed) openChannel(cid); else if (S.jumpTo) { const j = S.jumpTo; S.jumpTo = null; jumpTo(j); } }
  }
  TK.route = route;
  TK.go = h => { if (location.hash === h) route(); else location.hash = h; };

  /* ---------- 그리기 ---------- */
  function renderAll(keepMain) { renderRail(); renderSide(); if (!keepMain) renderMain(); else renderHeader(); renderMembers(); renderUserBar(); updateTitle(); }
  TK.renderAll = renderAll;
  function forumUnread(fid) { let n = 0, m = 0; for (const [cid, u] of S.unread) { const c = S.ch.get(cid); if (c && c.parent === fid && c.kind === 'post') { n += u.n; m += u.m; } } return n ? { n, m } : null; }
  function chUnread(cid) { const u = S.unread.get(cid); if (!u || !can(cid, P.VIEW)) return null; return u; }
  function srvUnread(sid) { let n = 0, m = 0; if (TK.srvMuted && TK.srvMuted(sid)) return { n, m }; for (const [cid, u] of S.unread) { const c = S.ch.get(cid); if (c && c.server === sid && can(cid, P.VIEW)) { const mu = TK.chMuted && TK.chMuted(cid); if (!mu) n += u.n; if (!mu || TK.notifLevel(cid) !== 'none') m += u.m; } } return { n, m }; }
  function renderRail() {
    const el = $('#rail'); if (!el) return;
    let dmN = 0; for (const [cid, u] of S.unread) { const c = S.ch.get(cid); if (c && !c.server) dmN += u.n; }
    dmN += [...S.friends.values()].filter(f => f.status === 'pending' && f.requester !== S.uid).length;
    const unreadDms = [...S.unread.entries()].filter(([cid]) => { const c = S.ch.get(cid); return c && !c.server; }).slice(0, 5);
    const ids = S.joinOrder.filter(id => S.servers.has(id)).concat([...S.servers.keys()].filter(id => !S.joinOrder.includes(id)));
    el.innerHTML = `<div class="ri home${S.cur.s === '@me' ? ' on' : ''}"><button title="개인 메시지" data-go="#/@me" style="color:${S.cur.s === '@me' ? '#fff' : 'var(--acc)'}">${LOGO}</button>${dmN ? `<span class="badge">${dmN > 99 ? '99+' : dmN}</span>` : ''}</div>
      ${unreadDms.map(([cid, u]) => { const c = S.ch.get(cid), o = dmOther(c); return `<div class="ri unread"><button title="${esc(dmTitle(c))}" data-go="#/@me/${cid}">${c.kind === 'group' ? `<span>👥</span>` : av(o, {})}</button><span class="badge">${u.n}</span></div>`; }).join('')}
      <div class="rail-sep"></div>
      ${ids.map(id => { const s = S.servers.get(id), u = srvUnread(id); return `<div class="ri${S.cur.s === id ? ' on' : ''}${u.n ? ' unread' : ''}" data-sid="${id}"><button title="${esc(s.name)}" data-go="#/s/${id}">${srvIcon(s)}</button>${u.m ? `<span class="badge">${u.m}</span>` : ''}</div>`; }).join('')}
      <div class="ri add"><button title="서버 추가" id="addSrv">＋</button></div>
      <div class="ri add"><button title="서버 참여" id="joinSrv" style="font-size:20px">🧭</button></div>
      <div class="ri${S.cur.s === 'wiki' ? ' on' : ''}"><button title="위키백과 읽기" data-go="#/wiki" style="font-size:20px">📖</button></div>
      <div class="rail-sep"></div>
      ${TK.install && !TK.install.standalone ? '<div class="ri add"><button title="덕톡 앱 설치" id="appInstRail" style="font-size:20px">📲</button></div>' : ''}
      <div class="ri add"><button title="덕질역으로" onclick="location.href='../main.html'" style="font-size:20px">🚉</button></div>`;
    $$('[data-go]', el).forEach(b => b.onclick = () => TK.go(b.dataset.go));
    $$('[data-sid]', el).forEach(d => d.oncontextmenu = e => { e.preventDefault(); TK.serverMenu(d.dataset.sid, e); });
    if ($('#appInstRail')) $('#appInstRail').onclick = () => TK.install.prompt();
    $('#addSrv').onclick = () => TK.createServer(); $('#joinSrv').onclick = () => TK.joinServer();
  }
  const dmOther = c => { const m = S.dm.get(c.id); if (!m) return null; for (const k of m.keys()) if (k !== S.uid) return k; return S.uid; };
  function dmTitle(c) {
    if (c.kind === 'group') { if (c.name) return c.name; const ids = [...(S.dm.get(c.id) || new Map()).keys()].filter(x => x !== S.uid); return ids.map(x => (user(x) || {}).name || '?').join(', ') || '빈 그룹'; }
    return (user(dmOther(c)) || {}).name || '알 수 없는 사용자';
  }
  Object.assign(TK, { dmOther, dmTitle });
  function renderSide() {
    const head = $('#sideHead'), list = $('#sideList'); if (!head) return;
    if (S.cur.s === 'wiki') return TK.renderWikiSide(head, list);
    if (S.cur.s === '@me') {
      head.innerHTML = `<div class="side-h"><button class="side-search" id="dmFind">대화 찾기 또는 시작하기</button></div>`;
      const dms = [...S.ch.values()].filter(c => !c.server && S.dm.has(c.id) && !((S.dm.get(c.id).get(S.uid) || {}).hidden)).sort((a, b) => (+b.last_msg || 0) - (+a.last_msg || 0) || b.created_at.localeCompare(a.created_at));
      const pend = [...S.friends.values()].filter(f => f.status === 'pending' && f.requester !== S.uid).length;
      list.innerHTML = `<div class="home-link${!S.cur.c ? ' on' : ''}" data-go="#/@me"><span class="ic">👋</span>친구${pend ? `<span class="badge" style="margin-left:auto">${pend}</span>` : ''}</div>
        <div class="sect">개인 메시지<button title="그룹 메시지 만들기" id="newGroup">＋</button></div>
        ${dms.map(c => { const o = dmOther(c), u = S.unread.get(c.id), grp = c.kind === 'group';
          return `<div class="chi dm${S.cur.c === c.id ? ' on' : ''}${u ? ' unread' : ''}" data-go="#/@me/${c.id}" data-dm="${c.id}">${grp ? `<span class="av" style="background:${hashColor(c.id)}"><span class="ini">👥</span></span>` : av(o, { dot: true })}<div style="min-width:0;flex:1"><div class="nm">${esc(dmTitle(c))}</div><div class="sub">${grp ? `멤버 ${(S.dm.get(c.id) || new Map()).size}명` : esc(customStatus(o))}</div></div>${u ? `<span class="badge">${u.n}</span>` : ''}<button class="x" data-hide="${c.id}" title="닫기">✕</button></div>`; }).join('') || '<div class="muted" style="padding:10px;font-size:13px">아직 대화가 없어요. 친구에게 메시지를 보내 보세요!</div>'}`;
      $('#dmFind').onclick = () => TK.quickSwitch(); $('#newGroup').onclick = () => TK.createGroup();
      $$('[data-hide]', list).forEach(b => b.onclick = async e => { e.stopPropagation(); try { await rpc('tk_dm_hide', { p_ch: b.dataset.hide }); const d = S.dm.get(b.dataset.hide).get(S.uid); if (d) d.hidden = true; if (S.cur.c === b.dataset.hide) location.hash = '#/@me'; else renderSide(); } catch (x) { fail(x); } });
      $$('[data-dm]', list).forEach(d => d.oncontextmenu = e => { e.preventDefault(); const c = S.ch.get(d.dataset.dm); if (c.kind === 'dm') TK.userMenu(dmOther(c), e, null); else TK.menu(e, [{ label: '그룹 이름 바꾸기 (곧)', fn: () => { } }, { label: '그룹 나가기', red: true, fn: () => TK.leaveGroup(c.id) }]); });
    } else {
      const s = S.servers.get(S.cur.s); if (!s) return;
      head.innerHTML = `<button class="side-h" id="srvMenu"><span class="t">${esc(s.name)}</span><span>▾</span></button>`;
      $('#srvMenu').onclick = e => TK.serverMenu(s.id, e, true);
      const { top, cats } = sortedChannels(s.id), canManage = scan(s.id, P.MANAGE_CH);
      const item = c => {
        if (!can(c.id, P.VIEW)) return '';
        const u = c.kind === 'forum' ? forumUnread(c.id) : chUnread(c.id), ic = chIc(c), priv = isPrivate(c), curC = S.ch.get(S.cur.c);
        let h = `<div class="chi${TK.chMuted && TK.chMuted(c.id) ? ' muted' : ''}${S.cur.c === c.id || (curC && curC.kind === 'post' && !curC.thread_of && curC.parent === c.id) ? ' on' : ''}${u && c.kind !== 'voice' ? ' unread' : ''}" data-ch="${c.id}"><span class="ic">${ic}${priv ? '<sup style="font-size:9px">🔒</sup>' : ''}</span><span class="nm">${esc(c.name)}</span>${u && u.m ? `<span class="badge">${u.m}</span>` : ''}<span class="tools">${can(c.id, P.INVITE) || scan(s.id, P.INVITE) ? `<button data-inv="${c.id}" title="초대하기">👤</button>` : ''}${canManage ? `<button data-set="${c.id}" title="채널 설정">⚙</button>` : ''}</span></div>`;
        if (c.kind === 'voice') h += voiceUsers(c.id);
        else if (TK.sideThreads) h += TK.sideThreads(c);
        return h;
      };
      list.innerHTML = top.map(item).join('') + cats.map(({ cat, list: l }) => {
        const vis = l.filter(c => can(c.id, P.VIEW)); if (!vis.length && !canManage) return '';
        const col = S.collapsed.has(cat.id);
        return `<div class="cat${col ? ' col' : ''}" data-cat="${cat.id}"><span class="ar">▼</span><span class="t">${esc(cat.name)}</span>${canManage ? `<button class="add" data-addch="${cat.id}" title="채널 만들기">＋</button>` : ''}</div>${l.filter(c => !col || c.id === S.cur.c || chUnread(c.id) || (c.kind === 'voice' && voiceCount(c.id))).map(item).join('')}`;
      }).join('');
      $$('[data-cat]', list).forEach(d => { d.onclick = e => { if (e.target.closest('[data-addch]')) return; const id = d.dataset.cat; S.collapsed.has(id) ? S.collapsed.delete(id) : S.collapsed.add(id); localStorage.setItem('tk_col', JSON.stringify([...S.collapsed])); renderSide(); }; d.oncontextmenu = e => { e.preventDefault(); TK.channelMenu(d.dataset.cat, e); }; });
      $$('[data-addch]', list).forEach(b => b.onclick = e => { e.stopPropagation(); TK.createChannel(s.id, b.dataset.addch); });
      $$('[data-ch]', list).forEach(d => {
        d.onclick = e => { if (e.target.closest('[data-inv],[data-set]')) return; const c = S.ch.get(d.dataset.ch); if (c.kind === 'voice') { TK.go(`#/s/${s.id}/${c.id}`); if (TK.voice && TK.voice.cid !== c.id && !e.detail?.noJoin) TK.voice.join(c.id); } else TK.go(`#/s/${s.id}/${c.id}`); };
        d.oncontextmenu = e => { e.preventDefault(); TK.channelMenu(d.dataset.ch, e); };
      });
      $$('[data-inv]', list).forEach(b => b.onclick = () => TK.invite(s.id, b.dataset.inv));
      $$('[data-set]', list).forEach(b => b.onclick = () => TK.channelSettings(b.dataset.set));
      $$('.vcu', list).forEach(d => d.onclick = e => TK.profile(d.dataset.u, d, s.id));
      list.oncontextmenu = e => { if (e.target === list && canManage) { e.preventDefault(); TK.menu(e, [{ label: '채널 만들기', fn: () => TK.createChannel(s.id) }, { label: '카테고리 만들기', fn: () => TK.createChannel(s.id, null, 'category') }]); } };
    }
    $$('[data-go]', list).forEach(b => { if (!b.onclick) b.onclick = () => TK.go(b.dataset.go); });
    if (TK.voice) TK.voice.renderBar();
  }
  TK.renderSide = renderSide;
  function isPrivate(c) { const o = (S.ow.get(c.id) && S.ow.get(c.id).length ? S.ow.get(c.id) : S.ow.get(c.parent)) || []; return o.some(x => { const r = roleById(x.role); return r && r.everyone && (+x.deny & 1); }); }
  const voiceOf = cid => [...S.pres.entries()].filter(([, p]) => p.v === cid).map(([k, p]) => ({ uid: k, p }));
  const voiceCount = cid => voiceOf(cid).length;
  function voiceUsers(cid) {
    const sid = (S.ch.get(cid) || {}).server;
    return voiceOf(cid).map(({ uid, p }) => `<div class="vcu${TK.voice && TK.voice.speaking.has(uid) ? ' spk' : ''}" data-u="${uid}">${av(uid)}<span class="nm">${esc(dn(uid, sid))}</span>${p.scr ? '<span class="live">LIVE</span>' : ''}<span class="ics">${p.vid ? '📹' : ''}${p.de ? '🔇' : p.mu ? '🎙️̸' : ''}</span></div>`).join('');
  }
  Object.assign(TK, { voiceOf, voiceUsers });
  const customStatus = uid => { const u = user(uid); const st = status(uid); return (u && u.custom_status) || (st === 'offline' ? '' : STATUS_KO[st]); };
  function renderUserBar() {
    const el = $('#userBar'); if (!el || !S.me) return;
    const v = TK.voice || {};
    el.innerHTML = `<div class="me" id="meBtn" title="내 상태">${av(S.uid, { dot: true })}<div class="tx"><b>${esc(S.me.name)}</b><small>${esc(S.me.custom_status || STATUS_KO[status(S.uid)])}</small></div></div>
      <button class="ib${v.muted ? ' off' : ''}" id="ubMute" title="${v.muted ? '마이크 켜기' : '마이크 끄기'}">${v.muted ? '🔇' : '🎙️'}</button>
      <button class="ib${v.deaf ? ' off' : ''}" id="ubDeaf" title="${v.deaf ? '소리 켜기' : '헤드셋 끄기'}">${v.deaf ? '🙉' : '🎧'}</button>
      <button class="ib" id="ubSet" title="사용자 설정">⚙️</button>`;
    $('#meBtn').onclick = e => TK.statusMenu(e);
    $('#ubMute').onclick = () => TK.voice && TK.voice.toggleMute(); $('#ubDeaf').onclick = () => TK.voice && TK.voice.toggleDeaf();
    $('#ubSet').onclick = () => TK.userSettings();
  }
  TK.renderUserBar = renderUserBar;

  function renderMembers() {
    const el = $('#mems'); if (!el) return;
    const c = S.ch.get(S.cur.c);
    const show = S.showMembers && c && (c.kind !== 'voice') && (c.server || c.kind === 'group');
    el.classList.toggle('hide', !show && !document.body.classList.contains('mem-open'));
    if (!c) { el.innerHTML = ''; return; }
    let ids, sid = c.server;
    if (!sid) ids = [...(S.dm.get(c.id) || new Map()).keys()];
    else { const map = S.mem.get(sid); if (!map || !S.memLoaded.has(sid)) { el.innerHTML = '<div class="muted" style="padding:16px">불러오는 중…</div>'; return; } ids = [...map.keys()].filter(u => chPerms(c.id, u) & P.VIEW); }
    const online = [], offline = [], bots = []; for (const u of ids) ((user(u) || {}).bot ? bots : status(u) === 'offline' || status(u) === 'invisible' ? offline : online).push(u);
    const byName = (a, b) => dn(a, sid).localeCompare(dn(b, sid), 'ko');
    const groups = [];
    if (sid) {
      const hoisted = rolesOf(sid).filter(r => r.hoist && !r.everyone), used = new Set();
      for (const r of hoisted) { const l = online.filter(u => !used.has(u) && memberOf(sid, u).roles.has(r.id)); l.forEach(u => used.add(u)); if (l.length) groups.push([r.name, l.sort(byName)]); }
      const rest = online.filter(u => !used.has(u)); if (rest.length) groups.push(['온라인', rest.sort(byName)]);
    } else if (online.length) groups.push(['온라인', online.sort(byName)]);
    if (bots.length) groups.push(['봇', bots.sort(byName)]);
    if (offline.length) groups.push(['오프라인', offline.sort(byName), true]);
    const s = sid && S.servers.get(sid);
    el.innerHTML = groups.map(([t, l, off]) => `<div class="grp">${esc(t)} — ${l.length}</div>${l.slice(0, 300).map(u => `<div class="mi${off ? ' off' : ''}" data-u="${u}">${av(u, { dot: !off && !(user(u) || {}).bot })}<div class="tx"><b style="${roleColor(u, sid) ? 'color:' + roleColor(u, sid) : ''}">${esc(dn(u, sid))}${s && s.owner === u ? '<span class="crown" title="서버 주인">👑</span>' : ''}${botTag(user(u))}${sid && (memberOf(sid, u) || {}).pending ? '<span class="tag tagpend" title="가입 심사 중">심사 중</span>' : ''}</b>${!off && customStatus(u) && (user(u) || {}).custom_status ? `<small>${esc(user(u).custom_status)}</small>` : ''}</div></div>`).join('')}`).join('');
    $$('.mi', el).forEach(d => { d.onclick = () => TK.profile(d.dataset.u, d, sid, 'left'); d.oncontextmenu = e => { e.preventDefault(); TK.userMenu(d.dataset.u, e, sid); }; });
  }
  TK.renderMembers = renderMembers;

  function renderHeader() {
    const h = $('#mhead'); if (!h) return;
    const c = S.ch.get(S.cur.c);
    if (!c) return;
    let ic, nm, tp = '';
    if (c.server) { ic = chIc(c); nm = c.name; tp = c.kind === 'forum' ? '' : c.topic || ''; }
    else if (c.kind === 'group') { ic = '👥'; nm = dmTitle(c); }
    else { const o = dmOther(c); ic = av(o, { dot: true, size: 26 }); nm = dmTitle(c); tp = customStatus(o); }
    const fo = c.kind === 'post' && S.ch.get(c.parent);
    h.innerHTML = `<button class="menu-btn" id="navBtn" aria-label="메뉴">☰</button>${fo ? (c.thread_of ? `<a class="pback" href="#/s/${c.server}/${fo.id}/${c.thread_of}" title="채널로">🧵 #${esc(fo.name)} ›</a>` : `<a class="pback" href="#/s/${c.server}/${fo.id}" title="포럼으로">🗂️ ${esc(fo.name)} ›</a>`) : ''}<span class="ic">${c.thread_of ? '🧵' : ic}</span><span class="nm">${esc(nm)}</span>${c.kind === 'post' && TK.postTags ? TK.postTags(c) : ''}<span class="tp" id="topic">${MD.render(tp, mdCtx(c.server)).replace(/<br>/g, ' ')}</span>
      <div class="acts">${c.kind === 'post' ? '<button id="hPost" title="글 관리">⋯</button>' : ''}${c.kind === 'forum' ? `${c.server ? `<button id="hMem" class="${S.showMembers ? 'on' : ''}" title="멤버 목록">👥</button>` : ''}` : c.kind !== 'voice' ? `${c.server ? '' : `<button id="hCall" title="음성 통화">📞</button><button id="hVid" title="영상 통화">📹</button>`}${c.server && ['text', 'announce'].includes(c.kind) && TK.threadList ? '<button id="hThreads" title="스레드">🧵</button>' : ''}<button id="hPins" title="고정된 메시지">📌</button>${c.server || c.kind === 'group' ? `<button id="hMem" class="${S.showMembers ? 'on' : ''}" title="멤버 목록">👥</button>` : ''}<input class="srch" id="hSearch" placeholder="🔍 검색" maxlength="100">` : ''}</div>`;
    $('#navBtn').onclick = () => document.body.classList.toggle('nav-open');
    const t = $('#topic'); if (t && tp) t.onclick = () => TK.alertBox(nm, `<div style="white-space:normal">${MD.render(tp, mdCtx(c.server))}</div>`);
    if ($('#hPost')) $('#hPost').onclick = e => TK.postMenu && TK.postMenu(c.id, e);
    if ($('#hThreads')) $('#hThreads').onclick = e => TK.threadList(c.id, e.currentTarget);
    if ($('#hPins')) $('#hPins').onclick = e => TK.pins(c.id, e.currentTarget);
    if ($('#hMem')) $('#hMem').onclick = () => { if (innerWidth <= 860) { document.body.classList.toggle('mem-open'); renderMembers(); return; } S.showMembers = !S.showMembers; localStorage.setItem('tk_members', S.showMembers ? '1' : '0'); renderHeader(); renderMembers(); };
    if ($('#hCall')) $('#hCall').onclick = () => TK.voice && TK.voice.join(c.id);
    if ($('#hVid')) $('#hVid').onclick = () => TK.voice && TK.voice.join(c.id, { video: true });
    const sr = $('#hSearch'); if (sr) sr.onkeydown = e => { if (e.key === 'Enter' && sr.value.trim()) TK.search(c.server, sr.value.trim(), sr); };
  }
  TK.renderHeader = renderHeader;

  function renderMain() {
    const el = $('#main'); if (!el) return;
    const c = S.ch.get(S.cur.c);
    if (S.cur.s === 'wiki') return TK.renderWiki(el, S.wikiPath);
    if (!c) {
      if (S.cur.s === '@me') return renderFriends(el);
      el.innerHTML = `<div class="mh" id="mhead"><button class="menu-btn" onclick="document.body.classList.toggle('nav-open')">☰</button></div><div class="empty"><div class="e">🫥</div><b>볼 수 있는 텍스트 채널이 없어요</b><p>서버 운영진에게 권한을 물어보세요.</p></div>`;
      $('.menu-btn', el).style.display = ''; return;
    }
    if (c.kind === 'forum' && TK.renderForum) { el.innerHTML = `<div class="mh" id="mhead"></div><div class="forum" id="forum"></div>`; renderHeader(); TK.renderForum($('#forum'), c); return; }
    if (c.kind === 'voice') { el.innerHTML = `<div class="mh" id="mhead"></div><div class="voice" id="voiceView"></div>`; renderHeader(); if (TK.voice) TK.voice.renderView(); return; }
    el.innerHTML = `<div class="mh" id="mhead"></div><div class="chat" id="chat"><div class="msgs" id="msgs"><div class="msgs-in" id="msgsIn"><div class="loadmore">불러오는 중…</div></div></div>${c.server === null && c.kind === 'dm' && TK.voice && TK.voice.cid === c.id ? '' : ''}<div class="typing" id="typing"></div><div class="composer" id="composer"></div></div>`;
    renderHeader(); renderComposer(); renderTyping();
    const box = $('#msgs');
    box.onscroll = () => { if (box.scrollTop < 300) loadOlder(); if (atBottom()) markRead(); };
    const chat = $('#chat');
    chat.ondragover = e => { if (![...e.dataTransfer.types].includes('Files') || !can(c.id, P.ATTACH)) return; e.preventDefault(); if (!$('.drop', chat)) chat.insertAdjacentHTML('beforeend', `<div class="drop">📎 여기에 놓으면 #${esc(c.name || dmTitle(c))}에 올려요</div>`); };
    chat.ondragleave = e => { if (!chat.contains(e.relatedTarget)) { const d = $('.drop', chat); if (d) d.remove(); } };
    chat.ondrop = e => { const d = $('.drop', chat); if (d) d.remove(); if (!e.dataTransfer.files.length) return; e.preventDefault(); addFiles(e.dataTransfer.files); };
  }
  TK.renderMain = renderMain;

  /* ---------- 친구 화면 ---------- */
  function renderFriends(el) {
    const tab = S.friendsTab, F = [...S.friends.entries()];
    const pend = F.filter(([, f]) => f.status === 'pending');
    el.innerHTML = `<div class="mh" id="mhead"><button class="menu-btn" onclick="document.body.classList.toggle('nav-open')">☰</button><span class="ic">👋</span><span class="nm" style="max-width:none">친구</span><div class="fr-tabs" style="margin-left:14px">
      ${[['online', '온라인'], ['all', '모두'], ['pending', '대기 중' + (pend.filter(([, f]) => f.requester !== S.uid).length ? ` <span class="badge">${pend.filter(([, f]) => f.requester !== S.uid).length}</span>` : '')], ['blocked', '차단 목록']].map(([k, t]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}
      <button data-t="add" class="add${tab === 'add' ? ' on' : ''}">친구 추가하기</button></div></div><div class="fr-body" id="frBody"></div>`;
    $$('[data-t]', el).forEach(b => b.onclick = () => { S.friendsTab = b.dataset.t; renderFriends(el); });
    const body = $('#frBody');
    if (tab === 'add') {
      body.innerHTML = `<h3 style="margin:4px 0 6px">친구 추가하기</h3><p class="muted" style="margin:0 0 14px">덕톡 사용자명으로 친구를 추가할 수 있어요.</p>
        <form id="frAdd" class="row" style="background:var(--bg0);border-radius:10px;padding:6px 6px 6px 14px"><input class="in" name="h" style="border:0;background:none;padding:8px 0" placeholder="사용자명을 입력하세요 (예: deok_fan)" autocapitalize="off" spellcheck="false"><button class="b sm">친구 요청 보내기</button></form><div class="err" id="frErr"></div>
        <p class="muted" style="margin-top:30px">내 사용자명: <b style="color:var(--ink)">${esc(S.me.handle)}</b> <button class="b gray sm" id="cpMe">복사</button></p>`;
      $('#cpMe').onclick = () => { navigator.clipboard.writeText(S.me.handle); toast('복사했어요.'); };
      $('#frAdd').onsubmit = async e => { e.preventDefault(); const h = e.target.h.value.trim().replace(/^@/, ''); const err = $('#frErr'); err.textContent = ''; err.style.color = '';
        try { const id = await rpc('tk_find_user', { p_handle: h }); if (!id) throw new Error('그 사용자명을 가진 사람이 없어요. 철자를 확인해 주세요.'); const r = await rpc('tk_friend', { p_target: id, p_action: 'add' }); err.style.color = 'var(--ok)'; err.textContent = r === 'accepted' ? '✓ 이제 친구예요!' : `✓ ${h}님에게 친구 요청을 보냈어요.`; e.target.h.value = ''; } catch (x) { err.textContent = '⚠ ' + x.message; } };
      return;
    }
    let list;
    if (tab === 'blocked') list = [...S.blocks].map(u => [u, null]);
    else if (tab === 'pending') list = pend;
    else list = F.filter(([u, f]) => f.status === 'accepted' && (tab === 'all' || !['offline', 'invisible'].includes(status(u))));
    const title = { online: '온라인', all: '모든 친구', pending: '대기 중', blocked: '차단한 사용자' }[tab];
    if (!list.length) { body.innerHTML = `<div class="empty"><div class="e">${tab === 'blocked' ? '🙅' : tab === 'pending' ? '📭' : '🫂'}</div>${tab === 'online' ? '지금 온라인인 친구가 없어요.' : tab === 'pending' ? '대기 중인 친구 요청이 없어요.' : tab === 'blocked' ? '차단한 사람이 없어요.' : '아직 친구가 없어요. 친구 추가하기로 시작해 보세요!'}</div>`; return; }
    body.innerHTML = `<div class="fr-h">${title} — ${list.length}</div>` + list.map(([u, f]) => {
      const uu = user(u) || {}; let acts;
      if (tab === 'blocked') acts = `<button class="ib" data-a="unblock" title="차단 풀기">🔓</button>`;
      else if (f.status === 'pending') acts = f.requester === S.uid ? `<button class="ib no" data-a="remove" title="요청 취소">✕</button>` : `<button class="ib ok" data-a="accept" title="수락">✓</button><button class="ib no" data-a="remove" title="거절">✕</button>`;
      else acts = `<button class="ib" data-a="dm" title="메시지 보내기">💬</button><button class="ib" data-a="more" title="더 보기">⋮</button>`;
      return `<div class="fr" data-u="${u}">${av(u, { dot: true })}<div class="tx"><b>${esc(uu.name || '?')} <span class="muted" style="font-weight:400;font-size:13px">${esc(uu.handle || '')}</span></b><small>${f && f.status === 'pending' ? (f.requester === S.uid ? '보낸 친구 요청' : '받은 친구 요청') : esc(customStatus(u) || STATUS_KO[status(u)])}</small></div>${acts}</div>`;
    }).join('');
    $$('.fr', body).forEach(d => {
      const u = d.dataset.u;
      d.onclick = async e => {
        const a = e.target.closest('[data-a]'); if (!a) return f0();
        e.stopPropagation();
        try {
          if (a.dataset.a === 'dm') return TK.openDm(u);
          if (a.dataset.a === 'more') return TK.userMenu(u, e, null);
          if (a.dataset.a === 'unblock') { await rpc('tk_friend', { p_target: u, p_action: 'unblock' }); S.blocks.delete(u); return renderFriends(el); }
          await rpc('tk_friend', { p_target: u, p_action: a.dataset.a });
        } catch (x) { fail(x); }
      };
      const f0 = () => tab !== 'blocked' && S.friends.get(u) && S.friends.get(u).status === 'accepted' ? TK.openDm(u) : TK.profile(u, d, null);
      d.oncontextmenu = e => { e.preventDefault(); TK.userMenu(u, e, null); };
    });
  }

  /* ---------- 메시지 ---------- */
  const mdCtx = sid => ({ me: S.uid, user: id => { if (!S.users.has(id)) { needUser(id); return null; } return { name: dn(id, sid) }; }, role: roleById, channel: id => S.ch.get(id), emoji: id => S.emojis && S.emojis.get(id), myRoles: sid ? myRoleSet(sid) : new Set() });
  TK.mdCtx = mdCtx;
  async function fetchMsgs(cid, before) {
    let q = sb.from('tk_messages').select('*').eq('channel', cid).order('id', { ascending: false }).limit(50);
    if (before) q = q.lt('id', before);
    const rows = (await sel(q)).map(m => ({ ...m, id: +m.id, rx: new Map() })).reverse();
    await decorate(rows);
    return rows;
  }
  async function decorate(rows) {
    if (!rows.length) return;
    const ids = rows.map(m => m.id);
    const rx = await sel(sb.from('tk_reactions').select('msg,uid,emoji,created_at').in('msg', ids).order('created_at'));
    const by = new Map(rows.map(m => [m.id, m]));
    for (const r of rx) { const m = by.get(+r.msg); if (!m) continue; if (!m.rx.has(r.emoji)) m.rx.set(r.emoji, new Set()); m.rx.get(r.emoji).add(r.uid); }
    if (TK.decoratePolls) await TK.decoratePolls(rows).catch(() => { });
    const replies = [...new Set(rows.map(m => m.reply_to && +m.reply_to).filter(id => id && !S.msgIdx.has(id) && !by.has(id)))];
    if (replies.length) for (const m of await sel(sb.from('tk_messages').select('*').in('id', replies))) { m.id = +m.id; m.rx = new Map(); m.ghost = true; S.msgIdx.set(m.id, m); }
    await ensureUsers(rows.map(m => m.author).concat([...S.msgIdx.values()].filter(m => m.ghost).map(m => m.author)));
  }
  async function openChannel(cid) {
    S.openRead = S.reads.get(cid) || 0;
    if (!S.unread.has(cid)) S.openRead = Infinity;
    let st = S.msgs.get(cid);
    if (!st) {
      st = { list: [], more: true, loading: true }; S.msgs.set(cid, st);
      try { st.list = await fetchMsgs(cid); st.more = st.list.length === 50; st.list.forEach(m => S.msgIdx.set(m.id, m)); } catch (e) { fail(e); }
      st.loading = false;
    }
    if (S.cur.c !== cid) return;
    rerenderMsgs(true);
    markRead();
    const focusId = S.jumpTo; S.jumpTo = null; if (focusId) jumpTo(focusId);
    if (innerWidth > 720) { const ta = $('#cin'); if (ta) ta.focus(); }
  }
  async function loadOlder() {
    const cid = S.cur.c, st = S.msgs.get(cid); if (!st || !st.more || st.loading || !st.list.length) return;
    st.loading = true;
    try { const rows = await fetchMsgs(cid, st.list[0].id); rows.forEach(m => S.msgIdx.set(m.id, m)); st.list = rows.concat(st.list); st.more = rows.length === 50; } catch (e) { fail(e); }
    st.loading = false;
    if (S.cur.c === cid) rerenderMsgs(false, true);
  }
  async function jumpTo(id) {
    const cid = S.cur.c, st = S.msgs.get(cid); if (!st) return;
    let tries = 0;
    while (!st.list.some(m => m.id === id) && st.more && tries++ < 20) { st.loading = false; await loadOlder(); }
    const el = $(`.msg[data-id="${id}"]`); if (!el) return toast('메시지를 찾지 못했어요.', true);
    el.scrollIntoView({ block: 'center' }); el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 1600);
  }
  TK.jumpTo = jumpTo;
  const atBottom = () => { const b = $('#msgs'); return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 40; };
  function scrollBottom() { const b = $('#msgs'); if (b) b.scrollTop = b.scrollHeight; }
  TK.scrollBottom = scrollBottom;
  const markRead = debounce(() => {
    const cid = S.cur.c, c = S.ch.get(cid); if (!c || c.kind === 'voice' || document.hidden || !atBottom()) return;
    const st = S.msgs.get(cid), last = st && st.list.length ? st.list[st.list.length - 1].id : +c.last_msg || 0;
    if (S.unread.has(cid)) { S.unread.delete(cid); renderRail(); renderSide(); updateTitle(); }
    if (last > (S.reads.get(cid) || 0)) { S.reads.set(cid, last); rpc('tk_read', { p_ch: cid, p_last: last }).catch(() => { }); }
  }, 400);
  TK.markRead = markRead;

  function welcomeHtml(c) {
    if (!c.server) {
      if (c.kind === 'group') return `<div class="welcome"><div class="big">👥</div><h2>${esc(dmTitle(c))}</h2><p>그룹 메시지의 시작이에요.</p></div>`;
      const o = dmOther(c), u = user(o) || {};
      return `<div class="welcome"><div style="margin-bottom:10px">${av(o, { size: 80 })}</div><h2>${esc(u.name || '')}</h2><p style="font-size:18px;margin-bottom:6px">${esc(u.handle || '')}</p><p><b>${esc(u.name || '')}</b>님과 나눈 개인 메시지의 시작이에요.</p></div>`;
    }
    if (c.kind === 'post' && c.thread_of && TK.threadWelcome) return TK.threadWelcome(c);
    if (c.kind === 'post') { const fo = S.ch.get(c.parent) || {}; return `<div class="welcome post"><div class="pmeta">🗂️ #${esc(fo.name || '')}${c.sticky ? ' · 📌 고정' : ''}${c.closed ? ' · 🔒 닫힘' : ''}</div><h2>${esc(c.name)}</h2>${TK.postTags ? TK.postTags(c) : ''}</div>`; }
    return `<div class="welcome"><div class="big">${chIc(c)}</div><h2>#${esc(c.name)}에 오신 걸 환영합니다!</h2><p>#${esc(c.name)} 채널의 시작이에요.${c.topic ? ' ' + MD.render(c.topic, mdCtx(c.server)) : ''}</p></div>`;
  }
  function rerenderMsgs(toBottom, keepFromBottom) {
    const box = $('#msgs'), inner = $('#msgsIn'), c = S.ch.get(S.cur.c); if (!box || !inner || !c) return;
    const st = S.msgs.get(c.id); if (!st || (st.loading && !st.list.length)) return;
    const wasBottom = atBottom(), fromBottom = box.scrollHeight - box.scrollTop;
    let h = st.more ? '<div class="loadmore">⏳ 예전 메시지 불러오는 중…</div>' : welcomeHtml(c);
    let prev = null, divDone = false;
    for (const m of st.list) {
      if (!prev || dayKey(prev.created_at) !== dayKey(m.created_at)) { h += `<div class="day"><span>${fmtDay(m.created_at)}</span></div>`; prev = null; }
      if (!divDone && S.openRead !== Infinity && m.id > S.openRead && m.author !== S.uid) { h += `<div class="newdiv"><span>새 메시지</span></div>`; divDone = true; prev = null; }
      h += msgHtml(m, prev, c); prev = m;
    }
    for (const p of $$('.msg.pending', inner)) h += p.outerHTML;
    inner.innerHTML = h;
    bindMsgs(inner);
    if (toBottom || wasBottom) scrollBottom(); else if (keepFromBottom) box.scrollTop = box.scrollHeight - fromBottom;
  }
  TK.rerenderMsgs = debounce(() => rerenderMsgs(), 50);
  const rerenderSoon = TK.rerenderMsgs;
  const whOf = m => m && m.meta && m.meta.wh;
  function isCont(m, prev) { return prev && prev.author === m.author && (whOf(m) || {}).name === (whOf(prev) || {}).name && (whOf(m) || {}).avatar === (whOf(prev) || {}).avatar && prev.kind === 'default' && m.kind === 'default' && !m.reply_to && new Date(m.created_at) - new Date(prev.created_at) < 7 * 60e3; }
  function msgHtml(m, prev, c) {
    const sid = c.server, ctx = mdCtx(sid);
    if (m.kind !== 'default') {
      const nm = `<b data-user="${m.author}">${esc(dn(m.author, sid))}</b>`;
      const t = m.kind === 'join' ? ['👋', `${nm}님이 서버에 들어왔어요. 반갑게 맞아 주세요!`] : m.kind === 'created' ? ['🎉', `${nm}님이 <b>${esc(m.content)}</b> 서버를 만들었어요.`] : m.kind === 'pin' ? ['📌', `${nm}님이 <a href="#" data-jump="${esc(m.content)}">메시지</a>를 이 채널에 고정했어요. <a href="#" data-pins="1">고정된 메시지 모두 보기</a>`] : ['ℹ️', esc(m.content)];
      return `<div class="msg sys" data-id="${m.id}"><div class="si${m.kind === 'pin' ? ' pin' : ''}">${t[0]}</div><div class="bd">${t[1]} <span class="muted" style="font-size:12px">${fmtWhen(m.created_at)}</span></div></div>`;
    }
    const cont = isCont(m, prev), mine = m.author === S.uid;
    const ment = !mine && mentionsMe(m, c) && c.server;
    const wh = whOf(m), color = wh ? '' : roleColor(m.author, sid), u = user(m.author);
    let rp = '';
    if (m.reply_to) { const r = S.msgIdx.get(+m.reply_to); rp = r ? `<div class="rp" data-jump="${r.id}">${whOf(r) ? av('', { src: whOf(r).avatar || '', name: whOf(r).name }) : av(r.author)}<b style="${roleColor(r.author, sid) ? 'color:' + roleColor(r.author, sid) : ''}">@${esc(whOf(r) ? whOf(r).name : dn(r.author, sid))}</b><span>${esc(MD.plain(r.content, ctx) || (r.attachments && r.attachments.length ? '📎 첨부 파일' : ''))}</span></div>` : `<div class="rp"><span style="margin-left:56px;font-style:italic">원래 메시지가 지워졌어요.</span></div>`; }
    const body = m.content && m.content !== '\u200b' && !(m.meta && m.meta.poll) ? `<div class="ct${MD.jumbo(m.content) ? ' jumbo' : ''}">${MD.render(m.content, ctx)}${m.edited_at ? `<span class="ed" title="${esc(fmtWhen(m.edited_at))}">(수정됨)</span>` : ''}</div>` : '';
    const left = cont ? `<span class="lt">${fmtTime(m.created_at).replace(/^(오전|오후) /, '')}</span>` : wh ? av('', { src: wh.avatar || '', name: wh.name }) : av(m.author);
    const head = cont ? '' : `<div class="hd">${wh ? `<span class="nm">${esc(wh.name)}</span><span class="tag tagbot${m.meta.src === 'discord' ? ' dc' : ''}" title="${m.meta.src === 'discord' ? '디스코드에서 온 메시지' : '웹훅으로 보낸 메시지'}">${m.meta.src === 'discord' ? '디스코드' : '웹훅'}</span>` : `<span class="nm" data-user="${m.author}" style="${color ? 'color:' + color : ''}">${esc(dn(m.author, sid))}</span>${botTag(u)}`}${u && u.via === 'deokjil' ? '<span class="tag tagdj" title="덕질역 회원">덕질역</span>' : ''}<time datetime="${m.created_at}">${fmtWhen(m.created_at)}</time></div>`;
    return `<div class="msg${cont ? ' cont' : ''}${ment ? ' mentioned' : ''}" data-id="${m.id}">${rp}${left}<div class="bd">${head}${body}${attHtml(m)}${embedHtml(m)}${rxHtml(m)}</div>${actsHtml(m, c)}</div>`;
  }
  function attHtml(m) {
    const a = m.attachments || []; if (!a.length) return '';
    return `<div class="atts">${a.map(f => {
      const url = esc(f.url), nm = esc(f.name || '파일');
      if (/^image\//.test(f.type || '')) return `<img class="att-img" src="${url}" alt="${nm}" loading="lazy" ${f.w && f.h ? `width="${f.w}" height="${f.h}" style="aspect-ratio:${f.w}/${f.h}"` : ''} data-full="${url}">`;
      if (/^video\//.test(f.type || '')) return `<video class="att-vid" src="${url}" controls preload="metadata"></video>`;
      return `<div class="att-file"><span class="fi">${/^audio\//.test(f.type || '') ? '🎵' : /pdf/.test(f.type || '') ? '📕' : /zip|rar|7z/.test(f.type || '') ? '🗜️' : '📄'}</span><div class="tx"><a href="${url}" target="_blank" rel="noopener" download="${nm}">${nm}</a><small>${fmtSize(f.size || 0)}</small>${/^audio\//.test(f.type || '') ? `<audio src="${url}" controls preload="none"></audio>` : ''}</div></div>`;
    }).join('')}</div>`;
  }
  const botTag = u => u && u.bot ? `<span class="tag tagbot" title="${u.via === 'discord-bot' ? '덕톡 공식 봇 · 디스코드 S봇과 같은 봇' : '봇'}">${u.via === 'discord-bot' ? '✓ ' : ''}봇</span>` : '';
  TK.botTag = botTag;
  function richEmbeds(m) {
    const es = m.meta && m.meta.embeds; if (!Array.isArray(es) || !es.length) return '';
    const ctx = mdCtx((S.ch.get(m.channel) || {}).server);
    const okUrl = u => /^https?:\/\//.test(u || '');
    return es.map(e => `<div class="emb" style="border-left-color:${typeof e.color === 'number' ? '#' + e.color.toString(16).padStart(6, '0') : 'var(--line2,#555)'}">${e.author ? `<div class="emb-au">${esc(e.author)}</div>` : ''}${e.title ? `<div class="emb-t">${okUrl(e.url) ? `<a href="${esc(e.url)}" target="_blank" rel="noopener nofollow">${esc(e.title)}</a>` : esc(e.title)}</div>` : ''}${e.description ? `<div class="emb-d">${MD.render(e.description, ctx)}</div>` : ''}${Array.isArray(e.fields) && e.fields.length ? `<div class="emb-fs">${e.fields.map(f => `<div class="emb-f${f.inline ? ' in' : ''}"><b>${esc(f.name)}</b><div>${MD.render(f.value || '', ctx)}</div></div>`).join('')}</div>` : ''}${e.footer ? `<div class="emb-ft">${esc(e.footer)}</div>` : ''}</div>`).join('');
  }
  function embedHtml(m) { const r = (TK.msgExtra ? TK.msgExtra(m) : '') + richEmbeds(m); const w = TK.wikiCards ? TK.wikiCards(m.content) : ''; if (w) return r + w; const y = MD.youtube(m.content); return r + (y ? `<div class="yt"><iframe src="https://www.youtube-nocookie.com/embed/${y}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : ''); }
  function rxHtml(m) {
    if (!m.rx || !m.rx.size) return '';
    return `<div class="rxs">${[...m.rx].map(([e, set]) => `<button class="rx${set.has(S.uid) ? ' me' : ''}" data-rx="${esc(e)}" title="${esc([...set].slice(0, 15).map(u => dn(u, (S.ch.get(m.channel) || {}).server)).join(', '))}">${TK.emoHtml ? TK.emoHtml(e) : esc(e)}<b>${set.size}</b></button>`).join('')}<button class="rx add" data-rxadd="1" title="반응 추가">😀<b>＋</b></button></div>`;
  }
  function actsHtml(m, c) {
    const mine = m.author === S.uid, cr = can(c.id, P.REACT), cs = can(c.id, P.SEND);
    return `<div class="ma">${cr ? ['👍', '❤️', '😂'].map(e => `<button data-q="${e}" title="${e}">${e}</button>`).join('') + '<button data-a="react" title="반응 추가">😀</button>' : ''}${cs ? '<button data-a="reply" title="답장">↩️</button>' : ''}${mine ? '<button data-a="edit" title="수정">✏️</button>' : ''}<button data-a="more" title="더 보기">⋯</button></div>`;
  }
  function bindMsgs(root) {
    root.onclick = e => {
      const msgEl = e.target.closest('.msg'), id = msgEl && +msgEl.dataset.id, m = id && S.msgIdx.get(id);
      const t = e.target;
      const sp = t.closest('.spoiler'); if (sp) { sp.classList.add('show'); return; }
      const ju = t.closest('[data-jump]'); if (ju) { e.preventDefault(); return jumpTo(+ju.dataset.jump); }
      if (t.closest('[data-pins]')) { e.preventDefault(); return TK.pins(S.cur.c, $('#hPins')); }
      const us = t.closest('[data-user]'); if (us && !t.closest('.ma') && us.dataset.user) return TK.profile(us.dataset.user, us, (S.ch.get(S.cur.c) || {}).server);
      const chm = t.closest('[data-channel]'); if (chm) { const c = S.ch.get(chm.dataset.channel); if (c) TK.go(`#/s/${c.server}/${c.id}`); return; }
      const img = t.closest('.att-img'); if (img) return lightbox(img.dataset.full);
      if (!m) return;
      if (TK.msgClick && TK.msgClick(e, m)) return;
      const q = t.closest('[data-q]'); if (q) return react(m, q.dataset.q);
      const rx = t.closest('[data-rx]'); if (rx) return react(m, rx.dataset.rx);
      if (t.closest('[data-rxadd]')) return TK.emojiPicker(t.closest('[data-rxadd]'), e2 => react(m, e2, true));
      const a = t.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'react') return TK.emojiPicker(a, e2 => react(m, e2, true));
      if (a.dataset.a === 'reply') return setReply(m);
      if (a.dataset.a === 'edit') return startEdit(m);
      if (a.dataset.a === 'more') return msgMenu(m, e);
    };
    root.oncontextmenu = e => { const msgEl = e.target.closest('.msg'); if (!msgEl || e.target.closest('a,img,video')) return; const m = S.msgIdx.get(+msgEl.dataset.id); if (!m) return; e.preventDefault(); msgMenu(m, e); };
  }
  function lightbox(url) { const d = document.createElement('div'); d.className = 'lightbox'; d.innerHTML = `<img src="${esc(url)}" alt=""><a href="${esc(url)}" target="_blank" rel="noopener">원본 열기 ↗</a>`; d.onclick = e => { if (e.target.tagName !== 'A') d.remove(); }; document.body.append(d); }
  TK.lightbox = lightbox; TK.patchMsg = m => patchMsg(m);
  function appendMsg(m) {
    const inner = $('#msgsIn'); if (!inner) return;
    const c = S.ch.get(m.channel), st = S.msgs.get(m.channel), i = st.list.indexOf(m), prev = i > 0 ? st.list[i - 1] : null;
    if (i !== st.list.length - 1) return rerenderMsgs();
    const pend = $$('.msg.pending', inner).find(p => p.dataset.nonce && S.pendingIds && S.pendingIds.get(p.dataset.nonce) === m.id); if (pend) pend.remove();
    const wasBottom = atBottom() || m.author === S.uid;
    let h = '';
    if (!prev || dayKey(prev.created_at) !== dayKey(m.created_at)) h += `<div class="day"><span>${fmtDay(m.created_at)}</span></div>`;
    h += msgHtml(m, prev && dayKey(prev.created_at) === dayKey(m.created_at) ? prev : null, c);
    const firstPend = $('.msg.pending', inner);
    if (firstPend) firstPend.insertAdjacentHTML('beforebegin', h); else inner.insertAdjacentHTML('beforeend', h);
    if (wasBottom) { scrollBottom(); markRead(); }
  }
  function patchMsg(m) {
    const el = $(`.msg[data-id="${m.id}"]`); if (!el) return;
    const c = S.ch.get(m.channel), st = S.msgs.get(m.channel), i = st ? st.list.indexOf(m) : -1;
    const prev = i > 0 && dayKey(st.list[i - 1].created_at) === dayKey(m.created_at) && !(el.previousElementSibling && el.previousElementSibling.classList.contains('newdiv')) ? st.list[i - 1] : null;
    const editing = el.querySelector('.edit-box');
    if (editing) { const rxs = el.querySelector('.rxs'), n = document.createElement('div'); n.innerHTML = rxHtml(m); if (rxs) rxs.replaceWith(n.firstChild || ''); else if (n.firstChild) editing.after(n.firstChild); return; }
    el.outerHTML = msgHtml(m, prev, c);
  }
  async function react(m, emoji, forceOn) {
    const set = m.rx && m.rx.get(emoji), on = forceOn ? !(set && set.has(S.uid)) || true : !(set && set.has(S.uid));
    if (forceOn && set && set.has(S.uid)) return;
    if (/^<:/.test(emoji)) { TK.recentEmoji(emoji); emoji = 'c:' + (emoji.match(/([0-9a-f-]{36})>$/) || [])[1]; if (forceOn && m.rx && m.rx.get(emoji) && m.rx.get(emoji).has(S.uid)) return; try { await rpc('tk_react', { p_id: m.id, p_emoji: emoji, p_on: true }); } catch (e) { fail(e); } return; }
    try { await rpc('tk_react', { p_id: m.id, p_emoji: emoji, p_on: on }); TK.recentEmoji(emoji); } catch (e) { fail(e); }
  }
  TK.react = react;
  function msgMenu(m, e) {
    const c = S.ch.get(m.channel), mine = m.author === S.uid, man = can(c.id, P.MANAGE_MSG) || (!c.server);
    const el = $(`.msg[data-id="${m.id}"]`); if (el) { el.classList.add('menu'); }
    TK.menu(e, [
      can(c.id, P.REACT) && { label: '반응 추가하기', icon: '😀', fn: () => TK.emojiPicker(el ? el.querySelector('.ma') || el : document.body, e2 => react(m, e2, true)) },
      mine && m.kind === 'default' && { label: '메시지 수정하기', icon: '✏️', fn: () => startEdit(m) },
      can(c.id, P.SEND) && { label: '답장', icon: '↩️', fn: () => setReply(m) },
      TK.threadItem && TK.threadItem(m, c),
      man && m.kind === 'default' && { label: m.pinned ? '고정 해제하기' : '메시지 고정하기', icon: '📌', fn: () => rpc('tk_pin', { p_id: m.id, p_on: !m.pinned }).then(() => toast(m.pinned ? '고정을 풀었어요.' : '고정했어요.')).catch(fail) },
      m.content && { label: '텍스트 복사하기', icon: '📋', fn: () => { navigator.clipboard.writeText(m.content); toast('복사했어요.'); } },
      { label: '메시지 링크 복사하기', icon: '🔗', fn: () => { navigator.clipboard.writeText(`${location.origin}/talk/#/${c.server ? `s/${c.server}` : '@me'}/${c.id}/${m.id}`); toast('링크를 복사했어요.'); } },
      { label: '읽지 않음으로 표시', icon: '🔵', fn: () => { S.reads.set(c.id, m.id - 1); S.unread.set(c.id, { n: S.msgs.get(c.id).list.filter(x => x.id >= m.id).length, m: 0 }); rpc('tk_read', { p_ch: c.id, p_last: m.id - 1 }).catch(() => { }); S.openRead = m.id - 1; rerenderMsgs(); renderSide(); renderRail(); } },
      { sep: true },
      (mine || man) && { label: '메시지 삭제하기', icon: '🗑️', red: true, fn: async () => { if (e.shiftKey || await TK.confirmBox('메시지 삭제하기', '정말 이 메시지를 지울까요? 되돌릴 수 없어요.<div class="hint">팁: Shift를 누른 채 지우면 이 확인 창을 건너뛰어요.</div>', '삭제', true)) rpc('tk_delete', { p_id: m.id }).catch(fail); } },
      !mine && m.author && { label: '사용자 프로필', icon: '👤', fn: () => TK.profile(m.author, el, c.server) }
    ], () => el && el.classList.remove('menu'));
  }
  // 수정
  function startEdit(m) {
    const el = $(`.msg[data-id="${m.id}"]`); if (!el) return;
    const ct = el.querySelector('.ct'), sid = (S.ch.get(m.channel) || {}).server;
    const box = document.createElement('div'); box.className = 'edit-box';
    box.innerHTML = `<textarea rows="1"></textarea><small>Esc로 <a data-x>취소</a> · Enter로 <a data-s>저장</a></small>`;
    const ta = box.querySelector('textarea'); ta.value = untoken(m.content, sid);
    if (ct) ct.replaceWith(box); else el.querySelector('.bd').append(box);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 400) + 'px'; }; grow(); ta.oninput = grow;
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    const done = () => patchMsg(m);
    const save = async () => { const v = tokenize(ta.value, sid); if (v === m.content) return done(); if (!v.trim() && !(m.attachments || []).length) { done(); return msgMenuDelete(m); } try { await rpc('tk_edit', { p_id: m.id, p_content: v }); m.content = v; m.edited_at = new Date().toISOString(); done(); } catch (x) { fail(x); } };
    ta.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); done(); } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } };
    box.querySelector('[data-x]').onclick = done; box.querySelector('[data-s]').onclick = save;
  }
  async function msgMenuDelete(m) { if (await TK.confirmBox('메시지 삭제하기', '내용을 모두 지우면 메시지가 삭제돼요. 지울까요?', '삭제', true)) rpc('tk_delete', { p_id: m.id }).catch(fail); }
  function setReply(m) { S.reply = m; renderComposer(true); const ta = $('#cin'); if (ta) ta.focus(); }

  /* 멘션 글자 ↔ 토큰 */
  function untoken(s, sid) {
    return String(s || '').replace(/<@([0-9a-f-]{36})>/g, (x, id) => { const u = user(id); if (!u) return x; const lb = '@' + u.handle; S.labels.set(lb, x); return lb; })
      .replace(/<@&([0-9a-f-]{36})>/g, (x, id) => { const r = roleById(id); if (!r) return x; const lb = '@' + r.name; S.labels.set(lb, x); return lb; })
      .replace(/<#([0-9a-f-]{36})>/g, (x, id) => { const c = S.ch.get(id); if (!c) return x; const lb = '#' + c.name; S.labels.set(lb, x); return lb; });
  }
  function tokenize(s, sid) {
    let out = String(s || '');
    const labels = [...S.labels.keys()].sort((a, b) => b.length - a.length);
    const holds = [];
    for (const lb of labels) out = out.split(lb).join('\u0001' + (holds.push(S.labels.get(lb)) - 1) + '\u0001');
    out = out.replace(/(^|[\s(])@([a-z0-9_.]{2,32})(?![a-z0-9_.])/g, (x, a, h) => { if (h === 'everyone' || h === 'here') return x; const u = [...S.users.values()].find(v => v.handle === h); return u ? a + '<@' + u.id + '>' : x; });
    return out.replace(/\u0001(\d+)\u0001/g, (x, i) => holds[+i]);
  }

  /* ---------- 입력창 ---------- */
  function renderComposer(keep) {
    const el = $('#composer'), c = S.ch.get(S.cur.c); if (!el || !c) return;
    const old = $('#cin'), val = keep && old ? old.value : (S.drafts && S.drafts[c.id]) || '';
    const mem = c.server && memberOf(c.server, S.uid);
    const tout = mem && mem.timeout_until && new Date(mem.timeout_until) > new Date();
    const blockedDm = c.kind === 'dm' && S.blocks.has(dmOther(c));
    const pn = TK.pendingNote && TK.pendingNote(c); if (pn) { el.innerHTML = pn; TK.bindPending(c, el); return; }
    if (tout || blockedDm || !can(c.id, P.SEND) || (c.kind === 'announce' && !can(c.id, P.MANAGE_MSG))) {
      el.innerHTML = `<div class="cdis">${tout ? `⏳ 타임아웃 중이에요. ${fmtWhen(mem.timeout_until)}까지 메시지를 보낼 수 없어요.` : blockedDm ? '🚫 차단한 사람에게는 메시지를 보낼 수 없어요.' : c.kind === 'announce' ? '📢 공지 채널은 운영진만 쓸 수 있어요.' : c.kind === 'post' && c.closed ? '🔒 닫힌 글이에요. 더는 댓글을 달 수 없어요.' : '🔒 이 채널에서는 메시지를 보낼 권한이 없어요.'}</div>`; return;
    }
    const ph = c.kind === 'post' ? (c.thread_of ? `🧵 ${c.name}에 메시지 보내기` : '💬 댓글 달기') : c.server ? `#${c.name}에 메시지 보내기` : c.kind === 'group' ? `${dmTitle(c)}에 메시지 보내기` : `@${dmTitle(c)}에 메시지 보내기`;
    const r = S.reply;
    el.innerHTML = `<div class="cbox">${r ? `<div class="cbar"><span><b>${esc(dn(r.author, c.server))}</b>님에게 답장하는 중</span><button class="x" id="rpX" title="답장 취소">✕</button></div>` : ''}
      ${S.files.length ? `<div class="cfiles">${S.files.map((f, i) => `<div class="cfile">${f.preview ? `<img src="${f.preview}" alt="">` : `<div class="fi">📄</div>`}<div>${esc(f.file.name)}</div>${f.pct != null ? `<div class="pg">${f.pct}%</div>` : ''}<button class="x" data-rm="${i}" title="빼기">✕</button></div>`).join('')}</div>` : ''}
      <div class="crow"><button id="cAtt" title="파일 올리기 · 투표">⊕</button><textarea id="cin" rows="1" maxlength="4000" placeholder="${esc(ph)}"></textarea><button id="cEmo" title="이모지">😊</button><input type="file" id="cFile" multiple hidden></div></div>
      <div class="cnote" id="cnote">${c.slowmode && !can(c.id, P.MANAGE_MSG) ? `<span>🐢 슬로우 모드 ${c.slowmode >= 60 ? Math.round(c.slowmode / 60) + '분' : c.slowmode + '초'}</span>` : ''}<span class="spacer"></span><span id="ccount"></span></div>`;
    const ta = $('#cin'); ta.value = val; grow();
    function grow() { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, innerHeight * .4) + 'px'; const n = ta.value.length; $('#ccount').innerHTML = n > 3500 ? `<span class="${n > 4000 ? 'warn' : ''}">${4000 - n}</span>` : ''; }
    ta.oninput = () => { grow(); S.drafts = S.drafts || {}; S.drafts[c.id] = ta.value; if (ta.value) sendTyping(); autocomplete(ta, c); };
    ta.onkeydown = e => {
      if (acState && acKey(e)) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (S.prefs.enterSend || e.ctrlKey || e.metaKey) && !(innerWidth <= 720 && 'ontouchstart' in window)) { e.preventDefault(); send(); }
      else if (e.key === 'ArrowUp' && !ta.value) { const st = S.msgs.get(c.id); const last = st && [...st.list].reverse().find(m => m.author === S.uid && m.kind === 'default'); if (last) { e.preventDefault(); startEdit(last); } }
      else if (e.key === 'Escape' && S.reply) { S.reply = null; renderComposer(true); }
    };
    ta.onpaste = e => { const fs = [...(e.clipboardData || {}).files || []]; if (fs.length && can(c.id, P.ATTACH)) { e.preventDefault(); addFiles(fs); } };
    ta.onblur = () => setTimeout(closeAc, 150);
    if ($('#rpX')) $('#rpX').onclick = () => { S.reply = null; renderComposer(true); };
    if ($('#cAtt')) { $('#cAtt').onclick = e => TK.menu(e, [can(c.id, P.ATTACH) && { label: '파일 올리기', icon: '📎', fn: () => $('#cFile').click() }, TK.pollCreate && { label: '투표 만들기', icon: '📊', fn: () => TK.pollCreate(c.id) }].filter(Boolean)); $('#cFile').onchange = e => { addFiles(e.target.files); e.target.value = ''; }; }
    $('#cEmo').onclick = e => TK.emojiPicker(e.currentTarget, em => { if (/^<:/.test(em)) { const lb = ':' + em.slice(2).split(':')[0] + ':'; S.labels.set(lb, em); insertAt(ta, lb + ' '); } else insertAt(ta, em); TK.recentEmoji(em); }, true);
    $$('[data-rm]', el).forEach(b => b.onclick = () => { S.files.splice(+b.dataset.rm, 1); renderComposer(true); });
  }
  TK.renderComposer = renderComposer;
  function insertAt(ta, text) { const s = ta.selectionStart ?? ta.value.length, e2 = ta.selectionEnd ?? s; ta.value = ta.value.slice(0, s) + text + ta.value.slice(e2); ta.selectionStart = ta.selectionEnd = s + text.length; ta.focus(); ta.dispatchEvent(new Event('input')); }
  TK.insertAt = insertAt;
  function addFiles(list) {
    for (const f of list) {
      if (S.files.length >= 10) { toast('파일은 한 번에 10개까지예요.', true); break; }
      if (f.size > MAX_FILE) { toast(`'${f.name}'은(는) 25MB가 넘어요.`, true); continue; }
      S.files.push({ file: f, preview: /^image\//.test(f.type) ? URL.createObjectURL(f) : null });
    }
    renderComposer(true); const ta = $('#cin'); if (ta) ta.focus();
  }
  async function upload(file, onPct) {
    const ext = (file.name.match(/\.([a-z0-9]{1,8})$/i) || [, 'bin'])[1].toLowerCase();
    const path = `${S.uid}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const url0 = `${C.supabaseUrl}/storage/v1/object/talk/${path}`;
    const { data: { session } } = await sb.auth.getSession();
    await new Promise((ok, no) => {
      const x = new XMLHttpRequest(); x.open('POST', url0);
      x.setRequestHeader('authorization', 'Bearer ' + session.access_token); x.setRequestHeader('apikey', C.supabaseAnonKey);
      x.setRequestHeader('content-type', file.type || 'application/octet-stream'); x.setRequestHeader('x-upsert', 'false'); x.setRequestHeader('cache-control', '31536000');
      x.upload.onprogress = e => e.lengthComputable && onPct && onPct(Math.round(e.loaded / e.total * 100));
      x.onload = () => x.status < 300 ? ok() : no(new Error('올리기 실패: ' + (JSON.parse(x.responseText || '{}').message || x.status)));
      x.onerror = () => no(new Error('올리기 실패: 연결이 끊겼어요.')); x.send(file);
    });
    const out = { url: sb.storage.from('talk').getPublicUrl(path).data.publicUrl, name: file.name.slice(0, 200), size: file.size, type: file.type || 'application/octet-stream' };
    if (/^image\//.test(file.type)) await new Promise(r => { const im = new Image(); im.onload = () => { out.w = im.naturalWidth; out.h = im.naturalHeight; r(); }; im.onerror = r; im.src = URL.createObjectURL(file); });
    return out;
  }
  TK.upload = upload;
  async function send() {
    const ta = $('#cin'), c = S.ch.get(S.cur.c); if (!ta || !c) return;
    const raw = ta.value; if (!raw.trim() && !S.files.length) return;
    if (raw.length > 4000) return toast('메시지는 4000글자까지예요.', true);
    // 빗금 명령
    const cmd = raw.trim().match(/^\/(shrug|tableflip|unflip|me|nick|spoiler)\b\s*([\s\S]*)$/);
    let text = raw;
    if (cmd) { const a = cmd[2]; text = { shrug: a + ' ¯\\\\_(ツ)_/¯', tableflip: a + ' (╯°□°)╯︵ ┻━┻', unflip: a + ' ┬─┬ノ( º _ ºノ)', me: '*' + a + '*', spoiler: '||' + a + '||' }[cmd[1]];
      if (cmd[1] === 'nick') { if (!c.server) return toast('서버에서만 쓸 수 있어요.', true); try { await rpc('tk_nick', { p_server: c.server, p_uid: S.uid, p_nick: a }); toast(a ? `별명을 '${a}'(으)로 바꿨어요.` : '별명을 지웠어요.'); ta.value = ''; } catch (e) { fail(e); } return; } }
    const content = tokenize(text, c.server).trim();
    const files = S.files.slice(), reply = S.reply;
    ta.value = ''; S.files = []; S.reply = null; if (S.drafts) delete S.drafts[c.id]; S.labels = new Map(); renderComposer(); $('#cin') && $('#cin').focus();
    const nonce = Math.random().toString(36).slice(2);
    const inner = $('#msgsIn');
    if (inner) { inner.insertAdjacentHTML('beforeend', `<div class="msg pending" data-nonce="${nonce}">${av(S.uid)}<div class="bd"><div class="hd"><span class="nm">${esc(dn(S.uid, c.server))}</span><time>보내는 중…</time></div><div class="ct">${MD.render(content, mdCtx(c.server))}${files.length ? `<div class="muted">📎 파일 ${files.length}개 올리는 중… <span class="pp"></span></div>` : ''}</div></div></div>`); scrollBottom(); }
    const pend = () => $(`.msg.pending[data-nonce="${nonce}"]`);
    try {
      const atts = [];
      for (let i = 0; i < files.length; i++) atts.push(await upload(files[i].file, p => { const e = pend(); if (e && e.querySelector('.pp')) e.querySelector('.pp').textContent = `${i + 1}/${files.length} · ${p}%`; }));
      const id = await rpc('tk_send', { p_ch: c.id, p_content: content, p_reply: reply ? reply.id : null, p_files: atts });
      S.pendingIds = S.pendingIds || new Map(); S.pendingIds.set(nonce, +id);
      if (!S.msgIdx.has(+id)) {
        const [m] = await sel(sb.from('tk_messages').select('*').eq('id', id));
        if (m && !S.msgIdx.has(+id)) { m.id = +m.id; m.rx = new Map(); const st = S.msgs.get(c.id); if (st) { st.list.push(m); st.list.sort((a, b) => a.id - b.id); S.msgIdx.set(m.id, m); if (S.cur.c === c.id) { const p = pend(); if (p) p.remove(); appendMsg(m); } } }
      }
      const p = pend(); if (p) p.remove();
      S.reads.set(c.id, Math.max(S.reads.get(c.id) || 0, +id)); c.last_msg = Math.max(+c.last_msg || 0, +id);
      if (!c.server && S.dm.has(c.id)) { const d = S.dm.get(c.id).get(S.uid); if (d) d.hidden = false; renderSide(); }
    } catch (e) {
      const p = pend(); if (p) { p.classList.add('failed'); p.querySelector('time').textContent = '보내지 못했어요 · ' + e.message; p.insertAdjacentHTML('beforeend', `<div class="ma" style="display:flex"><button title="다시 쓰기" data-retry>↻</button><button title="지우기" data-drop>✕</button></div>`); p.querySelector('[data-retry]').onclick = () => { p.remove(); const t2 = $('#cin'); if (t2) { t2.value = untoken(content, c.server); t2.dispatchEvent(new Event('input')); } S.files = files; renderComposer(true); }; p.querySelector('[data-drop]').onclick = () => p.remove(); }
      else fail(e);
    }
  }
  // 자동 완성 (@ # :)
  let acState = null;
  function closeAc() { const a = $('.ac'); if (a) a.remove(); acState = null; }
  function autocomplete(ta, c) {
    const before = ta.value.slice(0, ta.selectionStart), m = before.match(/(?:^|\s)([@#:])([^\s@#:]{0,32})$/);
    if (!m || (m[1] === ':' && m[2].length < 2)) return closeAc();
    const q = m[2].toLowerCase(), sid = c.server; let items = [];
    if (m[1] === '@') {
      const ids = sid ? [...(S.mem.get(sid) || new Map()).keys()] : [...(S.dm.get(c.id) || new Map()).keys()];
      items = ids.map(id => ({ id, u: user(id) })).filter(x => x.u && (dn(x.id, sid).toLowerCase().includes(q) || x.u.handle.includes(q) || x.u.name.toLowerCase().includes(q))).slice(0, 8)
        .map(x => ({ html: `${av(x.id)}<span>${esc(dn(x.id, sid))}</span><small>${esc(x.u.handle)}</small>`, label: '@' + x.u.handle, token: '<@' + x.id + '>' }));
      if (sid) {
        items = items.concat(rolesOf(sid).filter(r => !r.everyone && r.name.toLowerCase().includes(q) && (r.mentionable || can(c.id, P.EVERYONE))).slice(0, 5).map(r => ({ html: `<span class="em" style="color:${r.color || 'var(--ink2)'}">@</span><span style="color:${r.color || ''}">${esc(r.name)}</span><small>역할</small>`, label: '@' + r.name, token: '<@&' + r.id + '>' })));
        if (can(c.id, P.EVERYONE)) items = items.concat(['everyone', 'here'].filter(w => w.startsWith(q)).map(w => ({ html: `<span class="em">@</span><span>@${w}</span><small>${w === 'everyone' ? '이 채널을 보는 모든 사람' : '온라인인 사람'}</small>`, label: '@' + w })));
      }
    } else if (m[1] === '#') {
      if (!sid) return closeAc();
      items = [...S.ch.values()].filter(x => x.server === sid && x.kind !== 'category' && x.kind !== 'post' && can(x.id, P.VIEW) && x.name.toLowerCase().includes(q)).slice(0, 10)
        .map(x => ({ html: `<span class="em">${chIc(x)}</span><span>${esc(x.name)}</span><small>${esc((S.ch.get(x.parent) || {}).name || '')}</small>`, label: '#' + x.name, token: '<#' + x.id + '>' }));
    } else {
      items = (TK.customEmojiAc ? TK.customEmojiAc(q, sid) : []).concat(Object.entries(MD.EMOJI).filter(([k]) => k.includes(q)).slice(0, 10).map(([k, v]) => ({ html: `<span class="em">${v}</span><span>:${esc(k)}:</span>`, label: v, raw: true }))).slice(0, 12);
    }
    if (!items.length) return closeAc();
    acState = { ta, items, i: 0, start: before.length - m[1].length - m[2].length };
    let box = $('.ac'); if (!box) { box = document.createElement('div'); box.className = 'ac'; $('#composer').append(box); }
    box.innerHTML = `<div class="h">${m[1] === '@' ? '멤버' : m[1] === '#' ? '채널' : '이모지'}</div>` + items.map((x, i) => `<div class="it${i === 0 ? ' on' : ''}" data-i="${i}">${x.html}</div>`).join('');
    $$('.it', box).forEach(d => d.onmousedown = e => { e.preventDefault(); acState.i = +d.dataset.i; acPick(); });
  }
  function acKey(e) {
    const st = acState; if (!st) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); st.i = (st.i + (e.key === 'ArrowDown' ? 1 : -1) + st.items.length) % st.items.length; $$('.ac .it').forEach((d, i) => d.classList.toggle('on', i === st.i)); return true; }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) { e.preventDefault(); acPick(); return true; }
    if (e.key === 'Escape') { e.preventDefault(); closeAc(); return true; }
    return false;
  }
  function acPick() {
    const st = acState, it = st.items[st.i], ta = st.ta;
    const ins = it.label + (it.raw ? '' : ' ');
    ta.value = ta.value.slice(0, st.start) + ins + ta.value.slice(ta.selectionStart);
    ta.selectionStart = ta.selectionEnd = st.start + ins.length;
    if (it.token) S.labels.set(it.label, it.token);
    if (it.raw) TK.recentEmoji(it.label);
    closeAc(); ta.focus(); ta.dispatchEvent(new Event('input'));
  }
  function renderTyping() {
    const el = $('#typing'); if (!el) return;
    const m = S.typing.get(S.cur.c), now = Date.now(), ids = m ? [...m].filter(([, t]) => t > now).map(([u]) => u) : [];
    const sid = (S.ch.get(S.cur.c) || {}).server;
    if (!ids.length) { el.innerHTML = ''; return; }
    const names = ids.slice(0, 3).map(u => `<b>${esc(dn(u, sid))}</b>`);
    el.innerHTML = `<span class="dots"><i></i><i></i><i></i></span><span>${ids.length > 3 ? '여러 명이' : names.join(', ') + '님이'} 입력하고 있어요…</span>`;
  }

  /* ---------- 단축키 ---------- */
  function keys() {
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); TK.quickSwitch(); }
      else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); stepChannel(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey); }
      else if (e.key === 'Escape' && !$('.mdl-bg') && !$('.cmenu') && !$('.pop') && S.cur.c && !e.target.closest('textarea,input')) { markRead(); }
      else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && !e.target.closest('textarea,input,select,[contenteditable]') && !$('.mdl-bg')) { const ta = $('#cin'); if (ta) ta.focus(); }
    });
  }
  function stepChannel(d, unreadOnly) {
    if (S.cur.s === '@me') return;
    const { top, cats } = sortedChannels(S.cur.s);
    const list = [...top, ...cats.flatMap(x => x.list)].filter(c => c.kind !== 'voice' && can(c.id, P.VIEW) && (!unreadOnly || S.unread.has(c.id) || c.id === S.cur.c));
    const i = list.findIndex(c => c.id === S.cur.c), n = list[(i + d + list.length) % list.length];
    if (n) TK.go(`#/s/${S.cur.s}/${n.id}`);
  }
  TK.openDm = async uid => { try { const ch = await rpc('tk_dm_open', { p_uid: uid }); if (!S.ch.has(ch) || !S.dm.has(ch)) await loadDmChannel(ch); else { const d = S.dm.get(ch).get(S.uid); if (d) d.hidden = false; } TK.go('#/@me/' + ch); } catch (e) { fail(e); } };
  TK.isPrivate = isPrivate; TK.atBottom = atBottom; TK.firstText = firstText;
})();
