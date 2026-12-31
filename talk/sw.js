/* 덕톡 서비스 워커 (/talk/ 전용): 화면 파일은 네트워크 먼저·안 되면 캐시, 📱 푸시 알림 보여 주기 */
const VER = 'deoktalk-v2';
const SHELL = ['./', 'index.html', 'talk.css', 'md.js', 'app.js', 'dialogs.js', 'voice.js', 'forum.js', 'wiki.js', 'import.js', 'bots.js', 'extras.js', 'notif.js', 'mod.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/badge-96.png', '../js/config.js', '../images/logo.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VER).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('deoktalk-') && k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => { if (res.ok && res.type === 'basic') { const cp = res.clone(); caches.open(VER).then(c => c.put(r, cp)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: r.mode === 'navigate' }).then(m => m || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: '덕톡', body: e.data && e.data.text() }; }
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    // 덕톡을 지금 보고 있으면 화면 안에서 알려 주니 푸시는 안 띄움 (시험 알림은 띄움)
    if (!d.test && cs.some(c => c.visibilityState === 'visible' && c.focused && /\/talk\//.test(c.url))) return;
    return self.registration.showNotification(d.title || '덕톡', { body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: d.tag || 'tk', renotify: true, data: { url: d.url || '/talk/' } });
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/talk/', location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => /\/talk\//.test(x.url));
    if (c) { c.postMessage({ tkGo: new URL(url).hash }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
self.addEventListener('pushsubscriptionchange', e => { /* 다음에 덕톡을 열면 notif.js가 구독을 다시 맞춤 */ });
