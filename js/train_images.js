/* ==========================================================
   train_images.js — 편성 번호 → 열차 그림 (실시간 지하철 화면·운영진 센터 공용)
   기본값: data/train-images.json
   운영진 센터 > 🚇 편성 그림에서 바꾼 노선은 site_settings.data.trainImages.lines[노선] 에 저장되고,
   그 노선은 파일 대신 저장한 값을 써요.
   규칙 하나: { type 차종, image 그림 주소, ranges "D450~D470, 214, 341B01~341B30", default, approx, op 'K'|'S' }
   ========================================================== */
(function () {
  'use strict';
  let FILE = null, OVR = {}, loading = null;

  /* 편성 번호 읽기: "341B35"·"312B16" → 코레일 계열 341 + 번호 35 / "W401"·"D-451"·"4-51"·"451"·"51" → 제작사 글자 + 번호 451 */
  function parseFm(fm, base) {
    const s = String(fm || '').toUpperCase().replace(/[\s×]/g, '').replace(/편성$/, '');
    let m = s.match(/^(3\d\d)[A-Z](\d{1,3})$/);
    if (m) return { series: m[1], num: +m[2] };
    m = s.match(/^([A-Z]{0,2})-?(\d)?[-X]?(\d{1,3})$/);
    if (!m) return null;
    let num = +((m[2] || '') + m[3]);
    if (base && num < 100) num += base;
    return { maker: m[1] || '', num };
  }
  /* 범위 글 읽기: "D450~D470, 214, 341B01~341B30, 3x87~3x94" → [{ maker, series, a, b }] (못 읽은 조각은 bad 에) */
  function parseRanges(text, base) {
    const out = [], bad = [];
    String(text || '').split(/[,，\n]+/).map(t => t.trim()).filter(Boolean).forEach(t => {
      let parts = t.split(/\s*[~～∼]\s*/);
      if (parts.length === 1 && /^[A-Za-z]{0,2}\d{3}\s*-\s*[A-Za-z]{0,2}\d{3}$/.test(t)) parts = t.split(/\s*-\s*/);   // "401-426" 도 범위로
      if (parts.length > 2) { bad.push(t); return; }
      const [x, y] = parts.length === 2 ? parts : [t, t];
      const p = parseFm(x, base), q = parseFm(y, base);
      if (!p || !q || (p.series || '') !== (q.series || '')) { bad.push(t); return; }
      const qm = q.maker || p.maker;
      if (!p.series && p.maker && qm && p.maker !== qm) { bad.push(t); return; }
      out.push({ maker: p.maker || qm || '', series: p.series || '', a: Math.min(p.num, q.num), b: Math.max(p.num, q.num) });
    });
    return { list: out, bad };
  }
  function lineData(line) {
    const o = OVR[line], f = ((FILE || {}).lines || {})[line] || {};
    return o && Array.isArray(o.list) ? { base: o.base != null ? o.base : f.base, list: o.list } : { base: f.base, list: f.list || [] };
  }
  /* 고르는 순서: 제보한 차종 → 코레일 계열+번호 → 제작사 글자+번호 → 번호만(목록 위쪽 먼저) → default */
  function imageFor(line, carType, formation) {
    const L = lineData(line), list = L.list.filter(x => x && x.image);
    const ct = String(carType || '').trim(), p = parseFm(formation, L.base);
    let hit = ct && (list.find(x => x.type === ct) || list.find(x => ct.length > 2 && (ct.includes(x.type) || x.type.includes(ct))));
    const matched = () => !!hit;
    if (!hit && p) {
      const rs = list.map(x => ({ x, r: parseRanges(x.ranges, L.base).list }));
      const has = (r, f) => r.some(z => f(z) && p.num >= z.a && p.num <= z.b);
      if (p.series) hit = (rs.find(o => has(o.r, z => z.series === p.series)) || {}).x;
      else hit = (p.maker && (rs.find(o => has(o.r, z => !z.series && z.maker === p.maker)) || {}).x)
        || (rs.find(o => has(o.r, z => !z.series && (!p.maker || !z.maker))) || {}).x
        || (rs.find(o => has(o.r, z => !z.series)) || {}).x;
    }
    const op = opOf(line, matched() ? hit : null, p);
    hit = hit || list.find(x => x.default) || list[0];
    return hit ? { src: hit.image, type: hit.type, approx: !!hit.approx, op } : null;
  }
  /* 코레일 차(K)·서울교통공사 차(S) — 두 회사가 같이 다니는 1·3·4호선만. 규칙의 op 가 있으면 그것,
     없으면 코레일 계열 번호(341B…)·차종 이름의 "코레일"이면 K, 나머지 맞은 규칙은 S. 편성을 모르면 '' */
  const SHARED = ['1호선', '3호선', '4호선'];
  function opOf(line, rule, p) {
    if (!SHARED.includes(line) || !p) return '';
    if (rule && (rule.op === 'K' || rule.op === 'S')) return rule.op;
    if (p.series) return 'K';
    if (rule) return /코레일/.test(rule.type || '') ? 'K' : 'S';
    return /^[WDRC]$/.test(p.maker) ? 'S' : '';
  }
  const typesOf = line => [...new Set(lineData(line).list.map(x => x.type).filter(Boolean))];

  async function load(force) {
    if (FILE && !force) return FILE;
    if (loading && !force) return loading;
    loading = (async () => {
      try { const r = await fetch('data/train-images.json', { cache: 'no-cache' }); FILE = r.ok ? await r.json() : {}; } catch (e) { FILE = {}; }
      try { const s = window.API && window.API.getSettings ? await window.API.getSettings() : null; OVR = (s && s.trainImages && s.trainImages.lines) || {}; } catch (e) { OVR = {}; }
      return FILE;
    })();
    return loading;
  }
  window.TrainImages = {
    load, parseFm, parseRanges, imageFor, typesOf, lineData, SHARED,
    opFor: (line, carType, formation) => (imageFor(line, carType, formation) || {}).op || '',
    file: () => FILE || {}, overrides: () => OVR,
    credit: () => (FILE || {}).credit || {}, library: () => (FILE || {}).library || [],
    setOverrides(o) { OVR = o || {}; }
  };
})();
