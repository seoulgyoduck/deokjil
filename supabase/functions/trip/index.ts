// 덕질역 — 종합 길찾기(버스·지하철·도보) 서버
// · 서울시 경로정보조회 서비스(ws.bus.go.kr pathinfo, 공공데이터포털 '서울특별시_경로정보조회 서비스' 활용신청 필요)
//   getLocationInfo(장소 찾기) · getPathInfoByBus / BySubway / ByBusNSub(좌표 → 대중교통 경로)
// · 인증키는 capital-bus 와 같은 운영진 공공데이터포털 키 BUS_DATA_KEY. 하루 1,000회라 bus_cache 에 저장하고 bus_quota 로 셈(종류 p:poi · p:bus · p:sub · p:mix)
// · 주소: /functions/v1/trip/poi?q=   /path?sx&sy&ex&ey[&mode=bus] (경도·위도)   /status   /probe(인증키 값은 돌려주지 않고 응답 코드만)
// · 실제 장소·도로명/지번 주소: /geo?q=[&lat&lng] — 카카오 로컬(비밀값 KAKAO_REST_KEY 또는 금고 'kakao_rest_key'가 있을 때만, 없으면 빈 목록). bus_cache 'g:' 7일
//   OpenStreetMap Photon·Nominatim 은 클라우드 서버 주소를 403으로 막아서 화면(js/trip.js)이 브라우저에서 바로 불러요.
// · /kjs = 카카오맵 JS 키(공개 키, 없으면 null → 화면은 OSM 지도)
// · 실제 길 모양: /walk?a=경도,위도&b=경도,위도 (걷는 길, FOSSGIS OSRM foot)  /drive?pts=경도,위도;… (버스 정류장 사이 찻길, 25점까지)
//   bus_cache 'w:'·'d:' 30일. 공공데이터포털 호출 수와 상관없어요.
const SEOUL = "http://ws.bus.go.kr/api/rest/pathinfo/";
const TIMEOUT_MS = 12_000;
const DAILY_LIMIT = Number(Deno.env.get("BUS_DAILY_LIMIT") ?? "0") || 950;
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const rawKey = () => (Deno.env.get("BUS_DATA_KEY") || "").trim();
const svcKey = () => { const k = rawKey(); try { return k.includes("%") ? decodeURIComponent(k) : k; } catch { return k; } };
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

type Row = Record<string, unknown>;
class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const t = (v: unknown): string | null => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : null;
const n = (v: unknown): number | null => { const s = t(v); if (s === null) return null; const x = Number(s); return Number.isFinite(x) ? x : null; };
const arr = (v: unknown): Row[] => Array.isArray(v) ? v as Row[] : v && typeof v === "object" ? [v as Row] : [];

