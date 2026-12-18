// 덕질역 — 코레일 간선 열차(KTX·ITX·무궁화 등) 운행계획·정차역 (편성정보 화면 js/formation.js 가 씀)
// · 공공데이터포털 '한국철도공사_열차운행정보'(B551457/run/v2), 키는 운영진 공공데이터포털 키 BUS_DATA_KEY(브라우저로 안 보냄)
// · /korail/plan?day=20261218  travelerTrainRunPlan2 여객열차 운행계획: 그날 모든 열차의 출발역·도착역·계획 시각(3개월 전~1개월 뒤)
//     → rail_cache 'kplan:날짜' (지난 날 30일, 오늘·앞날 6시간)
// · /korail/stops?no=1201&day=20261218  travelerTrainRunInfo2 여객열차 운행정보: 정차역·실제 시각(어제까지만 있어서 그 전 가장 가까운 날)
//     → rail_cache 'krun:번호:날짜'
// · 열차 종류(KTX·무궁화 등)는 이 API에 없어서 화면이 열차번호 대역으로 어림해요.
const KR_API = "https://apis.data.go.kr/B551457/run/v2/";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
type Row = Record<string, unknown>;
class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const s = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : "";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
async function cacheGet(k: string): Promise<{ data: unknown; at: number } | null> {
  try {
    const r = await db(`rail_cache?key=eq.${encodeURIComponent(k)}&select=data,fetched_at`);
    const rows = r.ok ? await r.json() as Row[] : [];
    return rows[0] ? { data: rows[0].data, at: Date.parse(String(rows[0].fetched_at)) } : null;
  } catch { return null; }
}
async function cacheSet(k: string, data: unknown) {
  await db("rail_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: k, data, fetched_at: new Date().toISOString() }) }).catch(() => {});
}

const dkey = () => { const k = (Deno.env.get("BUS_DATA_KEY") ?? "").trim(); return k.includes("%") ? k : encodeURIComponent(k); };
const kymd = (ms = Date.now()) => new Date(ms + 9 * 36e5).toISOString().slice(0, 10).replace(/-/g, "");
const kshift = (day: string, n: number) => kymd(Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T12:00:00+09:00`) + n * 864e5);
async function korail(op: string, cond: Record<string, string>, rows = 1000, page = 1) {
  if (!dkey()) throw new ApiError(503, "NOKEY", "코레일 열차 정보 인증키가 아직 없어요.");
  const q = Object.entries(cond).map(([k, v]) => `cond%5B${encodeURIComponent(k)}%5D=${encodeURIComponent(v)}`).join("&");
  let r: Response;
  try { r = await fetch(`${KR_API}${op}?serviceKey=${dkey()}&pageNo=${page}&numOfRows=${rows}&returnType=JSON&${q}`, { signal: AbortSignal.timeout(20000) }); }
  catch { throw new ApiError(504, "TIMEOUT", "코레일 열차 정보 서버가 응답하지 않아요."); }
  const t = await r.text(); let d: any;
  try { d = JSON.parse(t); } catch { throw new ApiError(502, "BAD", "코레일 열차 정보를 읽지 못했어요."); }
  if (d?.OpenAPI_ServiceResponse) throw new ApiError(503, "KEY", "코레일 열차 정보: " + (d.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnAuthMsg ?? r.status));
  const h = d?.response?.header; if (h && !["0", "00"].includes(String(h.resultCode))) throw new ApiError(502, "API", "코레일 열차 정보: " + (h.resultMsg ?? h.resultCode));
  const b = d?.response?.body ?? {}; const it = b?.items?.item ?? [];
  return { items: (Array.isArray(it) ? it : [it]) as Row[], total: Number(b.totalCount ?? 0) };
}
// "2026-12-18 07:50:00.0" → 그 운행일 0시부터 초(다음 날이면 +24h)
function ksec(dt: unknown, day: string): number {
  const v = s(dt); if (!v) return -1;
  const [d, t] = v.split(" "); const [h, m, x] = (t ?? "0:0:0").split(":").map(Number);
  let sec = h * 3600 + m * 60 + Math.floor(x || 0);
  if (d.replace(/-/g, "") !== day) sec += Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T00:00:00Z`)) / 864e5) * 86400;
  return sec;
}
const kno = (v: unknown) => s(v).replace(/^0+(?=\d)/, "");
async function plan(day: string) {
  if (!/^\d{8}$/.test(day)) throw new ApiError(400, "BAD", "날짜를 확인해 주세요.");
  const k = "kplan:" + day, c = await cacheGet(k);
  if (c && Date.now() - c.at < (day < kymd() ? 30 * 864e5 : 6 * 36e5)) return c.data;
  try {
    const items: Row[] = []; let page = 1, total = 0;
    do { const r = await korail("travelerTrainRunPlan2", { "run_ymd::GTE": day, "run_ymd::LTE": day }, 1000, page); total = r.total; items.push(...r.items); page++; } while (items.length < total && page <= 5);
    const trains = items.map((x) => ({ no: kno(x.trn_no), from: s(x.dptre_stn_nm), to: s(x.arvl_stn_nm), dep: ksec(x.trn_plan_dptre_dt, day), arr: ksec(x.trn_plan_arvl_dt, day) }))
      .filter((t) => t.no && t.dep >= 0).sort((a, b) => a.dep - b.dep);
    const data = { ok: true, day, trains, at: new Date().toISOString() };
    if (trains.length) await cacheSet(k, data);
    return data;
  } catch (e) { if (c) return { ...(c.data as Row), stale: true }; throw e; }
}
async function stops(no: string, day: string) {
  no = kno(no); if (!/^\d{1,5}$/.test(no) || !/^\d{8}$/.test(day)) throw new ApiError(400, "BAD", "열차번호를 확인해 주세요.");
  const today = kymd(); let d = day < today ? day : kshift(today, -1), calls = 0;
  for (let i = 0; i < 8 && calls < 4; i++, d = kshift(d, -1)) {
    const k = `krun:${no}:${d}`, c = await cacheGet(k);
    if (c) { if ((c.data as { stops?: unknown[] }).stops?.length) return c.data; continue; }
    calls++;
    const r = await korail("travelerTrainRunInfo2", { "run_ymd::GTE": d, "run_ymd::LTE": d, "trn_no::EQ": no.padStart(5, "0") }, 200);
    const st = r.items.sort((a, b) => Number(a.trn_run_sn) - Number(b.trn_run_sn)).filter((x) => !/통과/.test(s(x.stop_se_nm)))
      .map((x) => ({ st: s(x.stn_nm), arr: ksec(x.trn_arvl_dt, d), dep: ksec(x.trn_dptre_dt, d) }));
    const data = { ok: true, no, day: d, line: s(r.items[0]?.mrnt_nm), stops: st };
    await cacheSet(k, data);
    if (st.length) return data;
  }
  return { ok: true, no, day: "", line: "", stops: [] };
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (b: unknown, status = 200, maxAge = 0) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const u = new URL(req.url), path = u.pathname.replace(/^.*\/korail/, "") || "/";
  const day = (u.searchParams.get("day") ?? kymd()).replace(/-/g, "");
  try {
    if (path === "/plan") return json(await plan(day), 200, 600);
    if (path === "/stops") return json(await stops(u.searchParams.get("no") ?? "", day), 200, 3600);
    if (path === "/status") return json({ ok: true, configured: !!dkey() });
    return json({ ok: false, message: "없는 주소예요." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ ok: false, code: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ ok: false, message: "코레일 열차 정보 서버 오류예요." }, 500);
  }
});
