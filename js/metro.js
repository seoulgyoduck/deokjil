/* ==========================================================
   metro.js — 수인분당선 실시간 (#/metro)
   노선도 위에 지금 열차 위치(상행 왼쪽 · 하행 오른쪽)를 보여 주고, 역을 누르면 상행·하행 도착정보가 나와요.
   데이터: Supabase Edge Function metro (supabase/functions/metro) → 서울 열린데이터광장 실시간 지하철. 인증키는 서버에만 있어요.
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, { esc } = window.Common;
  const $ = (s, r = document) => r.querySelector(s);
  let X = null, timer = null;
  const LINE = {
    id: '1075', name: '수인분당선', color: '#F5A200',
    up: '청량리 방면', down: '인천 방면',
    /* 청량리 → 인천 (상행은 청량리 쪽) */
    stations: ['청량리', '왕십리', '서울숲', '압구정로데오', '강남구청', '선정릉', '선릉', '한티', '도곡', '구룡', '개포동', '대모산입구', '수서', '복정', '가천대', '태평', '모란', '야탑', '이매', '서현', '수내', '정자', '미금', '오리', '죽전', '보정', '구성', '신갈', '기흥', '상갈', '청명', '영통', '망포', '매탄권선', '수원시청', '매교', '수원', '고색', '오목천', '어천', '야목', '사리', '한대앞', '중앙', '고잔', '초지', '안산', '신길온천', '정왕', '오이도', '달월', '월곶', '소래포구', '인천논현', '호구포', '남동인더스파크', '원인재', '연수', '송도', '인하대', '숭의', '신포', '인천']
  };
  const KEY = 'deokjil_metro_station';
  const getSt = () => { try { return localStorage.getItem(KEY) || '정자'; } catch (e) { return '정자'; } };
  const setSt = s => { try { localStorage.setItem(KEY, s); } catch (e) {} };
  const BASE = () => (C.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/metro';
  async function api(path) {
    if (!C.supabaseUrl) throw new Error('실시간 정보는 Supabase 서버를 연결해야 볼 수 있어요.');
    let r; try { r = await fetch(BASE() + path, { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } }); }
    catch (e) { throw new Error('실시간 서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
    let d = null; try { d = await r.json(); } catch (e) {}
    if (!d) throw new Error(r.status === 404 ? '실시간 서버가 아직 준비되지 않았어요.' : '실시간 정보를 불러오지 못했어요.');
    if (!d.ok) throw new Error(d.message || '실시간 정보를 불러오지 못했어요.');
    return d;
  }
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const norm = s => String(s || '').replace(/역$/, '').replace(/\s+/g, '');

  async function view() {
    let cur = getSt();
    if (!LINE.stations.includes(cur)) cur = '정자';
    X.setAddr('', LINE.name + ' 실시간');
    X.content.innerHTML = `<h2 class="page-title"><span class="mt-badge" style="--lc:${LINE.color}">수인분당</span> 실시간 도착정보</h2>
      <div id="mtStatus"></div>
      <form class="row mt-find" id="mtFind"><input class="input" name="q" list="mtList" placeholder="역 이름 (예: 정자, 수원, 오이도)" maxlength="20"><datalist id="mtList">${LINE.stations.map(s => `<option value="${esc(s)}">`).join('')}</datalist><button class="btn primary" type="submit">역 보기</button></form>
      <div id="mtArr" class="mt-arr panel raised"></div>
      <div class="sub-title"><span>🚇 지금 열차 위치</span><small id="mtUpd"></small></div>
      <div class="mt-legend"><span>◀ 상행 (${LINE.up})</span><span>하행 (${LINE.down}) ▶</span></div>
      <ol class="mt-line" id="mtLine" style="--lc:${LINE.color}">${LINE.stations.map(s => `<li data-st="${esc(s)}"><span class="mt-l"></span><button type="button" class="mt-name" data-go="${esc(s)}">${esc(s)}</button><span class="mt-r"></span></li>`).join('')}</ol>
      <div class="gb-credit">자료: 서울 열린데이터광장 실시간 지하철 정보 · 열차 위치는 역 기준이에요. 실제 운행과 조금 다를 수 있어요.</div>`;
    $('#mtFind').onsubmit = e => { e.preventDefault(); const q = norm(e.target.q.value); const s = LINE.stations.find(x => x === q) || LINE.stations.find(x => x.includes(q)); if (s) pick(s, true); else alert('수인분당선에 없는 역이에요.'); };
    X.content.querySelectorAll('[data-go]').forEach(b => b.onclick = () => pick(b.dataset.go, false));
    api('/status').then(s => { if (!s.configured) $('#mtStatus').innerHTML = '<div class="msg info">🔧 실시간 지하철 서버의 인증키를 준비하고 있어요. 곧 이용할 수 있어요.</div>'; })
      .catch(e => { $('#mtStatus').innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; });
    let first = true, last = null;
    function pick(s, scroll) {
      cur = s; setSt(s);
      X.content.querySelectorAll('#mtLine li').forEach(li => li.classList.toggle('on', li.dataset.st === s));
      if (scroll) { const li = X.content.querySelector(`#mtLine li[data-st="${CSS.escape(s)}"]`); if (li) li.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      drawArr();
      if (!first) $('#mtArr').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      first = false;
    }
    /* 역별 도착: 서울 API를 따로 부르지 않고(하루 1,000회 한도) 열차 위치로 "몇 정거장 전"을 계산해요 */
    const idx = name => LINE.stations.indexOf(norm(name));
    function arrivalsAt(i, dir) {
      if (!last) return [];
      const end = LINE.stations.length - 1;
      return last.trains.filter(tr => tr.direction === dir).map(tr => {
        const ti = idx(tr.station); if (ti < 0) return null;
        let te = idx(tr.terminal); if (te < 0) te = dir === '상행' ? 0 : end;
        const d = dir === '상행' ? ti - i : i - ti;
        if (d < 0 || (dir === '상행' ? te > i : te < i)) return null;      // 이미 지나갔거나 이 역 전에 끝나는 열차
        if (d === 0 && tr.state === '출발') return null;
        return { tr, d };
      }).filter(Boolean).sort((a, b) => a.d - b.d).slice(0, 3);
    }
    const msgOf = ({ tr, d }) => d === 0 ? (tr.state === '진입' ? '진입 중' : tr.state || '도착') : d === 1 ? `전역 ${tr.state || ''} (${tr.station})` : `${d}정거장 전 (${tr.station})`;
    function drawArr() {
      const box = $('#mtArr'); if (!box) return;
      const s = cur, i = LINE.stations.indexOf(s);
      if (!last) { box.innerHTML = `<div class="loading">⏳ ${esc(s)}역 도착정보 확인 중…</div>`; return; }
      const side = dir => { const l = arrivalsAt(i, dir);
        return `<div class="mt-dir"><b>${dir === '상행' ? '◀ 상행 · ' + LINE.up : '하행 · ' + LINE.down + ' ▶'}</b>${l.length ? l.map(a => `<div class="mt-a">
          <div><span class="mt-term">${esc(a.tr.terminal)}행</span>${a.tr.express ? ' <span class="mt-exp">급행</span>' : ''}${a.tr.lastTrain ? ' <span class="mt-last">막차</span>' : ''}</div>
          <div class="mt-msg">${esc(msgOf(a))}</div></div>`).join('') : '<div class="empty">다가오는 열차가 없어요.</div>'}</div>`; };
      box.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:wrap"><h3 style="margin:0">🚉 ${esc(s)}역</h3><small>${new Date(last.fetchedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} 위치 기준</small></div>
        ${last.notice ? `<div class="hint">${esc(last.notice)}</div>` : ''}
        <div class="mt-dirs">${side('상행')}${side('하행')}</div>
        <div class="hint">열차 위치로 계산한 "몇 정거장 전"이에요. 급행은 일부 역을 지나쳐요.</div>`;
    }
    async function loadPos() {
      try {
        const d = await api('/positions?line=' + encodeURIComponent(LINE.name));
        last = d;
        const at = new Map(); d.trains.forEach(tr => { const k = norm(tr.station); (at.get(k) || at.set(k, []).get(k)).push(tr); });
        X.content.querySelectorAll('#mtLine li').forEach(li => {
          const list = at.get(li.dataset.st) || [];
          const mark = tr => `<span class="mt-train${tr.express ? ' exp' : ''}${tr.lastTrain ? ' last' : ''}" title="${esc(tr.trainNo)}번 열차 · ${esc(tr.terminal)}행 · ${esc(tr.state)}">🚇${tr.express ? '급' : ''} <small>${esc(tr.terminal)}</small></span>`;
          li.querySelector('.mt-l').innerHTML = list.filter(x => x.direction === '상행').map(mark).join('');
          li.querySelector('.mt-r').innerHTML = list.filter(x => x.direction === '하행').map(mark).join('');
        });
        const u = $('#mtUpd'); if (u) u.textContent = `운행 ${d.trains.length}대 · ${new Date(d.fetchedAt).toLocaleTimeString('ko-KR')} 기준 · 약 ${Math.round((d.refreshSec || 90) / 60 * 10) / 10}분마다 새로 받아요`;
        drawArr();
      } catch (e) { const u = $('#mtUpd'); if (u) u.textContent = '⚠ ' + e.message; const box = $('#mtArr'); if (box && !last) box.innerHTML = `<div class="msg err">⚠ ${esc(e.message)}</div>`; }
    }
    pick(cur, false); loadPos();
    timer = setInterval(() => { if (document.hidden || !$('#mtLine')) return; loadPos(); }, 60000);
  }
  window.addEventListener('hashchange', () => { if (!/^#\/metro/.test(location.hash)) stop(); });
  window.Metro = { init: ctx => { X = ctx; }, route: async () => { stop(); await view(); } };
})();
