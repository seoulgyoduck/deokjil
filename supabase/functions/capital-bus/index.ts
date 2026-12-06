// 덕질역 — 수도권 버스 통합: 서울(서울시 버스정보시스템 ws.bus.go.kr) · 인천(인천광역시 버스정보, 공공데이터포털)
// 경기는 원래 함수 gg-bus(GBIS)가 맡고, 이 함수는 서울·인천을 gg-bus 와 같은 응답 모양으로 돌려줘요.
// · 인증키: 공공데이터포털 키 하나(BUS_DATA_KEY, 없으면 GBIS_SERVICE_KEY). 서울 4개·인천 4개 API를 같은 계정에서 활용신청하면 돼요.
// · 개발계정은 API마다 하루 1,000회 → 응답을 bus_cache 에 잠깐 저장해 같이 쓰고, bus_quota 로 하루 호출 수를 세요(v32).
// · 주소: /functions/v1/capital-bus/{s|i}/routes?keyword=   /{r}/routes/:id/stations|info|line|vehicles
//         /{r}/routes/:id/stations/:stationId/arrivals?order=   /{r}/stations?keyword=   /{r}/stations/:id/routes|arrivals   /status
const SEOUL = "http://ws.bus.go.kr/api/rest/";
const INCHEON = "https://apis.data.go.kr/6280000/";
const TIMEOUT_MS = 10_000;
const DAILY_LIMIT = Number(Deno.env.get("BUS_DAILY_LIMIT") ?? "0") || 950;
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const rawKey = () => (Deno.env.get("BUS_DATA_KEY") || Deno.env.get("GBIS_SERVICE_KEY") || "").trim();
const svcKey = () => { const k = rawKey(); try { return k.includes("%") ? decodeURIComponent(k) : k; } catch { return k; } };
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

type Row = Record<string, unknown>;
class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const t = (v: unknown): string | null => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : null;
const n = (v: unknown): number | null => { const s = t(v); if (s === null) return null; const x = Number(s); return Number.isFinite(x) ? x : null; };
const unknown = "정보 없음";

