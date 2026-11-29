/* 지하철 운전 시뮬레이터용 작은 WebGL2 3D 렌더러 (외부 라이브러리 없음)
   좌표: x 오른쪽, y 위, z 앞(선로 방향, 구간 좌표 m). 열차 선두 = st.x */
(function () {
  'use strict';
  const WALL = 3.4, CEIL = 4.4, PH = 1.1, PSDX = 1.62, TW = 1.4, CARS = 10, CARL = 20;
  const VS = `#version 300 es
in vec3 p; in vec4 col; in vec2 uv; in float em;
uniform mat4 V, P; out vec4 vc; out vec2 vuv; out float vem; out vec3 wp; out float vd;
void main(){ vec4 v = V*vec4(p,1.); gl_Position = P*v; vc=col; vuv=uv; vem=em; wp=p; vd=v.z; }`;
  const FS = `#version 300 es
precision highp float;
in vec4 vc; in vec2 vuv; in float vem; in vec3 wp; in float vd;
uniform sampler2D tx; uniform float lamp; uniform vec3 fogc; uniform float fogd, head, ceilOn; uniform vec3 eyep; uniform vec4 stn; uniform vec2 trn;
out vec4 o;
float hs(vec3 q){ return fract(sin(dot(q, vec3(12.9898,78.233,37.719)))*43758.5453); }
void main(){
  vec4 t = texture(tx, vuv) * vc; if (t.a < .02) discard;
  vec3 al = pow(t.rgb, vec3(2.2));
  vec3 n = normalize(cross(dFdx(wp), dFdy(wp)));
  vec3 vdir = normalize(eyep - wp); if (dot(n, vdir) < 0.) n = -n;
  float inSt = max(step(stn.x, wp.z)*step(wp.z, stn.y), step(stn.z, wp.z)*step(wp.z, stn.w));
  float inTr = step(trn.x, wp.z)*step(wp.z, trn.y)*step(abs(wp.x), 1.38)*step(1.0, wp.y)*step(wp.y, 3.45);
  // 터널 등 (20m 간격 점광원)
  float dz = mod(wp.z + lamp + 10., 20.) - 10.;
  float d2 = wp.x*wp.x + (wp.y-4.2)*(wp.y-4.2) + dz*dz;
  float L = ceilOn * 3.2/(d2 + 5.) * (.55 + .45*max(dot(n, normalize(vec3(-wp.x, 4.2-wp.y, -dz))), 0.));
  L = max(L, inSt*.5); L = max(L, inTr*.42);
  // 전조등 (운전실 시점)
  vec3 hv = eyep - wp; float hd = length(hv);
  L += head * 2.2/(1. + hd*hd/150.) * max(dot(n, hv/hd), 0.) * smoothstep(0., 8., hd);
  L += .06 + .05*abs(n.y);
  float ao = .72 + .28*smoothstep(0., .7, wp.y) * (1. - .25*smoothstep(3.6, 4.4, wp.y));
  float g = vem < .5 ? .96 + .08*hs(floor(wp*14.)) : 1.;
  vec3 c = al * L * ao * g;
  // 유리: 프레넬 반사
  if (t.a < .9) c += pow(1. - max(dot(n, vdir), 0.), 3.) * vec3(.25,.3,.38) * (.4 + L);
  c = mix(c, al*1.6, vem);
  float f = clamp((vd-30.)/fogd, 0., 1.); f = f*f;
  c = mix(c, pow(fogc, vec3(2.2)), f);
  c = c/(c + .65)*1.65;                 // 톤매핑
  o = vec4(pow(c, vec3(1./2.2)), t.a);
}`;

  const hexCache = {};
  const C = (c, a) => {
    const k = c + '|' + a; if (hexCache[k]) return hexCache[k];
    let r = [1, 0, 1, 1];
    if (c[0] === '#') { let h = c.slice(1); if (h.length === 3) h = h.replace(/./g, '$&$&'); r = [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255, 1]; }
    else { const m = c.match(/[\d.]+/g).map(Number); r = [m[0] / 255, m[1] / 255, m[2] / 255, m.length > 3 ? m[3] : 1]; }
    if (a != null) r[3] = a; return hexCache[k] = r;
  };

  class Buf {
    constructor() { this.a = new Float32Array(1 << 16); this.n = 0; }
    v(x, y, z, c, u, v, e) { if (this.n + 10 > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; } const a = this.a, i = this.n; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = c[0]; a[i + 4] = c[1]; a[i + 5] = c[2]; a[i + 6] = c[3]; a[i + 7] = u; a[i + 8] = v; a[i + 9] = e; this.n += 10; }
    q(p0, p1, p2, p3, c, e) { this.v(...p0, c, 0, 0, e); this.v(...p1, c, 1, 0, e); this.v(...p2, c, 1, 1, e); this.v(...p0, c, 0, 0, e); this.v(...p2, c, 1, 1, e); this.v(...p3, c, 0, 1, e); }
  }

  function mat(rows) { // 행 우선 → 열 우선 Float32Array
    const m = new Float32Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m[c * 4 + r] = rows[r][c]; return m;
  }

  function create(W, H, scale) {
    const cv = document.createElement('canvas'); cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    const gl = cv.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    let prog;
    try { prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog)); } catch (e) { console.warn('3D 셰이더 실패', e); return null; }
    gl.useProgram(prog);
    const U = n => gl.getUniformLocation(prog, n);
    const uV = U('V'), uP = U('P'), uLamp = U('lamp'), uFog = U('fogc'), uFd = U('fogd'), uHead = U('head'), uCeil = U('ceilOn'), uEye = U('eyep'), uStn = U('stn'), uTrn = U('trn');
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    [['p', 3, 0], ['col', 4, 3], ['uv', 2, 7], ['em', 1, 9]].forEach(([n, sz, off]) => { const l = gl.getAttribLocation(prog, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 40, off * 4); });
    const mkTex = src => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    const wc = document.createElement('canvas'); wc.width = wc.height = 2; wc.getContext('2d').fillStyle = '#fff'; wc.getContext('2d').fillRect(0, 0, 2, 2);
    const white = mkTex(wc);
    const texs = {};   // 글자 판 텍스처
    const label = (key, w, h, fn) => { let t = texs[key]; if (t) return t.t; const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); fn(x, w, h); t = texs[key] = { t: mkTex(c), c, x, w, h, txt: '' }; return t.t; };
    const dynLabel = (key, w, h, txt, fn) => { let t = texs[key]; if (!t) { const c = document.createElement('canvas'); c.width = w; c.height = h; t = texs[key] = { t: mkTex(c), c, x: c.getContext('2d'), w, h, txt: null }; } if (t.txt !== txt) { t.txt = txt; fn(t.x, w, h); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, t.c); gl.generateMipmap(gl.TEXTURE_2D); } return t.t; };
    const FONT = "'Galmuri11',sans-serif";

    /* ---------- 장면 ---------- */
    let solid, glass, tl;   // 불투명, 반투명, 텍스처 목록(Map tex→Buf)
    const Q = (a, b, c, d, col, e, a2) => (a2 != null && a2 < 1 ? glass : solid).q(a, b, c, d, C(col, a2), e || 0);
    const TQ = (tex, a, b, c, d, e) => { let bf = tl.get(tex); if (!bf) tl.set(tex, bf = new Buf()); bf.q(a, b, c, d, [1, 1, 1, 1], e || 0); };
    // 상자 (바닥면 제외 선택 가능)
    const BX = (x1, x2, y1, y2, z1, z2, col, e, a) => {
      const P = (x, y, z) => [x, y, z];
      Q(P(x1, y2, z1), P(x2, y2, z1), P(x2, y2, z2), P(x1, y2, z2), col, e, a);
      Q(P(x1, y1, z1), P(x2, y1, z1), P(x2, y2, z1), P(x1, y2, z1), col, e, a);
      Q(P(x1, y1, z2), P(x2, y1, z2), P(x2, y2, z2), P(x1, y2, z2), col, e, a);
      Q(P(x1, y1, z1), P(x1, y1, z2), P(x1, y2, z2), P(x1, y2, z1), col, e, a);
      Q(P(x2, y1, z1), P(x2, y1, z2), P(x2, y2, z2), P(x2, y2, z1), col, e, a);
      if (y1 > 0) Q(P(x1, y1, z1), P(x2, y1, z1), P(x2, y1, z2), P(x1, y1, z2), col, e, a);
    };
    // x 고정 면 (옆면): y1~y2, z1~z2
    const WX = (x, y1, y2, z1, z2, col, e, a) => Q([x, y1, z1], [x, y2, z1], [x, y2, z2], [x, y1, z2], col, e, a);
    // 정면 판 (z 고정)
    const WZ = (z, x1, x2, y1, y2, col, e, a) => Q([x1, y1, z], [x2, y1, z], [x2, y2, z], [x1, y2, z], col, e, a);
    const TX = (tex, x, y1, y2, z1, z2, e) => TQ(tex, [x, y2, z1], [x, y2, z2], [x, y1, z2], [x, y1, z1], e);

    function station(st, w, side, name, o) {
      const a = side, z1 = w - 200, z2 = w + 25;
      if (z2 < st.zmin || z1 > st.zmax) return;
      // 승강장 바닥·턱·황색선
      BX(a * 1.55, a * WALL, 0, PH, z1, z2, '#aab2c0');
      WX(a * 1.55, 0, PH, z1, z2, '#6c7587');
      Q([a * 1.55, PH + .002, z1], [a * 1.85, PH + .002, z1], [a * 1.85, PH + .002, z2], [a * 1.55, PH + .002, z2], '#f2c200');
      // 승강장 쪽 벽(밝게) · 반대 벽 · 천장
      WX(a * WALL, 0, CEIL, z1, z2, '#8a98b0'); WX(-a * WALL, 0, CEIL, z1, z2, '#7c8aa3');
      if (!st.noCeil) WZ2(z1, z2);
      function WZ2(za, zb) { Q([-WALL, CEIL - .01, za], [WALL, CEIL - .01, za], [WALL, CEIL - .01, zb], [-WALL, CEIL - .01, zb], '#a9b4c6'); }
      // 이름판
      const nt = label('nm:' + name, 256, 64, (x, w2, h) => { x.fillStyle = '#1c5fd6'; x.fillRect(0, 0, w2, h); x.fillStyle = '#fff'; x.fillRect(4, 4, w2 - 8, 2); x.fillRect(4, h - 6, w2 - 8, 2); x.font = `bold 38px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name, w2 / 2, h / 2 + 2); });
      for (let wz = w - 190; wz <= w + 10; wz += 38) TX(nt, a * (WALL - .03), 2.1, 2.9, wz - 1.4, wz + 1.4, .35);
      // 승객
      (st.pax || []).forEach(p => { const wz = w - 190 + p.o * 195, px = a * p.x, h = p.h * .72; BX(px - .2, px + .2, PH, PH + h, wz - .14, wz + .14, p.c); BX(px - .12, px + .12, PH + h, PH + h + .24, wz - .12, wz + .12, '#e8c9a6'); });
      // 스크린도어
      const op = o.doors, blink = o.blink;
      const dt = label('dst:' + name, 256, 56, (x, w2, h) => { x.fillStyle = '#07100a'; x.fillRect(0, 0, w2, h); x.fillStyle = '#ffb020'; x.font = `bold 24px ${FONT}`; x.textAlign = 'left'; x.fillText(name, 10, 26); x.fillStyle = '#4cd964'; x.font = `15px ${FONT}`; x.fillText('수서 방면 · 약 3분', 10, 47); });
      const px = a * PSDX;
      for (let i = 0; i < 43; i++) {
        const pc = w - 3 - 5 * i; if (pc + 4.4 < st.zmin || pc - .7 > st.zmax) continue;
        if (o.far && Math.abs(pc - st.x) > 230) continue;
        WX(px, PH, 2.7, pc + .65, pc + 4.35, 'rgba(140,178,208,.40)', 0, .4);
        WX(px, PH, 2.7, pc + .6, pc + .68, '#28374b'); WX(px, PH, 2.7, pc + 4.32, pc + 4.4, '#28374b');
        if (op > 0) WX(px + a * .02, PH, 2.7, pc - .65, pc + .65, '#eef3fa', .8);
        const lw = .65 * (1 - op);
        WX(px, PH, 2.7, pc - .65, pc - .65 + lw, 'rgba(100,150,190,.62)', 0, .62); WX(px, PH, 2.7, pc + .65 - lw, pc + .65, 'rgba(100,150,190,.62)', 0, .62);
        BX(px - a * .05, px + a * .05, 2.7, 3.15, pc - .7, pc + 4.4, '#cdd3dc');
        const lc = o.doorsV > .02 ? (blink || o.doorsV === 1 ? '#ff453a' : '#7a2a26') : '#2fb344';
        WX(px - a * .06, 2.78, 2.93, pc - .25, pc + .25, lc, 1);
        if (i % 4 === 1) TX(dt, px - a * .06, 2.72, 3.12, pc + 1, pc + 3.8, .9);
      }
      // 기관사측 HMI
      { const hz = w + 9, hx = a * 1.95; BX(hx - .06, hx + .06, 1.1, 2.5, hz - .06, hz + .06, '#6b707a'); BX(hx - .42, hx + .42, 2.5, 3.1, hz - .08, hz + .08, '#9aa0ab');
        for (let q = 0; q < 6; q++) BX(hx - .32 + q * .11, hx - .25 + q * .11, 2.92, 3.0, hz - .1, hz - .08, q % 3 === 0 && o.doorsV > .02 ? '#ff453a' : '#2fb344', 1);
        BX(hx - .34, hx + .34, 2.62, 2.78, hz - .1, hz - .08, '#2a6fd6', .8); }
      // 정위치 전광판
      if (o.e != null && Math.abs(o.e) < 200) { const bz = w + 14, bx = a * 2.15, e = o.e, ok2 = Math.abs(e) <= .5, over = e < -.5;
        BX(bx - .05, bx + .05, 1.1, 3.4, bz - .05, bz + .05, '#7d8590'); BX(bx - .8, bx + .8, 3.4, 4.2, bz - .09, bz + .09, '#aeb5bf');
        const txt = (ok2 ? '양호' : over ? '초과' : '진입') + (e >= 0 ? '+' : '-') + String(Math.round(Math.abs(e) * 1000)).padStart(3, '0');
        const bt = dynLabel('board', 192, 128, txt, (x, w2, h) => { x.fillStyle = '#031208'; x.fillRect(0, 0, w2, h * .64); x.fillStyle = '#0a0a06'; x.fillRect(0, h * .64, w2, h * .36); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = over ? '#ff453a' : '#39ff6a'; x.font = `bold 50px ${FONT}`; x.fillText(ok2 ? '양호' : over ? '초과' : '진입', w2 / 2, h * .32); x.fillStyle = '#ffd34d'; x.font = `bold 32px ${FONT}`; x.fillText(`${e >= 0 ? '+' : '-'}${String(Math.round(Math.abs(e) * 1000)).padStart(3, '0')}mm`, w2 / 2, h * .82); });
        TQ(bt, [bx - .75, 4.15, bz - .1], [bx + .75, 4.15, bz - .1], [bx + .75, 3.45, bz - .1], [bx - .75, 3.45, bz - .1], .85); }
      // 정위치 표지
      Q([-1.15, .03, w], [1.15, .03, w], [1.15, .03, w + .25], [-1.15, .03, w + .25], '#ffd400');
      BX(a * 1.75 - .06, a * 1.75 + .06, PH, PH + 1.5, w - .06, w + .06, '#ff8a00');
      const st2 = label('stopmark', 64, 32, (x, w2, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w2, h); x.fillStyle = '#d33'; x.font = `bold 20px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('정위치', w2 / 2, h / 2 + 1); });
      TQ(st2, [a * 1.75 - .45, PH + 1.95, w - .1], [a * 1.75 + .45, PH + 1.95, w - .1], [a * 1.75 + .45, PH + 1.5, w - .1], [a * 1.75 - .45, PH + 1.5, w - .1], .3);
    }

    function train(st) {
      const fx = st.x, S = st.side, op = st.doorsV, dwell = st.phase === 'dwell';
      const interior = st.view === 6;
      for (let i = 0; i < CARS; i++) {
        const zf = fx - CARL * i - .15, zr = fx - CARL * (i + 1) + .15;
        if (zf < st.zmin || zr > st.zmax) continue;
        const body = '#cfd4dc', glassC = 'rgba(25,40,60,.55)';
        // 지붕·바닥
        BX(-TW, TW, .55, 1.0, zr, zf, '#3a3f49'); BX(-TW, TW, 3.45, 3.6, zr, zf, '#9aa1ae');
        Q([-TW, 1.0, zr], [TW, 1.0, zr], [TW, 1.0, zf], [-TW, 1.0, zf], '#5b6270');
        Q([-TW, PH, zr], [TW, PH, zr], [TW, PH, zf], [-TW, PH, zf], '#9a8f80');           // 객실 바닥
        Q([-TW + .05, 3.4, zr], [TW - .05, 3.4, zr], [TW - .05, 3.4, zf], [-TW + .05, 3.4, zf], '#e9edf3', .35);   // 객실 천장
        // 양쪽 옆면
        [-1, 1].forEach(sd => {
          const xo = sd * TW, xi = sd * (TW - .06), plat = dwell && sd === S;
          // 문 위치(5m 간격) 사이 벽
          let prev = zr;
          for (let k = 0; k < 4; k++) {
            const dc = fx - 3 - 5 * (i * 4 + k); if (dc - .65 < zr || dc + .65 > zf) continue;
            // 문 사이 벽면
            WX(xo, PH, 1.8, prev, dc - .65 + .0, body); WX(xo, 2.8, 3.45, prev, dc - .65, body);
            WX(xo, 1.8, 2.8, prev, dc - .65, glassC, 0, .55);
            WX(xi, PH, 1.75, prev, dc - .65, '#d7dbe2'); WX(xi, 2.85, 3.4, prev, dc - .65, '#e9edf3');
            // 문 윗부분
            WX(xo, 2.9, 3.45, dc - .65, dc + .65, body);
            const o2 = plat ? op : 0, lw = .65 * (1 - o2);
            WX(xo, PH, 2.9, dc - .65, dc - .65 + lw, '#b9bfc9'); WX(xo, PH, 2.9, dc + .65 - lw, dc + .65, '#b9bfc9');
            WX(xi, PH, 2.9, dc - .65, dc - .65 + lw, '#cfd4dc'); WX(xi, PH, 2.9, dc + .65 - lw, dc + .65, '#cfd4dc');
            if (o2 > 0) WX(xi - sd * .02, PH, 2.9, dc - .65 + lw, dc + .65 - lw, '#fff7dd', .7);
            // 주황 띠
            WX(xo + sd * .01, 1.4, 1.5, dc - .65, dc + .65, '#f08a1c');
            prev = dc + .65;
          }
          WX(xo, PH, 1.8, prev, zf, body); WX(xo, 2.8, 3.45, prev, zf, body); WX(xo, 1.8, 2.8, prev, zf, glassC, 0, .55);
          WX(xi, PH, 1.75, prev, zf, '#d7dbe2'); WX(xi, 2.85, 3.4, prev, zf, '#e9edf3');
          WX(xo + sd * .01, 1.4, 1.5, zr, zf, '#f08a1c');
          // 좌석
          BX(sd * 1.0, sd * (TW - .07), PH, PH + .42, zr + 1, zf - 1, '#d9731f');
          BX(sd * 1.28, sd * (TW - .07), PH + .42, PH + .95, zr + 1, zf - 1, '#d9731f');
        });
        // 천장 조명(객실)
        for (let z = zr + 2; z < zf - 1; z += 4) BX(-.35, .35, 3.36, 3.4, z, z + 1.6, '#fffbe8', 1);
        // 손잡이 봉
        BX(-.02, .02, 3.0, 3.04, zr + .6, zf - .6, '#c8ccd4', .2);
        // 객실 승객 (결정적 위치)
        if (interior || Math.abs(i - 2) < 3) for (let k = 0; k < 7; k++) { const sd = k % 2 ? 1 : -1, z = zr + 2 + ((k * 2.7 + i * 1.3) % 15), cc = ['#e5484d', '#3182f6', '#f5a623', '#2fb344', '#9b59b6', '#ddd'][(k + i) % 6]; BX(sd * 1.05, sd * 1.3, PH + .42, PH + 1.0, z, z + .4, cc); BX(sd * 1.1, sd * 1.25, PH + 1.0, PH + 1.22, z + .06, z + .34, '#e8c9a6'); }
      }
      // 선두 정면
      { const z = fx + .02;
        WZ(z, -TW, TW, .55, 3.6, '#cfd4dc'); WZ(z + .01, -1.1, 1.1, 1.9, 3.0, '#0c1520'); WZ(z + .01, -.15, .15, 1.0, 3.0, '#cfd4dc'); WZ(z + .015, -1.0, 1.0, 3.12, 3.4, '#07100a'); WZ(z + .02, -.85, .85, 3.18, 3.34, '#ffb020', .8);
        WZ(z + .015, -1.2, -.9, 1.2, 1.45, '#fff8d0', 1); WZ(z + .015, .9, 1.2, 1.2, 1.45, '#fff8d0', 1); WZ(z + .01, -TW, TW, 1.5, 1.6, '#f08a1c'); }
    }

    function tunnel(st) {
      const z0 = st.zmin, z1 = st.zmax;
      if (!st.noCeil) Q([-WALL, CEIL, z0], [WALL, CEIL, z0], [WALL, CEIL, z1], [-WALL, CEIL, z1], '#141a24');
      Q([-WALL, 0, z0], [WALL, 0, z0], [WALL, 0, z1], [-WALL, 0, z1], '#25282e');
      WX(-WALL, 0, CEIL, z0, z1, '#1a2130'); WX(WALL, 0, CEIL, z0, z1, '#161d2a');
      WX(-WALL + .01, 2.5, 2.7, z0, z1, '#0c1018'); WX(WALL - .01, 2.5, 2.7, z0, z1, '#0c1018');
      // 세그먼트 이음매
      for (let z = Math.ceil(z0 / 6) * 6; z < z1; z += 6) { WX(-WALL + .01, 0, CEIL, z, z + .06, '#0d121b'); WX(WALL - .01, 0, CEIL, z, z + .06, '#0a0f17'); }
      // 가공 전차선(강체)과 지지대, 케이블 트레이
      if (!st.noCeil) { BX(-.04, .04, 3.72, 3.84, z0, z1, '#2b2f36'); for (let z = Math.ceil((z0 - st.wo) / 6) * 6 + st.wo; z < z1; z += 6) { BX(-.03, .03, 3.84, CEIL, z, z + .06, '#555c68'); BX(-.5, .5, 3.7, 3.74, z, z + .06, '#555c68'); } }
      WX(-WALL + .02, 2.2, 2.32, z0, z1, '#111418'); WX(-WALL + .02, 1.95, 2.05, z0, z1, '#4a1612'); WX(WALL - .02, 2.2, 2.3, z0, z1, '#0f1216'); WX(WALL - .02, 1.1, 1.18, z0, z1, '#7b828d');
      // 도상(침목·레일)
      Q([-1.3, .01, z0], [1.3, .01, z0], [1.3, .01, z1], [-1.3, .01, z1], '#33302b');
      const sa = Math.max(z0, st.cz - 80), sb = Math.min(z1, st.cz + 160);
      for (let z = Math.ceil((sa - st.wo) / .7) * .7 + st.wo; z < sb; z += .7) Q([-1.15, .03, z], [1.15, .03, z], [1.15, .03, z + .22], [-1.15, .03, z + .22], '#4a4136');
      [-.72, .72].forEach(x => { BX(x - .03, x + .03, .06, .16, z0, z1, '#d2d8e2'); BX(x - .07, x + .07, 0, .06, z0, z1, '#6d7480'); });
      // 터널 등 (20m 간격)
      if (!st.noCeil) for (let z = Math.ceil((z0 - st.wo) / 20) * 20 + st.wo; z < z1; z += 20) BX(-.9, .9, CEIL - .06, CEIL - .01, z, z + 1.4, '#fff6c8', 1);
      // 비상 유도등
      for (let z = Math.ceil((z0 - st.wo) / 30) * 30 + st.wo + 7; z < z1; z += 30) { WX(WALL - .03, .6, .9, z, z + .5, '#2fe39b', 1); }
    }

    function signs(st) {
      st.curves.forEach(c => { if (c[0] > st.zmin && c[0] < st.zmax) { const t = label('lim' + c[2], 64, 64, (x, w, h) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 32, 30, 0, 7); x.fill(); x.strokeStyle = '#e5484d'; x.lineWidth = 6; x.stroke(); x.fillStyle = '#111'; x.font = `bold 28px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(c[2], 32, 34); }); TX(t, -WALL + .04, 1.4, 2.3, c[0] - .45, c[0] + .45, .3); } });
      if (st.phase === 'run') [100, 50, 25].forEach(d => { const z = st.len - d; if (z > st.zmin && z < st.zmax) { const t = label('dm' + d, 96, 56, (x, w, h) => { x.fillStyle = '#f5f5f5'; x.fillRect(0, 0, w, h); x.fillStyle = '#111'; x.font = `bold 34px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(d + 'm', w / 2, h / 2 + 2); }); TX(t, -st.side * (WALL - .04), 1.7, 2.3, z - .55, z + .55, .35); } });
    }

    function camera(st) {
      const fx = st.x, S = st.side, sw = st.stopW;
      let eye, tgt, fov = 48, noCeil = false;
      switch (st.view) {
        case 2: eye = [S * 2.7, PH + 1.7, sw + 20]; tgt = [0, 2.1, sw - 40]; break;                     // 승강장
        case 3: eye = [-S * 2.3, 1.9, fx + 11]; tgt = [0, 2.0, fx - 5]; fov = 60; break;              // 선두 앞에서
        case 4: eye = [S * 2.7, 2.5, fx - 9]; tgt = [0, 2.1, fx - 1]; fov = 62; break;                // 옆(승강장 쪽)
        case 5: eye = [7, 10, fx - 12]; tgt = [0, 1.5, fx - 4]; fov = 62; noCeil = true; break;     // 단면 조감
        case 6: eye = [.25, PH + 1.55, fx - 52]; tgt = [0, PH + 1.5, fx - 20]; fov = 66; break;       // 객실
        default: eye = [0, 2.3, fx - 1.5]; tgt = null;
      }
      let yaw, pitch;
      if (tgt) { const dx = tgt[0] - eye[0], dy = tgt[1] - eye[1], dz = tgt[2] - eye[2]; yaw = Math.atan2(dx, dz); pitch = Math.atan2(dy, Math.hypot(dx, dz)); if (st.view === 6 || st.view === 2) yaw += st.look * .9; }
      else { yaw = st.look * .9 + st.curveYaw; pitch = st.pitch; }
      return { eye, yaw, pitch, fov, noCeil };
    }

    function render(st) {
      const cam = camera(st); st.noCeil = cam.noCeil;
      const cz = st.view === 2 ? st.stopW - 30 : st.x; st.cz = cz;
      st.zmin = st.view === 1 ? st.x - 30 : Math.min(st.x - CARL * CARS - 20, cz - 230); st.zmax = Math.max(st.x, cz) + 320;
      solid = new Buf(); glass = new Buf(); tl = new Map();
      tunnel(st); signs(st);
      const o = { doors: st.doorsV, doorsV: st.doorsV, blink: st.blink, e: st.e, far: true };
      station({ ...st, pax: st.pax }, st.stopW, st.side, st.stName, o);
      if (st.prev) station({ ...st, pax: [] }, st.prev.w, st.prev.side, st.prev.n, { doors: 0, doorsV: 0, blink: 0, e: null, far: true });
      if (st.view !== 1) train(st);
      // 그리기
      gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(.02, .03, .045, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      const f = [sy * cp, sp, cy * cp], r = [cy, 0, -sy], u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]], e = cam.eye;
      const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      gl.uniformMatrix4fv(uV, false, mat([[r[0], r[1], r[2], -d(r, e)], [u[0], u[1], u[2], -d(u, e)], [f[0], f[1], f[2], -d(f, e)], [0, 0, 0, 1]]));
      const fo = 1 / Math.tan(cam.fov * Math.PI / 360), asp = W / H, n = .2, fa = 700;
      gl.uniformMatrix4fv(uP, false, mat([[fo / asp, 0, 0, 0], [0, fo, 0, 0], [0, 0, (fa + n) / (fa - n), -2 * fa * n / (fa - n)], [0, 0, 1, 0]]));
      gl.uniform1f(uLamp, -st.wo); gl.uniform1f(uHead, st.view === 1 ? 1 : 0); gl.uniform1f(uCeil, cam.noCeil ? 0 : 1); gl.uniform3f(uEye, e[0], e[1], e[2]);
      gl.uniform4f(uStn, st.stopW - 200, st.stopW + 25, st.prev ? st.prev.w - 200 : 1e9, st.prev ? st.prev.w + 25 : 1e9); gl.uniform2f(uTrn, st.x - CARL * CARS, st.x); gl.uniform3f(uFog, .02, .03, .045); gl.uniform1f(uFd, st.view === 5 ? 600 : 330);
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      const draw = (bf, tex) => { if (!bf.n) return; gl.bindTexture(gl.TEXTURE_2D, tex); gl.bufferData(gl.ARRAY_BUFFER, bf.a.subarray(0, bf.n), gl.DYNAMIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, bf.n / 10); };
      gl.disable(gl.BLEND); gl.depthMask(true);
      draw(solid, white); tl.forEach((bf, t) => draw(bf, t));
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      draw(glass, white); gl.depthMask(true);
    }

    return { canvas: cv, render };
  }

  window.Game3D = { create };
})();
