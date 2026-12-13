/* ==========================================================
   dpanel.js — 🛡 디스코드 서버 관리 패널 (#/discord[/서버ID[/탭]])
   로그인: S봇이 있는 서버에서 /otp (나만 보임) 또는 !otp (DM) → 6자리 인증번호를 여기 넣기 → 24시간.
   '서버 관리' 권한이 있는 서버만 보여요. 서버 함수 supabase/functions/discord-panel 이 요청마다 권한을 다시 확인해요.
   S봇 주인만: 📜 감사 로그(#/discord/audit[/서버ID]) — S봇이 들어가 있는 모든 서버, 종류·사람 거르기
   탭: 📊 개요 · 💬 익명 메시지(보낸 사람 안 남음) · 📈 통계 채널 · ✅ 출석 · 👋 환영·작별 · 📺 영상 알림(유튜브) · 👥 멤버(타임아웃·킥·밴)
   저장: localStorage 'deokjil_dpanel' {token, user, guilds} (덕질역 회원 로그인과 따로)
   ========================================================== */
(function () {
  'use strict';
  const K = window.Common;
  const { esc, alertBox, confirmBox, openWin } = K;
  const C = window.SITE_CONFIG || {};
  const KEY = 'deokjil_dpanel';
  const TABS = [['over', '📊', '개요'], ['msg', '💬', '익명 메시지'], ['stat', '📈', '통계 채널'], ['att', '✅', '출석'], ['greet', '👋', '환영·작별'], ['yt', '📺', '영상 알림'], ['mem', '👥', '멤버']];
  // 환영·작별 카드 테마 (S봇 cogs/greet.py THEMES 와 같게): [이름, 위 색, 아래 색, 글자 색, 테 색]
  const THEMES = { sunset: ['노을', '#f7d6e6', '#8f7ad6', '#2a2438', '#ffffff'], peach: ['복숭아', '#ffe1c2', '#f2875f', '#3a2418', '#ffffff'], night: ['밤', '#2a3560', '#58407f', '#ffffff', '#ffd479'], dark: ['어둠', '#3a3a3e', '#1d1d20', '#ffffff', '#bbbbbb'], rail: ['덕질역', '#1a4f9c', '#00a0e9', '#ffffff', '#ffffff'], mint: ['민트', '#d6f7ea', '#45b98f', '#13382b', '#ffffff'] };
  const GREET = {
    welcome: { label: '👋 환영 인사', when: '멤버가 들어오면', on: false, channel: '', card: true, theme: 'sunset', bg: '', title: '반가워요!', subtitle: '즐거운 시간 보내세요!', footer: '', text: '{mention} `{id}`\n환영합니다! {server}를 찾아주셔서 감사합니다!' },
    goodbye: { label: '🚪 작별 인사', when: '멤버가 나가면', on: false, channel: '', card: true, theme: 'dark', bg: '', title: '안녕히 가세요!', subtitle: '', footer: '', text: '{mention}님이 서버를 떠났습니다!\n멤버id: `{id}`' } };
  const KINDS = { members: '👥 덕질역 회원', posts: '📝 덕질역 글', today: '🆕 덕질역 오늘 가입', all: '👪 이 서버 전체 인원', humans: '🙋 이 서버 사람', bots: '🤖 이 서버 봇' };
  const TPL = { members: '👥 덕질역 회원: {n}명', posts: '📝 덕질역 글: {n}개', today: '🆕 오늘 가입: {n}명', all: '👪 전체 인원: {n}명', humans: '🙋 사람: {n}명', bots: '🤖 봇: {n}개' };
  const CH_ICON = { 0: '#', 2: '🔊', 5: '📢', 13: '🎙', 15: '🗂', 16: '🖼' };
  let X = null, S = load(), G = {};   // G[서버ID] = {at, data}

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (e) { return {}; } }
  function save() { try { S.token ? localStorage.setItem(KEY, JSON.stringify(S)) : localStorage.removeItem(KEY); } catch (e) {} }
  const box = () => X.content;
  const color = n => n ? '#' + n.toString(16).padStart(6, '0') : 'var(--ink2)';
  const when = iso => K.fmtDate(iso);

  async function call(action, body = {}) {
    if (!C.supabaseUrl) throw new Error('덕질역 서버에 연결할 수 없어요 (로컬 데모 모드).');
    let r;
    try {
      r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/discord-panel', {
        method: 'POST', body: JSON.stringify({ action, ...body }),
        headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey, 'Content-Type': 'application/json', 'x-panel-token': S.token || '' } });
    } catch (e) { throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && action !== 'login') { S = {}; save(); G = {}; setTimeout(() => view(), 0); }
    if (!r.ok || j.error) throw new Error(j.error || `서버 오류 (${r.status})`);
    return j;
  }
  const busy = (btn, on) => { if (btn) { btn.disabled = on; btn.classList.toggle('dp-busy', on); } };
  async function act(btn, fn) { busy(btn, true); try { return await fn(); } catch (e) { alertBox(e.message, '디스코드 관리', '⚠️'); } finally { busy(btn, false); } }

  /* ---------- 로그인 ---------- */
  function loginView() {
    X.setAddr('', '디스코드 관리');
    box().innerHTML = `<div class="dp-page"><h2 class="page-title">🛡 디스코드 서버 관리</h2>
      <div class="dp-login raised">
        <div class="dp-steps">
          <div><b>1</b><span>S봇이 있는 디스코드 서버에서<br><code>/otp</code> 또는 <code>!otp</code></span></div>
          <div><b>2</b><span>봇이 보내 준<br>6자리 인증번호 확인<br><small>(/otp 는 나만 보임 · !otp 는 DM)</small></span></div>
          <div><b>3</b><span>아래에 넣고 로그인<br><small>5분 안에 · 24시간 유지</small></span></div>
        </div>
        <form class="dp-otp"><input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" aria-label="인증번호 6자리" required>
          <button class="btn primary">로그인</button></form>
        <p class="hint">'서버 관리' 권한이 있는 서버만 관리할 수 있어요. 덕질역 회원 로그인과는 따로예요.</p>
      </div></div>`;
    const f = box().querySelector('form');
    f.code.oninput = () => { f.code.value = f.code.value.replace(/\D/g, '').slice(0, 6); if (f.code.value.length === 6) f.requestSubmit(); };
    f.onsubmit = e => {
      e.preventDefault();
      act(f.querySelector('button'), async () => {
        const r = await call('login', { code: f.code.value });
        S = { token: r.token, user: r.user, guilds: r.guilds || [], owner: !!r.owner }; save();
        location.hash = S.guilds.length === 1 ? '#/discord/' + S.guilds[0].id : '#/discord';
        if (S.guilds.length !== 1) view();
      }).then(() => { f.code.value = ''; });
    };
    f.code.focus();
  }

  function head() {
    const u = S.user || {};
    return `<div class="dp-me raised">${u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : '<span class="dp-ava">🛡</span>'}
      <div><b>${esc(u.name || '')}</b><small>디스코드로 로그인됨</small></div>
      <button class="btn sm" type="button" data-logout>로그아웃</button></div>`;
  }
  function bindHead() {
    const b = box().querySelector('[data-logout]');
    if (b) b.onclick = async () => { try { await call('logout'); } catch (e) {} S = {}; G = {}; save(); location.hash = '#/discord'; view(); };
  }

  /* ---------- 서버 고르기 ---------- */
  function homeView() {
    X.setAddr('', '디스코드 관리');
    box().innerHTML = `<div class="dp-page"><h2 class="page-title">🛡 디스코드 서버 관리</h2>${head()}
      ${S.owner ? '<a class="dp-auditlink raised" href="#/discord/audit">📜 <b>감사 로그</b><small>S봇이 들어가 있는 모든 서버 · 나만 보임</small></a>' : ''}
      <h3 class="dp-h">관리할 서버</h3>
      <div class="dp-guilds">${(S.guilds || []).map(g => `<a class="dp-guild raised" href="#/discord/${esc(g.id)}">${g.icon ? `<img src="${esc(g.icon)}" alt="">` : `<span class="dp-gi">${esc((g.name || '?').slice(0, 1))}</span>`}<b>${esc(g.name)}</b></a>`).join('')}</div>
      <p class="hint">다른 서버가 안 보이면 그 서버에서 <code>/otp</code> 를 다시 해 주세요. 로그인할 때 '서버 관리' 권한이 있는 서버를 모두 가져와요.</p></div>`;
    bindHead();
    if (S.owner === undefined) call('me').then(me => { S.owner = !!me.owner; save(); if (S.owner && /^#\/discord\/?$/.test(location.hash)) homeView(); }).catch(() => {});
  }

  /* ---------- 서버 ---------- */
  async function guildData(gid, force) {
    const c = G[gid];
    if (!force && c && Date.now() - c.at < 60e3) return c.data;
    const data = await call('guild', { guild: gid });
    G[gid] = { at: Date.now(), data }; return data;
  }
  async function guildView(gid, tab) {
    tab = TABS.some(t => t[0] === tab) ? tab : 'over';
    const g0 = (S.guilds || []).find(g => g.id === gid);
    X.setAddr('', (g0 ? g0.name + ' · ' : '') + '디스코드 관리');
    box().innerHTML = `<div class="dp-page"><h2 class="page-title">🛡 디스코드 서버 관리</h2>${head()}<div class="dp-load">불러오는 중…</div></div>`;
    bindHead();
    let d;
    try { d = await guildData(gid); } catch (e) { box().querySelector('.dp-load').innerHTML = `⚠️ ${esc(e.message)}<br><a class="btn sm" href="#/discord">← 서버 목록</a>`; return; }
    const g = d.guild;
    box().querySelector('.dp-page').innerHTML = `<h2 class="page-title">🛡 디스코드 서버 관리</h2>${head()}
      <div class="dp-ghead raised">${g.icon ? `<img src="${esc(g.icon)}" alt="">` : `<span class="dp-gi">${esc(g.name.slice(0, 1))}</span>`}
        <div><b>${esc(g.name)}</b><small>👥 ${(g.members || 0).toLocaleString()}명 · 🟢 ${(g.online || 0).toLocaleString()}명 접속${g.owner ? ' · 👑 서버 주인' : ''}</small></div>
        <span class="dp-sp"></span>${(S.guilds || []).length > 1 ? '<a class="btn sm" href="#/discord">서버 바꾸기</a>' : ''}<button class="btn sm" type="button" data-reload title="새로 불러오기">🔄</button></div>
      <nav class="dp-tabs">${TABS.map(([k, i, n]) => `<a href="#/discord/${esc(gid)}/${k}" class="${k === tab ? 'on' : ''}">${i} ${n}</a>`).join('')}</nav>
      <div class="dp-body"></div>`;
    bindHead();
    box().querySelector('[data-reload]').onclick = () => { delete G[gid]; guildView(gid, tab); };
    const body = box().querySelector('.dp-body');
    ({ over: over, msg: msg, stat: stat, att: att, greet: greet, yt: yt, mem: mem })[tab](body, gid, d);
  }

  /* 📊 개요 */
  function over(el, gid, d) {
    const text = d.channels.filter(c => [0, 5].includes(c.type)).length, voice = d.channels.filter(c => [2, 13].includes(c.type)).length;
    const yes = (b, t) => `<li class="${b ? 'ok' : 'no'}">${b ? '✅' : '➖'} ${t}</li>`;
    el.innerHTML = `<div class="dp-tiles">
        <div class="raised"><small>전체 인원</small><b>${(d.guild.members || 0).toLocaleString()}</b></div>
        <div class="raised"><small>접속 중</small><b>${(d.guild.online || 0).toLocaleString()}</b></div>
        <div class="raised"><small>채팅 · 음성 채널</small><b>${text} · ${voice}</b></div>
        <div class="raised"><small>역할</small><b>${d.roles.length}</b></div>
        <div class="raised"><small>통계 채널</small><b>${d.counters.length}</b></div></div>
      <div class="dp-two">
        <div class="raised dp-card"><h4>🔑 내 권한 (패널에서 할 수 있는 일)</h4><ul class="dp-perm">
          ${yes(true, '익명 메시지 보내기·고치기·지우기')}${yes(d.can.channels, '통계 채널 만들기·지우기 (채널 관리)')}
          ${yes(true, '출석 설정·기록 지우기')}${yes(d.can.roles, '출석 보상 역할 정하기 (역할 관리)')}
          ${yes(d.can.moderate, '타임아웃 (멤버 타임아웃)')}${yes(d.can.kick, '추방 (멤버 추방)')}${yes(d.can.ban, '차단·차단 풀기 (멤버 차단)')}</ul>
          <p class="hint">킥·밴·타임아웃은 나보다, 그리고 S봇 역할보다 낮은 멤버에게만 할 수 있어요.</p></div>
        <div class="raised dp-card"><h4>🏷 역할</h4><div class="dp-roles">${d.roles.map(r => `<span style="--c:${color(r.color)}">${esc(r.name)}${r.managed ? ' 🤖' : ''}</span>`).join('') || '<small>없음</small>'}</div></div>
      </div>`;
  }

  /* 💬 익명 메시지 */
  function msg(el, gid, d) {
    const chans = d.channels.filter(c => [0, 5, 2, 13].includes(c.type));
    let groups = {}; chans.forEach(c => (groups[c.parent || '(분류 없음)'] = groups[c.parent || '(분류 없음)'] || []).push(c));
    const opts = Object.entries(groups).map(([p, cs]) => `<optgroup label="${esc(p)}">${cs.map(c => `<option value="${c.id}">${CH_ICON[c.type] || '#'} ${esc(c.name)}${c.send ? '' : ' (나는 못 씀)'}</option>`).join('')}</optgroup>`).join('');
    let last = ''; try { last = localStorage.getItem(KEY + '_ch_' + gid) || ''; } catch (e) {}
    el.innerHTML = `<div class="dp-two wide">
      <form class="raised dp-card dp-compose">
        <h4>💬 봇 이름으로 보내기 <small>보낸 사람은 어디에도 안 남아요</small></h4>
        <div class="dp-editing" hidden>✏️ 메시지 고치는 중 <button class="btn sm" type="button" data-cancel>그만두기</button></div>
        <label class="dp-f">채널<select class="input" name="ch">${opts}</select></label>
        <label class="dp-f">내용<textarea class="input" name="content" rows="5" maxlength="2000" placeholder="일반 메시지 (최대 2000자) — @everyone 은 그 권한이 있을 때만 울려요"></textarea></label>
        <label class="dp-chk"><input type="checkbox" name="useEmb"> 네모 상자(임베드)로 꾸미기</label>
        <div class="dp-emb" hidden>
          <label class="dp-f">제목<input class="input" name="etitle" maxlength="256"></label>
          <label class="dp-f">본문<textarea class="input" name="desc" rows="5" maxlength="4000"></textarea></label>
          <div class="dp-row"><label class="dp-f">색<input type="color" name="color" value="#3182f6"></label>
            <label class="dp-f grow">그림 주소 (https://…)<input class="input" name="image" placeholder="첨부한 그림을 넣으려면 비워 두고 아래 체크"></label></div>
          <label class="dp-chk"><input type="checkbox" name="fileImg"> 첨부한 그림을 상자 안에 넣기</label>
          <label class="dp-f">아래쪽 작은 글<input class="input" name="footer" maxlength="200"></label>
        </div>
        <label class="dp-f dp-file">첨부 (8MB까지)<input type="file" name="file"></label>
        <div class="dp-prev"></div>
        <div class="dp-row"><button class="btn primary" data-go>📨 보내기</button><span class="dp-result"></span></div>
      </form>
      <div class="raised dp-card"><h4>🤖 이 채널에 봇이 보낸 메시지 <button class="btn sm" type="button" data-list>🔄</button></h4><div class="dp-msgs"><small>채널을 고르면 보여요.</small></div></div>
    </div>`;
    const f = el.querySelector('form'), embBox = el.querySelector('.dp-emb'), msgs = el.querySelector('.dp-msgs');
    if (last && chans.some(c => c.id === last)) f.ch.value = last;
    let editing = null, fileData = null;
    f.useEmb.onchange = () => { embBox.hidden = !f.useEmb.checked; };
    f.file.onchange = () => {
      const file = f.file.files[0]; fileData = null; el.querySelector('.dp-prev').innerHTML = '';
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) { alertBox('파일은 8MB까지예요.'); f.file.value = ''; return; }
      const rd = new FileReader();
      rd.onload = () => { fileData = { name: file.name, type: file.type, b64: String(rd.result).split(',')[1] };
        el.querySelector('.dp-prev').innerHTML = file.type.startsWith('image/') ? `<img src="${rd.result}" alt="">` : `📎 ${esc(file.name)}`; };
      rd.readAsDataURL(file);
    };
    const setEdit = m => {
      editing = m; el.querySelector('.dp-editing').hidden = !m; f.ch.disabled = !!m; el.querySelector('.dp-file').hidden = !!m;
      el.querySelector('[data-go]').textContent = m ? '✏️ 고치기' : '📨 보내기';
      if (!m) { f.reset(); embBox.hidden = true; fileData = null; el.querySelector('.dp-prev').innerHTML = ''; f.ch.value = lastCh(); return; }
      f.content.value = m.content || '';
      f.useEmb.checked = !!m.embed; embBox.hidden = !m.embed;
      if (m.embed) { f.etitle.value = m.embed.title; f.desc.value = m.embed.description; f.color.value = color(m.embed.color || 0x3182f6).startsWith('#') ? color(m.embed.color || 0x3182f6) : '#3182f6'; f.image.value = m.embed.image || ''; }
      f.content.focus();
    };
    const lastCh = () => { try { return localStorage.getItem(KEY + '_ch_' + gid) || f.ch.value; } catch (e) { return f.ch.value; } };
    el.querySelector('[data-cancel]').onclick = () => setEdit(null);
    async function list() {
      msgs.innerHTML = '<small>불러오는 중…</small>';
      try {
        const r = await call('messages', { guild: gid, channel: f.ch.value });
        msgs.innerHTML = r.messages.length ? r.messages.map((m, i) => `<div class="dp-msg" data-i="${i}">
          <div class="dp-mt">${esc(when(m.at))}${m.edited ? ' · 고침' : ''}<span class="dp-sp"></span><button class="btn sm" type="button" data-ed>고치기</button><button class="btn sm danger" type="button" data-del>지우기</button></div>
          ${m.content ? `<div class="dp-mc">${esc(m.content)}</div>` : ''}
          ${m.embed ? `<div class="dp-me2" style="--c:${color(m.embed.color)}">${m.embed.title ? `<b>${esc(m.embed.title)}</b>` : ''}${m.embed.description ? `<div>${esc(m.embed.description)}</div>` : ''}${m.embed.image ? `<img src="${esc(m.embed.image)}" alt="">` : ''}</div>` : ''}
          ${m.files.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">📎 ${esc(x.name)}</a>`).join(' ')}</div>`).join('') : '<small>최근 50개 중 봇이 보낸 메시지가 없어요.</small>';
        msgs.querySelectorAll('.dp-msg').forEach(row => {
          const m = r.messages[+row.dataset.i];
          row.querySelector('[data-ed]').onclick = () => setEdit(m);
          row.querySelector('[data-del]').onclick = async e => {
            if (!await confirmBox('이 메시지를 지울까요? 되돌릴 수 없어요.', '메시지 지우기', '지우기', '그만두기')) return;
            act(e.target, async () => { await call('delete_msg', { guild: gid, channel: f.ch.value, message: m.id }); if (editing && editing.id === m.id) setEdit(null); list(); });
          };
        });
      } catch (e) { msgs.innerHTML = `<small>⚠️ ${esc(e.message)}</small>`; }
    }
    f.ch.onchange = () => { try { localStorage.setItem(KEY + '_ch_' + gid, f.ch.value); } catch (e) {} list(); };
    el.querySelector('[data-list]').onclick = list;
    f.onsubmit = e => {
      e.preventDefault();
      const embed = f.useEmb.checked ? { title: f.etitle.value, description: f.desc.value, color: f.color.value, image: f.fileImg.checked && fileData ? '@file' : f.image.value.trim(), footer: f.footer.value } : null;
      const out = el.querySelector('.dp-result');
      act(el.querySelector('[data-go]'), async () => {
        if (editing) {
          await call('edit', { guild: gid, channel: f.ch.value, message: editing.id, content: f.content.value, embed });
          out.innerHTML = '✏️ 고쳤어요.'; setEdit(null);
        } else {
          if (!f.content.value.trim() && !embed && !fileData) throw new Error('보낼 내용이 없어요.');
          const r = await call('send', { guild: gid, channel: f.ch.value, content: f.content.value, embed, file: fileData || undefined });
          out.innerHTML = `✅ 보냈어요 · <a href="${esc(r.url)}" target="_blank" rel="noopener">디스코드에서 보기</a>`;
          f.content.value = ''; f.file.value = ''; fileData = null; el.querySelector('.dp-prev').innerHTML = '';
        }
        list();
      });
    };
    if (chans.length) list(); else msgs.innerHTML = '<small>내가 볼 수 있는 채팅 채널이 없어요.</small>';
  }

  /* 📈 통계 채널 */
  function stat(el, gid, d) {
    el.innerHTML = `<div class="dp-two wide">
      <div class="raised dp-card"><h4>📈 등록된 통계 채널 <small>덕질역 서버가 5분마다 이름을 바꿔요</small></h4>
        ${d.counters.length ? `<table class="dp-tbl"><thead><tr><th>지금 이름</th><th>종류</th><th>상태</th><th></th></tr></thead><tbody>${d.counters.map(c => `<tr data-id="${esc(c.channel_id)}">
          <td><b>${esc(c.last_name || c.template)}</b><br><small>${esc(c.template)}</small></td><td>${esc(KINDS[c.kind] || c.kind)}</td>
          <td>${c.last_error ? `<span class="dp-err">⚠️ ${esc(c.last_error)}</span>` : `<small>${c.last_at ? when(c.last_at) + ' 바꿈' : '기다리는 중'}</small>`}</td>
          <td class="dp-acts">${d.can.channels ? '<button class="btn sm" data-unreg>등록만 지우기</button><button class="btn sm danger" data-rm>채널도 지우기</button>' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">아직 없어요. 오른쪽에서 만들어 보세요.</p>'}
      </div>
      <form class="raised dp-card"><h4>＋ 새 통계 채널</h4>
        ${d.can.channels ? `<label class="dp-f">보여 줄 숫자<select class="input" name="kind">${Object.entries(KINDS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        <label class="dp-f">채널 이름 (<code>{n}</code> 자리에 숫자)<input class="input" name="tpl" maxlength="90"></label>
        <label class="dp-f">분류<select class="input" name="parent"><option value="">맨 위</option>${d.categories.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
        <p class="hint">들어갈 수 없는 음성 채널로 만들어요. 사람·봇 수는 S봇이 멤버 목록을 세요.</p>
        <button class="btn primary">만들기</button>` : '<p class="hint">\'채널 관리\' 권한이 있어야 만들 수 있어요.</p>'}
      </form></div>`;
    const f = el.querySelector('form');
    if (f.kind) {
      const fill = () => { f.tpl.value = TPL[f.kind.value]; }; fill(); f.kind.onchange = fill;
      f.onsubmit = e => { e.preventDefault(); act(f.querySelector('.primary'), async () => {
        if (!f.tpl.value.includes('{n}')) throw new Error('이름에 {n} 을 넣어 주세요.');
        const r = await call('stat_add', { guild: gid, kind: f.kind.value, template: f.tpl.value, parent: f.parent.value });
        await alertBox(`'${r.name}' 채널을 만들었어요.`, '통계 채널', '✅'); delete G[gid]; guildView(gid, 'stat');
      }); };
    }
    el.querySelectorAll('tr[data-id]').forEach(tr => {
      const go = async (btn, remove) => {
        if (!await confirmBox(remove ? '등록을 지우고 디스코드 채널도 지울까요?' : '등록만 지울까요? (채널은 남고 숫자가 더는 안 바뀌어요)', '통계 채널', '지우기', '그만두기')) return;
        act(btn, async () => { await call('stat_del', { guild: gid, channel: tr.dataset.id, remove }); delete G[gid]; guildView(gid, 'stat'); });
      };
      const a = tr.querySelector('[data-unreg]'), b = tr.querySelector('[data-rm]');
      if (a) a.onclick = () => go(a, false); if (b) b.onclick = () => go(b, true);
    });
  }

  /* ✅ 출석 */
  async function att(el, gid, d, by = 'total') {
    el.innerHTML = '<div class="dp-load">불러오는 중…</div>';
    let r; try { r = await call('attend', { guild: gid, by }); } catch (e) { el.innerHTML = `<p>⚠️ ${esc(e.message)}</p>`; return; }
    const s = r.settings || {};
    const chans = d.channels.filter(c => [0, 5, 2, 13].includes(c.type));
    el.innerHTML = `<div class="dp-two wide">
      <div class="raised dp-card"><h4>🏆 출석 순위 <span class="dp-seg"><button type="button" class="btn sm ${by === 'total' ? 'on' : ''}" data-by="total">누적</button><button type="button" class="btn sm ${by === 'streak' ? 'on' : ''}" data-by="streak">연속</button></span></h4>
        <p class="hint">출석한 사람 ${r.people}명 · 오늘 ${r.today.length}명 · 디스코드에서 <code>/출석</code> · <code>!출석</code></p>
        ${r.rows.length ? `<table class="dp-tbl"><thead><tr><th>#</th><th>이름</th><th>누적</th><th>연속</th><th>최고</th><th></th></tr></thead><tbody>${r.rows.map((x, i) => `<tr data-u="${esc(x.user_id)}" data-n="${esc(x.name)}">
          <td>${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td><td>${esc(x.name)}</td><td>${x.total}일</td><td>${x.streak ? '🔥' + x.streak : '-'}</td><td>${x.best}</td>
          <td><button class="btn sm danger" type="button" data-reset title="이 사람의 출석 기록 지우기">초기화</button></td></tr>`).join('')}</tbody></table>` : '<p class="hint">아직 출석한 사람이 없어요.</p>'}
        <h4>📅 오늘 출석 (${r.today.length})</h4><div class="dp-today">${r.today.map((x, i) => `<span><b>${i + 1}</b> ${esc(x.name)} <small>${new Date(x.at).toTimeString().slice(0, 5)}</small></span>`).join('') || '<small>아직 없어요.</small>'}</div>
      </div>
      <form class="raised dp-card"><h4>⚙️ 출석 설정</h4>
        <label class="dp-f">출석 채널<select class="input" name="ch"><option value="">어디서나</option>${chans.map(c => `<option value="${c.id}" ${s.attend_channel === c.id ? 'selected' : ''}>${CH_ICON[c.type] || '#'} ${esc(c.name)}</option>`).join('')}</select></label>
        <label class="dp-f">출석 인사 (비우면 기본)<textarea class="input" name="msg" rows="3" maxlength="300" placeholder="{user}님 출석! 오늘 {rank}번째 · 🔥{streak}일 연속">${esc(s.attend_msg || '')}</textarea></label>
        <p class="hint"><code>{user}</code> 이름 · <code>{rank}</code> 오늘 몇 번째 · <code>{streak}</code> 연속 · <code>{total}</code> 누적 · <code>{best}</code> 최고 연속</p>
        <div class="dp-row"><label class="dp-f grow">보상 역할 ${d.can.roles ? '' : '<small>(역할 관리 권한 필요)</small>'}<select class="input" name="rrole" ${d.can.roles ? '' : 'disabled'}><option value="">없음</option>${d.roles.filter(x => !x.managed && x.below).map(x => `<option value="${x.id}" ${s.attend_role === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
          <label class="dp-f">누적 며칠에<input class="input" type="number" name="at" min="1" max="3650" value="${s.attend_role_at || 7}" style="width:90px"></label></div>
        <p class="hint">누적 출석이 그 날수가 되면 S봇이 역할을 줘요 (S봇 역할보다 낮은 역할만 보여요).</p>
        <button class="btn primary">저장</button></form></div>`;
    el.querySelectorAll('[data-by]').forEach(b => b.onclick = () => att(el, gid, d, b.dataset.by));
    el.querySelectorAll('[data-reset]').forEach(b => b.onclick = async () => {
      const tr = b.closest('tr');
      if (!await confirmBox(`${tr.dataset.n}님의 출석 기록을 모두 지울까요?`, '출석 초기화', '지우기', '그만두기')) return;
      act(b, async () => { await call('attend_reset', { guild: gid, user: tr.dataset.u }); att(el, gid, d, by); });
    });
    const f = el.querySelector('form');
    f.onsubmit = e => { e.preventDefault(); act(f.querySelector('.primary'), async () => {
      const data = { attend_channel: f.ch.value, attend_msg: f.msg.value.trim() };
      if (d.can.roles) { data.attend_role = f.rrole.value; data.attend_role_at = +f.at.value || 7; }
      await call('settings', { guild: gid, data }); await alertBox('저장했어요.', '출석 설정', '✅');
    }); };
  }

  /* 👋 환영·작별 */
  function greet(el, gid, d) {
    const chans = d.channels.filter(c => [0, 5].includes(c.type));
    const u = S.user || {};
    const now = new Date(), fmt = t => `${t.getFullYear()}년 ${String(t.getMonth() + 1).padStart(2, '0')}월 ${String(t.getDate()).padStart(2, '0')}일 ${String(t.getHours()).padStart(2, '0')}시`;
    const form = kind => {
      const c = Object.assign({}, GREET[kind], (d.settings || {})[kind] || {});
      if (!c.text) c.text = GREET[kind].text;
      return `<form class="raised dp-card dp-greet" data-kind="${kind}"><h4>${GREET[kind].label} <small>${GREET[kind].when}</small>
          <label class="dp-chk dp-on"><input type="checkbox" name="on" ${c.on ? 'checked' : ''}> 켜기</label></h4>
        <label class="dp-f">보낼 채널<select class="input" name="channel"><option value="">고르기</option>${chans.map(x => `<option value="${x.id}" ${c.channel === x.id ? 'selected' : ''}># ${esc(x.name)}${x.parent ? ' · ' + esc(x.parent) : ''}</option>`).join('')}</select></label>
        <label class="dp-f">메시지<textarea class="input" name="text" rows="3" maxlength="1500">${esc(c.text)}</textarea></label>
        <p class="hint"><code>{mention}</code> 멘션 · <code>{name}</code> 이름 · <code>{username}</code> 아이디 이름 · <code>{id}</code> 번호 · <code>{server}</code> 서버 · <code>{count}</code> 인원 · <code>{created}</code> 디스코드 가입 · <code>{joined}</code> 서버 가입${kind === 'goodbye' ? ' · <code>{stay}</code> 머문 시간' : ''}</p>
        <label class="dp-chk"><input type="checkbox" name="card" ${c.card !== false ? 'checked' : ''}> 카드 그림 붙이기</label>
        <div class="dp-cardset">
          <div class="dp-themes">${Object.entries(THEMES).map(([k, t]) => `<label title="${t[0]}"><input type="radio" name="theme" value="${k}" ${c.theme === k ? 'checked' : ''}><i style="background:linear-gradient(${t[1]},${t[2]})"></i><small>${t[0]}</small></label>`).join('')}</div>
          <div class="dp-row"><label class="dp-f grow">카드 위 작은 글<input class="input" name="title" maxlength="40" value="${esc(c.title)}"></label>
            <label class="dp-f grow">이름 아래 글<input class="input" name="subtitle" maxlength="60" value="${esc(c.subtitle)}"></label></div>
          <label class="dp-f">맨 아래 띠 글 (비우면 없음)<input class="input" name="footer" maxlength="80" value="${esc(c.footer)}" placeholder="예) 즐거운 덕질 되세요!"></label>
          <label class="dp-f">배경 그림 주소 (선택, https://… · 그림이면 조금 어둡게)<input class="input" name="bg" maxlength="500" value="${esc(c.bg)}"></label>
          <div class="dp-gprev"></div>
        </div>
        <div class="dp-msgprev"></div>
        <div class="dp-row"><button class="btn primary">저장</button><small class="hint">시험: 디스코드에서 <code>/환영테스트</code> (나만 보임)</small></div>
      </form>`;
    };
    el.innerHTML = `<div class="dp-two">${form('welcome')}${form('goodbye')}</div>`;
    el.querySelectorAll('.dp-greet').forEach(f => {
      const kind = f.dataset.kind;
      const draw = () => {
        const t = THEMES[f.theme.value] || THEMES.sunset, bg = f.bg.value.trim();
        const rows = kind === 'welcome' ? [['아이디', u.id || '123456789012345678'], ['디스코드 가입', '2025년 03월 01일 12시'], ['서버 가입', fmt(now)]]
          : [['서버 가입일', '2026년 05월 03일 11시 08분'], ['디스코드 가입일', '2024년 02월 25일 23시 01분'], ['서버에서 보낸 시간', '219일']];
        const ink = bg ? '#fff' : t[3];
        f.querySelector('.dp-cardset').hidden = !f.card.checked;
        f.querySelector('.dp-gprev').innerHTML = `<div class="dp-gcard" style="--ink:${ink};background:${bg ? `linear-gradient(#0007,#0007),url('${esc(bg).replace(/'/g, '%27')}') center/cover` : `linear-gradient(${t[1]},${t[2]})`}">
          <div class="dp-gav" style="border-color:${t[4]}">${u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : '🙂'}</div>
          <div class="dp-gtx">${f.title.value ? `<small>${esc(f.title.value)}</small>` : ''}<b>${esc(u.name || '새 멤버')}님!</b>${f.subtitle.value ? `<small>${esc(f.subtitle.value)}</small>` : ''}
            ${rows.map(([k, v]) => `<span>${k} :  ${esc(v)}</span>`).join('')}</div>
          ${f.footer.value ? `<div class="dp-gft">${esc(f.footer.value)}</div>` : ''}</div>`;
        const txt = f.text.value.replace(/\{(\w+)\}/g, (m, k) => ({ mention: '\u0001', name: u.name || '새 멤버', username: u.name || 'member', id: u.id || '123456789012345678', server: d.guild.name, count: d.guild.members || 0, created: '2025년 03월 01일 12시 00분', joined: fmt(now) + ' 00분', stay: '219일' })[k] ?? m);
        f.querySelector('.dp-msgprev').innerHTML = `<div class="dp-dmsg"><span class="dp-dav">🤖</span><div><b>S봇 <em class="dp-bot">앱</em></b><div class="dp-mc">${esc(txt).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\u0001/g, `<span class="dp-ment">@${esc(u.name || '새 멤버')}</span>`)}</div></div></div>`;
      };
      f.addEventListener('input', draw); f.addEventListener('change', draw); draw();
      f.onsubmit = e => { e.preventDefault(); act(f.querySelector('.primary'), async () => {
        const v = { on: f.on.checked, channel: f.channel.value, text: f.text.value, card: f.card.checked, theme: f.theme.value, bg: f.bg.value.trim(), title: f.title.value, subtitle: f.subtitle.value, footer: f.footer.value };
        if (v.on && !v.channel) throw new Error('보낼 채널을 골라 주세요.');
        if (v.bg && !/^https:\/\//.test(v.bg)) throw new Error('배경 그림 주소는 https:// 로 시작해야 해요.');
        const r = await call('settings', { guild: gid, data: { [kind]: v } });
        d.settings = r.settings;
        await alertBox(`${GREET[kind].label} 설정을 저장했어요. 1분 안에 S봇에 반영돼요.`, '환영·작별', '✅');
      }); };
    });
  }

  /* 📺 영상 알림 (유튜브 새 영상 → 디스코드 채널, 서버가 5분마다 확인) */
  const YT_DEF = '{mention}\n📺 **{channel}** 채널에 새 영상이 올라왔어요!\n**{title}**\n{url}';
  async function yt(el, gid, d) {
    el.innerHTML = '<div class="dp-load">불러오는 중…</div>';
    let subs; try { subs = (await call('yt_list', { guild: gid })).subs; } catch (e) { el.innerHTML = `<p>⚠️ ${esc(e.message)}</p>`; return; }
    const chans = d.channels.filter(c => [0, 5].includes(c.type));
    const chName = id => { const c = d.channels.find(x => x.id === id); return c ? '#' + c.name : '(없는 채널)'; };
    const roleName = r => r === 'everyone' ? '@everyone' : r ? '@' + ((d.roles.find(x => x.id === r) || {}).name || '역할') : '';
    const chOpts = sel => chans.map(c => `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}># ${esc(c.name)}${c.parent ? ' · ' + esc(c.parent) : ''}${c.send ? '' : ' (나는 못 씀)'}</option>`).join('');
    const roleOpts = sel => `<option value="">멘션 없음</option><option value="everyone" ${sel === 'everyone' ? 'selected' : ''}>@everyone</option>${d.roles.filter(r => !r.managed).map(r => `<option value="${r.id}" ${sel === r.id ? 'selected' : ''}>@${esc(r.name)}</option>`).join('')}`;
    const fields = (v = {}) => `
      <label class="dp-f">알림 보낼 채널<select class="input" name="channel"><option value="">고르기</option>${chOpts(v.channel_id)}</select></label>
      <label class="dp-f">멘션<select class="input" name="role">${roleOpts(v.role_id || '')}</select></label>
      <label class="dp-chk"><input type="checkbox" name="shorts" ${v.shorts === false ? '' : 'checked'}> 쇼츠도 알리기</label>
      <label class="dp-f">메시지<textarea class="input" name="message" rows="4" maxlength="1500">${esc(v.message || YT_DEF)}</textarea></label>
      <p class="hint"><code>{mention}</code> 멘션 · <code>{channel}</code> 유튜브 채널 이름 · <code>{title}</code> 영상 제목 · <code>{url}</code> 영상 주소 (주소가 있으면 디스코드가 영상 미리 보기를 붙여요)</p>
      <div class="dp-msgprev"></div>`;
    const prev = f => {
      const role = f.role.value, m = role === 'everyone' ? '@everyone' : role ? roleName(role) : '';
      const t = (f.message.value || YT_DEF).replace(/\{(\w+)\}/g, (x, k) => ({ mention: m ? '\u0001' : '', channel: '덕질역 채널', title: '[예시] 신형 전동차 첫 운행 탑승기', url: 'https://www.youtube.com/watch?v=xxxxxxxxxxx' })[k] ?? x).trim();
      f.querySelector('.dp-msgprev').innerHTML = `<div class="dp-dmsg"><span class="dp-dav">🤖</span><div><b>S봇 <em class="dp-bot">앱</em></b><div class="dp-mc">${esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\u0001/g, `<span class="dp-ment">${esc(m)}</span>`)}</div></div></div>`;
    };
    const values = f => ({ channel: f.channel.value, role: f.role.value, shorts: f.shorts.checked, message: f.message.value });
    el.innerHTML = `<div class="dp-two wide">
      <div class="raised dp-card"><h4>📺 등록한 유튜브 채널 <small>${subs.length}/30 · 5분마다 새 영상 확인</small></h4>
        ${subs.length ? `<div class="dp-yts">${subs.map(x => `<div class="dp-yt" data-id="${x.id}">
          ${x.yt_thumb ? `<img src="${esc(x.yt_thumb)}" alt="" loading="lazy">` : '<span class="dp-ytic">▶</span>'}
          <div class="dp-mi"><b><a href="https://www.youtube.com/channel/${esc(x.yt_id)}" target="_blank" rel="noopener">${esc(x.yt_name || x.yt_id)}</a></b>
            <small>→ ${esc(chName(x.channel_id))}${x.role_id ? ' · ' + esc(roleName(x.role_id)) : ''}${x.shorts === false ? ' · 쇼츠 빼고' : ''}</small>
            <small>${x.last_error ? `<span class="dp-err">⚠️ ${esc(x.last_error)}</span>` : x.last_at ? `마지막 알림 ${esc(when(x.last_at))} · ${esc(x.last_title || '')}` : x.checked_at ? `확인 ${esc(when(x.checked_at))} · 새 영상 기다리는 중` : '첫 확인을 기다리는 중'}</small></div>
          <div class="dp-acts"><button class="btn sm" type="button" data-test title="가장 최근 영상으로 지금 한 번 보내 보기">▶ 시험</button><button class="btn sm" type="button" data-edit>고치기</button><button class="btn sm danger" type="button" data-del>지우기</button></div></div>`).join('')}</div>`
          : '<p class="hint">아직 없어요. 오른쪽에 유튜브 채널 주소를 넣어 등록해 보세요.</p>'}
      </div>
      <form class="raised dp-card dp-ytadd"><h4>＋ 유튜브 채널 등록</h4>
        <label class="dp-f">유튜브 채널 주소 (한 줄에 하나 · 한 번에 10개까지)<textarea class="input" name="urls" rows="4" placeholder="https://www.youtube.com/@채널이름&#10;https://www.youtube.com/channel/UC…&#10;@다른채널"></textarea></label>
        ${fields()}
        <div class="dp-row"><button class="btn primary">등록</button><span class="dp-result"></span></div>
        <p class="hint">등록할 때 이미 올라와 있던 영상은 알리지 않고, 그 뒤에 올라온 영상부터 알려요. 유튜브 사정으로 몇 분 늦을 수 있어요.</p>
      </form></div>`;
    const f = el.querySelector('.dp-ytadd');
    f.addEventListener('input', () => prev(f)); f.addEventListener('change', () => prev(f)); prev(f);
    f.onsubmit = e => { e.preventDefault(); act(f.querySelector('.primary'), async () => {
      const urls = f.urls.value.split(/\n|,/).map(x => x.trim()).filter(Boolean);
      if (!urls.length) throw new Error('유튜브 채널 주소를 넣어 주세요.');
      if (urls.length > 10) throw new Error('한 번에 10개까지예요.');
      if (!f.channel.value) throw new Error('알림 보낼 채널을 골라 주세요.');
      const r = await call('yt_add', { guild: gid, urls, ...values(f) });
      const ok = r.results.filter(x => x.ok), bad = r.results.filter(x => !x.ok);
      await alertBox((ok.length ? `✅ 등록: ${ok.map(x => x.name).join(', ')}` : '') + (bad.length ? `${ok.length ? '\n' : ''}⚠️ 못 한 것:\n${bad.map(x => `${x.url} — ${x.error}`).join('\n')}` : ''), '영상 알림', ok.length ? '✅' : '⚠️');
      yt(el, gid, d);
    }); };
    el.querySelectorAll('.dp-yt').forEach(row => {
      const x = subs.find(s => String(s.id) === row.dataset.id);
      row.querySelector('[data-del]').onclick = async e => {
        if (!await confirmBox(`'${x.yt_name || x.yt_id}' 알림을 지울까요?`, '영상 알림', '지우기', '그만두기')) return;
        act(e.target, async () => { await call('yt_del', { guild: gid, id: x.id }); yt(el, gid, d); });
      };
      row.querySelector('[data-test]').onclick = async e => {
        if (!await confirmBox(`${chName(x.channel_id)} 채널에 '${x.yt_name || x.yt_id}'의 가장 최근 영상 알림을 지금 보낼까요?${x.role_id ? ' (멘션도 울려요)' : ''}`, '시험 보내기', '보내기', '그만두기')) return;
        act(e.target, async () => { const r = await call('yt_test', { guild: gid, id: x.id }); await alertBox(`보냈어요: ${r.title}`, '시험 보내기', '✅'); });
      };
      row.querySelector('[data-edit]').onclick = () => {
        const w = openWin({ title: `📺 ${x.yt_name || x.yt_id}`, width: 460, html: `<form class="dlg-body dp-card" style="display:block">${fields(x)}<div class="dlg-btns"><button class="btn primary">저장</button><button class="btn" type="button" data-c>그만두기</button></div></form>` });
        const wf = w.el.querySelector('form');
        wf.addEventListener('input', () => prev(wf)); wf.addEventListener('change', () => prev(wf)); prev(wf);
        wf.querySelector('[data-c]').onclick = () => w.close();
        wf.onsubmit = e => { e.preventDefault(); act(wf.querySelector('.primary'), async () => {
          if (!wf.channel.value) throw new Error('알림 보낼 채널을 골라 주세요.');
          await call('yt_edit', { guild: gid, id: x.id, ...values(wf) }); w.close(); yt(el, gid, d);
        }); };
      };
    });
  }

  /* 👥 멤버 */
  function mem(el, gid, d) {
    const can = d.can;
    el.innerHTML = `<div class="raised dp-card"><form class="dp-row dp-search"><input class="input grow" name="q" placeholder="이름·닉네임으로 찾기 (비우면 처음부터)"><button class="btn primary">찾기</button>
        ${can.ban ? '<button class="btn" type="button" data-bans>🚫 차단 목록</button>' : ''}</form>
      <div class="dp-mems"></div><div class="dp-more"></div></div>`;
    const f = el.querySelector('form'), listEl = el.querySelector('.dp-mems'), more = el.querySelector('.dp-more');
    const row = m => `<div class="dp-mem" data-id="${esc(m.id)}" data-n="${esc(m.name)}"><img src="${esc(m.avatar)}" alt="" loading="lazy">
      <div class="dp-mi"><b>${esc(m.name)}${m.bot ? ' <em class="dp-bot">BOT</em>' : ''}</b><small>@${esc(m.username)} · ${K.fmtShort(m.joined)} 들어옴${m.timeout ? ` · <span class="dp-err">🔇 ${esc(when(m.timeout))}까지 타임아웃</span>` : ''}</small>
        <div class="dp-roles sm">${m.roles.slice(0, 6).map(r => `<span style="--c:${color(r.color)}">${esc(r.name)}</span>`).join('')}${m.roles.length > 6 ? `<small>+${m.roles.length - 6}</small>` : ''}</div></div>
      <div class="dp-acts">${m.lower ? `${can.moderate ? (m.timeout ? '<button class="btn sm" data-op="untimeout">🔊 풀기</button>' : '<button class="btn sm" data-op="timeout">🔇 타임아웃</button>') : ''}${can.kick ? '<button class="btn sm danger" data-op="kick">👢 킥</button>' : ''}${can.ban ? '<button class="btn sm danger" data-op="ban">🚫 밴</button>' : ''}` : '<small class="dp-dim">손댈 수 없음</small>'}</div></div>`;
    let lastId = '0', q = '';
    async function load(append) {
      if (!append) { listEl.innerHTML = '<small>불러오는 중…</small>'; lastId = '0'; }
      try {
        const r = await call('members', { guild: gid, q, after: lastId });
        const html = r.members.map(row).join('');
        if (append) listEl.insertAdjacentHTML('beforeend', html); else listEl.innerHTML = html || '<small>찾는 멤버가 없어요.</small>';
        if (r.members.length) lastId = r.members[r.members.length - 1].id;
        more.innerHTML = !q && r.members.length === 100 ? '<button class="btn sm" type="button">더 보기</button>' : '';
        const mb = more.querySelector('button'); if (mb) mb.onclick = () => load(true);
        listEl.querySelectorAll('[data-op]').forEach(b => b.onclick = () => modDialog(b));
      } catch (e) { listEl.innerHTML = `<small>⚠️ ${esc(e.message)}</small>`; }
    }
    function modDialog(b) {
      const card = b.closest('.dp-mem'), op = b.dataset.op, name = card.dataset.n;
      if (op === 'untimeout') return act(b, async () => { await call('mod', { guild: gid, user: card.dataset.id, op }); load(); });
      const title = { timeout: '🔇 타임아웃', kick: '👢 내보내기(킥)', ban: '🚫 차단(밴)' }[op];
      const w = openWin({ title, width: 380, html: `<form class="dlg-body" style="display:block"><p><b>${esc(name)}</b>님을 ${{ timeout: '잠시 조용히 시킬까요?', kick: '서버에서 내보낼까요? (다시 들어올 수 있어요)', ban: '차단할까요? (다시 못 들어와요)' }[op]}</p>
        ${op === 'timeout' ? `<div class="field"><label>얼마나</label><select class="input" name="min">${[[5, '5분'], [10, '10분'], [60, '1시간'], [360, '6시간'], [1440, '1일'], [10080, '1주'], [40320, '28일']].map(([v, t]) => `<option value="${v}" ${v === 10 ? 'selected' : ''}>${t}</option>`).join('')}</select></div>` : ''}
        ${op === 'ban' ? `<div class="field"><label>최근 메시지 지우기</label><select class="input" name="days"><option value="0">안 지움</option><option value="1">1일</option><option value="7">7일</option></select></div>` : ''}
        <div class="field"><label>사유 (감사 로그에 남아요)</label><input class="input" name="reason" maxlength="200"></div>
        <div class="dlg-btns"><button class="btn ${op === 'timeout' ? 'primary' : 'danger'}">${title}</button><button class="btn" type="button" data-c>그만두기</button></div></form>` });
      const wf = w.el.querySelector('form');
      wf.querySelector('[data-c]').onclick = () => w.close();
      wf.onsubmit = e => { e.preventDefault(); act(wf.querySelector('button'), async () => {
        await call('mod', { guild: gid, user: card.dataset.id, op, reason: wf.reason.value, minutes: wf.min ? +wf.min.value : undefined, deleteDays: wf.days ? +wf.days.value : undefined });
        w.close(); load();
      }); };
    }
    f.onsubmit = e => { e.preventDefault(); q = f.q.value.trim(); load(); };
    const bb = el.querySelector('[data-bans]');
    if (bb) bb.onclick = () => act(bb, async () => {
      const r = await call('bans', { guild: gid });
      const w = openWin({ title: `🚫 차단 목록 (${r.bans.length})`, width: 460, html: `<div class="dp-bans">${r.bans.map(x => `<div class="dp-mem" data-id="${esc(x.id)}"><img src="${esc(x.avatar)}" alt=""><div class="dp-mi"><b>${esc(x.name)}</b><small>@${esc(x.username)}${x.reason ? ' · ' + esc(x.reason) : ''}</small></div><div class="dp-acts"><button class="btn sm" data-unban>풀기</button></div></div>`).join('') || '<p class="hint">차단한 사람이 없어요.</p>'}</div>` });
      w.el.querySelectorAll('[data-unban]').forEach(b => b.onclick = async () => {
        const card = b.closest('.dp-mem');
        if (!await confirmBox('차단을 풀까요?', '차단 풀기')) return;
        act(b, async () => { await call('mod', { guild: gid, user: card.dataset.id, op: 'unban' }); card.remove(); });
      });
    });
    load();
  }

  /* ---------- 📜 감사 로그 (S봇 주인만 — S봇이 들어가 있는 모든 서버) ---------- */
  const AT = { 1: '⚙️ 서버 설정 바꿈', 10: '➕ 채널 만듦', 11: '✏️ 채널 바꿈', 12: '🗑 채널 지움', 13: '🔐 채널 권한 추가', 14: '🔐 채널 권한 바꿈', 15: '🔐 채널 권한 지움',
    20: '👢 추방', 21: '🧹 멤버 정리', 22: '🚫 차단', 23: '✅ 차단 풀기', 24: '👤 멤버 바꿈', 25: '🏷 역할 주기·빼기', 26: '🔀 음성 채널 옮김', 27: '🔌 음성 연결 끊음', 28: '🤖 봇 추가',
    30: '➕ 역할 만듦', 31: '✏️ 역할 바꿈', 32: '🗑 역할 지움', 40: '✉️ 초대 만듦', 41: '✉️ 초대 바꿈', 42: '✉️ 초대 지움', 50: '🪝 웹후크 만듦', 51: '🪝 웹후크 바꿈', 52: '🪝 웹후크 지움',
    60: '😀 이모지 추가', 61: '😀 이모지 바꿈', 62: '😀 이모지 지움', 72: '🗑 메시지 지움', 73: '🗑 메시지 여러 개 지움', 74: '📌 고정', 75: '📌 고정 풂',
    80: '🔗 연동 추가', 81: '🔗 연동 바꿈', 82: '🔗 연동 지움', 83: '🎙 스테이지 시작', 84: '🎙 스테이지 바꿈', 85: '🎙 스테이지 끝', 90: '🏷 스티커 추가', 91: '🏷 스티커 바꿈', 92: '🏷 스티커 지움',
    100: '📅 이벤트 만듦', 101: '📅 이벤트 바꿈', 102: '📅 이벤트 지움', 110: '🧵 스레드 만듦', 111: '🧵 스레드 바꿈', 112: '🧵 스레드 지움', 121: '⌨️ 명령어 권한 바꿈',
    130: '🔈 사운드 추가', 131: '🔈 사운드 바꿈', 132: '🔈 사운드 지움', 140: '🛡 자동 관리 규칙 만듦', 141: '🛡 자동 관리 규칙 바꿈', 142: '🛡 자동 관리 규칙 지움', 143: '🛡 자동 관리: 메시지 막음', 144: '🛡 자동 관리: 알림', 145: '🛡 자동 관리: 타임아웃',
    150: '💰 수익화 요청', 151: '💰 약관 동의', 163: '🧭 온보딩 질문 만듦', 164: '🧭 온보딩 질문 바꿈', 165: '🧭 온보딩 질문 지움', 166: '🧭 온보딩 만듦', 167: '🧭 온보딩 바꿈',
    190: '🏠 서버 가이드 만듦', 191: '🏠 서버 가이드 바꿈', 192: '🔊 음성 채널 상태 바꿈', 193: '🔊 음성 채널 상태 지움' };
  const AK = { name: '이름', topic: '주제', nick: '별명', permissions: '권한', allow: '허용', deny: '거부', color: '색', hoist: '따로 표시', mentionable: '멘션 가능', position: '순서', nsfw: '연령 제한',
    rate_limit_per_user: '슬로우 모드(초)', bitrate: '비트레이트', user_limit: '인원 제한', parent_id: '카테고리', type: '종류', code: '코드', max_uses: '최대 사용', max_age: '유효 시간(초)', temporary: '임시',
    channel_id: '채널', inviter_id: '만든 사람', uses: '사용 횟수', deaf: '스피커 끔', mute: '마이크 끔', communication_disabled_until: '타임아웃 끝', avatar_hash: '아바타', icon_hash: '아이콘',
    description: '설명', owner_id: '주인', verification_level: '보안 수준', explicit_content_filter: '유해 콘텐츠 필터', afk_channel_id: '잠수 채널', afk_timeout: '잠수 시간', system_channel_id: '시스템 채널',
    vanity_url_code: '맞춤 초대 주소', archived: '보관', locked: '잠금', auto_archive_duration: '자동 보관(분)', default_auto_archive_duration: '기본 자동 보관(분)', flags: '플래그', status: '상태', id: 'ID', unicode_emoji: '이모지', tags: '태그' };
  const PN = [[0, '초대 만들기'], [1, '추방'], [2, '차단'], [3, '관리자'], [4, '채널 관리'], [5, '서버 관리'], [6, '반응 추가'], [7, '감사 로그 보기'], [10, '채널 보기'], [11, '메시지 보내기'], [13, '메시지 관리'],
    [14, '링크 첨부'], [15, '파일 첨부'], [16, '기록 보기'], [17, '@everyone 멘션'], [18, '외부 이모지'], [20, '연결'], [21, '말하기'], [22, '마이크 끄기'], [23, '스피커 끄기'], [24, '멤버 옮기기'],
    [26, '별명 바꾸기'], [27, '별명 관리'], [28, '역할 관리'], [29, '웹후크 관리'], [30, '이모지 관리'], [31, '앱 명령어'], [34, '스레드 관리'], [35, '공개 스레드'], [36, '비공개 스레드'], [38, '스레드에서 보내기'], [40, '타임아웃']];
  const permDiff = (o, n) => {
    const a = BigInt(o || 0), b = BigInt(n || 0), add = [], del = [];
    for (const [bit, t] of PN) { const m = 1n << BigInt(bit); if (b & m && !(a & m)) add.push(t); if (a & m && !(b & m)) del.push(t); }
    return [add.length ? `<span class="dp-add">+ ${esc(add.join(', '))}</span>` : '', del.length ? `<span class="dp-del">− ${esc(del.join(', '))}</span>` : ''].filter(Boolean).join(' ') || '(같음)';
  };
  let AU = { guilds: null, gid: '', type: '', user: '', users: {}, names: {}, last: '' };

  async function auditView(gid) {
    X.setAddr('', '감사 로그 · 디스코드 관리');
    if (S.owner === undefined) { try { const me = await call('me'); S.owner = !!me.owner; save(); } catch (e) {} }
    const page = `<h2 class="page-title">📜 감사 로그</h2>${head()}`;
    if (!S.owner) { box().innerHTML = `<div class="dp-page">${page}<p class="hint">S봇 주인만 볼 수 있어요.</p><a class="btn sm" href="#/discord">← 서버 목록</a></div>`; bindHead(); return; }
    box().innerHTML = `<div class="dp-page">${page}<div class="dp-load">S봇이 들어가 있는 서버를 불러오는 중…</div></div>`; bindHead();
    try { if (!AU.guilds) AU.guilds = (await call('audit_guilds')).guilds; }
    catch (e) { box().querySelector('.dp-load').innerHTML = `⚠️ ${esc(e.message)}`; return; }
    if (!gid && AU.guilds.length) gid = (AU.guilds.find(g => g.audit) || AU.guilds[0]).id;
    if (gid !== AU.gid) AU = { ...AU, gid, type: '', user: '', users: {}, names: {} };
    const g = AU.guilds.find(x => x.id === gid);
    box().querySelector('.dp-page').innerHTML = `${page}
      <p class="hint">🔒 S봇 주인만 보여요 · S봇이 들어가 있는 서버 ${AU.guilds.length}곳 · 최근 기록부터 (디스코드는 45일까지 보관)</p>
      <div class="dp-aguilds">${AU.guilds.map(x => `<a class="dp-ag raised ${x.id === gid ? 'on' : ''} ${x.audit ? '' : 'off'}" href="#/discord/audit/${esc(x.id)}" title="${x.audit ? '' : 'S봇에 감사 로그 보기 권한이 없어요'}">${x.icon ? `<img src="${esc(x.icon)}" alt="">` : `<span class="dp-gi">${esc((x.name || '?').slice(0, 1))}</span>`}<span><b>${esc(x.name)}</b><small>👥 ${(x.members || 0).toLocaleString()}${x.audit ? '' : ' · 🔒 권한 없음'}</small></span></a>`).join('')}</div>
      ${g ? `<div class="raised dp-card"><form class="dp-row dp-afilter">
          <select class="input" name="type"><option value="">모든 종류</option>${Object.entries(AT).map(([k, v]) => `<option value="${k}" ${String(AU.type) === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <select class="input" name="user"><option value="">모든 사람</option></select>
          <button class="btn primary">보기</button><button class="btn" type="button" data-r title="새로 불러오기">🔄</button></form>
        <div class="dp-alog"></div><div class="dp-more"></div></div>` : '<p class="hint">S봇이 들어가 있는 서버가 없어요.</p>'}`;
    bindHead();
    if (!g) return;
    const f = box().querySelector('.dp-afilter'), logEl = box().querySelector('.dp-alog'), more = box().querySelector('.dp-more');
    const fillUsers = () => {
      f.user.innerHTML = '<option value="">모든 사람</option>' + Object.entries(AU.users).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, u]) => `<option value="${esc(id)}" ${AU.user === id ? 'selected' : ''}>${esc(u.name)}${u.bot ? ' 🤖' : ''} (@${esc(u.username)})</option>`).join('');
    };
    const who = id => { const u = AU.users[id]; return u ? `<span class="dp-au"><img src="${esc(u.avatar)}" alt="">${esc(u.name)}${u.bot ? ' <em class="dp-bot">BOT</em>' : ''}</span>` : id ? `<code>${esc(id)}</code>` : ''; };
    const nameOf = id => AU.users[id] ? who(id) : AU.names[id] ? esc(AU.names[id]) : id ? `<code>${esc(id)}</code>` : '';
    const val = (k, v) => {
      if (v === undefined || v === null || v === '') return '<i>없음</i>';
      if (typeof v === 'boolean') return v ? '켬' : '끔';
      if (k === 'communication_disabled_until') return esc(when(v));
      if (/(_id|^id)$/.test(k) && typeof v === 'string') return nameOf(v);
      if (k === 'color' && typeof v === 'number') return v ? `<span class="dp-sw" style="background:${color(v)}"></span>${color(v)}` : '기본색';
      if (Array.isArray(v)) return v.map(x => x && x.name ? esc(x.name) : esc(JSON.stringify(x))).join(', ').slice(0, 300) || '<i>없음</i>';
      if (typeof v === 'object') return `<code>${esc(JSON.stringify(v).slice(0, 200))}</code>`;
      return esc(String(v).slice(0, 300));
    };
    const change = c => {
      const k = c.key;
      if (k === '$add' || k === '$remove') return `<li class="${k === '$add' ? 'dp-add' : 'dp-del'}">${k === '$add' ? '+ 역할' : '− 역할'} ${(c.new_value || []).map(r => esc(r.name)).join(', ')}</li>`;
      if (['permissions', 'allow', 'deny'].includes(k)) return `<li><b>${AK[k]}</b> ${permDiff(c.old_value, c.new_value)}</li>`;
      const has0 = 'old_value' in c, has1 = 'new_value' in c;
      return `<li><b>${esc(AK[k] || k)}</b> ${has0 ? val(k, c.old_value) : ''}${has0 && has1 ? ' → ' : ''}${has1 ? val(k, c.new_value) : ''}</li>`;
    };
    const opts = o => {
      if (!o) return '';
      const a = [];
      if (o.channel_id) a.push('채널 ' + nameOf(o.channel_id));
      if (o.count) a.push(`${esc(o.count)}개`);
      if (o.members_removed) a.push(`${esc(o.members_removed)}명 정리 (${esc(o.delete_member_days)}일 안 들어온)`);
      if (o.role_name) a.push('역할 ' + esc(o.role_name));
      if (o.type !== undefined && o.id) a.push((o.type === '0' || o.type === 0 ? '역할 ' : '멤버 ') + nameOf(o.id));
      if (o.auto_moderation_rule_name) a.push('규칙 ' + esc(o.auto_moderation_rule_name));
      if (o.status) a.push('상태 ' + esc(o.status));
      return a.length ? `<div class="dp-aopt">${a.join(' · ')}</div>` : '';
    };
    const row = e => `<div class="dp-aent"><div class="dp-ahead"><b class="dp-atype">${esc(AT[e.type] || '기타 (' + e.type + ')')}</b>${who(e.user)}${e.target && e.type !== 1 ? ` <span class="dp-dim">→</span> ${nameOf(e.target)}` : ''}<span class="dp-sp"></span><small class="dp-dim" title="${esc(e.at)}">${esc(when(e.at))}</small></div>
      ${opts(e.options)}${e.changes.length ? `<ul class="dp-achg">${e.changes.slice(0, 30).map(change).join('')}</ul>` : ''}${e.reason ? `<div class="dp-areason">💬 ${esc(e.reason)}</div>` : ''}</div>`;
    async function load(append) {
      if (!append) { logEl.innerHTML = '<small>불러오는 중…</small>'; AU.last = ''; }
      more.innerHTML = '';
      try {
        const r = await call('audit', { guild: gid, type: AU.type, user: AU.user, before: append ? AU.last : '', limit: 50 });
        Object.assign(AU.users, r.users); Object.assign(AU.names, r.names); fillUsers();
        const html = r.entries.map(row).join('');
        if (append) logEl.insertAdjacentHTML('beforeend', html); else logEl.innerHTML = html || '<p class="hint">기록이 없어요.</p>';
        if (r.entries.length) AU.last = r.entries[r.entries.length - 1].id;
        if (r.entries.length === 50) { more.innerHTML = '<button class="btn sm" type="button">더 보기</button>'; more.querySelector('button').onclick = () => load(true); }
      } catch (e) { if (append) more.innerHTML = `<small>⚠️ ${esc(e.message)}</small>`; else logEl.innerHTML = `<small>⚠️ ${esc(e.message)}</small>`; }
    }
    f.onsubmit = e => { e.preventDefault(); AU.type = f.type.value; AU.user = f.user.value; load(); };
    f.querySelector('[data-r]').onclick = () => load();
    load();
  }

  /* ---------- 진입 ---------- */
  async function view(gid, tab) {
    if (!S.token) return loginView();
    if (!gid) return homeView();
    if (gid === 'audit') return auditView(tab);
    return guildView(gid, tab);
  }
  window.DPanel = { init(x) { X = x; }, view };
})();