/* ---------- 저장 · 호출 수 (capital-bus 와 같은 방식) ---------- */
async function cacheGet(k: string): Promise<{ data: unknown; at: number } | null> {
  try {
    const r = await db(`bus_cache?key=eq.${encodeURIComponent(k)}&select=data,fetched_at`);
    const rows = r.ok ? await r.json() as Row[] : [];
    return rows[0] ? { data: rows[0].data, at: Date.parse(String(rows[0].fetched_at)) } : null;
  } catch { return null; }
}
async function cacheSet(k: string, data: unknown) {
  await db("bus_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: k, data, fetched_at: new Date().toISOString() }) }).catch(() => {});
}
async function takeCall(kind: string): Promise<boolean> {
  try {
    const r = await db("rpc/bus_take_call", { method: "POST", body: JSON.stringify({ p_kind: kind, p_limit: DAILY_LIMIT }) });
    return r.ok ? (await r.json()) === true : true;
  } catch { return true; }
}
const inflight = new Map<string, Promise<{ data: unknown; at: number; stale?: boolean }>>();
function cached(k: string, ttl: number, kind: string, load: () => Promise<unknown>) {
  if (inflight.has(k)) return inflight.get(k)!;
  const p = (async () => {
    const c = await cacheGet(k);
    if (c && Date.now() - c.at < ttl * 1000) return c;
    if (!(await takeCall(kind))) {
      if (c) return { ...c, stale: true };
      throw new ApiError(429, "LIMIT", "오늘 길찾기 조회 한도를 다 썼어요. 내일 다시 해 주세요.");
    }
    try { const data = await load(); await cacheSet(k, data); return { data, at: Date.now() }; }
    catch (e) { if (c && !(e instanceof ApiError && e.status === 400)) return { ...c, stale: true }; throw e; }
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

// 공공데이터포털 호출 수를 세지 않는 저장(OSM 쪽)
function cachedFree(k: string, ttl: number, load: () => Promise<unknown>) {
  if (inflight.has(k)) return inflight.get(k)!;
  const p = (async () => {
    const c = await cacheGet(k);
    if (c && Date.now() - c.at < ttl * 1000) return c;
    try { const data = await load(); if (!(Array.isArray(data) && !data.length)) await cacheSet(k, data); return { data, at: Date.now() }; }
    catch (e) { if (c) return { ...c, stale: true }; throw e; }
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

/* ---------- 실제 장소·주소 찾기 ---------- */
const UA = { "User-Agent": "deokjil.xyz-trip/1.0 (+https://deokjil.xyz)", "Accept-Language": "ko" };
const getJson = async (u: string, headers: Record<string, string> = UA) => {
  const r = await fetch(u, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new ApiError(502, "UPSTREAM", "장소 서버 응답 " + r.status);
  return await r.json();
};
type Place = { n: string; addr: string; lat: number; lng: number; kind: string };
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
// 카카오 키: 함수 비밀값 KAKAO_REST_KEY → 없으면 DB 금고 'kakao_rest_key'(v54 kakao_key())
let kakaoVault = "", kakaoAt = 0;
async function kakaoKey(): Promise<string> {
  const env = (Deno.env.get("KAKAO_REST_KEY") || "").trim(); if (env) return env;
  if (kakaoAt && Date.now() - kakaoAt < (kakaoVault ? 36e5 : 3e5)) return kakaoVault;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/kakao_key`, { method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" }, body: "{}" });
    kakaoVault = r.ok ? String(await r.json() ?? "").trim() : ""; kakaoAt = Date.now();
  } catch (_) { /* 없음 */ }
  return kakaoVault;
}
// 카카오맵 JS 키(화면에 보이는 공개 키, 카카오 앱에 등록한 사이트 도메인에서만 동작): 비밀값 KAKAO_JS_KEY → 금고 'kakao_js_key'(v55)
let kjs = "", kjsAt = 0;
async function kakaoJsKey(): Promise<string> {
  const env = (Deno.env.get("KAKAO_JS_KEY") || "").trim(); if (env) return env;
  if (kjsAt && Date.now() - kjsAt < (kjs ? 36e5 : 3e5)) return kjs;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/kakao_js_key`, { method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" }, body: "{}" });
    kjs = r.ok ? String(await r.json() ?? "").trim() : ""; kjsAt = Date.now();
  } catch (_) { /* 없음 */ }
  return kjs;
}
async function kakao(q: string, lat: number, lng: number): Promise<Place[]> {
  const key = await kakaoKey(); if (!key) return [];
  const h = { Authorization: "KakaoAK " + key };
  const bias = Number.isFinite(lat) ? `&y=${lat}&x=${lng}&sort=accuracy` : "";
  const [a, k] = await Promise.all([
    getJson(`https://dapi.kakao.com/v2/local/search/address.json?size=10&query=${encodeURIComponent(q)}`, h).catch(() => null),
    getJson(`https://dapi.kakao.com/v2/local/search/keyword.json?size=15${bias}&query=${encodeURIComponent(q)}`, h).catch(() => null),
  ]);
  if (!a && !k) throw new ApiError(502, "UPSTREAM", "카카오 장소 검색 실패");   // 실패는 저장하지 않게
  const out: Place[] = [];
  for (const d of arr((a as Row | null)?.documents)) {
    const road = (d.road_address ?? null) as Row | null, jb = (d.address ?? null) as Row | null;
    out.push({ n: t(road?.address_name) ?? t(d.address_name) ?? q, addr: t(jb?.address_name) ?? "", lat: n(d.y)!, lng: n(d.x)!, kind: "addr" });
  }
  for (const d of arr((k as Row | null)?.documents)) out.push({ n: t(d.place_name) ?? "", addr: t(d.road_address_name) ?? t(d.address_name) ?? "", lat: n(d.y)!, lng: n(d.x)!, kind: "place" });
  return out.filter((p) => p.n && Number.isFinite(p.lat) && Number.isFinite(p.lng));
}
async function geo(q: string, lat: number, lng: number): Promise<Place[]> {
  const seen = new Set<string>();
  return (await kakao(q, lat, lng)).filter((p) => { const k = p.n + "@" + p.lat.toFixed(3) + "," + p.lng.toFixed(3); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((p) => ({ ...p, lat: r6(p.lat), lng: r6(p.lng) })).slice(0, 15);
}

/* ---------- 실제 길 모양 (OSRM) ---------- */
const OSRM = { foot: "https://routing.openstreetmap.de/routed-foot/route/v1/driving/", car: "https://routing.openstreetmap.de/routed-car/route/v1/driving/" };
const ll5 = (v: number) => Math.round(v * 1e5) / 1e5;
async function osrm(kind: "foot" | "car", pts: number[][]) {
  const d = await getJson(OSRM[kind] + pts.map((p) => `${p[0]},${p[1]}`).join(";") + "?overview=full&geometries=geojson") as Row;
  const r = arr(d.routes)[0]; if (!r || t(d.code) !== "Ok") throw new ApiError(404, "NO_ROUTE", "길을 찾지 못했어요.");
  const c = (((r.geometry ?? {}) as Row).coordinates ?? []) as number[][];
  return { pts: c.map((p) => [ll5(p[1]), ll5(p[0])]), m: Math.round(n(r.distance) ?? 0), s: Math.round(n(r.duration) ?? 0) };
}
const parsePts = (s: string) => s.split(";").map((x) => x.split(",").map(Number)).filter((p) => p.length === 2 && inKorea(p[0], p[1]));

/* ---------- 부르기 ---------- */
async function raw(op: string, params: Record<string, string>): Promise<{ code: string; msg: string; items: Row[]; body?: string }> {
  if (!svcKey()) throw new ApiError(503, "KEY", "길찾기 인증키를 준비하고 있어요.");
  const u = new URL(SEOUL + op);
  u.searchParams.set("serviceKey", svcKey()); u.searchParams.set("resultType", "json");
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  let s: string;
  try { const r = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT_MS) }); s = await r.text(); }
  catch { throw new ApiError(502, "UPSTREAM", "경로 서버에 연결하지 못했어요."); }
  let d: Row;
  try { d = JSON.parse(s); }
  catch {
    const code = /<returnReasonCode>\s*(\d+)/.exec(s)?.[1] ?? /<headerCd>\s*(\d+)/.exec(s)?.[1] ?? "?";
    const msg = /<returnAuthMsg>([^<]*)/.exec(s)?.[1] ?? /<headerMsg>([^<]*)/.exec(s)?.[1] ?? s.slice(0, 80);
    return { code: "G" + code, msg, items: [], body: s.slice(0, 300) };
  }
  const h = (d.msgHeader ?? {}) as Row;
  return { code: t(h.headerCd) ?? "?", msg: t(h.headerMsg) ?? "", items: arr(((d.msgBody ?? {}) as Row).itemList), body: s.slice(0, 300) };
}
async function call(op: string, params: Record<string, string>): Promise<Row[]> {
  const r = await raw(op, params);
  if (r.code === "0") return r.items;
  if (r.code === "4") return [];
  if (r.code === "22" || r.code === "G22") throw new ApiError(429, "LIMIT", "공공데이터포털 하루 호출 한도를 다 썼어요.");
  if (["7", "8", "30", "G12", "G20", "G30", "G31", "G32"].includes(r.code)) throw new ApiError(503, "KEY", "길찾기 API 활용신청이 필요해요. (" + r.code + ")");
  throw new ApiError(502, "UPSTREAM", "경로 서버: " + (r.msg || r.code));
}

/* ---------- 모양 맞추기 ---------- */
const SUB = /호선|선$|철도|신분당|공항|경전철|에버라인|의정부|GTX|자기부상/;
function legOf(p: Row) {
  const nm = t(p.routeNm) ?? "";
  const pt = (id: unknown, name: unknown, x: unknown, y: unknown) => ({ id: t(id), n: t(name) ?? "", lng: n(x), lat: n(y) });
  return {
    k: SUB.test(nm) && !/^\d+$/.test(nm) ? "sub" : "bus",
    nm, rid: t(p.routeId),
    f: pt(p.fid, p.fname, p.fx, p.fy), t: pt(p.tid, p.tname, p.tx, p.ty),
  };
}
const pathsOf = (items: Row[]) => items.map((it) => ({ dist: n(it.distance), time: n(it.time), legs: arr(it.pathList).map(legOf) })).filter((p) => p.legs.length);

/* ---------- 요청 처리 ---------- */
const cors = (origin: string | null) => {
  const ok = !!origin && (/^https:\/\/(www\.)?deokjil\.(xyz|site)$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || /^https:\/\/[a-z0-9-]+\.github\.io$/.test(origin));
  return { "Access-Control-Allow-Origin": ok ? origin! : "https://deokjil.xyz", "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
};
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), l = (hits.get(ip) ?? []).filter((x) => now - x < 60_000);
  l.push(now); hits.set(ip, l); if (hits.size > 5000) hits.clear();
  return l.length > 120;
}
const inKorea = (x: number, y: number) => x > 124 && x < 132 && y > 33 && y < 39;

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/trip/, "").replace(/\/+$/, "") || "/";
  try {
    if (path === "/status") return json(200, { ok: true, configured: !!svcKey(), limit: DAILY_LIMIT });
    if (path === "/probe") {
      // 인증키 값은 절대 돌려주지 않아요. 각 API 응답 코드와 첫 항목 이름만.
      const out: Row = {};
      for (const [op, p] of [["getLocationInfo", { stSrch: "서울역" }], ["getPathInfoByBusNSub", { startX: "126.9707", startY: "37.5547", endX: "127.0276", endY: "37.4979" }]] as [string, Record<string, string>][]) {
        try { const r = await raw(op, p); out[op] = { code: r.code, msg: r.msg, count: r.items.length, body: (r.body ?? "").replace(/serviceKey=[^&"<\s]*/gi, "serviceKey=***"), first: r.items[0] ? JSON.stringify(r.items[0]).slice(0, 600) : null }; }
        catch (e) { out[op] = { error: String(e) }; }
      }
      return json(200, out);
    }
    if (limited(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon")) throw new ApiError(429, "TOO_MANY", "요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.");
    if (path === "/poi") {
      const q = (url.searchParams.get("q") ?? "").trim();
      if (!q || q.length > 40) throw new ApiError(400, "INVALID", "찾을 장소 이름을 입력해 주세요.");
      const c = await cached("p:poi:" + q, 7 * 86400, "p:poi", async () =>
        (await call("getLocationInfo", { stSrch: q })).map((r) => ({ n: t(r.poiNm), lng: n(r.gpsX), lat: n(r.gpsY) })).filter((r) => r.n && r.lat && r.lng).slice(0, 30));
      return json(200, { ok: true, places: c.data, stale: c.stale || undefined });
    }
    if (path === "/kjs") return json(200, { ok: true, key: (await kakaoJsKey()) || null });
    if (path === "/geo") {
      const q = (url.searchParams.get("q") ?? "").trim().replace(/\s+/g, " ");
      if (!q || q.length > 60) throw new ApiError(400, "INVALID", "찾을 장소나 주소를 입력해 주세요.");
      const lat = Number(url.searchParams.get("lat")), lng = Number(url.searchParams.get("lng"));
      const ok = Number.isFinite(lat) && Number.isFinite(lng) && inKorea(lng, lat);
      if (!(await kakaoKey())) return json(200, { ok: true, places: [], src: "none" });
      const c = await cachedFree(`g:${q}@${ok ? lat.toFixed(1) + "," + lng.toFixed(1) : ""}`, 7 * 86400, () => geo(q, ok ? lat : NaN, ok ? lng : NaN));
      return json(200, { ok: true, places: c.data, src: "kakao" });
    }
    if (path === "/walk") {
      const a = parsePts(url.searchParams.get("a") ?? ""), b = parsePts(url.searchParams.get("b") ?? "");
      if (a.length !== 1 || b.length !== 1) throw new ApiError(400, "INVALID", "좌표를 확인해 주세요.");
      const P = [a[0], b[0]].map((p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4]);
      const c = await cachedFree("w:" + P.flat().join(","), 30 * 86400, () => osrm("foot", P));
      return json(200, { ok: true, ...(c.data as Row) });
    }
    if (path === "/drive") {
      const P = parsePts(url.searchParams.get("pts") ?? "").map((p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4]);
      if (P.length < 2 || P.length > 25) throw new ApiError(400, "INVALID", "좌표를 확인해 주세요.");
      const c = await cachedFree("d:" + P.flat().join(","), 30 * 86400, () => osrm("car", P));
      return json(200, { ok: true, ...(c.data as Row) });
    }
    if (path === "/path") {
      const q = ["sx", "sy", "ex", "ey"].map((k) => Number(url.searchParams.get(k)));
      if (q.some((v) => !Number.isFinite(v)) || !inKorea(q[0], q[1]) || !inKorea(q[2], q[3])) throw new ApiError(400, "INVALID", "출발·도착 좌표를 확인해 주세요.");
      const r3 = q.map((v) => v.toFixed(3)), key = r3.join(",");
      const p = { startX: r3[0], startY: r3[1], endX: r3[2], endY: r3[3] };
      // mode=bus: 버스만(버스+지하철 이어 찾기에서 역까지·역에서 가는 짧은 구간용, API 한 번만)
      const kinds: [string, string][] = url.searchParams.get("mode") === "bus" ? [["bus", "getPathInfoByBus"]] : [["mix", "getPathInfoByBusNSub"], ["bus", "getPathInfoByBus"], ["sub", "getPathInfoBySubway"]];
      const res = await Promise.allSettled(kinds.map(([k, op]) => cached(`p:${k}:${key}`, 15 * 60, "p:" + k, async () => pathsOf(await call(op, p)))));
      const paths: unknown[] = [], seen = new Set<string>(); let err: ApiError | null = null, stale = false;
      res.forEach((r, i) => {
        if (r.status === "rejected") { if (!err) err = r.reason instanceof ApiError ? r.reason : new ApiError(502, "UPSTREAM", "경로를 불러오지 못했어요."); return; }
        if (r.value.stale) stale = true;
        for (const x of r.value.data as { legs: { nm: string; f: { n: string }; t: { n: string } }[] }[]) {
          const sig = x.legs.map((l) => l.nm + ":" + l.f.n + ">" + l.t.n).join("|");
          if (!seen.has(sig)) { seen.add(sig); paths.push({ ...x, src: kinds[i][0] }); }
        }
      });
      if (!paths.length && err) throw err;
      return json(200, { ok: true, paths, stale: stale || undefined });
    }
    throw new ApiError(404, "NOT_FOUND", "없는 주소예요.");
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError(502, "UPSTREAM", "길찾기 정보를 불러오지 못했어요.");
    if (!(e instanceof ApiError)) console.error(e);
    return json(err.status, { ok: false, code: err.code, message: err.message });
  }
});
