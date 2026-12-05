// 덕질역 — 수도권 전철 실시간 도착·열차 위치 (서울 열린데이터광장 "실시간 지하철" API)
// · 인증키는 함수 비밀값 SEOUL_SUBWAY_KEY 에만 있어요. 브라우저로 보내지 않아요.
// · 서울 API는 하루 요청 한도가 작아서, 같은 질문의 답은 15초 동안 저장해 두었다가 다시 써요.
// · 주소: /functions/v1/metro/arrivals?station=정자   /functions/v1/metro/positions?line=수인분당선   /functions/v1/metro/status
const BASE = "http://swopenapi.seoul.go.kr/api/subway/";
const TIMEOUT_MS = 8000;
const CACHE_MS = 15_000;
/* 지금은 수인분당선만 열어 둬요. 다른 노선을 열려면 여기 더해요: [subwayId, 노선 이름] */
const LINES: Record<string, string> = { "1075": "수인분당선" };
const LINE_BY_NAME = Object.fromEntries(Object.entries(LINES).map(([id, name]) => [name, id]));

class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
type Row = Record<string, unknown>;
const t = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : null;
const n = (v: unknown) => { const s = t(v); if (s === null) return null; const x = Number(s); return Number.isFinite(x) ? x : null; };
const key = () => Deno.env.get("SEOUL_SUBWAY_KEY")?.trim() || "";

const cache = new Map<string, { at: number; data: unknown }>();
async function seoul(service: string, arg: string, listName: string): Promise<Row[]> {
  const k = key();
  if (!k) throw new ApiError(503, "KEY_MISSING", "서버에 실시간 지하철 인증키가 설정되지 않았어요.");
  const cacheKey = service + "|" + arg;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data as Row[];
  let r: Response, data: Row;
  try {
    r = await fetch(`${BASE}${encodeURIComponent(k)}/json/${service}/0/100/${encodeURIComponent(arg)}`, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    const text = await r.text();
    if (text.length > 2_000_000) throw new Error("too big");
    data = JSON.parse(text);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new ApiError(504, "TIMEOUT", "실시간 지하철 정보 응답이 늦어요. 잠시 뒤에 다시 해 주세요.");
    throw new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
  }
  // 성공: { errorMessage: { code: "INFO-000" }, realtimeArrivalList: [...] } / 실패: { status, code, message }
  const head = (data.errorMessage ?? data) as Row;
  const code = t(head.code) ?? "";
  let list: Row[] = [];
  if (code === "INFO-200") list = [];                                   // 해당하는 데이터가 없음
  else if (code === "INFO-100" || code === "ERROR-300" || code === "ERROR-310") throw new ApiError(502, "AUTH", "실시간 지하철 인증키를 확인해 주세요.");
  else if (code === "ERROR-337") throw new ApiError(503, "LIMIT", "오늘 실시간 지하철 요청 한도를 다 썼어요. 내일 다시 이용할 수 있어요.");
  else if (code !== "INFO-000") throw new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
  else { const raw = data[listName]; list = Array.isArray(raw) ? raw as Row[] : []; }
  cache.set(cacheKey, { at: Date.now(), data: list });
  if (cache.size > 500) cache.clear();
  return list;
}

const ARVL: Record<string, string> = { "0": "진입", "1": "도착", "2": "출발", "3": "전역 출발", "4": "전역 진입", "5": "전역 도착", "99": "운행 중" };
function arrivalsFrom(rows: Row[], lineId: string) {
  return rows.filter((r) => t(r.subwayId) === lineId).map((r) => ({
    direction: t(r.updnLine) ?? "",                 // 상행 / 하행
    towards: t(r.trainLineNm) ?? "",                // 예) 청량리행 - 서현방면
    terminal: t(r.bstatnNm) ?? "",                  // 종착역
    express: /급행/.test(t(r.btrainSttus) ?? ""),
    trainNo: t(r.btrainNo) ?? "",
    seconds: n(r.barvlDt),
    message: t(r.arvlMsg2) ?? "",                   // 예) 3분 후 (서현) / 전역 도착
    at: t(r.arvlMsg3) ?? "",                        // 지금 열차가 있는 역
    state: ARVL[t(r.arvlCd) ?? ""] ?? "",
    lastTrain: t(r.lstcarAt) === "1",
    received: t(r.recptnDt) ?? "",
  })).sort((a, b) => (a.direction < b.direction ? -1 : a.direction > b.direction ? 1 : (a.seconds ?? 1e9) - (b.seconds ?? 1e9)));
}
const STTUS: Record<string, string> = { "0": "진입", "1": "도착", "2": "출발", "3": "전역 출발" };
function positionsFrom(rows: Row[]) {
  return rows.map((r) => ({
    trainNo: t(r.trainNo) ?? "",
    station: t(r.statnNm) ?? "",
    terminal: t(r.statnTnm) ?? "",
    direction: t(r.updnLine) === "0" ? "상행" : t(r.updnLine) === "1" ? "하행" : "",
    state: STTUS[t(r.trainSttus) ?? ""] ?? "",
    express: t(r.directAt) === "1" || t(r.directAt) === "7",
    lastTrain: t(r.lstcarAt) === "1",
    received: t(r.recptnDt) ?? "",
  })).filter((x) => x.station);
}

const ALLOWED = [/^https:\/\/(www\.)?deokjil\.xyz$/, /^https:\/\/[a-z0-9-]+\.deokjil\.xyz$/, /^https:\/\/seoulgyoduck\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED.some((re) => re.test(origin)) ? origin : "https://deokjil.xyz", "Vary": "Origin",
  "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
});
const hits = new Map<string, number[]>();
const limited = (ip: string) => { const now = Date.now(), l = (hits.get(ip) ?? []).filter((x) => now - x < 60_000); l.push(now); hits.set(ip, l); if (hits.size > 5000) hits.clear(); return l.length > 60; };

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method !== "GET") return json(405, { ok: false, code: "METHOD", message: "GET 요청만 받아요." });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/metro/, "").replace(/\/+$/, "") || "/";
  try {
    if (path === "/status") return json(200, { ok: true, configured: !!key(), lines: Object.values(LINES) });
    if (limited(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon")) throw new ApiError(429, "TOO_MANY", "요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.");
    const now = new Date().toISOString();
    if (path === "/arrivals") {
      const station = (url.searchParams.get("station") ?? "").trim().replace(/역$/, "");
      const lineId = (url.searchParams.get("line") ?? "1075").trim();
      if (!station || station.length > 20 || !/^[가-힣A-Za-z0-9()·]+$/.test(station)) throw new ApiError(400, "BAD_STATION", "역 이름을 확인해 주세요.");
      if (!LINES[lineId]) throw new ApiError(400, "BAD_LINE", "지원하지 않는 노선이에요.");
      const rows = await seoul("realtimeStationArrival", station, "realtimeArrivalList");
      return json(200, { ok: true, line: LINES[lineId], station, arrivals: arrivalsFrom(rows, lineId), updatedAt: now });
    }
    if (path === "/positions") {
      const line = (url.searchParams.get("line") ?? "수인분당선").trim();
      if (!LINE_BY_NAME[line]) throw new ApiError(400, "BAD_LINE", "지원하지 않는 노선이에요.");
      const rows = await seoul("realtimePosition", line, "realtimePositionList");
      return json(200, { ok: true, line, trains: positionsFrom(rows), updatedAt: now });
    }
    return json(404, { ok: false, code: "NOT_FOUND", message: "없는 주소예요." });
  } catch (e) {
    const s = e instanceof ApiError ? e : new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
    return json(s.status, { ok: false, code: s.code, message: s.message });
  }
});
