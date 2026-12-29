/* 덕톡 — 디스코드 서버 복제 (역할·카테고리·채널·주제·슬로우 모드·채널 권한)
   가져오는 곳 두 가지:
   ① 디스코드 서버 템플릿 링크 (discord.new/코드) — 서버 설정 → 서버 템플릿에서 만든 링크, 로그인 없이
   ② S봇이 들어간 서버 — 디스코드에서 /otp 로 받은 6자리 (덕질역 디스코드 관리 패널과 같은 로그인 localStorage 'deokjil_dpanel')
   서버 함수 supabase/functions/talk-discord → 여기서 덕톡 권한으로 바꿔 tk_server_import(v60) 한 번에 만듦.
   메시지·멤버·이모지는 가져오지 않음. */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, $ = TK.$, $$ = TK.$$, esc = TK.esc;
  const rpc = TK.rpc, toast = TK.toast, fail = TK.fail;
  const C = window.SITE_CONFIG || {};
  const PKEY = 'deokjil_dpanel';

  // 디스코드 권한 비트 → 덕톡 권한 비트
  const MAP = [[0, 128], [1, 32], [2, 64], [3, 512], [4, 8], [5, 256], [6, 4096], [9, 262144], [10, 1], [11, 2], [13, 4], [15, 2048],
    [17, 1024], [20, 8192], [21, 16384], [26, 32768], [27, 65536], [28, 16], [40, 131072]];
  function perms(str) {
    let d; try { d = BigInt(str || '0'); } catch (e) { return 0; }
    let p = 0; for (const [b, t] of MAP) if (d & (1n << BigInt(b))) p |= t;
    return p;
  }
  // 디스코드 채널 종류 → 덕톡 (스테이지=음성, 포럼·미디어=글 채널)
  const KIND = { 0: 'text', 2: 'voice', 4: 'category', 5: 'announce', 13: 'voice', 15: 'text', 16: 'text' };
  const ICON = { text: '#', voice: '🔊', announce: '📢', category: '📁' };
  const isVoice = t => t === 2 || t === 13;
  const hex = n => n ? '#' + Number(n).toString(16).padStart(6, '0').slice(-6) : null;

  async function call(action, body = {}) {
    if (!C.supabaseUrl) throw new Error('서버에 연결할 수 없어요.');
    let pan = {}; try { pan = JSON.parse(localStorage.getItem(PKEY) || '{}') || {}; } catch (e) { }
    let r;
    try {
      r = await fetch(C.supabaseUrl.replace(/\/$/, '') + '/functions/v1/talk-discord', { method: 'POST', body: JSON.stringify({ action, ...body }),
        headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey, 'Content-Type': 'application/json', 'x-panel-token': pan.token || '' } });
    } catch (e) { throw new Error('서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && action !== 'login') { localStorage.removeItem(PKEY); const e = new Error(j.error || '로그인이 끝났어요.'); e.auth = true; throw e; }
    if (!r.ok || j.error) throw new Error(j.error || `서버 오류 (${r.status})`);
    return j;
  }

  /* 디스코드 구조 → tk_server_import 자료 */
  function convert(d, opt) {
    const ev = d.roles.find(r => r.id === d.everyone_id);
    const roles = opt.roles ? d.roles.filter(r => r.id !== d.everyone_id).sort((a, b) => b.position - a.position).slice(0, 249) : [];
    const rk = new Set(roles.map(r => r.id));
    const chs = d.channels.filter(c => KIND[c.type]);
    const cats = chs.filter(c => c.type === 4).sort((a, b) => a.position - b.position);
    const catIds = new Set(cats.map(c => c.id));
    const ord = (a, b) => (isVoice(a.type) - isVoice(b.type)) || a.position - b.position;
    const top = chs.filter(c => c.type !== 4 && !catIds.has(c.parent_id)).sort(ord);
    const list = [...top];
    for (const cat of cats) list.push(cat, ...chs.filter(c => c.type !== 4 && c.parent_id === cat.id).sort(ord));
    const ow = c => !opt.perms ? [] : c.ow.map(o => ({ r: o.id === d.everyone_id ? '@e' : o.id, a: perms(o.allow), d: perms(o.deny) })).filter(o => (o.r === '@e' || rk.has(o.r)) && (o.a || o.d));
    return {
      name: opt.name || d.name, description: d.description, icon: opt.icon || null,
      everyone: ev ? perms(ev.permissions) : undefined,
      roles: roles.map(r => ({ k: r.id, name: r.name, color: hex(r.color), perms: perms(r.permissions), hoist: r.hoist, mentionable: r.mentionable })),
      channels: list.slice(0, 500).map(c => ({ k: c.id, kind: KIND[c.type], name: c.name, topic: c.topic, parent: c.type === 4 ? null : c.parent_id, slowmode: c.slowmode, nsfw: c.nsfw, ow: ow(c), forum: c.type === 15 || c.type === 16 })),
      system: d.system_channel_id
    };
  }

  /* 디스코드 서버 아이콘을 덕톡 저장소로 옮김 (안 되면 아이콘 없이) */
  async function copyIcon(url) {
    if (!url) return null;
    try {
      const r = await fetch(url); if (!r.ok) return null;
      const b = await r.blob(); if (!/^image\//.test(b.type) || b.size > 5e6) return null;
      const f = new File([b], 'icon.png', { type: b.type });
      return (await TK.upload(f)).url;
    } catch (e) { return null; }
  }

  TK.importDiscord = () => {
    const m = TK.modal({ title: '디스코드 서버 가져오기', cls: 'imp', html: `<p class="muted" style="margin-top:0">디스코드 서버의 <b>역할·카테고리·채널·채널 권한</b>을 그대로 덕톡 서버로 복제해요. 메시지·멤버·이모지는 옮겨지지 않아요.</p>
      <div class="imp-tabs"><button data-t="tpl" class="on">🔗 템플릿 링크</button><button data-t="bot">🤖 S봇으로 가져오기</button></div>
      <div id="impBody"></div>`, foot: '<button class="b ghost" data-n>닫기</button>' });
    $('[data-n]', m.el).onclick = m.close;
    const body = $('#impBody', m.el);
    const tab = t => { $$('.imp-tabs button', m.el).forEach(b => b.classList.toggle('on', b.dataset.t === t)); (t === 'tpl' ? tplView : botView)(); };
    $$('.imp-tabs button', m.el).forEach(b => b.onclick = () => tab(b.dataset.t));

    function tplView() {
      body.innerHTML = `<ol class="imp-how"><li>디스코드에서 복제할 서버의 <b>서버 설정 → 서버 템플릿</b>으로 가요.</li><li><b>템플릿 만들기</b>(이미 있으면 <b>동기화</b>) 후 링크를 복사해요.</li><li>아래에 붙여 넣으면 끝!</li></ol>
        <label class="lbl">템플릿 링크</label><div class="row"><input class="in" id="impCode" placeholder="https://discord.new/AbCdEfGh" autocapitalize="off" spellcheck="false"><button class="b" id="impGo">불러오기</button></div><div class="err" id="impErr"></div>
        <div class="hint">템플릿은 그 서버에서 '서버 관리' 권한이 있는 사람이 만들 수 있어요.</div>`;
      const go = async () => { const v = $('#impCode').value.trim(); if (!v) return; const btn = $('#impGo'); btn.disabled = true; $('#impErr').textContent = '';
        try { preview(await call('template', { code: v })); } catch (e) { $('#impErr').textContent = '⚠ ' + e.message; } finally { if (btn.isConnected) btn.disabled = false; } };
      $('#impGo').onclick = go; $('#impCode').onkeydown = e => e.key === 'Enter' && go();
    }

    async function botView() {
      body.innerHTML = '<div class="muted" style="padding:16px 0">불러오는 중…</div>';
      let pan = {}; try { pan = JSON.parse(localStorage.getItem(PKEY) || '{}') || {}; } catch (e) { }
      if (pan.token) {
        try { const r = await call('guilds'); return guildList(r); } catch (e) { if (!e.auth) { body.innerHTML = `<div class="err">⚠ ${esc(e.message)}</div>`; return; } }
      }
      body.innerHTML = `<ol class="imp-how"><li>복제할 서버(S봇이 들어가 있는 서버)에서 <b>/otp</b> 를 입력하거나 S봇에게 DM으로 <b>!otp</b>를 보내요.</li><li>받은 6자리 번호를 아래에 넣어요. (5분 안에, 한 번만)</li></ol>
        <label class="lbl">인증번호</label><div class="row"><input class="in" id="impOtp" inputmode="numeric" maxlength="6" placeholder="123456" style="letter-spacing:4px;font-size:18px"><button class="b" id="impLogin">확인</button></div><div class="err" id="impErr"></div>
        <div class="hint">'서버 관리' 권한이 있는 서버만 보여요. 덕질역 디스코드 관리 패널과 같은 로그인이에요(24시간).</div>`;
      const go = async () => { const code = $('#impOtp').value.replace(/\D/g, ''); if (code.length !== 6) return $('#impErr').textContent = '⚠ 6자리를 넣어 주세요.';
        try { const r = await call('login', { code }); localStorage.setItem(PKEY, JSON.stringify({ token: r.token, user: r.user, guilds: r.guilds })); guildList(r); } catch (e) { $('#impErr').textContent = '⚠ ' + e.message; } };
      $('#impLogin').onclick = go; $('#impOtp').onkeydown = e => e.key === 'Enter' && go();
    }

    function guildList(r) {
      const gs = r.guilds || [];
      body.innerHTML = `<div class="muted" style="margin-bottom:8px">${esc((r.user || {}).name || '')}님이 관리하는 서버 — 복제할 서버를 골라요.</div>
        <div class="imp-gl">${gs.map(g => `<button class="imp-g" data-g="${esc(g.id)}">${g.icon ? `<img src="${esc(/^https:/.test(g.icon) ? g.icon : `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64`)}" alt="">` : `<span class="ph">${esc((g.name || '?').slice(0, 2))}</span>`}<b>${esc(g.name)}</b></button>`).join('') || '<div class="muted">서버가 없어요.</div>'}</div>
        <div class="err" id="impErr"></div><button class="b ghost sm" id="impOut" style="margin-top:10px">다른 계정으로</button>`;
      $('#impOut').onclick = () => { localStorage.removeItem(PKEY); botView(); };
      $$('[data-g]', body).forEach(b => b.onclick = async () => { $$('[data-g]', body).forEach(x => x.disabled = true); b.classList.add('ld');
        try { preview(await call('export', { guild: b.dataset.g })); } catch (e) { $('#impErr').textContent = '⚠ ' + e.message; $$('[data-g]', body).forEach(x => x.disabled = false); b.classList.remove('ld'); } });
    }

    function preview(d) {
      $('.imp-tabs', m.el).style.display = 'none';
      const roles = d.roles.filter(r => r.id !== d.everyone_id).sort((a, b) => b.position - a.position);
      const conv = convert(d, { roles: true, perms: true });
      const cats = conv.channels.filter(c => c.kind === 'category').length, chs = conv.channels.length - cats;
      const skipped = d.channels.filter(c => !KIND[c.type]).length;
      const priv = conv.channels.filter(c => c.ow.some(o => o.r === '@e' && (o.d & 1))).length;
      body.innerHTML = `<div class="imp-sum"><div class="imp-ic">${d.icon ? `<img src="${esc(d.icon)}" alt="">` : '🛰️'}</div><div style="min-width:0;flex:1"><label class="lbl" style="margin-top:0">덕톡 서버 이름</label><input class="in" id="impName" maxlength="100" value="${esc(d.name)}"></div></div>
        <div class="imp-st"><span>👑 역할 <b>${roles.length}</b></span><span>📁 카테고리 <b>${cats}</b></span><span># 채널 <b>${chs}</b></span>${priv ? `<span>🔒 비공개 <b>${priv}</b></span>` : ''}</div>
        <label class="ck-row"><input type="checkbox" id="impRoles" checked> 역할 가져오기 <small class="muted">(이름·색·권한·따로 보이기)</small></label>
        <label class="ck-row"><input type="checkbox" id="impPerms" checked> 채널 권한 가져오기 <small class="muted">(비공개 채널·역할별 허용/거부)</small></label>
        <div class="imp-cols"><div><div class="lbl">채널</div><div class="imp-tree">${conv.channels.map(c => `<div class="${c.kind === 'category' ? 'cat' : 'ch'}">${c.kind === 'category' ? esc(c.name) : `<span class="i">${ICON[c.kind]}</span>${esc(c.name)}${c.ow.some(o => o.r === '@e' && (o.d & 1)) ? ' 🔒' : ''}${c.forum ? ' <small class="muted">(포럼 → 글 채널)</small>' : ''}`}</div>`).join('')}</div></div>
          <div><div class="lbl">역할</div><div class="imp-roles">${roles.slice(0, 80).map(r => `<span class="imp-r"><i style="background:${hex(r.color) || 'var(--ink3)'}"></i>${esc(r.name)}</span>`).join('') || '<span class="muted">없음</span>'}${roles.length > 80 ? `<span class="muted">외 ${roles.length - 80}개</span>` : ''}</div></div></div>
        ${skipped ? `<div class="hint">덕톡에 없는 채널 종류 ${skipped}개는 빼고 가져와요.</div>` : ''}
        <div class="hint">서버 주인은 내가 돼요. 다 만든 뒤 초대 링크로 사람들을 불러 주세요!</div><div class="err" id="impErr"></div>`;
      m.foot.innerHTML = '<button class="b ghost" data-back>← 다시 고르기</button><button class="b" data-mk>덕톡에 만들기</button>';
      $('[data-back]', m.el).onclick = () => { $('.imp-tabs', m.el).style.display = ''; m.foot.innerHTML = '<button class="b ghost" data-n>닫기</button>'; $('[data-n]', m.el).onclick = m.close; tab(d.src === 'guild' ? 'bot' : 'tpl'); };
      $('[data-mk]', m.el).onclick = async e => {
        const btn = e.target; btn.disabled = true; btn.textContent = '만드는 중…';
        try {
          const icon = d.icon ? await copyIcon(d.icon) : null;
          const p = convert(d, { roles: $('#impRoles').checked, perms: $('#impPerms').checked, name: $('#impName').value.trim(), icon });
          p.channels.forEach(c => delete c.forum);
          const sid = await rpc('tk_server_import', { p });
          await TK.addServer(sid);
          m.close(); toast(`'${p.name}' 서버를 만들었어요! 🎉`); TK.go('#/s/' + sid);
        } catch (x) { $('#impErr').textContent = '⚠ ' + TK.cleanErr(x); btn.disabled = false; btn.textContent = '덕톡에 만들기'; }
      };
    }
    tplView();
  };
  TK._importConvert = convert;
})();
