/* 덕질역 공용 지도 (window.KMap)
   카카오맵(JavaScript SDK, JS 키는 서버 trip 함수 /kjs 가 금고 'kakao_js_key'에서 — 공개 키, 카카오 앱 Web 플랫폼에 사이트 도메인 등록 필요)
   → 키가 없거나 SDK가 8초 안에 안 뜨거나 지도 그림(타일)이 6초 안에 안 뜨면 Leaflet + OpenStreetMap(cdnjs).
   쓰는 법: const h = KMap.mount(box, { center:[lat,lng], zoom, draw(M){…} }) — draw는 처음과 OSM으로 바뀔 때 다시 불림,
   상태가 바뀌면 h.redraw(). M: line · dot · pin · label · poly · clear · group() · fit · view · zoom · onZoom */
(function () {
  'use strict';
  const LEAFLET = { css: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css', js: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const add = (tag, attrs) => new Promise((ok, no) => { const el = document.createElement(tag); Object.assign(el, attrs); el.onload = ok; el.onerror = () => no(new Error('지도를 불러오지 못했어요.')); document.head.appendChild(el); });
  let leafP = null, kakaoP = null, kakaoBad = false;
  const leaflet = () => window.L ? Promise.resolve() : leafP || (leafP = add('link', { rel: 'stylesheet', href: LEAFLET.css }).then(() => add('script', { src: LEAFLET.js })).catch(e => { leafP = null; throw e; }));
  function kakaoSdk() {
    if (kakaoBad) return Promise.resolve(false);
    if (window.kakao && kakao.maps && kakao.maps.LatLng) return Promise.resolve(true);
    return kakaoP || (kakaoP = (async () => {
      const C = window.SITE_CONFIG || {};
      const url = (C.supabaseUrl || '').replace(/\/$/, ''); if (!url) return false;
      const r = await fetch(url + '/functions/v1/trip/kjs', { headers: { apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey } });
      const d = await r.json(); if (!d || !d.key) return false;
      await add('script', { src: 'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=' + encodeURIComponent(d.key) });
      if (!(window.kakao && kakao.maps && kakao.maps.load)) return false;
      return await Promise.race([new Promise(ok => kakao.maps.load(() => ok(!!kakao.maps.LatLng))), new Promise(ok => setTimeout(() => ok(false), 8000))]);
    })().catch(() => false));
  }
  // 카카오 지도 수준(level 1=가장 가까이) ↔ Leaflet 확대(zoom)
  const lv = z => Math.max(1, Math.min(14, Math.round(20 - z)));
  const zm = l => 20 - l;

  function kakaoDrawer(box, o) {
    const K = kakao.maps, LL = q => new K.LatLng(q[0], q[1]);
    box.innerHTML = '';
    const m = new K.Map(box, { center: LL(o.center || [37.5547, 126.9707]), level: lv(o.zoom || 13) });
    if (o.minZoom) m.setMaxLevel(lv(o.minZoom));
    if (o.maxZoom) m.setMinLevel(lv(o.maxZoom));
    m.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
    const tip = document.createElement('div'); tip.className = 'km-tip';
    const tipOv = new K.CustomOverlay({ content: tip, xAnchor: 0, yAnchor: 1.3, zIndex: 9 });
    const group = () => {
      let items = [];
      const keep = x => { x.setMap(m); items.push(x); return x; };
      const hover = (target, text) => {
        if (!text) return;
        K.event.addListener(target, 'mouseover', e => { tip.textContent = text; tipOv.setPosition(e.latLng); tipOv.setMap(m); });
        K.event.addListener(target, 'mousemove', e => tipOv.setPosition(e.latLng));
        K.event.addListener(target, 'mouseout', () => tipOv.setMap(null));
      };
      const overlay = (q, el, z, click) => {
        if (click) { el.style.cursor = 'pointer'; el.addEventListener('click', e => { e.stopPropagation(); click(e); }); }
        return keep(new K.CustomOverlay({ position: LL(q), content: el, xAnchor: .5, yAnchor: .5, zIndex: z, clickable: !!click }));
      };
      return {
        clear() { items.forEach(x => x.setMap(null)); items = []; tipOv.setMap(null); },
        line(pts, s) {
          const pl = keep(new K.Polyline({ path: pts.map(LL), strokeWeight: s.weight, strokeColor: s.color, strokeOpacity: s.opacity == null ? 1 : s.opacity, strokeStyle: s.dash === 'walk' || s.dash === 'dot' ? 'shortdot' : s.dash === 'car' ? 'shortdash' : 'solid' }));
          hover(pl, s.title); return pl;
        },
        dot(q, s, title, click) {
          const el = document.createElement('div'), d = s.r * 2;
          el.className = 'km-dot'; el.title = title || '';
          el.style.cssText = `width:${d}px;height:${d}px;border:${s.weight}px solid ${s.color};background:${s.fill};`;
          return overlay(q, el, s.z || (s.r > 6 ? 3 : 2), click);
        },
        pin(q, html, s = {}) {
          const el = document.createElement('div'); el.className = 'km-pin ' + (s.cls || ''); el.innerHTML = html; el.title = s.title || '';
          return overlay(q, el, s.z || 5, s.click);
        },
        label(q, text, s = {}) {
          const el = document.createElement('div'); el.className = 'km-lbl ' + (s.cls || ''); el.textContent = text;
          return keep(new K.CustomOverlay({ position: LL(q), content: el, xAnchor: -0.08, yAnchor: .5, zIndex: 4 }));
        },
        poly(rings, s) { return keep(new K.Polygon({ path: rings.map(LL), strokeWeight: s.weight || 1, strokeColor: s.color, strokeOpacity: 1, fillColor: s.fill, fillOpacity: s.fillOpacity == null ? 1 : s.fillOpacity })); },
      };
    };
    const base = group();
    const M = Object.assign(base, {
      kind: 'kakao', box, map: m, group,
      view(q, z) { m.relayout(); m.setCenter(LL(q)); if (z != null) m.setLevel(lv(z)); },
      fit(all, s = {}) {
        if (!all.length) return;
        const p = s.pad == null ? 28 : s.pad;
        const go = () => {
          m.relayout();
          if (all.length === 1) { m.setCenter(LL(all[0])); m.setLevel(lv(s.maxZoom || 15)); return; }
          const b = new K.LatLngBounds(); all.forEach(q => b.extend(LL(q))); m.setBounds(b, p, p, p, p);
          if (s.maxZoom && m.getLevel() < lv(s.maxZoom)) m.setLevel(lv(s.maxZoom));
        };
        go(); setTimeout(go, 300);
      },
      zoom: () => zm(m.getLevel()),
      onZoom(fn) { K.event.addListener(m, 'zoom_changed', fn); },
      relayout() { m.relayout(); },
      remove() { base.clear(); box.innerHTML = ''; },
      // 지도 그림(타일)이 실제로 떴는지 — 카카오 앱에 사이트 도메인이 등록 안 되면 회색만 나와요
      tilesOk: () => [...box.querySelectorAll('img')].some(i => i.complete && i.naturalWidth > 0 && /daumcdn|kakao/.test(i.src)),
    });
    return M;
  }

  function leafletDrawer(box, o) {
    box.innerHTML = '';
    const m = L.map(box, Object.assign({ scrollWheelZoom: o.wheel !== false, zoomControl: true, minZoom: o.minZoom, maxZoom: o.maxZoom || 19 }, o.leaflet || {})).setView(o.center || [37.5547, 126.9707], o.zoom || 13);
    if (!o.blank) L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(m);
    if (o.attrib) m.attributionControl.addAttribution(o.attrib);
    const group = () => {
      const g = L.layerGroup().addTo(m);
      return {
        clear() { g.clearLayers(); },
        line(pts, s) {
          const pl = L.polyline(pts, { color: s.color, weight: s.weight, opacity: s.opacity == null ? 1 : s.opacity, lineJoin: 'round', lineCap: 'round', dashArray: s.dash === 'walk' ? '1 8' : s.dash === 'dot' ? '2 8' : s.dash === 'car' ? '8 8' : null });
          if (s.title) pl.bindTooltip(esc(s.title), { sticky: true });
          return pl.addTo(g);
        },
        dot(q, s, title, click) {
          const c = L.circleMarker(q, { radius: s.r, color: s.color, weight: s.weight, fillColor: s.fill, fillOpacity: 1 });
          if (title) c.bindTooltip(esc(title)); if (click) c.on('click', click);
          return c.addTo(g);
        },
        pin(q, html, s = {}) {
          const mk = L.marker(q, { icon: L.divIcon({ className: 'km-pin ' + (s.cls || ''), html, iconSize: s.size || [22, 22] }) });
          if (s.title) mk.bindTooltip(esc(s.title)); if (s.click) mk.on('click', s.click);
          return mk.addTo(g);
        },
        label(q, text, s = {}) {
          // 글자만 보이게: 투명한 점에 늘 보이는 이름표
          return L.circleMarker(q, { radius: 1, opacity: 0, fillOpacity: 0, interactive: false })
            .bindTooltip(esc(text), { permanent: true, direction: 'right', offset: [8, 0], className: 'km-ltip ' + (s.cls || '') }).addTo(g);
        },
        poly(rings, s) { return L.polygon(rings, { color: s.color, weight: s.weight || 1, fillColor: s.fill, fillOpacity: s.fillOpacity == null ? 1 : s.fillOpacity, interactive: false, smoothFactor: 1 }).addTo(g); },
      };
    };
    const base = group();
    return Object.assign(base, {
      kind: 'osm', box, map: m, group,
      view(q, z) { m.invalidateSize(); m.setView(q, z == null ? m.getZoom() : z); },
      fit(all, s = {}) {
        if (!all.length) return;
        const go = () => { m.invalidateSize(); if (all.length === 1) m.setView(all[0], s.maxZoom || 15); else m.fitBounds(L.latLngBounds(all), { padding: [s.pad == null ? 28 : s.pad, s.pad == null ? 28 : s.pad], maxZoom: s.maxZoom }); };
        go(); setTimeout(go, 150);
      },
      zoom: () => m.getZoom(),
      onZoom(fn) { m.on('zoomend', fn); },
      relayout() { m.invalidateSize(); },
      remove() { try { m.remove(); } catch (e) {} },
      tilesOk: () => true,
    });
  }

  /* box에 지도를 붙여요. 반환값 h: h.M(지금 그리는 도구, 처음엔 null) · h.ready(첫 그리기 끝) · h.redraw() · h.remove() · h.kind */
  function mount(box, o = {}) {
    const h = { M: null, dead: false };
    const build = async () => {
      let M = null;
      if (!o.osm && await kakaoSdk()) { try { M = kakaoDrawer(box, o); } catch (e) { M = null; } }
      if (!M) {
        try { await leaflet(); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
        if (h.dead) return;
        M = leafletDrawer(box, o);
      }
      if (h.dead) { M.remove(); return; }
      h.M = M; h.kind = M.kind;
      box.classList.toggle('km-kakao', M.kind === 'kakao');
      if (o.onKind) o.onKind(M.kind);
      try { o.draw && o.draw(M); } catch (e) { console.error(e); }
      if (M.kind === 'kakao') setTimeout(() => {
        if (h.dead || h.M !== M || M.tilesOk()) return;
        kakaoBad = true; console.warn('카카오맵 그림이 안 떠서 OSM 지도로 바꿔요(카카오 앱의 Web 도메인 등록을 확인).');
        M.remove(); h.M = null; build();
      }, 6000);
    };
    h.ready = build();
    h.redraw = () => { if (h.M && !h.dead) { try { o.draw && o.draw(h.M); } catch (e) { console.error(e); } } };
    h.remove = () => { h.dead = true; if (h.M) h.M.remove(); h.M = null; };
    h.alive = () => !h.dead && document.body.contains(box);
    return h;
  }

  window.KMap = { mount, leaflet, kakaoSdk, esc };
})();
