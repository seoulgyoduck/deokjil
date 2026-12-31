#!/usr/bin/env node
/* 덕질역 정적 글 페이지 만들기 — 검색엔진·애드센스가 읽을 수 있게
   사이트 글은 main.html#/post/… (해시 주소)라 구글이 따로 된 페이지로 못 봐요.
   그래서 공개된 글마다 /p/<글ID>.html, 목록 /p/index.html·/p/b/<게시판>.html, sitemap.xml 을 만들어요.
   · 실행: node tools/build_static.js            (Supabase REST에서 anon 키로 공개 글을 받아요)
           node tools/build_static.js --json 파일 (미리 받아 둔 {posts, boards} JSON으로)
   · GitHub Actions(.github/workflows/static-pages.yml)가 몇 시간마다 돌려서 바뀐 게 있으면 main에 올려요.
   · 본문은 사이트와 같은 렌더러(js/common.js renderBody)로 그려요. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), SITE = 'https://deokjil.xyz';

// 사이트 설정·본문 렌더러를 브라우저 없이 불러와요
const win = {};
const ctx = vm.createContext({ window: win, document: { addEventListener() {}, documentElement: {} }, console, setTimeout, clearTimeout });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/common.js'), 'utf8'), ctx);
const C = win.SITE_CONFIG, K = win.Common;
const esc = K.esc;

async function load() {
  const i = process.argv.indexOf('--json');
  if (i > 0) return JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8'));
  const H = { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey };
  const get = async q => { const r = await fetch(C.supabaseUrl + '/rest/v1/' + q, { headers: H }); if (!r.ok) throw new Error(q + ' → ' + r.status + ' ' + await r.text()); return r.json(); };
  const now = new Date().toISOString();
  const posts = await get(`posts?select=id,board,title,body,tags,author_nick,created_at,updated_at,publish_at,license&or=(publish_at.is.null,publish_at.lte.${encodeURIComponent(now)})&order=created_at.desc&limit=5000`);
  let boards = null;
  try { const s = await get('site_settings?select=data&limit=1'); boards = s[0] && s[0].data && s[0].data.boards; } catch (e) { console.warn('게시판 설정을 못 받아 기본값을 써요:', e.message); }
  return { posts, boards };
}

const plain = s => String(s || '')
  .replace(/\[\/?교덕체\]/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[img[^\]]*\]\S+/g, '')
  .replace(/https?:\/\/\S+/g, '').replace(/[#>*_`~=|-]+/g, ' ').replace(/\s+/g, ' ').trim();
const firstImg = s => { const m = String(s || '').match(/(https?:\/\/\S+\.(?:png|jpe?g|gif|webp))(?:\?\S*)?/i) || String(s || '').match(/\[img[^\]]*\]\s*(https?:\/\/\S+)/i); return m ? m[1] : null; };
const ymd = iso => (iso || '').slice(0, 10);
const kdate = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' }); };
const fixPaths = html => html.replace(/(src|href)="images\//g, '$1="/images/');

const CSS = `
:root{--bg:#e2e8ef;--face:#fff;--ink:#191f28;--ink2:#4e5968;--ink3:#8b95a1;--line:#e5e8eb;--acc:#0052a4}
@media (prefers-color-scheme:dark){:root{--bg:#101418;--face:#191f28;--ink:#eef1f4;--ink2:#b0b8c1;--ink3:#8b95a1;--line:#2c333b;--acc:#4ea1ff}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.75 Pretendard Variable,Pretendard,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere}
a{color:var(--acc)}
.top{background:var(--face);border-bottom:1px solid var(--line)}
.top div{max-width:820px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:10px}
.top a.logo{display:flex;align-items:center;gap:8px;color:var(--ink);text-decoration:none;font-weight:800;font-size:19px}
.top img{width:32px;height:32px;border-radius:8px}.top .go{margin-left:auto;background:var(--acc);color:#fff;padding:7px 14px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px}
main{max-width:820px;margin:16px auto;padding:0 16px}
.card{background:var(--face);border-radius:10px;box-shadow:0 1px 3px rgba(0,0,0,.06);padding:22px 20px;margin-bottom:14px}
.crumb{font-size:13px;color:var(--ink3);margin-bottom:6px}.crumb a{color:var(--ink3)}
h1{font-size:25px;line-height:1.35;margin:0 0 8px}
.meta{font-size:14px;color:var(--ink3);border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:16px}
.body img{max-width:100%;height:auto;border-radius:6px}.body .emo{width:1.3em;height:1.3em;vertical-align:-.25em}
.body .yt{position:relative;padding-top:56.25%;margin:8px 0}.body .yt iframe{position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:8px}
.body blockquote{margin:8px 0;padding:4px 14px;border-left:4px solid var(--line);color:var(--ink2)}
.body pre{background:rgba(127,127,127,.1);padding:10px;border-radius:6px;overflow:auto}.body .tbl-wrap{overflow:auto}
.body table{border-collapse:collapse}.body th,.body td{border:1px solid var(--line);padding:4px 8px}
.tags{margin-top:16px}.tags span{display:inline-block;background:rgba(0,82,164,.08);color:var(--acc);border-radius:999px;padding:2px 10px;margin:0 6px 6px 0;font-size:13px}
.cta{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.cta a{padding:9px 16px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;border:1px solid var(--line);color:var(--ink)}
.cta a.p{background:var(--acc);border-color:var(--acc);color:#fff}
.lic{font-size:13px;color:var(--ink3);margin-top:14px}
h2{font-size:18px;margin:0 0 10px}
ul.list{list-style:none;margin:0;padding:0}ul.list li{border-top:1px solid var(--line);padding:10px 0}ul.list li:first-child{border-top:0}
ul.list a{color:var(--ink);text-decoration:none;font-weight:600}ul.list small{display:block;color:var(--ink3);font-size:13px}
ul.list p{margin:2px 0 0;color:var(--ink2);font-size:14px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chips a{border:1px solid var(--line);border-radius:999px;padding:4px 12px;text-decoration:none;color:var(--ink2);font-size:14px;background:var(--face)}
.chips a.on{background:var(--acc);border-color:var(--acc);color:#fff}
footer{max-width:820px;margin:24px auto 40px;padding:0 16px;color:var(--ink3);font-size:13px;text-align:center}footer a{color:var(--ink3)}
`;

function page({ title, desc, url, img, body, ld, type = 'website' }) {
  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="덕질역"><meta property="og:locale" content="ko_KR">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${esc(img || SITE + '/images/logo-180.png')}">
<meta name="theme-color" content="#0052a4"><link rel="icon" href="/images/icon-192.png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>${CSS.replace(/\n/g, '')}</style>
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}
</head><body>
<header class="top"><div><a class="logo" href="/main.html"><img src="/images/logo-180.png" alt="">덕질역</a><a class="go" href="/main.html">사이트 열기</a></div></header>
<main>${body}</main>
<footer><a href="/p/">덕질역 글 모음</a> · <a href="/main.html">덕질역</a> · <a href="/privacy.html">개인정보처리방침</a><br>덕질역 · 버스·철도 덕질 기록소 · 운영진 서울교덕 · 지철덕</footer>
</body></html>
`;
}

function build({ posts, boards }) {
  boards = (boards && boards.length ? boards : C.boards).map(b => ({ id: b.id, name: b.name || b.id, icon: b.icon || '📄', desc: b.desc || '' }));
  const bname = id => { const b = boards.find(x => x.id === id); return b ? b : { id, name: id === 'qna' ? '질문 게시판' : '게시판', icon: '📄', desc: '' }; };
  posts = posts.filter(p => p && p.id && p.title).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  const out = new Map();   // 상대 경로 → 내용
  const lic = (C.licenses || []).reduce((m, l) => (m[l.id] = l, m), {});

  const item = p => { const b = bname(p.board); return `<li><a href="/p/${p.id}.html">${esc(p.title)}</a><small>${b.icon} ${esc(b.name)} · ${esc(p.author_nick || '덕질역 회원')} · ${kdate(p.created_at)}</small><p>${esc(plain(p.body).slice(0, 140))}</p></li>`; };

  for (const p of posts) {
    const b = bname(p.board), url = `${SITE}/p/${p.id}.html`;
    const desc = (plain(p.body).slice(0, 150) || `${b.name}에 올라온 글`) + '';
    const html = fixPaths(K.renderBody(p.body));
    const same = posts.filter(x => x.board === p.board && x.id !== p.id).slice(0, 5);
    const L = p.license && lic[p.license];
    const body = `<article class="card">
<div class="crumb"><a href="/p/">글 모음</a> › <a href="/p/b/${encodeURIComponent(p.board)}.html">${b.icon} ${esc(b.name)}</a></div>
<h1>${esc(p.title)}</h1>
<div class="meta">${esc(p.author_nick || '덕질역 회원')} · <time datetime="${esc(p.created_at)}">${kdate(p.created_at)}</time>${p.updated_at && ymd(p.updated_at) !== ymd(p.created_at) ? ` · 수정 ${kdate(p.updated_at)}` : ''}</div>
<div class="body">${html}</div>
${(p.tags || []).length ? `<div class="tags">${p.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
${L ? `<div class="lic">이 글의 저작권: ${esc(L.name || L.id)}</div>` : ''}
<div class="cta"><a class="p" href="/main.html#/post/${p.id}">덕질역에서 보기 · 댓글</a><a href="/main.html#/board/${encodeURIComponent(p.board)}">${esc(b.name)} 게시판</a></div>
</article>
${same.length ? `<section class="card"><h2>${esc(b.name)}의 다른 글</h2><ul class="list">${same.map(item).join('')}</ul></section>` : ''}`;
    out.set(`p/${p.id}.html`, page({
      title: `${p.title} - ${b.name} | 덕질역`, desc, url, img: firstImg(p.body), type: 'article', body,
      ld: { '@context': 'https://schema.org', '@type': 'DiscussionForumPosting', headline: p.title, datePublished: p.created_at, dateModified: p.updated_at || p.created_at,
        author: { '@type': 'Person', name: p.author_nick || '덕질역 회원' }, url, mainEntityOfPage: url, articleSection: b.name, image: firstImg(p.body) || undefined,
        publisher: { '@type': 'Organization', name: '덕질역', logo: { '@type': 'ImageObject', url: SITE + '/images/logo-180.png' } } },
    }));
  }

  const used = boards.filter(b => posts.some(p => p.board === b.id)).concat([...new Set(posts.map(p => p.board))].filter(id => !boards.some(b => b.id === id)).map(bname));
  const chips = cur => `<div class="chips"><a href="/p/"${cur ? '' : ' class="on"'}>전체 ${posts.length}</a>${used.map(b => `<a href="/p/b/${encodeURIComponent(b.id)}.html"${cur === b.id ? ' class="on"' : ''}>${b.icon} ${esc(b.name)} ${posts.filter(p => p.board === b.id).length}</a>`).join('')}</div>`;
  out.set('p/index.html', page({
    title: '덕질역 글 모음 - 버스·철도 탑승기·출사기·교통 이야기', url: `${SITE}/p/`,
    desc: '덕질역 회원들이 쓴 버스 탑사기, 철도 탑승기, 출사기, 교통 잡담을 한곳에서 읽어요.',
    body: `<section class="card"><h1>덕질역 글 모음</h1><p style="color:var(--ink2);margin:0 0 12px">버스·철도 덕후들이 직접 타 보고, 찍고, 겪은 이야기예요. 댓글과 공감은 <a href="/main.html">덕질역</a>에서 할 수 있어요.</p>${chips('')}</section>
<section class="card"><ul class="list">${posts.map(item).join('')}</ul></section>`,
  }));
  for (const b of used) {
    const list = posts.filter(p => p.board === b.id);
    out.set(`p/b/${b.id}.html`, page({
      title: `${b.name} - 덕질역`, url: `${SITE}/p/b/${encodeURIComponent(b.id)}.html`, desc: b.desc ? `${b.desc} · 덕질역 ${b.name}` : `덕질역 ${b.name}의 글 ${list.length}개`,
      body: `<section class="card"><div class="crumb"><a href="/p/">글 모음</a></div><h1>${b.icon} ${esc(b.name)}</h1>${b.desc ? `<p style="color:var(--ink2);margin:0 0 12px">${esc(b.desc)}</p>` : ''}${chips(b.id)}</section>
<section class="card"><ul class="list">${list.map(item).join('')}</ul></section>`,
    }));
  }

  // sitemap
  const last = posts[0] ? ymd(posts[0].updated_at || posts[0].created_at) : ymd(new Date().toISOString());
  const urls = [[SITE + '/', null], [SITE + '/main', null], [SITE + '/p/', last], ...used.map(b => [`${SITE}/p/b/${encodeURIComponent(b.id)}.html`, last]),
    ...posts.map(p => [`${SITE}/p/${p.id}.html`, ymd(p.updated_at || p.created_at)]), [SITE + '/talk/', null], [SITE + '/about/ansh/', null], [SITE + '/privacy.html', null]];
  out.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `<url><loc>${esc(u)}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
  return out;
}

(async () => {
  const data = await load();
  const out = build(data);
  // 지워진 글의 페이지는 없애요
  const keep = new Set(out.keys());
  for (const dir of ['p', 'p/b']) {
    const d = path.join(ROOT, dir); if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) { const rel = dir + '/' + f; if (f.endsWith('.html') && !keep.has(rel)) { fs.unlinkSync(path.join(ROOT, rel)); console.log('지움', rel); } }
  }
  let n = 0;
  for (const [rel, txt] of out) {
    const f = path.join(ROOT, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
    if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === txt) continue;
    fs.writeFileSync(f, txt); n++;
  }
  console.log(`글 ${data.posts.length}개 · 파일 ${out.size}개 중 ${n}개 바뀜`);
})().catch(e => { console.error(e); process.exit(1); });