/* ---------- 좌표: 인천은 Bessel 타원체 TM127 중부원점 → WGS84 ---------- */
function tm127ToWgs(x: number, y: number): [number, number] | null {
  if (!x || !y) return null;
  const a = 6377397.155, f = 1 / 299.1528128, e2 = 2 * f - f * f, ep2 = e2 / (1 - e2), k0 = 1;
  const lat0 = 38 * Math.PI / 180, lon0 = 127 * Math.PI / 180, FE = 200000, FN = 500000;
  const M = (p: number) => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  const m = M(lat0) + (y - FN) / k0, mu = m / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = (x - FE) / (N1 * k0);
  const lat = p1 - (N1 * Math.tan(p1) / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / Math.cos(p1);
  // Bessel → WGS84 (7변수, EPSG:2097 와 같은 값)
  const Nb = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
  const X = Nb * Math.cos(lat) * Math.cos(lon), Y = Nb * Math.cos(lat) * Math.sin(lon), Z = Nb * (1 - e2) * Math.sin(lat);
  const as = Math.PI / 180 / 3600, rx = 1.16 * as, ry = -2.31 * as, rz = -1.63 * as, s = 1 + 6.43e-6;
  const X2 = -115.80 + s * (X - rz * Y + ry * Z), Y2 = 474.99 + s * (rz * X + Y - rx * Z), Z2 = 674.11 + s * (-ry * X + rx * Y + Z);
  const aw = 6378137, fw = 1 / 298.257223563, ew2 = 2 * fw - fw * fw, pp = Math.hypot(X2, Y2);
  let la = Math.atan2(Z2, pp * (1 - ew2));
  for (let i = 0; i < 5; i++) { const Nw = aw / Math.sqrt(1 - ew2 * Math.sin(la) ** 2); la = Math.atan2(Z2 + ew2 * Nw * Math.sin(la), pp); }
  const out: [number, number] = [la * 180 / Math.PI, Math.atan2(Y2, X2) * 180 / Math.PI];
  return out[0] > 33 && out[0] < 39 && out[1] > 124 && out[1] < 132 ? out : null;
}

/* ---------- 저장 · 호출 수 ---------- */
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
/* 저장값이 ttl 초 안이면 그대로, 아니면 새로 부르고 저장. 한도를 넘었거나 실패하면 오래된 저장값이라도 돌려줘요. */
const inflight = new Map<string, Promise<{ data: unknown; at: number; stale?: boolean }>>();
function cached(k: string, ttl: number, kind: string, load: () => Promise<unknown>) {
  if (inflight.has(k)) return inflight.get(k)!;
  const p = (async () => {
    const c = await cacheGet(k);
    if (c && Date.now() - c.at < ttl * 1000) return c;
    if (!(await takeCall(kind))) {
      if (c) return { ...c, stale: true };
      throw new ApiError(429, "LIMIT", "오늘 이 정보의 조회 한도를 다 썼어요. 내일 다시 볼 수 있어요.");
    }
    try { const data = await load(); await cacheSet(k, data); return { data, at: Date.now() }; }
    catch (e) { if (c && !(e instanceof ApiError && e.status === 400)) return { ...c, stale: true }; throw e; }
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

/* ---------- 부르기 ---------- */
async function get(url: URL): Promise<string> {
  let r: Response;
  try { r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch { throw new ApiError(502, "UPSTREAM", "버스정보 서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요."); }
  const body = await r.text();
  if (body.length > 3_000_000) throw new ApiError(502, "UPSTREAM", "버스정보 응답이 너무 커요.");
  return body;
}
const gatewayErr = (s: string) => {
  const code = /<returnReasonCode>\s*(\d+)/.exec(s)?.[1];
  if (!code) return null;
  if (code === "22") return new ApiError(429, "LIMIT", "공공데이터포털 하루 호출 한도를 다 썼어요.");
  if (["12", "20", "30", "31", "32"].includes(code)) return new ApiError(503, "KEY", "버스정보 인증키를 확인해 주세요. (공공데이터포털 활용신청 필요)");
  return new ApiError(502, "UPSTREAM", "버스정보 서버 오류예요. (" + code + ")");
};
/* 서울: resultType=json → msgHeader.headerCd 0 정상, 4 결과 없음 */
async function seoul(path: string, params: Record<string, string>): Promise<Row[]> {
  if (!svcKey()) throw new ApiError(503, "KEY", "버스정보 인증키를 준비하고 있어요.");
  const u = new URL(SEOUL + path);
  u.searchParams.set("serviceKey", svcKey()); u.searchParams.set("resultType", "json");
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const s = await get(u);
  let d: Row;
  try { d = JSON.parse(s); } catch { throw gatewayErr(s) ?? new ApiError(502, "UPSTREAM", "서울 버스정보 응답을 읽지 못했어요."); }
  const h = (d.msgHeader ?? {}) as Row, code = t(h.headerCd) ?? "0";
  if (code === "4") return [];
  if (code === "7" || code === "8" || code === "30") throw new ApiError(503, "KEY", "서울 버스정보 인증키를 확인해 주세요. (" + (t(h.headerMsg) ?? code) + ")");
  if (code === "22") throw new ApiError(429, "LIMIT", "서울 버스정보 하루 호출 한도를 다 썼어요.");
  if (code !== "0") throw new ApiError(502, "UPSTREAM", "서울 버스정보: " + (t(h.headerMsg) ?? code));
  const list = ((d.msgBody ?? {}) as Row).itemList;
  return Array.isArray(list) ? list as Row[] : list && typeof list === "object" ? [list as Row] : [];
}
/* 인천: XML. 항목은 <itemList> 안의 잎 요소들 */
const unxml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
function xmlItems(s: string): Row[] {
  const out: Row[] = [];
  const re = /<itemList>([\s\S]*?)<\/itemList>|<item>([\s\S]*?)<\/item>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const o: Row = {}, body = m[1] ?? m[2] ?? "";
    for (const f of body.matchAll(/<([A-Za-z_][A-Za-z0-9_]*)>([\s\S]*?)<\/\1>/g)) o[f[1]] = unxml(f[2]);
    if (Object.keys(o).length) out.push(o);
  }
  return out;
}
async function incheon(path: string, params: Record<string, string>): Promise<Row[]> {
  if (!svcKey()) throw new ApiError(503, "KEY", "버스정보 인증키를 준비하고 있어요.");
  const u = new URL(INCHEON + path);
  u.searchParams.set("serviceKey", svcKey()); u.searchParams.set("pageNo", "1"); u.searchParams.set("numOfRows", params.numOfRows ?? "300");
  for (const [k, v] of Object.entries(params)) if (k !== "numOfRows") u.searchParams.set(k, v);
  const s = await get(u);
  const g = gatewayErr(s); if (g) throw g;
  const code = /<resultCode>\s*([^<\s]+)/.exec(s)?.[1];
  if (code && code !== "0" && code !== "00") {
    if (/^(3|03|4|04)$/.test(code) || /NODATA|없/.test(s)) return [];
    throw new ApiError(502, "UPSTREAM", "인천 버스정보: " + (/<resultMsg>([^<]*)/.exec(s)?.[1] ?? code));
  }
  return xmlItems(s);
}

/* ---------- 모양 맞추기 (gg-bus 와 같은 모양) ---------- */
const S_TYPES: Record<string, string> = { "1": "공항버스", "2": "마을버스", "3": "간선버스", "4": "지선버스", "5": "순환버스", "6": "광역버스", "7": "인천버스", "8": "경기버스", "9": "폐지노선", "0": "공용버스", "14": "광역버스", "15": "한강버스" };
const I_TYPES: Record<string, string> = { "1": "지선형", "2": "간선형", "3": "좌석형", "4": "광역형", "5": "리무진", "6": "마을버스", "7": "순환형", "8": "급행간선", "9": "지선(순환)" };
const sType = (c: unknown) => "서울 " + (S_TYPES[t(c) ?? ""] ?? "버스");
const iType = (c: unknown) => "인천 " + (I_TYPES[t(c) ?? ""] ?? "버스");
const hm = (v: unknown) => { const s = (t(v) ?? "").replace(/\D/g, ""); if (s.length >= 12) return `${s.slice(8, 10)}:${s.slice(10, 12)}`; if (s.length === 4) return `${s.slice(0, 2)}:${s.slice(2)}`; return null; };
const sCrowd = (c: unknown) => ({ "3": 1, "4": 2, "5": 3, "6": 4 } as Record<string, number>)[t(c) ?? ""] ?? null;
const S_BUS: Record<string, string> = { "0": "일반버스", "1": "저상버스", "2": "굴절버스" };
/* 서울 도착 메시지 "5분39초후[3번째 전]" · "곧 도착" · "운행종료" */
function sArr(msg: unknown) {
  const s = t(msg) ?? "";
  if (!s) return null;
  const m = /(?:(\d+)분)?\s*(?:(\d+)초)?\s*후\s*\[(\d+)번째\s*전\]/.exec(s);
  if (m) { const sec = (+(m[1] ?? 0)) * 60 + (+(m[2] ?? 0)); return { predictMinutes: Math.max(0, Math.round(sec / 60)), predictSeconds: sec, locationBefore: +m[3], message: s }; }
  if (/곧 도착/.test(s)) return { predictMinutes: 0, predictSeconds: 0, locationBefore: 0, message: s };
  return { predictMinutes: null, predictSeconds: null, locationBefore: null, message: s, ended: /운행종료|출발대기|회차|대기/.test(s) };
}
function sVeh(r: Row, i: 1 | 2) {
  const a = sArr(r[`arrmsg${i}`]); if (!a || (a as { ended?: boolean }).ended) return null;
  const div = t(r[`rerdie_Div${i}`] ?? r[`rerdieDiv${i}`]), num = r[`reride_Num${i}`] ?? r[`rerideNum${i}`];
  return {
    plate: t(r[`plainNo${i}`]) ?? unknown, predictMinutes: a.predictMinutes, predictSeconds: a.predictSeconds, locationBefore: a.locationBefore,
    stationName: t(r[`stationNm${i}`]) ?? unknown, vehicleType: S_BUS[t(r[`busType${i}`]) ?? ""] ?? null, remainingSeat: null,
    crowded: div === "4" ? sCrowd(num) : null, tagless: null, model: null, lastBus: t(r[`isLast${i}`]) === "1", full: t(r[`full${i}`]) === "1" || t(r[`isFullFlag${i}`]) === "1", message: a.message,
  };
}
const iLow = (v: unknown) => t(v) === "1" ? "저상버스" : t(v) === "0" ? "일반버스" : null;
const iSeat = (v: unknown) => { const x = n(v); return x !== null && x >= 0 && x < 255 ? x : null; };
const iCrowd = (v: unknown) => { const x = n(v); return x !== null && x >= 1 && x <= 3 ? x : null; };
function iVeh(r: Row) {
  const sec = n(r.ARRIVALESTIMATETIME);
  return {
    plate: t(r.BUS_NUM_PLATE) ?? unknown, predictMinutes: sec !== null ? Math.round(sec / 60) : null, predictSeconds: sec, locationBefore: n(r.REST_STOP_COUNT),
    stationName: t(r.LATEST_STOP_NAME) ?? unknown, vehicleType: iLow(r.LOW_TP_CD), remainingSeat: iSeat(r.REMAIND_SEAT),
    crowded: iCrowd(r.CONGESTION), tagless: null, model: null, lastBus: t(r.LASTBUSYN) === "1",
  };
}

/* ---------- 서울 ---------- */
const S = {
  async routes(q: string) {
    const rows = await seoul("busRouteInfo/getBusRouteList", { strSrch: q });
    return rows.filter((r) => !["7", "8", "9"].includes(t(r.routeType) ?? "")).map((r) => ({
      id: "s:" + t(r.busRouteId), number: t(r.busRouteNm) ?? "?", type: sType(r.routeType), start: t(r.stStationNm) ?? unknown, end: t(r.edStationNm) ?? unknown, region: "서울", company: t(r.corpNm) ?? unknown,
    })).filter((r) => r.id !== "s:null");
  },
  async stations(id: string) {
    const rows = await seoul("busRouteInfo/getStaionByRoute", { busRouteId: id });
    return rows.map((r) => ({
      id: t(r.station) ?? "", name: t(r.stationNm) ?? "?", order: n(r.seq) ?? 0, direction: t(r.direction) ?? unknown,
      lat: n(r.gpsY), lng: n(r.gpsX), turn: t(r.transYn) === "Y", shortId: t(r.arsId) && t(r.arsId) !== "0" ? t(r.arsId)! : unknown, nonStop: false,
    })).sort((a, b) => a.order - b.order);
  },
  async info(id: string) {
    const r = (await seoul("busRouteInfo/getRouteInfo", { busRouteId: id }))[0];
    if (!r) throw new ApiError(404, "NOT_FOUND", "노선 정보를 찾지 못했어요.");
    return { today: { upFirst: hm(r.firstBusTm), upLast: hm(r.lastBusTm), downFirst: null, downLast: null }, weekdayIntervalMin: n(r.term), weekdayIntervalMax: null, company: t(r.corpNm), length: n(r.length), route: { number: t(r.busRouteNm), type: sType(r.routeType), start: t(r.stStationNm), end: t(r.edStationNm) } };
  },
  async line(id: string) {
    const rows = await seoul("busRouteInfo/getRoutePath", { busRouteId: id });
    return rows.map((r) => ({ sequence: n(r.no) ?? 0, lat: n(r.gpsY), lng: n(r.gpsX) })).filter((p) => p.lat && p.lng).sort((a, b) => a.sequence - b.sequence);
  },
  async vehicles(id: string) {
    const rows = await seoul("buspos/getBusPosByRtid", { busRouteId: id });
    return rows.filter((r) => t(r.isrunyn) !== "0").map((r) => ({
      plate: t(r.plainNo) ?? unknown, stationId: t(r.lastStnId) ?? "", stationOrder: n(r.sectOrd), remainingSeat: null,
      lowFloor: t(r.busType) === "1" ? true : t(r.busType) === "0" ? false : null, vehicleType: S_BUS[t(r.busType) ?? ""] ?? null, model: null,
      crowded: sCrowd(r.congetion), lastBus: t(r.islastyn) === "1", full: t(r.isFullFlag) === "1", atStop: t(r.stopFlag) === "1", lat: n(r.gpsY), lng: n(r.gpsX),
    }));
  },
  async arrival(id: string, st: string, ord: string) {
    const r = (await seoul("arrive/getArrInfoByRoute", { stId: st, busRouteId: id, ord }))[0];
    if (!r) return null;
    const ended = (sArr(r.arrmsg1) as { ended?: boolean } | null)?.ended;
    return { stationId: st, routeId: "s:" + id, stationOrder: +ord, routeNumber: t(r.rtNm) ?? unknown, destination: t(r.dir) ?? unknown, status: ended ? (t(r.arrmsg1) ?? unknown) : "운행 중", first: sVeh(r, 1), second: sVeh(r, 2) };
  },
  async stationSearch(q: string) {
    const rows = await seoul("stationinfo/getStationByName", { stSrch: q });
    return rows.filter((r) => /^\d{5}$/.test(t(r.arsId) ?? "")).map((r) => ({ id: "s:" + t(r.arsId), name: t(r.stNm) ?? "?", shortId: t(r.arsId)!, region: "서울", lat: n(r.tmY), lng: n(r.tmX) }));
  },
  async stationRoutes(ars: string) {
    const rows = await seoul("stationinfo/getRouteByStation", { arsId: ars });
    return rows.map((r) => ({ id: "s:" + t(r.busRouteId), number: t(r.busRouteNm) ?? "?", type: sType(r.busRouteType), start: t(r.stBegin) ?? unknown, end: t(r.stEnd) ?? unknown, region: "서울", company: unknown }));
  },
  async stationArrivals(ars: string) {
    const rows = await seoul("stationinfo/getStationByUid", { arsId: ars });
    return rows.map((r) => ({
      routeId: "s:" + t(r.busRouteId), number: t(r.rtNm) ?? "?", type: sType(r.routeType), destination: t(r.adirection) ?? unknown, next: t(r.nxtStn),
      stationId: t(r.stId), stationOrder: n(r.staOrd), first: sVeh(r, 1), second: sVeh(r, 2), message: t(r.arrmsg1),
    }));
  },
};

/* ---------- 인천 ---------- */
const iRoute = (r: Row) => ({ id: "i:" + t(r.ROUTEID), number: t(r.ROUTENO) ?? "?", type: iType(r.ROUTETPCD), start: t(r.ORIGIN_BSTOPNM) ?? unknown, end: t(r.DEST_BSTOPNM) ?? unknown, region: "인천" + (t(r.ADMINNM) && t(r.ADMINNM) !== "인천광역시" ? " " + t(r.ADMINNM) : ""), company: unknown });
const I = {
  async routes(q: string) { return (await incheon("busRouteService/getBusRouteNo", { routeNo: q, numOfRows: "100" })).map(iRoute).filter((r) => r.id !== "i:null"); },
  async routeRow(id: string) { return (await incheon("busRouteService/getBusRouteId", { routeId: id }))[0] ?? null; },
  async stations(id: string) {
    const [rows, info] = await Promise.all([incheon("busRouteService/getBusRouteSectionList", { routeId: id, numOfRows: "500" }), I.routeRow(id).catch(() => null)]);
    const turnId = info ? t(info.TURN_BSTOPID) : null;
    return rows.map((r) => {
      const ll = tm127ToWgs(n(r.POSX) ?? 0, n(r.POSY) ?? 0);
      const dir = t(r.DIRCD);
      return { id: t(r.BSTOPID) ?? "", name: t(r.BSTOPNM) ?? "?", order: n(r.BSTOPSEQ) ?? n(r.PATHSEQ) ?? 0, direction: dir === "0" ? "상행" : dir === "1" ? "하행" : dir === "2" ? "순환" : unknown,
        lat: ll ? ll[0] : null, lng: ll ? ll[1] : null, turn: !!turnId && t(r.BSTOPID) === turnId, shortId: t(r.SHORT_BSTOPID) ?? unknown, nonStop: false };
    }).sort((a, b) => a.order - b.order);
  },
  async info(id: string) {
    const r = await I.routeRow(id);
    if (!r) throw new ApiError(404, "NOT_FOUND", "노선 정보를 찾지 못했어요.");
    return { today: { upFirst: hm(r.FBUS_DEPHMS), upLast: hm(r.LBUS_DEPHMS), downFirst: null, downLast: null }, weekdayIntervalMin: n(r.MIN_ALLOCGAP), weekdayIntervalMax: n(r.MAX_ALLOCGAP), company: null, length: n(r.ROUTELEN), turn: t(r.TURN_BSTOPNM), route: iRoute(r) };
  },
  async vehicles(id: string) {
    const rows = await incheon("busLocationService/getBusRouteLocation", { routeId: id, numOfRows: "200" });
    return rows.map((r) => ({
      plate: t(r.BUS_NUM_PLATE) ?? unknown, stationId: t(r.LATEST_STOP_ID) ?? "", stationOrder: n(r.LATEST_STOPSEQ), remainingSeat: iSeat(r.REMAIND_SEAT),
      lowFloor: t(r.LOW_TP_CD) === "1" ? true : t(r.LOW_TP_CD) === "0" ? false : null, vehicleType: iLow(r.LOW_TP_CD), model: null, crowded: iCrowd(r.CONGESTION), lastBus: t(r.LASTBUSYN) === "1",
    }));
  },
  async arrival(id: string, st: string, ord: string) {
    const rows = (await incheon("busArrivalService/getBusArrivalList", { bstopId: st, routeId: id, numOfRows: "10" })).sort((a, b) => (n(a.ARRIVALESTIMATETIME) ?? 1e9) - (n(b.ARRIVALESTIMATETIME) ?? 1e9));
    if (!rows.length) return null;
    return { stationId: st, routeId: "i:" + id, stationOrder: +ord, routeNumber: unknown, destination: unknown, status: "운행 중", first: rows[0] ? iVeh(rows[0]) : null, second: rows[1] ? iVeh(rows[1]) : null };
  },
  async stationSearch(q: string) {
    return (await incheon("busStationService/getBusStationNmList", { bstopNm: q, numOfRows: "100" })).map((r) => {
      const ll = tm127ToWgs(n(r.POSX) ?? 0, n(r.POSY) ?? 0);
      return { id: "i:" + t(r.BSTOPID), name: t(r.BSTOPNM) ?? "?", shortId: t(r.SHORT_BSTOPID) ?? unknown, region: "인천" + (t(r.ADMINNM) ? " " + t(r.ADMINNM) : ""), lat: ll ? ll[0] : null, lng: ll ? ll[1] : null };
    }).filter((s) => s.id !== "i:null");
  },
  async stationRoutes(id: string) {
    return (await incheon("busStationService/getBusStationViaRouteList", { bstopId: id, numOfRows: "200" })).map((r) => ({
      id: "i:" + t(r.ROUTEID), number: t(r.ROUTENO) ?? "?", type: iType(r.ROUTETPCD), start: unknown, end: t(r.DESTINATION) ?? t(r.DEST_BSTOPNM) ?? unknown, region: "인천", company: unknown, order: n(r.BSTOPSEQ),
    }));
  },
  async stationArrivals(id: string) {
    const [rows, via] = await Promise.all([incheon("busArrivalService/getAllRouteBusArrivalList", { bstopId: id, numOfRows: "200" }), I.stationRoutes(id).catch(() => [])]);
    const g = new Map<string, Row[]>();
    rows.forEach((r) => { const k = t(r.ROUTEID) ?? ""; (g.get(k) ?? g.set(k, []).get(k)!).push(r); });
    return [...g].map(([rid, l]) => {
      l.sort((a, b) => (n(a.ARRIVALESTIMATETIME) ?? 1e9) - (n(b.ARRIVALESTIMATETIME) ?? 1e9));
      const v = via.find((x) => x.id === "i:" + rid);
      return { routeId: "i:" + rid, number: v?.number ?? rid, type: v?.type ?? "인천 버스", destination: v?.end ?? unknown, next: null, stationId: id, stationOrder: v?.order ?? null, first: iVeh(l[0]), second: l[1] ? iVeh(l[1]) : null, message: null };
    }).sort((a, b) => (a.first?.predictSeconds ?? 1e9) - (b.first?.predictSeconds ?? 1e9));
  },
};

/* ---------- 요청 처리 ---------- */
const cors = (origin: string | null) => {
  const ok = !!origin && (/^https:\/\/(www\.)?deokjil\.(xyz|site)$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || /^https:\/\/[a-z0-9-]+\.github\.io$/.test(origin));
  return { "Access-Control-Allow-Origin": ok ? origin! : "https://deokjil.xyz", "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
};
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), l = (hits.get(ip) ?? []).filter((x) => now - x < 60_000);
  l.push(now); hits.set(ip, l); if (hits.size > 5000) hits.clear();
  return l.length > 90;
}
const ID = /^\d{1,12}$/;
const TTL = { search: 6 * 3600, stations: 12 * 3600, info: 6 * 3600, line: 24 * 3600, vehicles: 20, arrival: 20, stArr: 20, stRoutes: 12 * 3600 };

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/capital-bus/, "").replace(/\/+$/, "") || "/";
  const seg = path.split("/").filter(Boolean);
  try {
    if (path === "/status") return json(200, { ok: true, configured: !!svcKey(), limit: DAILY_LIMIT });
    if (limited(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon")) throw new ApiError(429, "TOO_MANY", "요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.");
    const reg = seg[0];
    if (reg !== "s" && reg !== "i") throw new ApiError(404, "NOT_FOUND", "없는 주소예요.");
    const R = reg === "s" ? S : I, rest = seg.slice(1);
    const kw = (url.searchParams.get("keyword") ?? "").trim();
    const out = async (key: string, ttl: number, kind: string, field: string, load: () => Promise<unknown>) => {
      const c = await cached(`${reg}:${key}`, ttl, `${reg}:${kind}`, load);
      return json(200, { ok: true, [field]: c.data, updatedAt: new Date(c.at).toISOString(), stale: c.stale || undefined });
    };
    if (rest[0] === "routes" && rest.length === 1) {
      if (!kw || kw.length > 30) throw new ApiError(400, "INVALID_KEYWORD", "검색할 버스 번호를 입력해 주세요.");
      return await out("rq:" + kw, TTL.search, "route", "routes", () => R.routes(kw));
    }
    if (rest[0] === "stations" && rest.length === 1) {
      if (!kw || kw.length > 30) throw new ApiError(400, "INVALID_KEYWORD", "검색할 정류장 이름을 입력해 주세요.");
      return await out("sq:" + kw, TTL.search, "station", "stations", () => R.stationSearch(kw));
    }
    if (rest[0] === "routes" && rest.length >= 3) {
      const id = rest[1]; if (!ID.test(id)) throw new ApiError(400, "INVALID_ROUTE_ID", "올바른 노선 ID가 아니에요.");
      if (rest.length === 3 && rest[2] === "stations") return await out("st:" + id, TTL.stations, "route", "stations", () => R.stations(id));
      if (rest.length === 3 && rest[2] === "info") return await out("in:" + id, TTL.info, "route", "schedule", () => R.info(id));
      if (rest.length === 3 && rest[2] === "line") return await out("ln:" + id, TTL.line, "route", "points", async () => reg === "s" ? S.line(id) : (await I.stations(id)).filter((s) => s.lat).map((s) => ({ sequence: s.order, lat: s.lat, lng: s.lng })));
      if (rest.length === 3 && rest[2] === "vehicles") return await out("vh:" + id, TTL.vehicles, "pos", "vehicles", () => R.vehicles(id));
      if (rest.length === 5 && rest[2] === "stations" && rest[4] === "arrivals") {
        const st = rest[3], ord = (url.searchParams.get("order") ?? "").trim();
        if (!ID.test(st) || !/^\d{1,4}$/.test(ord)) throw new ApiError(400, "INVALID_ARRIVAL_QUERY", "노선·정류소·순번을 확인해 주세요.");
        return await out(`ar:${id}:${st}:${ord}`, TTL.arrival, "arr", "arrival", () => R.arrival(id, st, ord));
      }
    }
    if (rest[0] === "stations" && rest.length === 3 && ID.test(rest[1])) {
      if (rest[2] === "routes") return await out("sr:" + rest[1], TTL.stRoutes, "station", "routes", () => R.stationRoutes(rest[1]));
      if (rest[2] === "arrivals") return await out("sa:" + rest[1], TTL.stArr, "arr", "arrivals", () => R.stationArrivals(rest[1]));
    }
    throw new ApiError(404, "NOT_FOUND", "없는 주소예요.");
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError(502, "UPSTREAM", "버스정보를 불러오지 못했어요. 잠시 뒤에 다시 해 주세요.");
    if (!(e instanceof ApiError)) console.error(e);
    return json(err.status, { ok: false, code: err.code, message: err.message });
  }
});
