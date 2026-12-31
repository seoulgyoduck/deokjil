/* 덕톡 메시지 글 꾸미기 (안전하게: 먼저 HTML을 막고 나서 꾸밈)
   **굵게** *기울임* __밑줄__ ~~취소선~~ ||스포일러|| `코드` ```코드 블록``` > 인용 # 제목 -# 작은 글씨
   [글자](주소) · 주소 자동 링크 · <@사람> <@&역할> <#채널> · @everyone @here · :이모지: · <:이름:id> 서버 이모지 */
(() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EMOJI = {
    smile: '😄', grin: '😁', joy: '😂', rofl: '🤣', smiley: '😃', wink: '😉', blush: '😊', heart_eyes: '😍', kiss: '😘', yum: '😋', thinking: '🤔', neutral: '😐', expressionless: '😑',
    unamused: '😒', sweat: '😓', pensive: '😔', confused: '😕', upside: '🙃', money: '🤑', astonished: '😲', frown: '☹️', sad: '😢', cry: '😭', angry: '😠', rage: '😡', scream: '😱',
    sleepy: '😪', sleeping: '😴', mask: '😷', sunglasses: '😎', nerd: '🤓', clown: '🤡', ghost: '👻', skull: '💀', poop: '💩', robot: '🤖', alien: '👽', fire: '🔥', sparkles: '✨',
    star: '⭐', heart: '❤️', orange_heart: '🧡', yellow_heart: '💛', green_heart: '💚', blue_heart: '💙', purple_heart: '💜', broken_heart: '💔', '100': '💯', ok: '👌', thumbsup: '👍',
    '+1': '👍', thumbsdown: '👎', '-1': '👎', clap: '👏', wave: '👋', pray: '🙏', muscle: '💪', eyes: '👀', point_up: '☝️', raised_hands: '🙌', v: '✌️', tada: '🎉', party: '🥳',
    train: '🚆', metro: '🚇', bus: '🚌', tram: '🚊', bullettrain: '🚄', station: '🚉', ticket: '🎫', rail: '🛤️', light_rail: '🚈', monorail: '🚝', airplane: '✈️', plane: '✈️', takeoff: '🛫', landing: '🛬', ship: '🚢', car: '🚗',
    check: '✅', x: '❌', warning: '⚠️', question: '❓', exclamation: '❗', zzz: '💤', coffee: '☕', pizza: '🍕', chicken: '🍗', beer: '🍺', cake: '🍰', gift: '🎁', bell: '🔔', pin: '📌', camera: '📷'
  };
  const EMOJI_CATS = [
    ['😀', '사람', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 ☹️ 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾'],
    ['👍', '손', '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 👀 👁️ 🧠 🫶 🫡'],
    ['❤️', '마음', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 🕳️ 💬 💭 💤 ✨ 🔥 ⭐ 🌟 🎉 🎊 🎈 🎁 🏆 🥇 🥈 🥉 🎮 🎵 🎶 🔔 📢 📌 ✅ ❌ ⚠️ ❓ ❗ 🆗 🆕 🔴 🟠 🟡 🟢 🔵 🟣'],
    ['🚆', '교통', '🚂 🚃 🚄 🚅 🚆 🚇 🚈 🚉 🚊 🚝 🚞 🚋 🚌 🚍 🚎 🚐 🚑 🚒 🚓 🚕 🚗 🚙 🛻 🚚 🚛 🚜 🏎️ 🛵 🚲 🛴 🚏 🛣️ 🛤️ 🚥 🚦 🚧 ⚓ ⛵ 🚤 🛳️ ⛴️ 🚢 ✈️ 🛩️ 🛫 🛬 🪂 💺 🚁 🚟 🚠 🚡 🛰️ 🚀 🎫 🎟️ 🗺️ 🧭'],
    ['🍕', '음식', '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🍆 🥔 🥕 🌽 🌶️ 🥒 🥬 🥦 🧄 🧅 🍄 🥜 🍞 🥐 🥖 🥨 🥯 🥞 🧇 🧀 🍖 🍗 🥩 🥓 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥙 🍜 🍝 🍣 🍱 🍛 🍚 🍙 🍘 🥟 🍤 🍦 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 ☕ 🍵 🧃 🥤 🧋 🍺 🍻 🥂 🍷'],
    ['🐶', '동물·자연', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐢 🐍 🦖 🐙 🦀 🐠 🐬 🐳 🦈 🌸 🌹 🌻 🌷 🌱 🌲 🌳 🍀 🍁 🍂 ☀️ 🌤️ ⛅ 🌧️ ⛈️ ❄️ ☃️ 🌈 🌙 ⭐ 🌍']
  ];
  const EMOJI_ALL = EMOJI_CATS.flatMap(c => c[2].split(' '));
  // ctx: { user(id)→{name}, role(id)→{name,color}, channel(id)→{name}, me, myRoles:Set }
  function render(src, ctx = {}) {
    src = String(src || '');
    const keep = [];
    const hold = html => '\u0000' + (keep.push(html) - 1) + '\u0000';
    // 코드 블록·인라인 코드는 먼저 떼어 둠
    src = src.replace(/```(?:([\w+-]{1,20})\n)?([\s\S]*?)```/g, (m, lang, code) => hold(`<pre class="md-pre"${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(code.replace(/^\n|\n$/g, ''))}</code></pre>`));
    src = src.replace(/`([^`\n]+)`/g, (m, c) => hold(`<code class="md-code">${esc(c)}</code>`));
    let h = esc(src);
    // 멘션
    h = h.replace(/&lt;@([0-9a-f-]{36})&gt;/g, (m, id) => { const u = ctx.user && ctx.user(id); return hold(`<span class="mention${id === ctx.me ? ' me' : ''}" data-user="${id}">@${esc(u ? u.name : '알 수 없는 사용자')}</span>`); });
    h = h.replace(/&lt;@&amp;([0-9a-f-]{36})&gt;/g, (m, id) => { const r = ctx.role && ctx.role(id); return hold(`<span class="mention role${ctx.myRoles && ctx.myRoles.has(id) ? ' me' : ''}"${r && r.color ? ` style="--rc:${esc(r.color)}"` : ''}>@${esc(r ? r.name : '지워진 역할')}</span>`); });
    h = h.replace(/&lt;#([0-9a-f-]{36})&gt;/g, (m, id) => { const c = ctx.channel && ctx.channel(id); return hold(`<span class="mention ch" data-channel="${id}">${c && c.kind === 'voice' ? '🔊' : '#'}${esc(c ? c.name : '알 수 없는 채널')}</span>`); });
    h = h.replace(/&lt;:([a-z0-9_]{2,32}):([0-9a-f-]{36})&gt;/g, (m, n, id) => { const e = ctx.emoji && ctx.emoji(id); return hold(e ? `<img class="cemo" src="${esc(e.url)}" alt=":${n}:" title=":${n}:" loading="lazy">` : `:${esc(n)}:`); });
    h = h.replace(/(^|[^\u200b\w])@(everyone|here)\b/g, (m, a, w) => a + hold(`<span class="mention me">@${w}</span>`));
    // 링크: [글자](주소) → 주소 자동
    h = h.replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => hold(`<a href="${u}" target="_blank" rel="noopener noreferrer nofollow" title="${u}">${t}</a>`));
    h = h.replace(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g, u => hold(`<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>`));
    // 이모지 :이름:
    h = h.replace(/:([a-z0-9_+\-]{1,30}):/g, (m, n) => EMOJI[n] ? EMOJI[n] : m);
    // 줄 단위: 제목·인용·작은 글씨·목록
    const lines = h.split('\n'); let out = [], quote = [];
    const flushQ = () => { if (quote.length) { out.push(`<blockquote class="md-q">${quote.join('<br>')}</blockquote>`); quote = []; } };
    for (const ln of lines) {
      let m;
      if ((m = ln.match(/^&gt; ?(.*)$/))) { quote.push(inline(m[1])); continue; }
      flushQ();
      if ((m = ln.match(/^(#{1,3}) (.+)$/))) out.push(`<div class="md-h${m[1].length}">${inline(m[2])}</div>`);
      else if ((m = ln.match(/^-# (.+)$/))) out.push(`<div class="md-sub">${inline(m[1])}</div>`);
      else if ((m = ln.match(/^\s*[-*] (.+)$/))) out.push(`<div class="md-li">• ${inline(m[1])}</div>`);
      else out.push(inline(ln) + '\n');
    }
    flushQ();
    h = out.join('').replace(/\n$/, '').replace(/\n/g, '<br>');
    // 떼어 둔 것 돌려놓기 (여러 번 겹쳐 있을 수 있음)
    for (let k = 0; k < 3 && h.includes('\u0000'); k++) h = h.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[+i]);
    return h;
  }
  function inline(s) {
    return s.replace(/\|\|(.+?)\|\|/g, '<span class="spoiler" tabindex="0">$1</span>')
      .replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/__(.+?)__/g, '<u>$1</u>').replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>').replace(/(^|[^\w])_(?!\s)(.+?)_(?!\w)/g, '$1<i>$2</i>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>');
  }
  // 이모지만 있는 짧은 메시지는 크게
  const jumbo = s => { let t = String(s || '').trim(); if (/^(\s*<:[a-z0-9_]{2,32}:[0-9a-f-]{36}>)+\s*$/.test(t)) return (t.match(/<:/g) || []).length <= 6 && !/[^\s<>:a-z0-9_-]/.test(t); if (!t || t.length > 40) return false; const seg = [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(t.replace(/\s+/g, ''))].map(x => x.segment); return seg.length <= 6 && seg.every(g => /\p{Extended_Pictographic}/u.test(g)); };
  // 미리 보기용 글자만 (알림·답장)
  const plain = (s, ctx = {}) => String(s || '').replace(/<@([0-9a-f-]{36})>/g, (m, id) => '@' + ((ctx.user && ctx.user(id)) || { name: '?' }).name)
    .replace(/<@&([0-9a-f-]{36})>/g, (m, id) => '@' + ((ctx.role && ctx.role(id)) || { name: '역할' }).name)
    .replace(/<#([0-9a-f-]{36})>/g, (m, id) => '#' + ((ctx.channel && ctx.channel(id)) || { name: '채널' }).name)
    .replace(/<:([a-z0-9_]{2,32}):[0-9a-f-]{36}>/g, ':$1:')
    .replace(/```[\s\S]*?```/g, '[코드]').replace(/[*_~|`>#]/g, '').replace(/\s+/g, ' ').trim();
  // 유튜브 주소 → 영상 번호
  const youtube = s => { const m = String(s || '').match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/); return m ? m[1] : null; };
  window.TalkMD = { render, plain, jumbo, youtube, esc, EMOJI, EMOJI_CATS, EMOJI_ALL };
})();
