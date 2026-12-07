/* ==========================================================
   metrogame.js — 미니게임 두 가지 (#/games/line · #/games/chain)
   · 🎵 지하철 게임: "지하철~ 지하철~ 몇 호선?" 노선 하나를 골라 역 이름을 빨리 대요.
       40초에서 시작, 맞힐 때마다 +3초(최대 60초까지 쌓임). 점수 = 맞힌 역 수. 끝나면 못 댄 역도 보여 줘요.
   · 🔤 역 끝말잇기: 덕질역 봇과 수도권 전철 역 이름으로 끝말잇기. 두음법칙 돼요(력→역, 녀→여, 라→나 …).
       쉬움(봇이 아무 역이나·15초) / 어려움(봇이 이어 가기 어려운 역을 골라요·10초). 점수 = 내가 이은 횟수.
   역 자료는 data/metro-lines.json (노선도·실시간과 같은 파일). 랭킹은 game_scores(game 'metrogame', v40 SQL),
   내 최고 기록은 localStorage 'deokjil_mg_best'.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common;
  const { esc, alertBox } = K;
  const BEST = 'deokjil_mg_best';
  let X = null, data = null, timer = null;

  /* ---------- 자료 ---------- */
  const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/\s+/g, '').replace(/역$/, '').trim();
  async function load() {
    if (data) return data;
    const j = await (await fetch('data/metro-lines.json')).json();
    const lines = j.lines.map(l => {
      const st = [...new Set(l.segments.flatMap(s => s.stations))];
      return { name: l.name, color: l.color || '#888', stations: st, set: new Map(st.map(s => [norm(s), s])) };
    });
    const byName = new Map();   // 역 이름 → 지나는 노선들
    lines.forEach(l => l.stations.forEach(s => { const k = norm(s); if (!byName.has(k)) byName.set(k, { name: s, lines: [] }); byName.get(k).lines.push(l); }));
    data = { lines, byName };
    return data;
  }
  const best = () => { try { return JSON.parse(localStorage.getItem(BEST) || '{}'); } catch (e) { return {}; } };
  const setBest = (k, v) => { const b = best(); if (!(b[k] >= v)) { b[k] = v; try { localStorage.setItem(BEST, JSON.stringify(b)); } catch (e) {} return true; } return false; };
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const alive = el => document.body.contains(el);
  const dots = lines => lines.map(l => `<i class="mg-dot" style="background:${esc(l.color)}" title="${esc(l.name)}"></i>`).join('');

  /* ---------- 두음법칙: 끝 글자로 시작할 수 있는 첫 글자들 ---------- */
  function heads(ch) {
    const c = ch.charCodeAt(0) - 0xAC00; if (c < 0 || c > 11171) return [ch];
    const cho = Math.floor(c / 588), jung = Math.floor((c % 588) / 28), jong = c % 28;
    const iv = [2, 6, 7, 12, 17, 20].includes(jung);      // ㅑ ㅕ ㅖ ㅛ ㅠ ㅣ
    const mk = n => String.fromCharCode(0xAC00 + n * 588 + jung * 28 + jong);
    if (cho === 5) return [ch, mk(iv ? 11 : 2)];            // ㄹ → ㅇ / ㄴ
    if (cho === 2 && iv) return [ch, mk(11)];               // ㄴ → ㅇ
    return [ch];
  }
  const lastCh = s => norm(s).slice(-1);

  /* ---------- 랭킹 ---------- */
  async function rankBox(box, course, train, mine) {
    box.innerHTML = '<p class="hint">랭킹 불러오는 중…</p>';
    let list = [];
    try { list = await A.listScores(course, train, 10, 'metrogame'); } catch (e) {}
    box.innerHTML = `<div class="mg-rank"><b>🏆 랭킹</b>${list.length ? `<ol>${list.map((r, i) => `<li${mine && r.id === mine ? ' class="me"' : ''}><span>${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span><em>${esc(r.nick || '-')}</em><b>${r.score}</b></li>`).join('')}</ol>` : '<p class="hint">아직 기록이 없어요. 첫 기록의 주인공이 되어 보세요!</p>'}</div>`;
  }
  async function submit(box, course, train, score) {
    const slot = box.querySelector('.mg-submit'), rk = box.querySelector('.mg-rankbox');
    rankBox(rk, course, train);
    if (!slot) return;
    if (score < 1) { slot.innerHTML = ''; return; }
    if (!A.isMember || !A.isMember()) { slot.innerHTML = '<p class="hint">🔑 로그인하면 랭킹에 올릴 수 있어요.</p>'; return; }
    slot.innerHTML = '<button type="button" class="btn primary sm">🏆 랭킹에 올리기</button>';
    slot.querySelector('button').onclick = async e => {
      e.currentTarget.disabled = true;
      try { const r = await A.submitScore({ game: 'metrogame', course, train, score, grade: '' }); slot.innerHTML = '<p class="hint">✅ 랭킹에 올렸어요!</p>'; rankBox(rk, course, train, r.id); }
      catch (x) { slot.innerHTML = `<p class="err-line">⚠ ${esc(x.message)}</p>`; }
    };
  }

  /* ======================= 🎵 지하철 게임 ======================= */
  async function lineMenu() {
    const d = await load(), b = best();
    X.content.innerHTML = `<a class="btn" href="#/games">← 미니게임 목록</a>
      <div class="mg-hero raised"><div class="mg-big">🎵</div><h2>지하철 게임</h2>
        <p>"지하철~ 지하철~ 지하철~ <b>몇 호선?</b>" 노선을 고르고 그 노선 역 이름을 빨리 대요!</p>
        <p class="hint">40초에서 시작해서 맞힐 때마다 <b>+3초</b>. 띄어쓰기·"역"은 빼도 돼요.</p>
        <div class="mg-lines">${d.lines.map((l, i) => `<button type="button" class="mg-line" data-i="${i}" style="--c:${esc(l.color)}"><b>${esc(l.name)}</b><small>${l.stations.length}역${b['line:' + l.name] ? ` · 최고 ${b['line:' + l.name]}` : ''}</small></button>`).join('')}</div>
        <button type="button" class="btn primary" data-rand>🎲 무작위 노선</button></div>`;
    X.content.querySelectorAll('[data-i]').forEach(btn => btn.onclick = () => linePlay(d.lines[+btn.dataset.i]));
    X.content.querySelector('[data-rand]').onclick = () => linePlay(d.lines[Math.floor(Math.random() * d.lines.length)]);
  }

  function linePlay(line) {
    stop();
    const found = [], START = 40, BONUS = 3, CAP = 60;
    let end = 0, over = false;
    X.content.innerHTML = `<div class="mg-play raised" style="--c:${esc(line.color)}">
        <div class="mg-chant">🎵 지하철~ 지하철~ 지하철~ <b>${esc(line.name)}!</b> <b>${esc(line.name)}!</b></div>
        <div class="mg-hud"><span class="mg-score">✅ <b id="mgN">0</b> / ${line.stations.length}</span><span class="mg-time" id="mgT">${START}.0</span></div>
        <div class="mg-tbar"><i id="mgBar"></i></div>
        <form class="mg-in" id="mgF" autocomplete="off"><input class="input" id="mgI" placeholder="${esc(line.name)} 역 이름 입력 후 Enter" enterkeyhint="send" autocapitalize="off" spellcheck="false"><button class="btn primary" type="submit">말하기</button></form>
        <div class="mg-msg" id="mgM" aria-live="polite">준비… 입력하면 시작해요!</div>
        <div class="mg-chips" id="mgC"></div>
        <div class="row" style="justify-content:flex-end"><button type="button" class="btn sm" id="mgQ">그만하기</button></div></div>`;
    const box = X.content.querySelector('.mg-play'), inp = box.querySelector('#mgI'), msg = box.querySelector('#mgM');
    const say = (t, cls) => { msg.textContent = t; msg.className = 'mg-msg ' + (cls || ''); };
    const tick = () => {
      if (!alive(box)) return stop();
      if (!end) return;
      const left = Math.max(0, end - Date.now());
      box.querySelector('#mgT').textContent = (left / 1000).toFixed(1);
      box.querySelector('#mgBar').style.width = Math.min(100, left / (CAP * 10)) + '%';
      box.querySelector('#mgT').classList.toggle('warn', left < 8000);
      if (!left) finish();
    };
    box.querySelector('#mgF').onsubmit = e => {
      e.preventDefault(); if (over) return;
      const v = norm(inp.value); inp.value = ''; inp.focus();
      if (!v) return;
      if (!end) { end = Date.now() + START * 1000; }
      const hit = line.set.get(v);
      if (!hit) { say(`🙅 ${v} — ${line.name} 역이 아니에요`, 'bad'); box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); return; }
      if (found.includes(hit)) { say(`🔁 ${hit}역은 벌써 말했어요`, 'dup'); return; }
      found.push(hit);
      end = Math.min(Date.now() + CAP * 1000, end + BONUS * 1000);
      box.querySelector('#mgN').textContent = found.length;
      box.querySelector('#mgC').insertAdjacentHTML('afterbegin', `<span class="mg-chip">${esc(hit)}</span>`);
      say(`⭕ ${hit}! +${BONUS}초`, 'ok');
      if (found.length === line.stations.length) finish();
    };
    box.querySelector('#mgQ').onclick = () => (end ? finish() : lineMenu());
    timer = setInterval(tick, 100); inp.focus();
    function finish() {
      if (over) return; over = true; stop();
      const n = found.length, all = found.length === line.stations.length, nb = n && setBest('line:' + line.name, n);
      const missed = line.stations.filter(s => !found.includes(s));
      X.content.innerHTML = `<div class="mg-res raised" style="--c:${esc(line.color)}">
          <div class="mg-big">${all ? '🏆' : n >= line.stations.length / 2 ? '🎉' : '🚉'}</div>
          <h2>${esc(line.name)} <b>${n}</b>역!</h2>
          <p>${line.stations.length}역 중 ${n}역 (${Math.round(n / line.stations.length * 100)}%)${nb ? ' · <b>🆕 내 최고 기록!</b>' : ''}</p>
          <div class="mg-submit"></div>
          ${missed.length ? `<details class="mg-missed"><summary>못 댄 역 ${missed.length}개 보기</summary><div class="mg-chips">${missed.map(s => `<span class="mg-chip miss">${esc(s)}</span>`).join('')}</div></details>` : ''}
          <div class="mg-rankbox"></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:10px"><button type="button" class="btn primary" data-again>🔄 다시</button><button type="button" class="btn" data-menu>🚇 다른 노선</button></div></div>`;
      X.content.querySelector('[data-again]').onclick = () => linePlay(line);
      X.content.querySelector('[data-menu]').onclick = () => lineMenu();
      submit(X.content.querySelector('.mg-res'), line.name, 'line', n);
    }
  }

  /* ======================= 🔤 역 끝말잇기 ======================= */
  async function chainMenu() {
    const d = await load(), b = best();
    X.content.innerHTML = `<a class="btn" href="#/games">← 미니게임 목록</a>
      <div class="mg-hero raised"><div class="mg-big">🔤</div><h2>역 끝말잇기</h2>
        <p>덕질역 봇과 <b>수도권 전철 역 이름</b>으로 끝말잇기! 역 ${d.byName.size}개가 나올 수 있어요.</p>
        <p class="hint">한 번 나온 역은 다시 못 써요. 두음법칙 돼요 (예: 선릉 → <b>능</b>곡 · 서울대입구 → 구로). 봇이 못 이으면 내가 이겨요!</p>
        <div class="mg-modes">
          <button type="button" class="mg-mode" data-m="easy"><b>😊 쉬움</b><small>봇은 아무 역이나 · 한 턴 15초${b['chain:easy'] ? ` · 최고 ${b['chain:easy']}` : ''}</small></button>
          <button type="button" class="mg-mode" data-m="hard"><b>😈 어려움</b><small>봇이 잇기 어려운 역을 골라요 · 10초${b['chain:hard'] ? ` · 최고 ${b['chain:hard']}` : ''}</small></button>
        </div></div>`;
    X.content.querySelectorAll('[data-m]').forEach(btn => btn.onclick = () => chainPlay(btn.dataset.m));
  }

  function chainPlay(mode) {
    stop();
    const { byName } = data, used = new Set(), log = [];
    const TURN = mode === 'hard' ? 10 : 15;
    const startsWith = ch => { const hs = heads(ch); return [...byName.keys()].filter(k => !used.has(k) && hs.includes(k[0]) && k.length > 1); };
    const botPick = ch => {
      let c = ch ? startsWith(ch) : [...byName.keys()].filter(k => k.length > 1 && startsWith(lastCh(k)).length > 2);
      if (!c.length) return null;
      if (mode === 'hard' && ch) {   // 내가 이어 갈 수 있는 역이 가장 적은 걸로
        const score = k => { used.add(k); const n = startsWith(lastCh(k)).length; used.delete(k); return n; };
        const sc = c.map(k => [k, score(k)]).sort((a, b) => a[1] - b[1]);
        const low = sc.filter(x => x[1] === sc[0][1]);
        return low[Math.floor(Math.random() * low.length)][0];
      }
      return c[Math.floor(Math.random() * c.length)];
    };
    let my = 0, need = '', end = 0, over = false;
    X.content.innerHTML = `<div class="mg-play raised mg-chain">
        <div class="mg-hud"><span class="mg-score">🔗 <b id="mgN">0</b>번 이음 · ${mode === 'hard' ? '😈 어려움' : '😊 쉬움'}</span><span class="mg-time" id="mgT">${TURN}.0</span></div>
        <div class="mg-tbar"><i id="mgBar"></i></div>
        <div class="mg-log" id="mgL"></div>
        <div class="mg-need" id="mgNeed"></div>
        <form class="mg-in" id="mgF" autocomplete="off"><input class="input" id="mgI" placeholder="역 이름 입력 후 Enter" enterkeyhint="send" autocapitalize="off" spellcheck="false"><button class="btn primary" type="submit">잇기</button></form>
        <div class="mg-msg" id="mgM" aria-live="polite"></div>
        <div class="row" style="justify-content:space-between"><button type="button" class="btn sm" id="mgH">💡 힌트</button><button type="button" class="btn sm" id="mgQ">포기하기</button></div></div>`;
    const box = X.content.querySelector('.mg-play'), inp = box.querySelector('#mgI'), msg = box.querySelector('#mgM'), logEl = box.querySelector('#mgL');
    const say = (t, cls) => { msg.textContent = t; msg.className = 'mg-msg ' + (cls || ''); };
    const add = (k, who) => {
      used.add(k); log.push([k, who]);
      const st = byName.get(k);
      logEl.insertAdjacentHTML('beforeend', `<div class="mg-turn ${who}"><span>${who === 'bot' ? '🤖' : '🙋'}</span><b>${esc(st.name)}</b>${dots(st.lines)}</div>`);
      logEl.scrollTop = logEl.scrollHeight;
    };
    const setNeed = k => {
      need = lastCh(k); const hs = heads(need);
      box.querySelector('#mgNeed').innerHTML = `<b>${esc(hs.join(' / '))}</b>(으)로 시작하는 역!`;
      end = Date.now() + TURN * 1000;
    };
    const botTurn = () => {
      const k = botPick(need);
      if (!k) return finish(true, `🤖 봇: "${need}(으)로 시작하는 역이… 없어요! 졌어요 😵"`);
      add(k, 'bot'); setNeed(k);
      if (!startsWith(need).length) return finish(false, `${need}(으)로 시작하는 남은 역이 없어요. 봇의 승리!`);
      inp.focus();
    };
    box.querySelector('#mgF').onsubmit = e => {
      e.preventDefault(); if (over) return;
      const v = norm(inp.value); inp.value = ''; inp.focus(); if (!v) return;
      if (!byName.has(v)) return say(`🙅 "${v}"는 수도권 전철 역이 아니에요`, 'bad');
      if (used.has(v)) return say(`🔁 ${byName.get(v).name}역은 벌써 나왔어요`, 'dup');
      if (!heads(need).includes(v[0])) return say(`✋ ${heads(need).join(' / ')}(으)로 시작해야 해요`, 'bad');
      add(v, 'me'); my++; box.querySelector('#mgN').textContent = my; say(`⭕ ${byName.get(v).name}!`, 'ok');
      need = ''; end = 0;
      setTimeout(() => { if (!over && alive(box)) { need = lastCh(v); botTurn(); } }, 450);
    };
    box.querySelector('#mgH').onclick = () => {
      if (!need) return;
      const c = startsWith(need), ex = c[Math.floor(Math.random() * c.length)];
      say(c.length ? `💡 이을 수 있는 역 ${c.length}개 · 예: ${ex[0]}${'○'.repeat(ex.length - 1)} (${ex.length}글자)` : '💡 이을 수 있는 역이 없어요…', 'hint');
    };
    box.querySelector('#mgQ').onclick = () => finish(false, '🏳 포기했어요.');
    const tick = () => {
      if (!alive(box)) return stop();
      if (!end || over) return;
      const left = Math.max(0, end - Date.now());
      box.querySelector('#mgT').textContent = (left / 1000).toFixed(1);
      box.querySelector('#mgBar').style.width = (left / (TURN * 10)) + '%';
      box.querySelector('#mgT').classList.toggle('warn', left < 4000);
      if (!left) finish(false, `⏱ 시간 끝! ${heads(need).join(' / ')}(으)로 시작하는 역: ${startsWith(need).slice(0, 3).map(k => byName.get(k).name).join(', ') || '없음'}`);
    };
    // 봇이 먼저 시작해요
    const first = botPick(''); add(first, 'bot'); setNeed(first);
    timer = setInterval(tick, 100); inp.focus();
    function finish(win, why) {
      if (over) return; over = true; stop();
      const nb = my && setBest('chain:' + mode, my);
      X.content.innerHTML = `<div class="mg-res raised">
          <div class="mg-big">${win ? '🏆' : my >= 10 ? '🎉' : '🚉'}</div>
          <h2>${win ? '봇을 이겼어요!' : '게임 끝'} · <b>${my}</b>번 이음</h2>
          <p>${esc(why)}${nb ? '<br><b>🆕 내 최고 기록!</b>' : ''}</p>
          <div class="mg-submit"></div>
          <details class="mg-missed"><summary>이번 판 역 ${log.filter(x => x[1] !== 'x').length}개 보기</summary><div class="mg-chips">${log.filter(x => x[1] !== 'x').map(([k, w]) => `<span class="mg-chip${w === 'bot' ? ' miss' : ''}">${w === 'bot' ? '🤖' : '🙋'} ${esc(byName.get(k).name)}</span>`).join('')}</div></details>
          <div class="mg-rankbox"></div>
          <div class="row" style="justify-content:center;gap:6px;margin-top:10px"><button type="button" class="btn primary" data-again>🔄 다시</button><button type="button" class="btn" data-menu>난이도 고르기</button></div></div>`;
      X.content.querySelector('[data-again]').onclick = () => chainPlay(mode);
      X.content.querySelector('[data-menu]').onclick = () => chainMenu();
      submit(X.content.querySelector('.mg-res'), mode, 'chain', my);
    }
  }

  async function view(kind) {
    stop();
    try { await load(); } catch (e) { X.content.innerHTML = X.errBox ? X.errBox(e) : esc(e.message); return; }
    if (kind === 'chain') chainMenu(); else lineMenu();
  }
  const cards = () => `<a class="gm-card" href="#/games/line"><span class="gm-ic">🎵</span><b>지하철 게임</b><small>"지하철~ 지하철~ 몇 호선?" 노선을 고르고 역 이름을 빨리 대요 · 맞히면 +3초 · 랭킹</small></a>
    <a class="gm-card" href="#/games/chain"><span class="gm-ic">🔤</span><b>역 끝말잇기</b><small>덕질역 봇과 수도권 전철 역 이름 끝말잇기 · 두음법칙 · 쉬움/어려움 · 랭킹</small></a>`;

  window.MetroGame = { init(x) { X = x; }, view, stop, cards, heads, norm };
})();
