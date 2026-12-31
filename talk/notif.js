/* 덕톡 🔕 알림 설정 · 📱 푸시 · 📲 앱(PWA) 설치 (v66)
   알림 단계: 채널 → 부모(스레드·글→채널, 채널→카테고리) → 서버 순으로 처음 정한 값. 음소거 중이면 none. 기본은 개인 메시지 all · 서버 mention (SQL tk_notif_level과 같게). */
(() => {
  'use strict';
  const TK = window.TK, S = TK.S, $ = TK.$, $$ = TK.$$, esc = TK.esc;
  const rpc = TK.rpc, sel = TK.sel, toast = TK.toast, fail = TK.fail;
  S.notif = S.notif || new Map();
  const LV = { all: '모든 메시지', mention: '@멘션만', none: '알림 끄기' };

  TK.loadNotif = async () => { const rows = await sel(TK.sb.from('tk_notif').select('target,level,muted_until')); S.notif = new Map(rows.map(r => [r.target, r])); };
  const mutedRow = n => !!(n && n.muted_until && (n.muted_until === 'infinity' || new Date(n.muted_until) > new Date()));
  const chain = cid => { const out = []; let c = S.ch.get(cid); const sid = c && c.server; while (c && out.length < 4) { out.push(c.id); c = c.parent ? S.ch.get(c.parent) : null; } if (sid) out.push(sid); return out; };
  TK.notifLevel = cid => {
    const c = S.ch.get(cid); if (!c) return 'none';
    for (const t of chain(cid)) { const n = S.notif.get(t); if (!n) continue; if (mutedRow(n)) return 'none'; if (n.level !== 'default') return n.level; }
    return c.server ? 'mention' : 'all';
  };
  // 채널(또는 그 카테고리)이 음소거·끄기면 목록에서 흐리게, 서버 안 읽음 점에서 뺌
  TK.chMuted = cid => { for (const t of chain(cid)) { const n = S.notif.get(t); if (!n) continue; if (mutedRow(n) || n.level === 'none') return true; if (n.level !== 'default') return false; } return false; };
  TK.srvMuted = sid => mutedRow(S.notif.get(sid));

  async function save(target, level, until) {
    const prev = S.notif.get(target);
    S.notif.set(target, { target, level, muted_until: until });
    TK.renderAll(true);
    try { await rpc('tk_notif_set', { p_target: target, p_level: level, p_until: until }); }
    catch (e) { if (prev) S.notif.set(target, prev); else S.notif.delete(target); TK.renderAll(true); fail(e); }
  }
  const MUTE = [[15, '15분'], [60, '1시간'], [180, '3시간'], [480, '8시간'], [1440, '24시간'], [0, '내가 다시 켤 때까지']];
  // target: 서버 id 또는 채널 id
  TK.notifDialog = target => {
    const isSrv = S.servers.has(target), c = !isSrv && S.ch.get(target);
    const name = isSrv ? S.servers.get(target).name : (c.kind === 'category' ? c.name : (c.thread_of ? '🧵 ' : c.server ? '#' : '') + (c.name || TK.dmTitle(c)));
    const n = S.notif.get(target) || { level: 'default' }, muted = mutedRow(n);
    const inherit = isSrv ? (c && !c.server ? 'all' : 'mention') : (() => { const tmp = S.notif.get(target); S.notif.delete(target); const v = TK.notifLevel(target); if (tmp) S.notif.set(target, tmp); return v; })();
    const md = TK.modal({ title: `🔔 알림 설정 · ${name}`, html: `
      <div class="nt-sec"><b>🔕 음소거</b><p class="muted">음소거하면 알림·소리·푸시가 안 오고 ${isSrv ? '서버 아이콘의 안 읽음 점도 안 보여요' : '목록에서 흐리게 보여요'}. 나를 부른 메시지도 안 와요.</p>
        ${muted ? `<div class="row" style="gap:8px"><span>음소거 중 · ${n.muted_until === 'infinity' ? '계속' : new Date(n.muted_until).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '까지'}</span><button class="b sm" data-unmute>음소거 풀기</button></div>`
        : `<div class="nt-mute">${MUTE.map(([m, t]) => `<button class="b gray sm" data-mute="${m}">${t}</button>`).join('')}</div>`}</div>
      <div class="nt-sec"><b>🔔 알림 받을 메시지</b>
        ${[['default', `기본값 따르기 (${LV[inherit]})`], ['all', LV.all], ['mention', LV.mention + (c && !c.server ? '' : ' (@everyone·역할 멘션 포함)')], ['none', LV.none]].map(([k, t]) => `<label class="nt-opt"><input type="radio" name="lv" value="${k}"${n.level === k ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div>
      ${!TK.push.on() ? `<p class="hint">📱 휴대폰·컴퓨터에 푸시로 받으려면 <a href="#" data-push>사용자 설정 → 알림</a>에서 푸시를 켜 주세요.</p>` : ''}`, foot: '<button class="b" data-ok>닫기</button>' });
    $$('[name=lv]', md.el).forEach(r => r.onchange = () => save(target, r.value, n.muted_until || null));
    $$('[data-mute]', md.el).forEach(b => b.onclick = () => { const m = +b.dataset.mute; save(target, ($('[name=lv]:checked', md.el) || {}).value || 'default', m ? new Date(Date.now() + m * 60e3).toISOString() : 'infinity'); md.close(); toast('음소거했어요.'); });
    if ($('[data-unmute]', md.el)) $('[data-unmute]', md.el).onclick = () => { save(target, n.level, null); md.close(); toast('음소거를 풀었어요.'); };
    if ($('[data-push]', md.el)) $('[data-push]', md.el).onclick = e => { e.preventDefault(); md.close(); TK.userSettings('notif'); };
    $('[data-ok]', md.el).onclick = md.close;
  };
  TK.notifMenuItem = target => ({ label: TK.chMuted(target) || TK.srvMuted(target) ? '알림 설정 (음소거 중)' : '알림 설정', icon: TK.chMuted(target) || TK.srvMuted(target) ? '🔕' : '🔔', fn: () => TK.notifDialog(target) });

  /* ---------- 📱 푸시 ---------- */
  const base = () => `${TK.sb.supabaseUrl}/functions/v1/talk-push`;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let reg = null, sub = null;
  const ready = (async () => {
    if (!('serviceWorker' in navigator)) return;
    try {
      reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
      navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.tkGo) TK.go(e.data.tkGo); });
      if ('PushManager' in window) sub = await reg.pushManager.getSubscription();
    } catch (e) { console.warn('sw', e); }
  })();
  const u8 = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
  const saveSub = s => { const j = s.toJSON(); return rpc('tk_push_sub', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent }); };
  TK.push = {
    supported, ios, standalone, on: () => !!sub && Notification.permission === 'granted',
    async enable() {
      if (!supported) throw new Error(ios && !standalone ? '아이폰·아이패드는 공유 버튼 → "홈 화면에 추가"로 덕톡 앱을 설치한 뒤 그 앱에서 켜 주세요.' : '이 브라우저는 푸시 알림을 지원하지 않아요.');
      await ready; if (!reg) throw new Error('서비스 워커를 등록하지 못했어요.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('알림을 허용해야 켤 수 있어요. 주소창 왼쪽 자물쇠(설정)에서 알림을 허용해 주세요.');
      const r = await fetch(base() + '/key'); const { key } = await r.json(); if (!key) throw new Error('서버 키를 받지 못했어요.');
      const old = await reg.pushManager.getSubscription();
      if (old && old.options && old.options.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(old.options.applicationServerKey))) !== btoa(String.fromCharCode(...u8(key)))) await old.unsubscribe();
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(key) });
      await saveSub(sub);
    },
    async disable() { await ready; if (sub) { const ep = sub.endpoint; await sub.unsubscribe().catch(() => { }); sub = null; await rpc('tk_push_unsub', { p_endpoint: ep }).catch(() => { }); } },
    async test() {
      const { data } = await TK.sb.auth.getSession();
      const r = await fetch(base(), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session && data.session.access_token) }, body: JSON.stringify({ test: true }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || '보내지 못했어요.'); return j;
    }
  };
  // 열 때마다 구독을 서버와 맞춤 (기기가 구독을 새로 바꿨을 수 있음)
  ready.then(() => { if (sub && Notification.permission === 'granted' && S.uid) saveSub(sub).catch(() => { }); });

  /* ---------- 📲 앱 설치 ---------- */
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  window.addEventListener('appinstalled', () => { installEvt = null; toast('덕톡 앱을 설치했어요! 🎉'); });
  TK.install = {
    can: () => !!installEvt, standalone, ios,
    async prompt() {
      if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => ({})); installEvt = null; return r.outcome === 'accepted'; }
      TK.alertBox('📲 덕톡 앱 설치', ios ? '<p>사파리 아래쪽 <b>공유 버튼(□↑)</b> → <b>홈 화면에 추가</b>를 누르면 덕톡이 앱처럼 열려요. 푸시 알림도 그 앱에서 켤 수 있어요.</p>' : '<p>브라우저 메뉴(⋮)에서 <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 눌러 주세요. 주소창 오른쪽의 설치 아이콘(⊕)을 눌러도 돼요.</p>');
      return false;
    }
  };

  // 사용자 설정 → 알림 탭에 붙이는 칸
  TK.pushSettingsHtml = () => `<h3 style="margin-top:26px">📱 푸시 알림 (이 기기)</h3>
    <p class="muted" style="margin-top:0">덕톡을 닫아 두어도 휴대폰·컴퓨터에 알림이 와요. 무엇을 받을지는 서버·채널을 오른쪽 클릭(길게 눌러) → <b>🔔 알림 설정</b>에서 정해요. 방해 금지 상태면 안 와요.</p>
    <div id="pushBox"></div>
    <h3 style="margin-top:26px">📲 덕톡 앱</h3><p class="muted" style="margin-top:0">${standalone ? '✓ 지금 덕톡 앱으로 쓰고 있어요.' : '홈 화면·작업 표시줄에 덕톡을 앱으로 설치하면 주소창 없이 바로 열리고 푸시도 잘 와요.'}</p>${standalone ? '' : '<button class="b gray sm" id="appInst">📲 덕톡 앱 설치</button>'}`;
  TK.pushSettingsBind = () => {
    const box = $('#pushBox'); if (!box) return;
    const draw = () => {
      const on = TK.push.on(), denied = 'Notification' in window && Notification.permission === 'denied';
      box.innerHTML = !supported ? `<p class="hint">${ios && !standalone ? '아이폰·아이패드는 사파리 <b>공유 → 홈 화면에 추가</b>로 덕톡 앱을 설치한 뒤, 그 앱의 이 화면에서 켤 수 있어요 (iOS 16.4 이상).' : '이 브라우저는 푸시 알림을 지원하지 않아요.'}</p>`
        : `<div class="row" style="gap:8px;flex-wrap:wrap"><span class="nt-state ${on ? 'on' : ''}">${on ? '● 켜짐' : '○ 꺼짐'}</span><button class="b sm${on ? ' gray' : ''}" id="pushTog">${on ? '이 기기에서 끄기' : '이 기기에서 켜기'}</button>${on ? '<button class="b ghost sm" id="pushTest">시험 알림 보내기</button>' : ''}</div>${denied ? '<p class="hint" style="color:var(--danger)">브라우저에서 알림이 막혀 있어요. 주소창 왼쪽 자물쇠(설정)에서 알림을 허용해 주세요.</p>' : ''}`;
      if ($('#pushTog')) $('#pushTog').onclick = async e => { e.target.disabled = true; try { if (TK.push.on()) { await TK.push.disable(); toast('이 기기의 푸시를 껐어요.'); } else { await TK.push.enable(); toast('푸시 알림을 켰어요!'); } } catch (x) { fail(x); } draw(); };
      if ($('#pushTest')) $('#pushTest').onclick = async e => { e.target.disabled = true; try { const r = await TK.push.test(); toast(`시험 알림을 보냈어요 (기기 ${r.sent}/${r.total}).`); } catch (x) { fail(x); } e.target.disabled = false; };
    };
    ready.then(draw); draw();
    if ($('#appInst')) $('#appInst').onclick = () => TK.install.prompt();
  };
})();
