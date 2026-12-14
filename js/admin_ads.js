/* 운영진 센터 — 💰 광고 (site_settings.data.ads, 사이트 js/ads.js가 읽음) */
(function () {
  'use strict';
  const A = window.API, { esc, alertBox } = window.Common;
  const $ = (s, r = document) => r.querySelector(s);
  const PC = [[728, 90], [970, 90], [468, 60], [300, 250]], MO = [[320, 50], [320, 100], [300, 100], [300, 250]];
  const DEF = { on: false, count: 3, pc: '', pw: 728, ph: 90, mobile: '', mw: 320, mh: 50, pages: ['home', 'board', 'post'] };

  const sizeOpts = (list, w, h) => {
    const cur = w + 'x' + h, has = list.some(([a, b]) => a + 'x' + b === cur);
    return (has ? '' : `<option value="${cur}" selected>${w}×${h}</option>`) + list.map(([a, b]) => `<option value="${a}x${b}"${a + 'x' + b === cur ? ' selected' : ''}>${a}×${b}</option>`).join('');
  };

  async function view(main) {
    const s = await A.getSettings();
    const c = Object.assign({}, DEF, s.ads || {});
    const P = window.Ads ? window.Ads.PAGES : {};
    main.innerHTML = `<h2 class="page-title">💰 광고</h2>
      <div class="msg info">광고 회사(예: HilltopAds)에서 받은 <b>배너 광고 코드</b>를 붙여 넣으세요. 저장하면 <b>배포 없이 바로</b> 사이트에 나와요.<br>
        광고는 고른 화면에 <b>1~3칸</b>(위·가운데·아래) 나오고, 격리된 칸(sandbox) 안에서 돌아서 사이트를 다른 곳으로 넘기거나 로그인 정보에 손댈 수 없어요.<br>
        ⚠️ 팝언더·푸시·다이렉트 링크 광고는 넣지 마세요. 배너(Banner) 형식만 써요.</div>
      <form id="adf" class="form">
        <label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="adOn" ${c.on ? 'checked' : ''}> <b>광고 켜기</b></label>
        <fieldset><legend>🖥 PC 배너</legend>
          <div class="field"><label for="adPc">광고 코드</label><textarea class="input code" id="adPc" rows="6" spellcheck="false" maxlength="8000" placeholder="&lt;script …&gt;&lt;/script&gt;">${esc(c.pc)}</textarea></div>
          <div class="field"><label for="adPs">크기</label><select class="input" id="adPs">${sizeOpts(PC, c.pw, c.ph)}</select></div>
          <div class="field"><label for="adPz">화면에 보일 크기</label><select class="input" id="adPz">${[100, 80, 70, 60, 50, 40].map(n => `<option value="${n}"${+(c.ps || 100) === n ? ' selected' : ''}>${n}%${n === 100 ? ' (원래 크기)' : ''}</option>`).join('')}</select><div class="hint">광고 회사 배너 크기는 그대로 두고 사이트에서만 줄여 보여요.</div></div>
        </fieldset>
        <fieldset><legend>📱 휴대폰 배너 (비우면 휴대폰에선 PC 코드)</legend>
          <div class="field"><label for="adMo">광고 코드</label><textarea class="input code" id="adMo" rows="6" spellcheck="false" maxlength="8000">${esc(c.mobile)}</textarea></div>
          <div class="field"><label for="adMs">크기</label><select class="input" id="adMs">${sizeOpts(MO, c.mw, c.mh)}</select></div>
          <div class="field"><label for="adMz">화면에 보일 크기</label><select class="input" id="adMz">${[100, 80, 70, 60, 50, 40].map(n => `<option value="${n}"${+(c.ms || 100) === n ? ' selected' : ''}>${n}%${n === 100 ? ' (원래 크기)' : ''}</option>`).join('')}</select><div class="hint">광고 회사 배너 크기는 그대로 두고 사이트에서만 줄여 보여요.</div></div>
        </fieldset>
        <div class="field"><label for="adN">한 화면 광고 수</label><select class="input" id="adN">${[1, 2, 3].map(n => `<option value="${n}"${+c.count === n ? ' selected' : ''}>${n}개 — ${['아래', '위·아래', '위·가운데·아래'][n - 1]}</option>`).join('')}</select></div>
        <fieldset><legend>광고를 넣을 화면</legend>
          ${Object.entries(P).map(([k, t]) => `<label style="display:inline-flex;gap:6px;margin:4px 14px 4px 0"><input type="checkbox" name="pg" value="${k}" ${(c.pages || []).includes(k) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
          <div class="hint">로그인·회원가입·덕질호 발매기·디스코드 관리·실시간 전철·노선도·게임 화면에는 넣지 않아요.</div>
        </fieldset>
        <div class="row"><button class="btn" type="button" id="adPrev">👀 미리 보기</button><button class="btn primary" type="submit">💾 저장</button></div>
        <div class="err-line" role="alert"></div>
      </form>
      <div id="adBox" style="margin-top:14px"></div>`;
    const read = () => {
      const [pw, ph] = $('#adPs').value.split('x').map(Number), [mw, mh] = $('#adMs').value.split('x').map(Number);
      return { on: $('#adOn').checked, count: +$('#adN').value, pc: $('#adPc').value.trim(), pw, ph, mobile: $('#adMo').value.trim(), mw, mh, ps: +$('#adPz').value, ms: +$('#adMz').value, pages: [...main.querySelectorAll('input[name=pg]:checked')].map(x => x.value) };
    };
    $('#adPrev').onclick = () => {
      const v = read(), box = $('#adBox'); box.innerHTML = '';
      if (!window.Ads) return;
      [['🖥 PC', v.pc, v.pw, v.ph, v.ps], ['📱 휴대폰', v.mobile || v.pc, v.mw, v.mh, v.ms]].forEach(([t, code, w, h, s]) => {
        if (!code) return;
        const d = document.createElement('div'); d.className = 'ad-slot'; d.innerHTML = `<span class="ad-label">${t} ${w}×${h}${s < 100 ? ' · ' + s + '%' : ''}</span>`;
        d.appendChild(window.Ads.frame(code, w, h, s)); box.appendChild(d);
      });
      if (!box.children.length) box.innerHTML = '<div class="msg">광고 코드를 먼저 넣어 주세요.</div>';
    };
    $('#adf').onsubmit = async e => {
      e.preventDefault();
      const v = read();
      if (v.on && !v.pc && !v.mobile) { $('#adf .err-line').textContent = '광고를 켜려면 코드를 하나 이상 넣어 주세요.'; return; }
      if (/popunder|pop-under|onclick\s*=|window\.open/i.test(v.pc + v.mobile) && !confirm('팝언더·새 창 광고처럼 보이는 코드가 있어요. 그래도 저장할까요?')) return;
      try {
        const cur = await A.getSettings();
        await A.saveSettings({ ...cur, ads: v });
        alertBox(v.on ? '저장했어요. 사이트를 새로고침하면 광고가 나와요.' : '저장했어요. 지금은 광고가 꺼져 있어요.', '저장 완료', '✅');
      } catch (x) { $('#adf .err-line').textContent = x.message; }
    };
  }
  window.AdminAds = { view, handles: p => p === 'ads' };
})();
