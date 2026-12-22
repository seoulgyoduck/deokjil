/* 덕질역 움직임 도우미 (css/motion.css와 짝)
   화면이 바뀔 때(app.js route() 끝에서 Motion.kick()) #content에 .mo-in을 1.2초 붙여 카드·목록이 차례로 올라오게 해요.
   실시간 새로고침(지하철·버스 15~30초)엔 안 붙어서 화면이 계속 움직이지 않아요. 스크롤해서 나타나는 건 js/scroll.js.
   '동작 줄이기'를 켠 기기에선 아무것도 안 해요. */
(function () {
  'use strict';
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t = null;
  function kick() {
    const content = document.getElementById('content'); if (!content || reduce) return;
    content.classList.remove('mo-in'); void content.offsetWidth; content.classList.add('mo-in');
    clearTimeout(t); t = setTimeout(() => content.classList.remove('mo-in'), 1200);
  }
  window.Motion = { kick };
})();
