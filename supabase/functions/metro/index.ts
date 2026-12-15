// 덕질역 — 수도권 전철 실시간 열차 위치 (서울 열린데이터광장 "실시간 지하철" 열차 위치정보 API)
// · 인증키는 둘이고 함수 비밀값에만 있어요(브라우저로 보내지 않아요).
//   SEOUL_POSITION_KEY: 열차 위치정보 키 (예전 이름 SEOUL_SUBWAY_KEY 도 받아요) · SEOUL_ARRIVAL_KEY: 도착정보 키
// · 서울 API는 인증키 하나에 하루 1,000회라서 아껴 써요.
//   - 노선도와 "몇 정거장 전"은 열차 위치 하나로 해요. 노선 하나에 한 번이면 모두가 같이 봐요.
//   - "몇 분 후" 도착은 고른 역만 도착정보 키로 받아 와 역마다 20초 같이 써요(도착 키는 횟수 제한 풀림). 한도를 다 쓰면 화면이 "몇 정거장 전"으로 돌아가요.
//   - 노선·역별 마지막 응답을 DB(metro_cache)에 두고 모든 서버가 같이 써요(위치 90초, 도착 20초).
//   - 하루 호출 수를 DB(metro_quota)에서 세고, 남은 시간÷남은 횟수로 호출 간격을 벌려 하루 내내 고르게 써요(v29). 새벽 1~5시에는 부르지 않아요.
// · 주소: /functions/v1/metro/positions?line=수인분당선   /functions/v1/metro/arrivals?line=수인분당선&station=정자   /functions/v1/metro/status
const BASE = "http://swopenapi.seoul.go.kr/api/subway/";
const TIMEOUT_MS = 8000;
const DAILY_LIMIT = 950;                  // 열차 위치 키: 1,000회 중 여유 50회
// 도착정보 키는 활용사례 등록으로 횟수 제한이 풀렸어요(2026-12-15). 혹시 몰라 하루 상한만 넉넉히 둬요(간격 벌리기는 사실상 없어짐).
const ARR_DAILY_LIMIT = Number(Deno.env.get("ARR_DAILY_LIMIT") ?? "0") || 50000;
/* 열어 둔 노선: 서울 API 노선 이름 → subwayId. 역 순서는 사이트의 data/metro-lines.json (화면과 같이 써요) */
const LINE_IDS: Record<string, string> = {
  "1호선": "1001", "2호선": "1002", "3호선": "1003", "4호선": "1004", "5호선": "1005", "6호선": "1006", "7호선": "1007", "8호선": "1008", "9호선": "1009",
  "경의중앙선": "1063", "공항철도": "1065", "경춘선": "1067", "수인분당선": "1075", "신분당선": "1077", "우이신설선": "1092", "서해선": "1093", "경강선": "1081",
};
const LINES = Object.keys(LINE_IDS);
const CACHE_SEC = 90;        // 이보다 오래된 자료만 새로 받아요. 하루 한도 안에 들어가도록 DB(metro_take_call)가 호출 간격을 더 벌려요.
const ARR_CACHE_SEC = 20;
/* 역 이름 확인용: 이 목록에 있는 역만 받아요 (아무 이름으로 한도를 쓰지 못하게) */
const LINES_URL = Deno.env.get("METRO_LINES_URL") ?? "https://deokjil.xyz/data/metro-lines.json";
let stationSets: Record<string, Set<string>> | null = null;
async function stationsOf(line: string): Promise<Set<string> | null> {
  if (!stationSets) {
    try {
      const r = await fetch(LINES_URL, { signal: AbortSignal.timeout(6000) });
      const d = await r.json() as { lines: { name: string; segments: { stations: string[] }[] }[] };
      stationSets = Object.fromEntries(d.lines.map((l) => [l.name, new Set(l.segments.flatMap((sg) => sg.stations))]));
    } catch { return null; }
  }
  return stationSets[line] ?? null;
}

class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
type Row = Record<string, unknown>;
const t = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : null;
const key = () => Deno.env.get("SEOUL_POSITION_KEY")?.trim() || Deno.env.get("SEOUL_SUBWAY_KEY")?.trim() || "";
const arrKey = () => Deno.env.get("SEOUL_ARRIVAL_KEY")?.trim() || "";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

