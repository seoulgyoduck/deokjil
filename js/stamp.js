/* ==========================================================
   stamp.js — 🚉 역 스탬프 랠리 (#/stamp, CSS 접두어 sp-)
   · #/stamp            내 진행·📍 도장 찍기·노선별 도장판 목록·최근 도장
   · #/stamp/line/노선   노선 도장판(갈래별 칸) · 다 찍으면 🏅 완주 신청(그 노선 역에서 들어오는 열차 사진 + 위치 → 운영진 승인)
   · #/stamp/map        노선도(data/metro-schematic.json) 위에 찍은 역 색칠
   · #/stamp/rank       순위(모은 역·이번 달·완주 노선)  · #/stamp/u/닉  다른 회원 도장판(날짜만, 🚨 신고)
   위치는 도장 찍는 순간에만 읽고 서버에 거리 확인용으로만 보내요(저장은 역·시각만). 데이터: api_stamp.js (v50_stamp.sql)
   역 목록 data/stamp-stations.json 은 node tools/stamp_stations.js 로 만들어요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, fmtDate, alertBox, confirmBox, openWin } = K;
  let X = null, LINES = null, STS = null, BYID = null, SCH = null;
  let holders = new Map(), holdersAt = 0;
  const nick = (n, id) => window.Community ? window.Community.nickHtml(n, id, { noTitle: true }) : esc(n);
  const logged = () => !!A.me() && A.isMember();

  async function data() {
    if (!LINES) {
      const [l, s] = await Promise.all([fetch('data/metro-lines.json', { cache: 'no-cache' }).then(r => r.json()).then(d => d.lines), A.stampStations()]);
      LINES = l; STS = s; BYID = new Map(s.map(x => [x.id, x]));
      LINES.forEach(L => {
        const map = new Map(STS.filter(x => x.lines.includes(L.name)).map(x => [x.name, x.id]));
        L.ids = []; L.segs = L.segments.map(g => { const ids = g.stations.map(n => map.get(n)).filter(Boolean); return { name: g.name, ids }; });
        L.segs.forEach(g => g.ids.forEach(id => { if (!L.ids.includes(id)) L.ids.push(id); }));
      });
    }
    return { LINES, STS, BYID };
  }
  const lineOf = name => LINES.find(L => L.name === name);
  const colorOf = name => (lineOf(name) || {}).color || '#666';

  /* ---------- 배지 (닉네임 옆) ---------- */
  async function loadHolders(force) {
    if (!A.stampHolders || (!force && Date.now() - holdersAt < 5 * 60e3)) return holders;
    holdersAt = Date.now();
    try { holders = new Map((await A.stampHolders()).map(h => [h.userId, h.lines])); } catch (e) { /* v50 전이면 배지 없이 */ }
    return holders;
  }
  function badge(id) {
    const l = id && holders.get(id); if (!l || !l.length) return '';
    return ` <span class="sp-badge" title="스탬프 랠리 완주: ${esc(l.join(', '))}">🚉${l.length}</span>`;
  }

  /* ---------- 도장 그림 ---------- */
  let sid = 0;
  function stampSvg(st, v, opt) {
    opt = opt || {};
    const s = typeof st === 'string' ? BYID.get(st) : st; if (!s) return '';
    const cols = s.lines.map(colorOf), c = cols[0], id = 'spf' + (++sid);
    const rot = opt.rot != null ? opt.rot : ((s.id.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0) % 21) - 10);
    const nm = s.name, fs = nm.length <= 2 ? 26 : nm.length <= 3 ? 22 : nm.length <= 4 ? 18 : nm.length <= 6 ? 14 : 11;
    const date = v && v.at ? String(v.at).slice(0, 10).replace(/-/g, '.') : '';
    const dots = cols.slice(0, 6).map((cc, i, a) => `<circle cx="${50 + (i - (a.length - 1) / 2) * 8}" cy="69" r="3" fill="${cc}"/>`).join('');
    return `<svg class="sp-svg${opt.cls ? ' ' + opt.cls : ''}" viewBox="0 0 100 100" role="img" aria-label="${esc(nm)}역 도장${date ? ' ' + date : ''}">
      <defs><filter id="${id}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="${sid % 50}"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter></defs>
      <g transform="rotate(${rot} 50 50)" filter="url(#${id})" opacity=".92">
        <circle cx="50" cy="50" r="45" fill="none" stroke="${c}" stroke-width="4"/>
        <circle cx="50" cy="50" r="38" fill="none" stroke="${c}" stroke-width="1.4"/>
        <text x="50" y="27" text-anchor="middle" font-size="8" font-weight="700" fill="${c}">${v && v.seq ? 'No.' + v.seq : '덕질역'}</text>
        <text x="50" y="${53 + fs / 3}" text-anchor="middle" font-size="${fs}" font-weight="900" fill="${c}">${esc(nm)}</text>
        ${dots}
        <text x="50" y="82" text-anchor="middle" font-size="7.5" font-weight="700" fill="${c}">${date || 'STAMP'}</text>
      </g></svg>`;
  }

  /* ---------- 위치 ---------- */
  function locate() {
    return new Promise((ok, no) => {
      if (!navigator.geolocation) return no(new Error('이 브라우저는 위치를 쓸 수 없어요.'));
      navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
        e => no(new Error(e.code === 1 ? '위치 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 위치를 허용해 주세요.' : e.code === 3 ? '위치를 찾는 데 시간이 너무 걸려요. 지상이나 출구 근처에서 다시 해 주세요.' : '위치를 찾지 못했어요. 다시 해 주세요.')),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  const isDemo = () => A.mode !== 'supabase';

  async function take(btn, pos) {
    if (!logged()) return window.Member.open('login');
    btn && (btn.disabled = true);
    const label = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = '📡 위치 찾는 중…';
    try {
      const p = pos || await locate();
      let r = await A.stampTake(p.lat, p.lng, p.acc, null);
      if (r.why === 'choose') {
        const pick = await chooseStation(r.near.filter(x => x.ok));
        if (!pick) return;
        r = await A.stampTake(p.lat, p.lng, p.acc, pick);
      }
      if (!r.ok) return alertBox(r.msg || '도장을 찍지 못했어요.', '📍 도장 찍기', '⚠️');
      if (r.already) return alertBox(`${r.name}역 도장은 이미 찍었어요. 다른 역에서 만나요!`, '📍 도장 찍기', '✅');
      await showNew(r);
      route(location.hash.replace(/^#\/?stamp\/?/, '').split('/').map(decodeURIComponent));
    } catch (e) { alertBox(e.message || String(e), '📍 도장 찍기', '⚠️'); }
    finally { if (btn) { btn.disabled = false; btn.innerHTML = label; } }
  }
  function chooseStation(list) {
    return new Promise(ok => {
      const w = openWin({ title: '📍 어느 역에서 찍을까요?', width: 340, onClose: () => ok(null), html: `<div style="padding:14px"><p class="hint">가까운 역이 여러 개예요. 지금 있는 역을 골라 주세요.</p>
        <div class="sp-choose">${list.map(x => `<button type="button" class="btn" data-id="${esc(x.id)}"><b>${esc(x.name)}</b> <small>${x.lines.map(l => `<i style="background:${colorOf(l)}"></i>`).join('')} ${x.dist}m</small></button>`).join('')}</div></div>` });
      w.el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { const v = b.dataset.id; w.close(); ok(v); });
    });
  }
  function showNew(r) {
    return new Promise(ok => {
      const done = (r.completed || []).length ? `<p class="sp-done">🎉 <b>${r.completed.map(esc).join(', ')}</b> 역을 모두 찍었어요!<br><small>노선 도장판에서 🏅 완주 신청을 할 수 있어요.</small></p>` : '';
      const w = openWin({ title: '🚉 도장 쾅!', width: 320, onClose: ok, html: `<div class="sp-new">
        <div class="sp-newimg">${stampSvg(r.station, { at: new Date().toISOString().slice(0, 10), seq: r.seq }, { cls: 'pop' })}</div>
        <p><b>${esc(r.name)}역</b> 도장을 찍었어요! <span class="sp-pt">+${r.points || 3}P</span></p>
        <p class="hint">이 역에서 ${r.seq}번째로 도장을 찍은 사람이에요.</p>${done}
        <div class="dlg-btns"><button type="button" class="btn primary" data-x>좋아요</button></div></div>` });
      w.el.querySelector('.dlg-content [data-x]').onclick = () => w.close();
    });
  }

  /* ---------- 첫 화면 ---------- */
  function tabs(on) {
    return `<div class="sp-tabs">${[['', '🚉 내 도장판'], ['map', '🗺 지도'], ['rank', '🏆 순위']].map(([k, t]) => `<a class="sp-tab${on === k ? ' on' : ''}" href="#/stamp${k ? '/' + k : ''}">${t}</a>`).join('')}</div>`;
  }
  const progress = (vis, L) => L.ids.filter(id => vis.has(id)).length;

  async function home() {
    X.setAddr('', '스탬프 랠리');
    const [, my] = await Promise.all([data(), A.stampMy()]);
    const vis = new Map((my.visits || []).map(v => [v.station, v])), R = A.stampRules;
    const badges = new Map((my.badges || []).map(b => [b.line, b]));
    const okLines = [...badges.values()].filter(b => b.status === 'ok').length;
    const recent = (my.visits || []).slice().sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);
    X.content.innerHTML = `
      <div class="sp-hero raised"><div class="sp-hl"><h2 class="page-title" style="margin:0">🚉 역 스탬프 랠리</h2>
        <p>실제로 역에 가서 <b>📍 도장 찍기</b>를 누르면 그 역 도장이 찍혀요. 노선을 다 모으면 완주 배지 <span class="sp-badge">🚉1</span>!</p>
        <div class="sp-stat"><span><b>${vis.size}</b><small>/${STS.length}역</small></span><span><b>${okLines}</b><small>완주 노선</small></span><span><b>${my.today || 0}</b><small>/${R.DAY} 오늘</small></span></div></div>
        <div class="sp-hr">${logged() ? (my.banned ? '<p class="msg err">이용이 막힌 계정이에요.</p>' : `<button type="button" class="btn primary sp-go" id="spGo">📍 도장 찍기</button>`) : '<button type="button" class="btn primary sp-go" data-login>🔑 로그인하고 시작</button>'}
          <small class="hint">역 ${R.R}m 안 · 새 역 +${R.PT}P · 하루 ${R.DAY}역</small></div></div>
      ${isDemo() && logged() ? `<div class="msg info sp-demo">🧪 로컬 데모: 위치 대신 역을 골라 찍어 볼 수 있어요. <select class="input" id="spDemo"><option value="">역 고르기</option>${STS.map(s => `<option value="${esc(s.id)}">${esc(s.id)}</option>`).join('')}</select></div>` : ''}
      ${tabs('')}
      ${recent.length ? `<div class="sub-title"><span>🕘 최근 도장</span></div><div class="sp-recent">${recent.map(v => `<a href="#/stamp/line/${encodeURIComponent(BYID.get(v.station) ? BYID.get(v.station).lines[0] : '')}" title="${esc(v.station)}">${stampSvg(v.station, v)}</a>`).join('')}</div>` : ''}
      <div class="sub-title"><span>🗂 노선별 도장판</span><span class="hint">환승역은 한 번 찍으면 모든 노선에 찍혀요</span></div>
      <div class="sp-lines">${LINES.map(L => { const n = progress(vis, L), t = L.ids.length, b = badges.get(L.name);
        return `<a class="sp-line raised${n >= t ? ' full' : ''}" href="#/stamp/line/${encodeURIComponent(L.name)}" style="--c:${L.color}">
          <span class="sp-ln"><i></i>${esc(L.name)}${b && b.status === 'ok' ? ' <span class="sp-badge">🏅완주</span>' : b && b.status === 'pending' ? ' <small>⏳ 확인 중</small>' : ''}</span>
          <span class="sp-bar"><span style="width:${(n / t * 100).toFixed(1)}%"></span></span><small>${n}/${t}역${n >= t && !b ? ' · 🏅 완주 신청 가능' : ''}</small></a>`; }).join('')}</div>
      <details class="sp-rule raised"><summary>📜 규칙 · 개인정보</summary><ul>
        <li>역 중심에서 ${R.R}m 안(위치 오차 조금 더해 줘요)에서만 찍혀요. 지하에서 위치가 안 잡히면 출구 근처나 지상에서 해 주세요.</li>
        <li>같은 역은 한 번만, 하루 ${R.DAY}역·한 시간 ${R.HOUR}역까지. 바로 전 도장에서 시속 ${R.SPEED}km보다 빨리 움직이면 안 찍혀요.</li>
        <li>노선을 다 찍으면 그 노선 역에서 <b>들어오는 열차 사진</b>을 찍어 완주 신청 → 운영진 확인 뒤 배지와 보너스(역 수×3P, 최소 30P).</li>
        <li>위치(위도·경도)는 거리 확인에만 쓰고 저장하지 않아요. 남는 건 "어느 역, 언제"뿐이고, 다른 회원에게는 날짜만 보여요.</li>
        <li>위치 조작이 확인되면 도장·배지·포인트를 모두 지우고 랠리를 막아요. 이상한 도장판은 🚨 신고해 주세요.</li></ul></details>`;
    const go = X.content.querySelector('#spGo'); if (go) go.onclick = () => take(go);
    const lg = X.content.querySelector('[data-login]'); if (lg) lg.onclick = () => window.Member.open('login');
    const dm = X.content.querySelector('#spDemo');
    if (dm) dm.onchange = () => { const s = BYID.get(dm.value); if (!s) return; take(null, { lat: s.lat + (Math.random() - .5) * 0.001, lng: s.lng + (Math.random() - .5) * 0.001, acc: 25 }); };
  }

  /* ---------- 노선 도장판 ---------- */
  async function lineView(name, who) {
    await data();
    const L = lineOf(name); if (!L) { X.content.innerHTML = '<div class="msg err">없는 노선이에요.</div>'; return; }
    X.setAddr('', name + ' 도장판');
    const my = who ? who : await A.stampMy();
    const vis = new Map((my.visits || []).map(v => [v.station, v])), n = progress(vis, L), t = L.ids.length;
    const b = (my.badges || []).find(x => x.line === name);
    const claim = !who && logged() && n >= t && (!b || b.status === 'no');
    const seen = new Set();
    X.content.innerHTML = `
      ${who ? `<a class="btn sm" href="#/stamp/u/${encodeURIComponent(who.nick)}">← ${esc(who.nick)}님 도장판</a>` : '<a class="btn sm" href="#/stamp">← 내 도장판</a>'}
      <div class="sp-lhead raised" style="--c:${L.color}"><h2><i></i>${esc(name)} ${who ? `<small>${esc(who.nick)}님</small>` : ''}</h2>
        <span class="sp-bar big"><span style="width:${(n / t * 100).toFixed(1)}%"></span></span><b>${n}/${t}역</b>
        ${b ? `<p class="sp-bst ${b.status}">${b.status === 'ok' ? `🏅 완주 배지 받음${b.reward ? ` · +${b.reward}P` : ''}` : b.status === 'pending' ? '⏳ 완주 신청을 운영진이 확인하고 있어요.' : `❌ 완주 신청이 반려됐어요. ${esc(b.note || '')} 다시 신청할 수 있어요.`}</p>` : ''}
        ${claim ? '<button type="button" class="btn primary" id="spClaim">🏅 완주 신청</button>' : ''}
        ${!who && logged() && n < t ? '<button type="button" class="btn" id="spGo">📍 도장 찍기</button>' : ''}</div>
      ${L.segs.map(g => { const ids = g.ids.filter(id => !seen.has(id)); ids.forEach(id => seen.add(id)); if (!ids.length) return '';
        return `${L.segs.length > 1 && g.name ? `<div class="sub-title"><span>${esc(g.name)}</span></div>` : ''}<div class="sp-board">${ids.map(id => { const s = BYID.get(id), v = vis.get(id);
          return `<div class="sp-cell${v ? ' on' : ''}" title="${esc(s.name)}${v ? ' · ' + String(v.at).slice(0, 10) : ''}">${v ? stampSvg(s, v) : `<span class="sp-empty">${esc(s.name)}</span>`}<small>${esc(s.name)}</small></div>`; }).join('')}</div>`; }).join('')}`;
    const go = X.content.querySelector('#spGo'); if (go) go.onclick = () => take(go);
    const cl = X.content.querySelector('#spClaim'); if (cl) cl.onclick = () => claimDialog(name);
  }

  function claimDialog(line) {
    const w = openWin({ title: `🏅 ${line} 완주 신청`, width: 380, html: `<div class="mb-form" style="padding:14px">
      <p>${esc(line)} 역 승강장에서 <b>지금 들어오는 열차</b>를 찍어 주세요. 행선 표시가 보이게 찍으면 좋아요.</p>
      <ul class="hint sp-ul"><li>운영진이 찍은 시각에 그 역에 실제로 들어온 열차인지 실시간 기록과 맞춰 봐요.</li><li>신청할 때 위치도 한 번 더 확인해요(그 노선 역 근처여야 해요).</li><li>예전 사진·다른 사람 사진·AI 사진은 반려되고 도장이 지워질 수 있어요.</li></ul>
      <label class="btn primary sp-cam">📷 열차 찍기<input type="file" accept="image/*" capture="environment" hidden></label>
      <div class="sp-prev"></div><div class="err-line" role="alert"></div>
      <div class="dlg-btns"><button type="button" class="btn primary" data-send disabled>신청하기</button><button type="button" class="btn" data-x>취소</button></div></div>` });
    const inp = w.el.querySelector('input'), prev = w.el.querySelector('.sp-prev'), err = w.el.querySelector('.err-line'), send = w.el.querySelector('[data-send]');
    let file = null;
    w.el.querySelector('.dlg-content [data-x]').onclick = () => w.close();
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      if (f.lastModified && Date.now() - f.lastModified > 15 * 60e3) { err.textContent = '⚠ 방금 찍은 사진이 아니에요. 그 자리에서 새로 찍어 주세요.'; send.disabled = true; return; }
      file = f; err.textContent = ''; send.disabled = false;
      prev.innerHTML = `<img alt="찍은 사진" src="${URL.createObjectURL(f)}">`;
    };
    send.onclick = async () => {
      if (!file) return; send.disabled = true; err.textContent = '';
      try {
        send.textContent = '📡 위치 확인 중…'; const p = await locate();
        send.textContent = '⬆ 사진 올리는 중…'; const url = await A.uploadImage(await K.prepareImage(file, 1600, .85));
        await A.stampClaim(line, url, p.lat, p.lng, p.acc);
        w.close(); await alertBox('완주 신청을 보냈어요. 운영진이 확인하면 알림으로 알려 드려요!', '🏅 완주 신청', '✅'); lineView(line);
      } catch (e) { err.textContent = '⚠ ' + (e.message || e); send.disabled = false; send.textContent = '신청하기'; }
    };
  }

  /* ---------- 지도 ---------- */
  async function mapView(who) {
    await data();
    X.setAddr('', '스탬프 지도');
    if (!SCH) SCH = await fetch('data/metro-schematic.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => null);
    const my = who || await A.stampMy(), vis = new Set((my.visits || []).map(v => v.station));
    const pos = id => { const s = BYID.get(id); return s && SCH && SCH.stations[s.name]; };
    const pts = STS.map(s => pos(s.id)).filter(Boolean);
    if (!pts.length) { X.content.innerHTML = tabs('map') + '<div class="msg err">노선도 그림을 불러오지 못했어요.</div>'; return; }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = 40;
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, w = Math.max(...xs) - x0 + pad, h = Math.max(...ys) - y0 + pad;
    const lines = LINES.map(L => L.segs.map(g => { const p = g.ids.map(pos).filter(Boolean); return p.length > 1 ? `<polyline points="${p.map(q => q.join(',')).join(' ')}" stroke="${L.color}"/>` : ''; }).join('')).join('');
    const dots = STS.map(s => { const p = pos(s.id); if (!p) return ''; const on = vis.has(s.id);
      return `<g class="${on ? 'on' : ''}"><circle cx="${p[0]}" cy="${p[1]}" r="${on ? 7 : 4.5}" fill="${on ? colorOf(s.lines[0]) : '#fff'}" stroke="${on ? '#fff' : '#9aa'}" stroke-width="${on ? 2 : 1.5}"><title>${esc(s.name)}${on ? ' ✅' : ''}</title></circle>${on ? `<text x="${p[0]}" y="${p[1] - 10}">${esc(s.name)}</text>` : ''}</g>`; }).join('');
    X.content.innerHTML = `${who ? `<a class="btn sm" href="#/stamp/u/${encodeURIComponent(who.nick)}">← ${esc(who.nick)}님 도장판</a>` : tabs('map')}
      <p class="hint">색칠된 역이 도장을 찍은 역이에요. (${vis.size}/${STS.length}역)</p>
      <div class="row" style="gap:6px;margin:6px 0"><button type="button" class="btn sm" id="spZoom">🔍 크게 보기</button></div>
      <div class="sp-map raised"><svg viewBox="${x0} ${y0} ${w} ${h}"><g class="sp-ml" fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity=".55">${lines}</g><g class="sp-md">${dots}</g></svg></div>`;
    const zb = X.content.querySelector('#spZoom'), box = X.content.querySelector('.sp-map'), svg = box.querySelector('svg');
    zb.onclick = () => { const big = !svg.style.width; svg.style.width = big ? Math.round(w * 1.1) + 'px' : ''; zb.textContent = big ? '🔎 한눈에 보기' : '🔍 크게 보기';
      if (big) { const c = pos('서울') || [0, 0]; box.scrollLeft = (c[0] - x0) * 1.1 - box.clientWidth / 2; box.scrollTop = (c[1] - y0) * 1.1 - box.clientHeight / 2; } };
  }

  /* ---------- 순위 ---------- */
  async function rankView() {
    X.setAddr('', '스탬프 순위');
    const list = await A.stampRanking();
    const sorted = { st: list.slice(), mo: list.slice().sort((a, b) => b.month - a.month || b.stations - a.stations).filter(r => r.month), ln: list.slice().sort((a, b) => b.lines - a.lines || b.stations - a.stations).filter(r => r.lines) };
    const tbl = (rows, key, unit) => rows.length ? `<table class="tbl sp-rank"><tbody>${rows.slice(0, 30).map((r, i) => `<tr><td class="c">${i < 3 ? '🥇🥈🥉'.slice(i * 2, i * 2 + 2) : i + 1}</td><td>${nick(r.nick, r.userId)} <a class="hint" href="#/stamp/u/${encodeURIComponent(r.nick)}">도장판</a></td><td class="c"><b>${r[key]}</b>${unit}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">아직 없어요. 첫 주인공이 되어 보세요!</p>';
    X.content.innerHTML = `${tabs('rank')}<div class="sp-ranks">
      <div class="raised sp-rk"><h3>🚉 모은 역</h3>${tbl(sorted.st, 'stations', '역')}</div>
      <div class="raised sp-rk"><h3>📅 이번 달</h3>${tbl(sorted.mo, 'month', '역')}</div>
      <div class="raised sp-rk"><h3>🏅 완주 노선</h3>${tbl(sorted.ln, 'lines', '개')}</div></div>`;
  }

  /* ---------- 다른 회원 ---------- */
  async function userView(nk, sub, line) {
    await data();
    const who = await A.stampOf(nk);
    if (!who) { X.content.innerHTML = '<div class="msg err">회원을 찾을 수 없어요.</div>'; return; }
    if (sub === 'line') return lineView(line, who);
    if (sub === 'map') return mapView(who);
    X.setAddr('', nk + '님 도장판');
    const vis = new Map((who.visits || []).map(v => [v.station, v])), okL = new Set((who.badges || []).map(b => b.line));
    const recent = (who.visits || []).slice().reverse().slice(0, 12);
    X.content.innerHTML = `<a class="btn sm" href="#/stamp/rank">← 순위</a>
      <div class="sp-hero raised"><div class="sp-hl"><h2 class="page-title" style="margin:0">🚉 ${nick(who.nick, who.userId)}님의 도장판</h2>
        <div class="sp-stat"><span><b>${vis.size}</b><small>/${STS.length}역</small></span><span><b>${okL.size}</b><small>완주 노선</small></span></div></div>
        <div class="sp-hr"><a class="btn" href="#/stamp/u/${encodeURIComponent(nk)}/map">🗺 지도로 보기</a>${logged() && A.me().id !== who.userId ? '<button type="button" class="btn sm" id="spRep">🚨 신고</button>' : ''}</div></div>
      ${recent.length ? `<div class="sub-title"><span>🕘 최근 도장 (날짜순)</span></div><div class="sp-recent">${recent.map(v => stampSvg(v.station, v)).join('')}</div>` : ''}
      <div class="sp-lines">${LINES.map(L => { const n = progress(vis, L), t = L.ids.length; return `<a class="sp-line raised${n >= t ? ' full' : ''}" href="#/stamp/u/${encodeURIComponent(nk)}/line/${encodeURIComponent(L.name)}" style="--c:${L.color}">
        <span class="sp-ln"><i></i>${esc(L.name)}${okL.has(L.name) ? ' <span class="sp-badge">🏅완주</span>' : ''}</span><span class="sp-bar"><span style="width:${(n / t * 100).toFixed(1)}%"></span></span><small>${n}/${t}역</small></a>`; }).join('')}</div>`;
    const rp = X.content.querySelector('#spRep');
    if (rp) rp.onclick = () => window.Community.reportDialog('stamp', who.userId, `${who.nick}님의 스탬프 랠리 도장판을 신고해요. (위치 조작 의심 등)`);
  }

  async function route(parts) {
    const [a, b, c, d] = parts || [];
    try {
      if (!a) await home();
      else if (a === 'line') await lineView(b);
      else if (a === 'map') await mapView();
      else if (a === 'rank') { await data(); await rankView(); }
      else if (a === 'u') await userView(b, c, d);
      else await home();
    } catch (e) { X.content.innerHTML = X.errBox(e); }
  }

  window.Stamp = { init(x) { X = x; }, view: (a, b, c, d) => route([a, b, c, d]), loadHolders, badge, stampSvg };
})();
