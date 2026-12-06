// 덕질역 — 지하철 길찾기 도우미 (서울교통공사 공공데이터포털 API 3개)
// · /path?from=역&to=역&at=YYYY-MM-DD HH:mm:ss&type=duration|transfer  → 최단경로이동정보(getShtrmPath2): 시각표 기준 열차별 출발·도착, 환승
// · /exit?station=역&line=호선                                       → 빠른하차정보(getFstExit): 방향별 빠른 하차·환승 문 번호
// · /sch?station=역&line=호선&wk=평일|주말|공휴일                      → 열차시간표(getTrainSch): 역 시간표(막차 계산)
// · 인증키: METRO_DATA_KEY(있으면) 또는 운영진 공공데이터포털 키 BUS_DATA_KEY. 세 API 모두 활용신청 필요.
// · 저장·호출 수: bus_cache / bus_take_call(v32) 를 같이 써요 (종류 m:path · m:exit · m:sch, 하루 950회씩).
const B = "https://apis.data.go.kr/B553766/";
const TIMEOUT_MS = 12_000;
const DAILY_LIMIT = Number(Deno.env.get("METRO_DAILY_LIMIT") ?? "0") || 950;
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const rawKey = () => (Deno.env.get("METRO_DATA_KEY") || Deno.env.get("BUS_DATA_KEY") || "").trim();
const svcKey = () => { const k = rawKey(); try { return k.includes("%") ? decodeURIComponent(k) : k; } catch { return k; } };
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