type Cached = { data: unknown; fetchedAt: string };
async function readCache(k: string): Promise<Cached | null> {
  try {
    const r = await db(`metro_cache?key=eq.${encodeURIComponent(k)}&select=data,fetched_at`);
    const rows = r.ok ? await r.json() as Row[] : [];
    return rows[0] ? { data: rows[0].data, fetchedAt: String(rows[0].fetched_at) } : null;
  } catch { return null; }
}
async function writeCache(k: string, data: unknown) {
  await db("metro_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: k, data, fetched_at: new Date().toISOString() }) }).catch(() => {});
}
async function takeCall(kind: "pos" | "arr", force: boolean): Promise<boolean> {
  try {
    const r = await db("rpc/metro_take_call", { method: "POST", body: JSON.stringify({ p_limit: kind === "arr" ? ARR_DAILY_LIMIT : DAILY_LIMIT, p_kind: kind, p_force: force }) });
    return r.ok ? (await r.json()) === true : false;
  } catch { return false; }
}
/* 같은 순간에 여러 요청이 와도 한 번만 부르게 (서버 하나 안에서) */
const inflight = new Map<string, Promise<Cached>>();
const kstHour = () => (new Date().getUTCHours() + 9) % 24;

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

async function fetchPositions(line: string) {
  const k = key();
  if (!k) throw new ApiError(503, "KEY_MISSING", "서버에 실시간 지하철 인증키가 설정되지 않았어요.");
  const data = await getJson(`${BASE}${encodeURIComponent(k)}/json/realtimePosition/0/200/${encodeURIComponent(line)}`);
  return positionsFrom(listOf(data, "realtimePositionList"));
}
/* 성공: { errorMessage: { code: "INFO-000" }, 목록: [...] } / 실패: { status, code, message } */
function listOf(data: Row, name: string): Row[] {
  const code = t(((data.errorMessage ?? data) as Row).code) ?? "";
  if (code === "INFO-200") return [];                                                  // 해당 데이터 없음
  if (code === "INFO-100" || code === "ERROR-300" || code === "ERROR-310") throw new ApiError(502, "AUTH", "실시간 지하철 인증키를 확인해 주세요.");
  if (code === "ERROR-337") throw new ApiError(503, "LIMIT", "오늘 실시간 지하철 요청 한도를 다 썼어요.");
  if (code !== "INFO-000") throw new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
  const raw = data[name];
  return Array.isArray(raw) ? raw as Row[] : [];
}
async function getJson(url: string): Promise<Row> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    const text = await r.text();
    if (text.length > 2_000_000) throw new Error("too big");
    return JSON.parse(text);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new ApiError(504, "TIMEOUT", "실시간 지하철 정보 응답이 늦어요. 잠시 뒤에 다시 해 주세요.");
    throw new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
  }
}

/* ---------- 도착정보 (몇 분 후) ---------- */
const ARVL: Record<string, string> = { "0": "진입", "1": "도착", "2": "출발", "3": "전역 출발", "4": "전역 진입", "5": "전역 도착", "99": "운행 중" };
const n = (v: unknown) => { const x = t(v); if (x === null) return null; const y = Number(x); return Number.isFinite(y) ? y : null; };
function arrivalsFrom(rows: Row[], lineId: string) {
  return rows.filter((r) => t(r.subwayId) === lineId).map((r) => ({
    direction: t(r.updnLine) ?? "", towards: t(r.trainLineNm) ?? "", terminal: t(r.bstatnNm) ?? "",
    express: /급행/.test(t(r.btrainSttus) ?? ""), trainNo: t(r.btrainNo) ?? "", seconds: n(r.barvlDt),
    message: t(r.arvlMsg2) ?? "", at: t(r.arvlMsg3) ?? "", state: ARVL[t(r.arvlCd) ?? ""] ?? "", lastTrain: t(r.lstcarAt) === "1",
  }));
}
async function arrivals(line: string, station: string): Promise<Cached & { stale?: string }> {
  const ck = `arr|${line}|${station}`;
  const cached = await readCache(ck);
  if (cached && (Date.now() - new Date(cached.fetchedAt).getTime()) / 1000 < ARR_CACHE_SEC) return cached;
  const h = kstHour();
  if (h >= 1 && h < 5) return { data: [], fetchedAt: new Date().toISOString() };
  if (!arrKey()) throw new ApiError(503, "KEY_MISSING", "도착정보 인증키가 아직 없어요.");
  if (inflight.has(ck)) return inflight.get(ck)!;
  const job = (async (): Promise<Cached> => {
    if (!(await takeCall("arr", !cached))) {
      if (cached) return cached;                         // 하루 한도를 고르게 쓰려고 조금 전 자료를 다시 써요
      throw new ApiError(503, "LIMIT", "오늘 도착정보 조회 한도를 다 썼어요.");
    }
    const data = await getJson(`${BASE}${encodeURIComponent(arrKey())}/json/realtimeStationArrival/0/40/${encodeURIComponent(station)}`);
    const list = arrivalsFrom(listOf(data, "realtimeArrivalList"), LINE_IDS[line]);
    await writeCache(ck, list);
    return { data: list, fetchedAt: new Date().toISOString() };
  })();
  inflight.set(ck, job);
  try { return await job; } finally { inflight.delete(ck); }
}

