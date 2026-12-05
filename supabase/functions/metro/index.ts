// 덕질역 — 수도권 전철 실시간 열차 위치 (서울 열린데이터광장 "실시간 지하철" 열차 위치정보 API)
// · 인증키는 함수 비밀값 SEOUL_SUBWAY_KEY 에만 있어요. 브라우저로 보내지 않아요.
// · 서울 API는 인증키 하나에 하루 1,000회라서 아껴 써요.
//   - "열차 위치" 하나만 불러요. 역별 도착은 화면이 위치 자료로 계산해요(몇 정거장 전).
//   - 노선별 마지막 응답을 DB(metro_cache)에 두고 모든 서버가 같이 써요. 노선 수에 맞춰 90초 이상 다시 쓰고,
//   - 하루 호출 수를 DB(metro_quota)에서 세어 DAILY_LIMIT 를 넘지 않아요. 새벽 1~5시에는 부르지 않아요.
// · 주소: /functions/v1/metro/positions?line=수인분당선   /functions/v1/metro/status
const BASE = "http://swopenapi.seoul.go.kr/api/subway/";
const TIMEOUT_MS = 8000;
const DAILY_LIMIT = 950;                  // 1,000회 중 여유 50회
const SERVICE_HOURS = 20;                 // 05시~01시
/* 열어 둔 노선. 다른 노선을 열려면 여기 더해요 (이름은 서울 API의 노선 이름 그대로) */
const LINES = ["수인분당선"];
/* 노선이 늘면 다시 쓰는 시간을 늘려서 하루 한도 안에 들어가게 해요 */
const CACHE_SEC = Math.max(90, Math.ceil((SERVICE_HOURS * 3600 * LINES.length) / (DAILY_LIMIT - 50)));

class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
type Row = Record<string, unknown>;
const t = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : null;
const key = () => Deno.env.get("SEOUL_SUBWAY_KEY")?.trim() || "";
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
async function takeCall(): Promise<boolean> {
  try {
    const r = await db("rpc/metro_take_call", { method: "POST", body: JSON.stringify({ p_limit: DAILY_LIMIT }) });
    return r.ok ? (await r.json()) === true : false;
  } catch { return false; }
}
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
  let data: Row;
  try {
    const r = await fetch(`${BASE}${encodeURIComponent(k)}/json/realtimePosition/0/200/${encodeURIComponent(line)}`, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    const text = await r.text();
    if (text.length > 2_000_000) throw new Error("too big");
    data = JSON.parse(text);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new ApiError(504, "TIMEOUT", "실시간 지하철 정보 응답이 늦어요. 잠시 뒤에 다시 해 주세요.");
    throw new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
  }
  // 성공: { errorMessage: { code: "INFO-000" }, realtimePositionList: [...] } / 실패: { status, code, message }
  const code = t(((data.errorMessage ?? data) as Row).code) ?? "";
  if (code === "INFO-200") return [];                                                  // 운행 중인 열차 없음
  if (code === "INFO-100" || code === "ERROR-300" || code === "ERROR-310") throw new ApiError(502, "AUTH", "실시간 지하철 인증키를 확인해 주세요.");
  if (code === "ERROR-337") throw new ApiError(503, "LIMIT", "오늘 실시간 지하철 요청 한도를 다 썼어요.");
  if (code !== "INFO-000") throw new ApiError(502, "UPSTREAM", "실시간 지하철 정보를 불러오지 못했어요.");
  const raw = data.realtimePositionList;
  return positionsFrom(Array.isArray(raw) ? raw as Row[] : []);
}

/* 같은 순간에 여러 요청이 와도 한 번만 부르게 (서버 하나 안에서) */
const inflight = new Map<string, Promise<Cached>>();
async function positions(line: string): Promise<Cached & { stale?: string }> {
  const ck = "pos|" + line;
  const cached = await readCache(ck);
  const age = cached ? (Date.now() - new Date(cached.fetchedAt).getTime()) / 1000 : Infinity;
  if (cached && age < CACHE_SEC) return cached;
  const h = kstHour();
  if (h >= 1 && h < 5) return { data: [], fetchedAt: new Date().toISOString(), stale: "지금은 운행 시간이 아니에요. (새벽 1시~5시)" };
  if (inflight.has(ck)) return inflight.get(ck)!;
  const job = (async (): Promise<Cached & { stale?: string }> => {
    if (!(await takeCall())) {
      if (cached) return { ...cached, stale: "오늘 실시간 조회 한도를 거의 다 써서, 마지막으로 받은 위치를 보여 줘요." };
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
    if (path === "/status") return json(200, { ok: true, configured: !!key(), lines: LINES, refreshSec: CACHE_SEC });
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
