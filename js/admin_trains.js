/* ==========================================================
   admin_trains.js — 운영진 센터 > 🚇 편성 그림 (#/trains)
   노선마다 "이 편성 범위는 이 그림"을 정해요. 그림은 img/trains/ 의 아이콘에서 고르거나 직접 올려요.
   저장하면 site_settings.data.trainImages.lines[노선] = { base, list: [{ type, image, ranges, default, approx, op }] }
   → 실시간 지하철 화면(js/train_images.js)이 data/train-images.json 보다 먼저 써요.
   ========================================================== */
(function () {
  'use strict';
  const A = window.API, K = window.Common, TI = () => window.TrainImages;
  const { esc, openWin, alertBox, confirmBox } = K;
  let cur = null;           // 고른 노선
  const edit = {};          // 노선 → 고치는 중인 { base, list }
  const dirty = new Set();

  const clone = o => JSON.parse(JSON.stringify(o));
  const lines = () => Object.keys(TI().file().lines || {});
  function data(line) {
    if (!edit[line]) { const d = TI().lineData(line); edit[line] = { base: d.base, list: clone(d.list || []) }; }
    return edit[line];
  }
  const isOvr = line => !!TI().overrides()[line];

  /* 범위 칸 검사: 못 읽는 조각을 돌려줘요 */
  const badOf = (r, base) => TI().parseRanges(r, base).bad;

  async function view(main) {
    await TI().load(true);
    if (!cur || !lines().includes(cur)) cur = lines()[0];
    draw(main);
  }

  function draw(main) {
    const L = data(cur);
    main.innerHTML = `<h2 class="page-title">🖼️ 편성 그림</h2>
      <div class="panel raised"><p style="margin:0">실시간 지하철에서 열차를 누르면 나오는 그림을 정해요. <b>위에 있는 줄부터</b> 맞춰 봐요.</p>
        <ul style="margin:6px 0 0 18px;font-size:13px">
          <li>편성 범위: <code>401~426</code>, <code>D450~D470</code>(제작사 글자 W·D·R·C), <code>214, 256</code>(쉼표로 여러 개), 코레일은 <code>341B01~341B30</code>·<code>351F44~351F60</code></li>
          <li>제작사 글자를 적은 줄은 그 글자로 제보했거나 글자 없이 번호만 적은 제보에 맞아요. 글자 없는 줄은 모든 제보에 맞아요.</li>
          <li>⭐ 기본: 어디에도 안 맞을 때(제보 전 포함) 보여 줄 그림 · ≈ 비슷한 그림: 창에 "(비슷한 그림)"이라고 적혀요.</li>
        </ul></div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin:10px 0">${lines().map(n => `<button class="btn sm${n === cur ? ' primary' : ''}" type="button" data-line="${esc(n)}">${esc(n)}${dirty.has(n) ? ' ●' : isOvr(n) ? ' ✎' : ''}</button>`).join('')}</div>
      <div class="panel raised">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
          <b>${esc(cur)} <small>${isOvr(cur) ? '✎ 운영진 설정 사용 중' : '기본값(파일) 사용 중'}${L.base ? ` · 두 자리로 적으면 ${L.base}번대로 읽어요` : ''}</small></b>
          <span class="row" style="gap:6px"><input class="input" id="trTest" placeholder="편성 번호로 시험 (예: D451)" style="width:190px"><span id="trTestOut"></span></span>
        </div>
        <div id="trRows" style="margin-top:8px">${L.list.map((r, i) => rowHtml(r, i, L.base)).join('') || '<div class="empty">아직 줄이 없어요.</div>'}</div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px">
          <button class="btn sm" type="button" id="trAdd">➕ 줄 더하기</button>
          <span style="flex:1"></span>
          ${isOvr(cur) ? '<button class="btn sm" type="button" id="trReset">↺ 이 노선 기본값으로</button>' : ''}
          <button class="btn sm primary" type="button" id="trSave">💾 저장${dirty.size > 1 ? ` (${dirty.size}개 노선)` : ''}</button>
        </div>
        <div class="err-line" id="trErr" role="alert"></div>
      </div>
      <p class="hint" style="font-size:12px">그림: <a href="${esc(TI().credit().url || '#')}" target="_blank" rel="noopener">${esc(TI().credit().name || '')}</a> 아이콘 (이용 신고 마침) · 직접 올린 사진도 쓸 수 있어요.</p>`;
    bind(main);
  }

  function rowHtml(r, i, base) {
    const bad = badOf(r.ranges, base);
    return `<div class="tr-row" data-i="${i}" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--line, #ddd)">
      <button class="btn sm" type="button" data-pick title="그림 바꾸기" style="padding:2px;min-width:48px;height:58px">${r.image ? `<img src="${esc(r.image)}" alt="" style="width:40px;height:48px;object-fit:contain;image-rendering:pixelated">` : '🖼'}</button>
      <input class="input" data-k="type" value="${esc(r.type || '')}" placeholder="차종 이름 (예: 4000호대 4차)" maxlength="30" style="flex:1 1 180px;min-width:150px">
      <input class="input" data-k="ranges" value="${esc(r.ranges || '')}" placeholder="편성 범위 (예: D450~D470, 214)" style="flex:2 1 220px;min-width:180px${bad.length ? ';border-color:#e5484d' : ''}">
      <label title="기본 그림" style="white-space:nowrap"><input type="radio" name="trDef" data-k="default"${r.default ? ' checked' : ''}> ⭐</label>
      <label title="비슷한 그림" style="white-space:nowrap"><input type="checkbox" data-k="approx"${r.approx ? ' checked' : ''}> ≈</label>
      ${TI().SHARED.includes(cur) ? `<select class="input" data-k="op" title="운영 회사 (K차·S차)" style="width:auto;padding:2px 4px"><option value=""${!r.op ? ' selected' : ''}>자동</option><option value="K"${r.op === 'K' ? ' selected' : ''}>K 코레일</option><option value="S"${r.op === 'S' ? ' selected' : ''}>S 서울교통공사</option></select>` : ''}
      <span style="white-space:nowrap"><button class="btn sm" type="button" data-mv="-1" title="위로">↑</button><button class="btn sm" type="button" data-mv="1" title="아래로">↓</button><button class="btn sm danger" type="button" data-del title="지우기">🗑</button></span>
      ${bad.length ? `<small style="flex-basis:100%;color:#e5484d">못 읽는 범위: ${esc(bad.join(', '))}</small>` : ''}</div>`;
  }

  function bind(main) {
    const L = data(cur), touch = () => dirty.add(cur);
    main.querySelectorAll('[data-line]').forEach(b => b.onclick = () => { cur = b.dataset.line; draw(main); });
    main.querySelectorAll('.tr-row').forEach(row => {
      const i = +row.dataset.i, r = L.list[i];
      row.querySelectorAll('[data-k]').forEach(inp => {
        const k = inp.dataset.k;
        inp.oninput = inp.onchange = () => {
          if (k === 'default') { L.list.forEach(x => delete x.default); r.default = true; }
          else if (k === 'approx') { if (inp.checked) r.approx = true; else delete r.approx; }
          else if (k === 'op') { if (inp.value) r.op = inp.value; else delete r.op; }
          else r[k] = inp.value;
          touch(); if (k === 'ranges') { const bad = badOf(r.ranges, L.base); inp.style.borderColor = bad.length ? '#e5484d' : ''; } test();
          const sv = main.querySelector('#trSave'); if (sv) sv.textContent = '💾 저장' + (dirty.size > 1 ? ` (${dirty.size}개 노선)` : '');
        };
      });
      row.querySelector('[data-pick]').onclick = () => pick(r.image, src => { r.image = src; touch(); draw(main); });
      row.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const j = i + +b.dataset.mv; if (j < 0 || j >= L.list.length) return; [L.list[i], L.list[j]] = [L.list[j], L.list[i]]; touch(); draw(main); });
      row.querySelector('[data-del]').onclick = async () => { if (!(await confirmBox(`"${r.type || '이 줄'}" 줄을 지울까요?`, '줄 지우기', '지우기', '취소'))) return; L.list.splice(i, 1); touch(); draw(main); };
    });
    main.querySelector('#trAdd').onclick = () => pick('', src => { L.list.push({ type: '', image: src, ranges: '' }); touch(); draw(main); const ins = main.querySelectorAll('[data-k="type"]'); if (ins.length) ins[ins.length - 1].focus(); });
    const rs = main.querySelector('#trReset');
    if (rs) rs.onclick = async () => {
      if (!(await confirmBox(`${cur}의 운영진 설정을 지우고 기본값(파일)으로 돌릴까요?`, '기본값으로', '돌리기', '취소'))) return;
      try { await save({ [cur]: null }); delete edit[cur]; dirty.delete(cur); draw(main); alertBox(`${cur}을 기본값으로 돌렸어요.`, '편성 그림', '↺'); } catch (e) { alertBox(e.message, '오류', '⚠️'); }
    };
    main.querySelector('#trSave').onclick = async () => {
      const err = main.querySelector('#trErr'); err.textContent = '';
      if (!dirty.size) { err.textContent = '바뀐 게 없어요.'; return; }
      const probs = [];
      dirty.forEach(n => {
        const d = edit[n];
        d.list.forEach((r, i) => {
          if (!String(r.type || '').trim()) probs.push(`${n} ${i + 1}번째 줄: 차종 이름을 적어 주세요.`);
          if (!r.image) probs.push(`${n} ${i + 1}번째 줄: 그림을 골라 주세요.`);
          const bad = badOf(r.ranges, d.base); if (bad.length) probs.push(`${n} ${i + 1}번째 줄: 못 읽는 범위 ${bad.join(', ')}`);
          if (!String(r.ranges || '').trim() && !r.default) probs.push(`${n} ${i + 1}번째 줄: 편성 범위를 적거나 ⭐ 기본으로 정해 주세요.`);
        });
        if (!d.list.length) probs.push(`${n}: 줄이 하나는 있어야 해요. (기본값으로 돌리려면 ↺ 버튼)`);
      });
      if (probs.length) { err.innerHTML = probs.map(esc).join('<br>'); return; }
      const ch = {}; dirty.forEach(n => { ch[n] = { base: edit[n].base, list: edit[n].list.map(r => { const o = { type: String(r.type).trim(), image: r.image, ranges: String(r.ranges || '').trim() }; if (r.default) o.default = true; if (r.approx) o.approx = true; if (r.op === 'K' || r.op === 'S') o.op = r.op; return o; }) }; });
      try { await save(ch); const n = dirty.size; dirty.clear(); draw(main); alertBox(`${n}개 노선의 편성 그림을 저장했어요. 실시간 지하철 화면에 바로 반영돼요.`, '저장', '💾'); }
      catch (e) { err.textContent = '⚠ ' + e.message; }
    };
    const t = main.querySelector('#trTest'), out = main.querySelector('#trTestOut');
    function test() {
      if (!t.value.trim()) { out.innerHTML = ''; return; }
      const saved = TI().overrides(), tmp = Object.assign({}, saved, { [cur]: L });
      TI().setOverrides(tmp); const im = TI().imageFor(cur, '', t.value); TI().setOverrides(saved);
      out.innerHTML = im ? `<img src="${esc(im.src)}" alt="" style="width:24px;height:29px;vertical-align:middle;image-rendering:pixelated"> <small>${esc(im.type)}${im.approx ? ' (비슷)' : ''}${im.op ? ` · ${im.op}차` : ''}</small>` : '<small>그림 없음</small>';
    }
    t.oninput = test;
  }

  async function save(changes) {
    const s = await A.getSettings();
    const ti = Object.assign({}, s.trainImages || {}), ls = Object.assign({}, ti.lines || {});
    Object.entries(changes).forEach(([n, v]) => { if (v) ls[n] = v; else delete ls[n]; });
    ti.lines = ls; ti.updated = new Date().toISOString();
    s.trainImages = ti;
    await A.saveSettings(s);
    TI().setOverrides(ls);
  }

  /* 그림 고르기 창: 아이콘 모음 · 지금 설정에서 쓰는 그림 · 직접 올리기 · 주소 넣기 */
  function pick(now, done) {
    const lib = TI().library(), groups = new Map();
    lib.forEach(x => { if (!groups.has(x.group)) groups.set(x.group, []); groups.get(x.group).push(x.file); });
    const used = new Set(); Object.values(Object.assign({}, TI().overrides(), edit)).forEach(d => (d && d.list || []).forEach(r => { if (r.image && !/^img\/trains\//.test(r.image)) used.add(r.image); }));
    if (used.size) groups.set('직접 올린 사진', [...used]);
    const cell = f => `<button type="button" class="btn sm" data-src="${esc(f)}" title="${esc(f.split('/').pop())}" style="padding:2px;margin:2px;${f === now ? 'outline:2px solid var(--blue, #2f6fed)' : ''}"><img src="${esc(f)}" alt="" loading="lazy" style="width:40px;height:48px;object-fit:contain;image-rendering:pixelated"></button>`;
    const w = openWin({ title: '🖼 그림 고르기', width: 560, html: `<div style="max-height:60vh;overflow:auto">
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
        <label class="btn sm primary" style="cursor:pointer">📤 사진 올리기<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden data-up></label>
        <input class="input" data-url placeholder="또는 그림 주소 (https://…)" style="flex:1;min-width:180px"><button class="btn sm" type="button" data-useurl>이 주소 쓰기</button>
      </div><div class="err-line" data-err></div>
      ${[...groups].map(([g, fs]) => `<div class="sub-title"><span>${esc(g)}</span></div><div>${fs.map(cell).join('')}</div>`).join('')}</div>` });
    const el = w.el, err = el.querySelector('[data-err]');
    el.querySelectorAll('[data-src]').forEach(b => b.onclick = () => { w.close(); done(b.dataset.src); });
    el.querySelector('[data-useurl]').onclick = () => {
      const u = el.querySelector('[data-url]').value.trim();
      if (!/^https:\/\/\S+$/i.test(u)) { err.textContent = '⚠ https:// 로 시작하는 그림 주소를 넣어 주세요.'; return; }
      w.close(); done(u);
    };
    el.querySelector('[data-up]').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (!/^image\//.test(f.type)) { err.textContent = '⚠ 그림 파일만 올릴 수 있어요.'; return; }
      err.textContent = '⏳ 올리는 중…';
      try { const url = await A.uploadImage(f); w.close(); done(url); } catch (x) { err.textContent = '⚠ ' + x.message; }
    };
  }

  window.AdminTrains = { view, handles: p => p === 'trains' };
})();