async function positions(line: string): Promise<Cached & { stale?: string }> {
  const ck = "pos|" + line;
  const cached = await readCache(ck);
  const age = cached ? (Date.now() - new Date(cached.fetchedAt).getTime()) / 1000 : Infinity;
  if (cached && age < CACHE_SEC) return cached;
  const h = kstHour();
  if (h >= 1 && h < 5) return { data: [], fetchedAt: new Date().toISOString(), stale: "지금은 운행 시간이 아니에요. (새벽 1시~5시)" };
  if (inflight.has(ck)) return inflight.get(ck)!;
  const job = (async (): Promise<Cached & { stale?: string }> => {
    if (!(await takeCall("pos", !cached))) {
      if (cached) return { ...cached, stale: age > 600 ? "실시간 조회 한도를 아끼느라, 조금 전에 받은 위치를 보여 줘요." : undefined };
      throw new ApiError(503, "LIMIT", "오늘 실시간 조회 한도를 다 썼어요. 내일 다시 이용할 수 있어요.");
    }
    try {
      const list = await fetchPositions(line);
      await writeCache(ck, list);
      return { data: list, fetchedAt: new Date().toISOString() };
    } catch (e) {
      if (cached && e instanceof ApiError && e.code !== "KEY_MISSING" && e.code !== "AUTH") return { ...cached, stale: "실시간 정보를 새로 받지 못해서, 마지막으로 받은 위치를 보여 줘요." };
      throw e;
    }
  })();
  inflight.set(ck, job);
  try { return await job; } finally { inflight.delete(ck); }
}

const ALLOWED = [/^https:\/\/(www\.)?deokjil\.xyz$/, /^https:\/\/[a-z0-9-]+\.deokjil\.xyz$/, /^https:\/\/seoulgyoduck\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED.some((re) => re.test(origin)) ? origin : "https://deokjil.xyz", "Vary": "Origin",
  "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
});

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (req.method !== "GET") return json(405, { ok: false, code: "METHOD", message: "GET 요청만 받아요." });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/metro/, "").replace(/\/+$/, "") || "/";
  try {
    if (path === "/status") return json(200, { ok: true, configured: !!key(), arrivalConfigured: !!arrKey(), lines: LINES, refreshSec: CACHE_SEC });
    if (path === "/arrivals") {
      const line = (url.searchParams.get("line") ?? LINES[0]).trim();
      const station = (url.searchParams.get("station") ?? "").trim();
      if (!LINES.includes(line)) throw new ApiError(400, "BAD_LINE", "지원하지 않는 노선이에요.");
      const set = await stationsOf(line);
      if (set ? !set.has(station) : !/^[가-힣0-9.]{1,12}$/.test(station)) throw new ApiError(400, "BAD_STATION", "이 노선에 없는 역이에요.");
      const r = await arrivals(line, station);
      return json(200, { ok: true, line, station, arrivals: r.data, fetchedAt: r.fetchedAt, refreshSec: ARR_CACHE_SEC });
    }
    if (path === "/positions") {
      const line = (url.searchParams.get("line") ?? LINES[0]).trim();
      if (!LINES.includes(line)) throw new ApiError(400, "BAD_LINE", "지원하지 않는 노선이에요.");
      const r = await positions(line);
      return json(200, { ok: true, line, trains: r.data, fetchedAt: r.fetchedAt, refreshSec: CACHE_SEC, notice: r.stale ?? "" });
    }
    return json(404, { ok: false, code: "NOT_FOUND", message: "없는 주소예요." });
  } catch (e) {
    const s = e instanceof ApiError ? e : new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
    return json(s.status, { ok: false, code: s.code, message: s.message });
  }
});
