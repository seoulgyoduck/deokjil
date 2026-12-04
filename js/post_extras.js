/* ==========================================================
   post_extras.js — 글쓰기·수정 화면에 붙는 것들 (사이트 글쓰기와 관리자 센터가 같이 써요)
   · 저작권(CCL) 고르기 · 글 보기 화면의 저작권 안내
   · "글의 사진을 사진 갤러리에도 올리기" 체크 → 저장할 때 갤러리 글을 만들거나 고치거나 빼요
   ========================================================== */
(function () {
  'use strict';
  const C = window.SITE_CONFIG, A = window.API;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LIC = () => C.licenses || [];
  const licOf = id => LIC().find(l => l.id === id) || LIC()[0] || { id: 'by-nc', name: 'CC BY-NC', desc: '' };
  const DEED = id => ({ cc0: 'https://creativecommons.org/publicdomain/zero/1.0/deed.ko', all: '' }[id] ?? `https://creativecommons.org/licenses/${id}/4.0/deed.ko`);

  /* 글 본문의 사진 주소 ([img] 태그 · 마크다운 · 사진 주소 한 줄) */
  const RE_TAG = /\[img(?:\s+\d{1,3}%?)?\]\s*((?:https?:\/\/|images\/)\S+)/gi;
  const RE_MD = /!\[[^\]]*\]\(\s*((?:https?:\/\/|images\/)[^\s)]+)\s*\)/gi;
  const RE_URL = /(?:https?:\/\/|images\/)[^\s)\]"'<>]+?\.(?:png|jpe?g|gif|webp)(?:\?[^\s)\]"'<>]*)?/gi;
  function imagesOf(body) {
    const set = new Set(), src = String(body || ''); let m;
    for (const re of [RE_TAG, RE_MD, RE_URL]) { re.lastIndex = 0; while ((m = re.exec(src))) set.add(m[1] || m[0]); }
    return [...set].filter(u => /^(https:\/\/|images\/)/.test(u)).slice(0, 10);
  }

  /* 글쓰기 폼에 넣을 칸 */
  function fieldsHtml(post, linked) {
    const cur = (post && post.license) || 'by-nc';
    const staff = (() => { const m = A.me && A.me(); return !!m && (m.role === 'admin' || m.role === 'author'); })();
    return `<div class="row pe-row" style="flex-wrap:wrap;align-items:flex-end;gap:12px">
      <div class="field" style="flex:1;min-width:220px"><label for="pe-lic">©️ 저작권 (CCL)</label>
        <select class="input" id="pe-lic" name="license">${LIC().map(l => `<option value="${esc(l.id)}"${l.id === cur ? ' selected' : ''}>${esc(l.name)} — ${esc(l.desc)}</option>`).join('')}</select></div>
      <div class="field" style="flex:1;min-width:220px"><label class="check"><input type="checkbox" name="toGallery"${linked ? ' checked' : ''}> 📸 글의 사진을 <b>사진 갤러리</b>에도 올리기</label>
        <small class="hint" id="pe-gnote">${linked ? '지금 갤러리에 올라가 있어요. 체크를 끄고 저장하면 갤러리에서 빠져요.' : '글에 있는 사진(최대 10장)이 갤러리에 한 묶음으로 올라가요.'}${staff ? '' : ' 운영진이 확인한 뒤에 공개돼요.'}</small></div>
    </div>`;
  }
  async function linkedOf(postId) { if (!postId || !A.showcaseOfPost) return null; try { return await A.showcaseOfPost(postId); } catch (e) { return null; } }

  /* 저장한 뒤: 체크 상태에 맞춰 갤러리를 고쳐요. 결과 안내 문구를 돌려줘요(없으면 '') */
  async function afterSave(saved, form, linked) {
    if (!A.showcaseFromPost || !form.toGallery) return '';
    const on = form.toGallery.checked, imgs = imagesOf(saved.body);
    try {
      if (on && imgs.length) {
        const r = await A.showcaseFromPost(saved.id, imgs, saved.title);
        return r.status === 'pending' ? '사진을 갤러리에 올렸어요. 운영진이 확인하면 공개돼요.' : '';
      }
      if (on && !imgs.length) return '글에 사진이 없어서 갤러리에는 올리지 않았어요.';
      if (!on && linked) { await A.showcaseFromPost(saved.id, [], ''); return ''; }
    } catch (e) { return '갤러리에 올리지 못했어요: ' + e.message; }
    return '';
  }

  /* 글 보기 화면의 저작권 안내 */
  function licenseBox(post) {
    const l = licOf(post.license), deed = DEED(l.id);
    return `<div class="share-banner pe-lic" role="note"><span class="em">©️</span><div>
      <div><b class="g">${deed ? `<a href="${esc(deed)}" target="_blank" rel="noopener license">${esc(l.name)}</a>` : esc(l.name)}</b> · ${esc(l.desc)}</div>
      <small>${l.id === 'all' ? '퍼 가려면 글쓴이에게 쪽지로 허락을 받아 주세요.' : `퍼 가실 땐 출처(${esc(C.name)} · ${esc(post.author || '글쓴이')})를 꼭 밝혀 주세요.`}</small>
      <div><b class="b">공감과 댓글은 글쓴이에게 큰 힘이 됩니다.</b></div></div></div>`;
  }

  window.PostExtras = { fieldsHtml, linkedOf, afterSave, licenseBox, imagesOf, licOf };
})();
