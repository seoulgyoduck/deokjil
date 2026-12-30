/* 덕질역 서비스 워커: 화면 뼈대는 캐시해 두고, 글·댓글 같은 데이터는 항상 서버에서 가져와요. */
const VER = 'deokjil-v120';
const SHELL = ['main.html', 'index.html', 'offline.html', 'css/theme.css', 'js/config.js', 'js/api.js', 'js/common.js', 'js/app.js', 'js/photos.js', 'js/showcase.js', 'js/member.js', 'js/post_extras.js', 'js/kmap.js', 'js/bus.js', 'js/train_images.js', 'js/railtime.js', 'js/formation.js', 'js/metro_live.js', 'js/metromap.js', 'js/fare.js', 'js/trip_nat.js', 'js/tripnav.js', 'js/trip.js', 'js/japan.js', 'js/air.js', 'js/card.js', 'js/i18n.js', 'js/trainpass.js', 'js/todo.js', 'js/xfer.js', 'js/qna.js', 'js/exam.js', 'js/stamp.js', 'js/api_stamp.js', 'data/stamp-stations.json', 'js/chulbti.js', 'js/metrogame.js', 'js/alarm.js', 'js/dpanel.js', 'js/ads.js', 'js/metro.js', 'js/api_community.js', 'js/api_more.js', 'js/api_qa.js', 'js/community.js', 'js/market.js', 'js/mymap.js', 'js/mymap_config.js', 'js/tools.js', 'js/extras.js', 'css/community.css', 'css/clean.css', 'css/appshell.css', 'css/station_ui.css', 'css/motion.css', 'js/motion.js', 'js/appshell.js', 'js/game3d.js', 'js/admin_games.js', 'images/logo.png', 'images/icon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VER).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;   // 서버(Supabase)·외부 요청은 건드리지 않아요
  e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(VER).then(c => c.put(r, cp)); } return res; })
    .catch(() => caches.match(r).then(m => m || (r.mode === 'navigate' ? caches.match('offline.html') : Response.error()))));
});
// 알림을 누르면 열려 있는 덕질역 창으로 (발차 알람 · 막차 알림)
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || 'main.html#/alarm';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => /\/main(\.html)?/.test(x.url)) || cs[0];
    return c ? c.focus() : self.clients.openWindow(url);
  }));
});