type Row = Record<string, unknown>;
class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const t = (v: unknown): string => (typeof v === "string" || typeof v === "number") ? String(v).trim() : "";
const n = (v: unknown): number | null => { const s = t(v); if (!s) return null; const x = Number(s); return Number.isFinite(x) ? x : null; };
const arr = (v: unknown): Row[] => Array.isArray(v) ? v as Row[] : v && typeof v === "object" ? [v as Row] : [];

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
let keyFailUntil = 0, keyFailMsg = "";
const inflight = new Map<string, Promise<{ data: unknown; at: number; stale?: boolean }>>();
function cached(k: string, ttl: number, kind: string, load: () => Promise<unknown>) {
  if (inflight.has(k)) return inflight.get(k)!;
  const p = (async () => {
    const c = await cacheGet(k);
    if (c && Date.now() - c.at < ttl * 1000) return c;
    if (Date.now() < keyFailUntil) { if (c) return { ...c, stale: true }; throw new ApiError(503, "KEY", keyFailMsg); }
    if (!(await takeCall(kind))) {
      if (c) return { ...c, stale: true };
      throw new ApiError(429, "LIMIT", "오늘 이 정보의 조회 한도를 다 썼어요. 내일 다시 볼 수 있어요.");
    }
    try { const data = await load(); await cacheSet(k, data); return { data, at: Date.now() }; }
    catch (e) {
      if (e instanceof ApiError && e.code === "KEY") { keyFailUntil = Date.now() + 10 * 60_000; keyFailMsg = e.message; }   // 키가 안 되면 10분 쉬어요(호출 수 아끼기)
      if (c && !(e instanceof ApiError && e.status === 400)) return { ...c, stale: true }; throw e;
    }
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

/* ---------- 부르기 ---------- */
async function call(op: string, params: Record<string, string>): Promise<Row> {
  if (!svcKey()) throw new ApiError(503, "KEY", "지하철 도우미 인증키를 준비하고 있어요.");
  const url = new URL(B + op);
  url.searchParams.set("serviceKey", svcKey()); url.searchParams.set("dataType", "JSON");
  Object.entries(params).forEach(([k, v]) => { if (v !== "") url.searchParams.set(k, v); });
  let r: Response;
  try { r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch { throw new ApiError(502, "UPSTREAM", "서울교통공사 서버에 연결하지 못했어요."); }
  const body = await r.text();
  if (body.length > 5_000_000) throw new ApiError(502, "UPSTREAM", "응답이 너무 커요.");
  const code = /<returnReasonCode>\s*(\d+)/.exec(body)?.[1];
  if (code) {
    if (code === "22") throw new ApiError(429, "LIMIT", "공공데이터포털 하루 호출 한도를 다 썼어요.");
    if (["12", "20", "30", "31", "32"].includes(code)) throw new ApiError(503, "KEY", "인증키를 확인해 주세요. (공공데이터포털에서 이 API 활용신청 필요)");
    throw new ApiError(502, "UPSTREAM", "서울교통공사 서버 오류예요. (" + code + ")");
  }
  if (/Unauthorized|SERVICE_KEY_IS_NOT_REGISTERED/i.test(body) && body.length < 400) throw new ApiError(503, "KEY", "인증키를 확인해 주세요. (공공데이터포털에서 이 API 활용신청 필요)");
  let j: Row;
  try { j = JSON.parse(body); } catch { throw new ApiError(502, "UPSTREAM", "서울교통공사 응답을 읽지 못했어요."); }
  const root = (j.response ?? j) as Row, head = (root.header ?? {}) as Row;
  const rc = t(head.resultCode);
  if (rc && !["0", "00", "000", "INFO-000"].includes(rc)) {
    if (/03|NODATA|INFO-200/i.test(rc)) return {};
    throw new ApiError(502, "UPSTREAM", t(head.resultMsg) || "서울교통공사 서버 오류예요. (" + rc + ")");
  }
  return (root.body ?? {}) as Row;
}
const items = (body: Row): Row[] => { const it = body.items as Row | Row[] | undefined; return arr(it && !Array.isArray(it) && (it as Row).item !== undefined ? (it as Row).item : it); };
const hms = (v: unknown) => { const m = /(\d{1,2}):?(\d{2}):?(\d{2})?/.exec(t(v).replace(/^.*[T ]/, "")); return m ? `${m[1].padStart(2, "0")}:${m[2]}:${m[3] ?? "00"}` : ""; };

/* 최단경로: 구간(역과 역 사이)마다 한 줄 → 열차(구간)·환승으로 묶어요 */
async function path(from: string, to: string, at: string, type: string) {
  const body = await call("path2/getShtrmPath2", { dptreStnNm: from, arvlStnNm: to, searchDt: at, searchType: type, schInclYn: "Y" });
  const rows = arr(body.paths);
  const legs: Row[] = [], transfers: Row[] = [];
  let cur: Row | null = null;
  for (const p of rows) {
    const d = (p.dptreStn ?? {}) as Row, a = (p.arvlStn ?? {}) as Row;
    const line = t(d.lineNm), aline = t(a.lineNm), tr = t(p.trsitYn).toUpperCase() === "Y";
    const sameSpot = t(d.stnNm) === t(a.stnNm) || (line && aline && line !== aline);
    if (tr && sameSpot) {     // 환승 이동 구간
      transfers.push({ station: t(d.stnNm) || t(a.stnNm), fromLine: line, toLine: aline, sec: n(p.reqHr), wait: n(p.wtngHr) });
      cur = null; continue;
    }
    const no = t(p.trainno);
    if (!cur || cur.line !== line || (no && cur.trainNo && cur.trainNo !== no)) {
      if (cur && tr === false && cur.line !== line) transfers.push({ station: t(d.stnNm), fromLine: cur.line, toLine: line, sec: null, wait: null });
      cur = { line, branch: t(d.brlnNm), from: t(d.stnNm), to: t(a.stnNm), dep: hms(p.trainDptreTm), arr: hms(p.trainArvlTm), trainNo: no, terminal: t(p.tmnlStnNm), dir: t(p.upbdnbSe), express: t(p.etrnYn).toUpperCase() === "Y", stops: 1, sec: n(p.reqHr) ?? 0, wait: n(p.wtngHr) };
      legs.push(cur);
    } else {
      cur.to = t(a.stnNm); cur.arr = hms(p.trainArvlTm) || cur.arr; cur.stops = (cur.stops as number) + 1; cur.sec = (cur.sec as number) + (n(p.reqHr) ?? 0);
    }
  }
  return { legs, transfers, totalSec: n(body.totalReqHr), transferCount: n(body.trsitNmtm), fare: n(body.totalCardCrg), timetable: t(body.schInclYn) !== "N", rows: rows.length };
}
async function exit(station: string) {
  const body = await call("inout/getFstExit", { stnNm: station, numOfRows: "500", pageNo: "1" });
  return items(body).map((x) => ({ line: t(x.lineNm), station: t(x.stnNm), dir: t(x.upbdnbSe), next: t(x.drtnInfo), door: t(x.qckgffVhclDoorNo), fac: t(x.plfmCmgFac), pos: t(x.facPstnNm), fn: t(x.fwkPstnNm), elv: t(x.elvtrNo) }))
    .filter((x) => x.door);
}
async function sch(station: string, wk: string) {
  const out: Row[] = [];
  for (let page = 1; page <= 4; page++) {
    const body = await call("schedule/getTrainSch", { stnNm: station, wkndSe: wk, numOfRows: "1000", pageNo: String(page) });
    const l = items(body);
    l.forEach((x) => out.push({ line: t(x.lineNm), station: t(x.stnNm), dir: t(x.upbdnbSe), no: t(x.trainno), dep: hms(x.trainDptreTm), arr: hms(x.trainArvlTm), from: t(x.dptreStnNm), to: t(x.arvlStnNm), express: t(x.etrnYn).toUpperCase() === "Y", temp: t(x.tmprTmtblYn) === "Y", end: t(x.vldEndDt) }));
    const total = n(body.totalCount) ?? 0;
    if (l.length < 1000 || out.length >= total) break;
  }
  return out;
}

/* ---------- 요청 처리 ---------- */
const cors = (origin: string | null) => {
  const ok = !!origin && (/^https:\/\/(www\.)?deokjil\.(xyz|site)$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || /^https:\/\/[a-z0-9-]+\.github\.io$/.test(origin));
  return { "Access-Control-Allow-Origin": ok ? origin! : "https://deokjil.xyz", "Vary": "Origin", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
};
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), l = (hits.get(ip) ?? []).filter((x) => now - x < 60_000);
  l.push(now); hits.set(ip, l); if (hits.size > 5000) hits.clear();
  return l.length > 60;
}
const NAME = /^[0-9A-Za-z가-힣·().\s-]{1,20}$/;

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const url = new URL(req.url);
  const p = url.pathname.replace(/^.*?\/metro-plus/, "").replace(/\/+$/, "") || "/";
  const q = (k: string) => (url.searchParams.get(k) ?? "").trim();
  try {
    if (p === "/status") return json(200, { ok: true, configured: !!svcKey(), limit: DAILY_LIMIT });
    if (limited(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon")) throw new ApiError(429, "TOO_MANY", "요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.");
    if (p === "/path") {
      const from = q("from"), to = q("to"), at = q("at"), type = ["duration", "transfer", "distance"].includes(q("type")) ? q("type") : "duration";
      if (!NAME.test(from) || !NAME.test(to) || from === to) throw new ApiError(400, "BAD", "출발역·도착역을 확인해 주세요.");
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(at)) throw new ApiError(400, "BAD", "시각을 확인해 주세요.");
      const at2 = at.length === 16 ? at + ":00" : at;
      const c = await cached(`m:path:${from}|${to}|${type}|${at2.slice(0, 16)}`, 3600, "m:path", () => path(from, to, at2, type));
      return json(200, { ok: true, path: c.data, updatedAt: new Date(c.at).toISOString(), stale: c.stale || undefined });
    }
    if (p === "/exit") {
      const st = q("station"); if (!NAME.test(st)) throw new ApiError(400, "BAD", "역 이름을 확인해 주세요.");
      const c = await cached(`m:exit:${st}`, 7 * 86400, "m:exit", () => exit(st));
      return json(200, { ok: true, exits: c.data, updatedAt: new Date(c.at).toISOString(), stale: c.stale || undefined });
    }
    if (p === "/sch") {
      const st = q("station"), wk = ["평일", "주말", "공휴일"].includes(q("wk")) ? q("wk") : "평일";
      if (!NAME.test(st)) throw new ApiError(400, "BAD", "역 이름을 확인해 주세요.");
      const c = await cached(`m:sch:${st}|${wk}`, 3 * 86400, "m:sch", () => sch(st, wk));
      return json(200, { ok: true, trains: c.data, updatedAt: new Date(c.at).toISOString(), stale: c.stale || undefined });
    }
    throw new ApiError(404, "NOT_FOUND", "없는 주소예요.");
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { ok: false, code: e.code, message: e.message });
    console.error(e);
    return json(500, { ok: false, code: "ERROR", message: "잠시 뒤에 다시 해 주세요." });
  }
});
