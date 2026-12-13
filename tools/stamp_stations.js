/* 스탬프 랠리 역 목록 만들기: node tools/stamp_stations.js
   data/metro-lines.json + js/stations.js 좌표 → data/stamp-stations.json, v50 SQL 역 목록(stamp_stations.sql 조각)
   역 고르는 법은 metromap.js build() 와 같아요(같은 이름=환승역, 1.5km 넘으면 다른 역). 좌표를 못 찾아 이웃 사이로 어림한 역은 approx. */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
global.window = {}; require(path.join(root, 'js/stations.js'));
const lines = JSON.parse(fs.readFileSync(path.join(root, 'data/metro-lines.json'), 'utf8')).lines;
const norm = s => String(s || '').replace(/\(.*?\)/g, '').replace(/역$/, '').replace(/\s+/g, '');
const RENAMED = { '신길온천': '능길', '뚝섬유원지': '자양' };
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const S = window.STATION_DATA, cand = new Map();
const add = r => { const k = norm(r[0]); (cand.get(k) || cand.set(k, []).get(k)).push([r[1], r[2]]); };
Object.values(S.urban).forEach(g => g.forEach(add)); (S.rail || []).forEach(add);
const cands = name => cand.get(norm(RENAMED[name] || name)) || [];
const nodes = [], byName = new Map();
lines.forEach(L => L.segments.forEach(sg => {
  const st = sg.stations, ll = st.map(n => { const c = cands(n); return c.length === 1 ? c[0] : null; });
  for (let pass = 0; pass < 3; pass++) st.forEach((n, i) => {
    if (ll[i]) return; const c = cands(n); if (!c.length) return;
    let ref = null; for (let d = 1; d < st.length && !ref; d++) ref = ll[i - d] || ll[i + d] || null;
    if (!ref && pass < 2) return;
    ll[i] = ref ? c.reduce((a, b) => km(a, ref) <= km(b, ref) ? a : b) : c[0];
  });
  const bad = st.map((n, i) => { const p = ll[i], a = ll[i - 1], b = ll[i + 1]; return !!p && (a || b) && (!a || km(p, a) > 25) && (!b || km(p, b) > 25); });
  bad.forEach((x, i) => { if (x) ll[i] = null; });
  const approx = st.map((n, i) => !ll[i]);
  st.forEach((n, i) => { if (ll[i]) return; let a = i - 1, b = i + 1; while (a >= 0 && !ll[a]) a--; while (b < st.length && !ll[b]) b++;
    const A = ll[a] || ll[b], B = ll[b] || ll[a]; if (A) { const t = a >= 0 && b < st.length ? (i - a) / (b - a) : .5; ll[i] = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; } });
  st.forEach((name, i) => {
    if (!ll[i]) return;
    const l = byName.get(name) || byName.set(name, []).get(name);
    let nd = l.find(x => km(x.ll, ll[i]) < 1.5);
    if (!nd) { nd = { name, ll: ll[i], lines: [], approx: approx[i] }; nodes.push(nd); l.push(nd); }
    else if (nd.approx && !approx[i]) { nd.ll = ll[i]; nd.approx = false; }
    if (!nd.lines.includes(L.name)) nd.lines.push(L.name);
  });
}));
byName.forEach(l => l.forEach((nd, i) => { nd.id = i ? `${nd.name}#${i + 1}` : nd.name; }));
const out = nodes.map(n => ({ id: n.id, name: n.name, lat: +n.ll[0].toFixed(5), lng: +n.ll[1].toFixed(5), lines: n.lines, ...(n.approx ? { approx: 1 } : {}) }));
fs.writeFileSync(path.join(root, 'data/stamp-stations.json'), JSON.stringify({ made: new Date().toISOString().slice(0, 10), stations: out }));
const q = s => `'${String(s).replace(/'/g, "''")}'`;
const sql = 'insert into public.stamp_stations (id, name, lat, lng, lines, approx) values\n' +
  out.map(s => `(${q(s.id)}, ${q(s.name)}, ${s.lat}, ${s.lng}, array[${s.lines.map(q).join(',')}], ${!!s.approx})`).join(',\n') +
  '\non conflict (id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng, lines = excluded.lines, approx = excluded.approx;\n';
fs.writeFileSync(process.argv[2] || '/dev/stdout', sql);
console.error(`역 ${out.length}개 · 어림 좌표 ${out.filter(s => s.approx).length}개 · 이름 겹침 ${out.filter(s => s.id.includes('#')).length}개`);
console.error(out.filter(s => s.approx || s.id.includes('#')).map(s => s.id + (s.approx ? '(어림)' : '')).join(', '));
