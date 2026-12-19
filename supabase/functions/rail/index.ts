// 덕질역 — 수도권 전철 열차 시각표 · 혼잡도
// · 시각표: 레일포털(subwayTimetableExp, 2026-12-16부터 키 정상)이 먼저. 레일포털 키가 없거나 실패하면
//   서울 열린데이터광장(SearchSTNBySubwayLineInfo 역 코드 + SearchSTNTimeTableByIDService 역별 시각표,
//   키는 함수 비밀값 SEOUL_OPEN_KEY → 없으면 DB 금고 'seoul_open_key'(v51 seoul_open_key())).
// · 혼잡도·역 정보는 레일포털(국가철도공단 철도산업정보센터 Open API)
// · 인증키는 함수 비밀값 KRIC_SERVICE_KEY 에만 있어요(브라우저로 보내지 않아요).
// · 시각표는 노선 × 요일(7 토 · 8 평일 · 9 휴일)마다 한 번 받아 DB(rail_timetable)에 저장하고 모두가 같이 봐요.
//   없거나 14일 넘게 지난 시각표를 누가 열면 그때 뒤에서 새로 받아요(역마다 1번씩 부르므로 노선 하나에 역 수만큼).
// · 노선 구성(역 코드)은 subwayRouteInfo 로 받아 사이트 노선(data/metro-lines.json)과 역 이름으로 짝지어요.
// · 역 정보: /functions/v1/rail/station?line=4호선&station=사당 (빠른하차 계단·승강기 차량번호, 환승 거리, 화장실, 엘리베이터, 출구)
// · 주소: /functions/v1/rail/timetable?line=4호선&day=8   /functions/v1/rail/congestion?line=4호선&station=사당   /functions/v1/rail/status
const API = "https://openapi.kric.go.kr/openapi/";
const TIMEOUT_MS = 10000;
// 레일포털은 서비스별 호출 제한이 없어요(철도산업정보센터 안내, 2026-12). 세기만 하고 막지 않아요(KRIC_DAILY_LIMIT 를 넣으면 그만큼만).
const DAILY_LIMIT = Number(Deno.env.get("KRIC_DAILY_LIMIT") ?? "0") || 1000000000;
// 시각표 말고는 분기·반기마다 바뀌는 자료라 DB에 90일 저장해 한 번 받은 건 다시 안 불러요
const KEEP_MS = 90 * 864e5;
const STALE_DAYS = 14;
// 이 시각 전에 열린데이터광장으로 만든 시각표는 레일포털로 한 번 다시 받아요
const KRIC_SINCE = Date.parse("2026-12-16T05:00:00Z");
const LINES_URL = Deno.env.get("METRO_LINES_URL") ?? "https://deokjil.xyz/data/metro-lines.json";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// 키: 함수 비밀값 KRIC_SERVICE_KEY → 없으면 DB 금고(Vault) 'kric_service_key' (v41, service_role 만 읽음)
let vaultKey = "", vaultAt = 0;
const key = () => Deno.env.get("KRIC_SERVICE_KEY")?.trim() || vaultKey;
async function loadKey() {
  if (Deno.env.get("KRIC_SERVICE_KEY")?.trim() || (vaultKey && Date.now() - vaultAt < 36e5)) return;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/kric_key`, { method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" }, body: "{}" });
    if (r.ok) { vaultKey = String(await r.json() ?? "").trim(); vaultAt = Date.now(); }
  } catch (_) { /* 없으면 configured:false */ }
}
// 서울 열린데이터광장 키
let seoulKey = "", seoulAt = 0;
const envSeoul = () => (Deno.env.get("SEOUL_OPEN_KEY") ?? Deno.env.get("seoul_open_key") ?? "").trim();   // 함수 비밀값 이름은 대문자·소문자 둘 다
const skey = () => envSeoul() || seoulKey;
async function loadSeoulKey() {
  if (envSeoul() || (seoulKey && Date.now() - seoulAt < 36e5)) return;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/seoul_open_key`, { method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" }, body: "{}" });
    if (r.ok) { seoulKey = String(await r.json() ?? "").trim(); seoulAt = Date.now(); }
  } catch (_) { /* 없으면 레일포털 */ }
}
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

type Row = Record<string, unknown>;
class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const s = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "" ? String(v).trim() : "";
const norm = (x: string) => String(x || "").replace(/\(.*?\)/g, "").replace(/역$/, "").replace(/\s+/g, "");

/* ---------- 사이트 노선 ---------- */
type Line = { name: string; segments: { stations: string[] }[] };
let LINES: Line[] | null = null;
async function lines(): Promise<Line[]> {
  if (!LINES) {
    const r = await fetch(LINES_URL, { signal: AbortSignal.timeout(6000) });
    LINES = (await r.json() as { lines: Line[] }).lines;
  }
  return LINES;
}
const stationsOf = (l: Line) => [...new Set(l.segments.flatMap((sg) => sg.stations))];

/* ---------- DB ---------- */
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
async function takeCalls(n: number): Promise<number> {
  try {
    const r = await db("rpc/rail_take_calls", { method: "POST", body: JSON.stringify({ p_n: n, p_limit: DAILY_LIMIT }) });
    return r.ok ? Number(await r.json()) || 0 : 0;
  } catch { return 0; }
}

/* ---------- 레일포털 부르기 ---------- */
/* 응답 모양이 서비스마다 조금 달라서, 안쪽에서 객체 배열을 찾아 꺼내요 */
function rowsOf(d: unknown): Row[] {
  if (Array.isArray(d)) return d.every((x) => x && typeof x === "object" && !Array.isArray(x)) ? d as Row[] : [];
  if (d && typeof d === "object") {
    for (const k of ["body", "items", "item", "data", "list", "response", "result"]) {
      const v = (d as Row)[k];
      if (v !== undefined) { const r = rowsOf(v); if (r.length) return r; }
    }
    for (const v of Object.values(d as Row)) { if (v && typeof v === "object") { const r = rowsOf(v); if (r.length) return r; } }
    const o = d as Row;
    if (o.stinCd || o.trnNo) return [o];
  }
  return [];
}
// 레일포털 키($2a$10$…/…)는 글자 그대로 보내야 해요. 안 되면 인코딩한 것으로 한 번 더(되는 방식을 기억).
let keyRaw = true;
async function kric(path: string, params: Record<string, string>, retry = true): Promise<Row[]> {
  const q = new URLSearchParams({ format: "json", ...params }).toString();
  const k = keyRaw ? key() : encodeURIComponent(key());
  const u = `${API}${path}?serviceKey=${k}&${q}`;
  let r: Response;
  try { r = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch { throw new ApiError(502, "UPSTREAM", "레일포털 서버에 연결하지 못했어요."); }
  const txt = await r.text();
  let d: Row; try { d = JSON.parse(txt); } catch { throw new ApiError(502, "UPSTREAM", "레일포털 응답을 읽지 못했어요."); }
  const h = (d.header ?? (d.response as Row)?.header ?? {}) as Row;
  const code = s(h.resultCode);
  if (code && !/^0+$/.test(code)) {
    if (code === "03" || /없/.test(s(h.resultMsg))) return [];       // 자료 없음
    if (code === "22") throw new ApiError(429, "LIMIT", "레일포털 하루 호출 한도를 다 썼어요.");
    if ((code === "30" || /등록되지/.test(s(h.resultMsg))) && retry) { keyRaw = !keyRaw; try { return await kric(path, params, false); } catch (e) { keyRaw = !keyRaw; throw e; } }
    if (code === "30" || code === "20" || code === "31" || /등록되지/.test(s(h.resultMsg))) throw new ApiError(503, "KEY", "레일포털 인증키를 확인해 주세요. (" + s(h.resultMsg) + ")");
    throw new ApiError(502, "UPSTREAM", "레일포털 오류: " + (s(h.resultMsg) || code));
  }
  return rowsOf(d);
}

/* ---------- 노선 구성: 레일포털 선코드 ↔ 사이트 노선 ---------- */
type Stin = { op: string; ln: string; cd: string; nm: string; ord: number; rout: string };
const LN_GUESS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "A1", "AR", "B1", "D1", "E1", "G1", "GJ", "I1", "I2", "K1", "K2", "K3", "K4", "K5", "KK", "KS", "S1", "S2", "SB", "SH", "SL", "SU", "U1", "UI", "UL", "W1", "WS", "GP", "GG", "YI", "U", "E", "G", "K", "B", "A", "S", "I", "SS"];
async function routes(): Promise<Stin[]> {
  const c = await cacheGet("routes");
  if (c && Date.now() - c.at < KEEP_MS && Array.isArray(c.data) && c.data.length) return c.data as Stin[];
  const conv = (r: Row): Stin => ({ op: s(r.railOprIsttCd), ln: s(r.lnCd), cd: s(r.stinCd), nm: s(r.stinNm), ord: Number(s(r.stinConsOrdr)) || 0, rout: s(r.routNm) });
  let all: Stin[] = [];
  try { all = (await kric("trainUseInfo/subwayRouteInfo", { mreaWideCd: "01" })).map(conv); } catch (e) { if (e instanceof ApiError && e.code !== "UPSTREAM") throw e; }
  if (new Set(all.map((x) => x.ln)).size < 5) {     // 선코드 없이 안 주면 하나씩
    const got = await takeCalls(LN_GUESS.length);
    for (const ln of LN_GUESS.slice(0, got)) {
      try { all.push(...(await kric("trainUseInfo/subwayRouteInfo", { mreaWideCd: "01", lnCd: ln })).map(conv)); } catch (e) { if (e instanceof ApiError && e.code !== "UPSTREAM") throw e; }
    }
  }
  const seen = new Set<string>();
  all = all.filter((x) => x.cd && x.nm && x.op && x.ln && !seen.has(x.op + x.ln + x.cd) && seen.add(x.op + x.ln + x.cd));
  if (all.length) await cacheSet("routes", all);
  return all;
}
/* 선코드 묶음마다 사이트 노선 중 역 이름이 가장 많이 겹치는 노선에 붙여요 */
function mapLine(all: Stin[], ls: Line[], line: string): Stin[] {
  const sets = ls.map((l) => ({ name: l.name, set: new Set(stationsOf(l).map(norm)) }));
  const groups = new Map<string, Stin[]>();
  all.forEach((x) => { const g = x.op + "|" + x.ln; (groups.get(g) ?? groups.set(g, []).get(g)!).push(x); });
  const out: Stin[] = [];
  for (const g of groups.values()) {
    let best = "", bs = 0, bc = 0;
    for (const l of sets) {
      const c = g.filter((x) => l.set.has(norm(x.nm))).length, sc = c / g.length;
      if (c >= 2 && (sc > bs || (sc === bs && c > bc))) { best = l.name; bs = sc; bc = c; }
    }
    if (best === line && bs >= 0.5) out.push(...g.filter((x) => sets.find((l) => l.name === line)!.set.has(norm(x.nm))));
  }
  return out;
}

/* ---------- 시각표 만들기 ---------- */
const toSec = (v: unknown): number => {
  const d = s(v).replace(/\D/g, "");
  if (d.length < 3) return -1;
  const p = d.length >= 6 ? [d.slice(0, 2), d.slice(2, 4), d.slice(4, 6)] : [d.slice(0, d.length - 2), d.slice(-2), "0"];
  let x = (+p[0]) * 3600 + (+p[1]) * 60 + (+p[2]);
  if (x < 3 * 3600) x += 24 * 3600;      // 새벽 0~3시는 전날 운행의 이어짐
  return x;
};
async function pool<T>(items: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await f(items[i++]); }));
}
/* ---------- 서울 열린데이터광장 ---------- */
const SEOUL = "http://openapi.seoul.go.kr:8088/";
async function seoul(svc: string, a: number, b: number, args: string[], k = skey()): Promise<{ rows: Row[]; total: number }> {
  const url = `${SEOUL}${encodeURIComponent(k)}/json/${svc}/${a}/${b}/${args.map((x) => encodeURIComponent(x || " ")).join("/")}/`;
  let r: Response;
  try { r = await fetch(url, { signal: AbortSignal.timeout(15000) }); } catch { throw new ApiError(502, "UPSTREAM", "열린데이터광장에 연결하지 못했어요."); }
  const j = await r.json().catch(() => null) as Row | null;
  if (!j) throw new ApiError(502, "UPSTREAM", "열린데이터광장 응답을 읽지 못했어요.");
  const body = (j[svc] ?? null) as Row | null;
  const res = ((body?.RESULT ?? j.RESULT) ?? {}) as Row;
  const code = s(res.CODE);
  if (code === "INFO-200") return { rows: [], total: 0 };        // 자료 없음
  if (code === "INFO-100") throw new ApiError(503, "KEY", `열린데이터광장 인증키를 확인해 주세요. (${s(res.MESSAGE) || code})`);
  if (code && code !== "INFO-000") throw new ApiError(502, "UPSTREAM", `열린데이터광장 오류: ${s(res.MESSAGE) || code}`);
  return { rows: (body?.row ?? []) as Row[], total: Number(body?.list_total_count) || 0 };
}
type SSt = { cd: string; nm: string; ln: string };
/* 모든 역(약 800개)을 받아 LINE_NUM 묶음마다 사이트 노선과 역 이름 겹침으로 짝지어요 (90일 저장) */
async function seoulStations(): Promise<SSt[]> {
  const c = await cacheGet("seoul:stations");
  if (c && Date.now() - c.at < KEEP_MS && Array.isArray(c.data) && c.data.length > 100) return c.data as SSt[];
  const out: SSt[] = [];
  for (let a = 1; a < 5000; a += 1000) {
    if ((await takeCalls(1)) < 1) throw new ApiError(429, "LIMIT", "오늘 호출 한도를 다 썼어요.");
    const { rows, total } = await seoul("SearchSTNBySubwayLineInfo", a, a + 999, [" ", " ", " "]);
    out.push(...rows.map((r) => ({ cd: s(r.STATION_CD), nm: s(r.STATION_NM), ln: s(r.LINE_NUM) })).filter((x) => x.cd && x.nm));
    if (a + 999 >= total) break;
  }
  if (out.length) await cacheSet("seoul:stations", out);
  return out;
}
function seoulMine(all: SSt[], ls: Line[], line: string): SSt[] {
  const sets = ls.map((l) => ({ name: l.name, set: new Set(stationsOf(l).map(norm)) }));
  const groups = new Map<string, SSt[]>();
  all.forEach((x) => (groups.get(x.ln) ?? groups.set(x.ln, []).get(x.ln)!).push(x));
  const mine = sets.find((l) => l.name === line)!;
  const out: SSt[] = [];
  for (const [ln, g] of groups) {
    // 노선 이름이 같으면(01호선=1호선) 바로, 아니면 겹침이 가장 큰 노선
    const lnNorm = ln.replace(/^0/, "").replace(/선$/, "");
    let best = "", bs = 0, bc = 0;
    for (const l of sets) {
      const c = g.filter((x) => l.set.has(norm(x.nm))).length, sc = c / g.length;
      const same = l.name.replace(/선$/, "") === lnNorm;
      if (same && c >= 2) { best = l.name; bs = 2; break; }
      if (c >= 2 && (sc > bs || (sc === bs && c > bc))) { best = l.name; bs = sc; bc = c; }
    }
    if (best === line && bs >= 0.5) out.push(...g.filter((x) => mine.set.has(norm(x.nm))));
  }
  return out;
}
const SEOUL_DAY: Record<number, string> = { 8: "1", 7: "2", 9: "3" };
async function buildSeoul(line: string, day: number, L: Line, ls: Line[]) {
  const mine = seoulMine(await seoulStations(), ls, line);
  if (!mine.length) throw new ApiError(502, "MAP", "열린데이터광장 역 목록에서 이 노선을 찾지 못했어요.");
  const names = stationsOf(L), idx = new Map(names.map((n, i) => [norm(n), i]));
  const jobs = mine.flatMap((st) => [["1", st], ["2", st]] as [string, SSt][]);
  const got = await takeCalls(jobs.length);
  if (got < jobs.length) throw new ApiError(429, "LIMIT", "오늘 호출 한도가 모자라요. 내일 다시 받아요.");
  const trains: Record<string, { x?: 1; s: number[] }> = {};
  const okSt = new Set<string>();
  let fail = 0;
  await pool(jobs, 8, async ([dir, st]) => {
    let rows: Row[] = [];
    try { rows = (await seoul("SearchSTNTimeTableByIDService", 1, 1000, [st.cd, SEOUL_DAY[day], dir])).rows; }
    catch (e) { if (e instanceof ApiError && (e.code === "KEY" || e.code === "LIMIT")) throw e; fail++; return; }
    if (rows.length) okSt.add(st.cd);
    const i = idx.get(norm(st.nm)); if (i === undefined) return;
    for (const r of rows) {
      const no = s(r.TRAIN_NO); if (!no) continue;
      const tm = (v: unknown) => { const x = s(v); return !x || /^0{1,2}:?0{2}:?0{2}$/.test(x) ? -1 : toSec(x); };
      const a = tm(r.ARRIVETIME), d = tm(r.LEFTTIME); if (a < 0 && d < 0) continue;
      const t = trains[no] ?? (trains[no] = { s: [] });
      const ex = s(r.EXPRESS_YN);
      if (ex && !/^(G|N|0|일반)$/i.test(ex)) t.x = 1;
      t.s.push(i, a, d);
    }
  });
  if (!okSt.size) throw new ApiError(502, "EMPTY", "시각표를 하나도 받지 못했어요.");
  return { trains, ok: okSt.size, fail };
}

async function build(line: string, day: number) {
  const ls = await lines();
  const L = ls.find((l) => l.name === line);
  if (!L) throw new ApiError(400, "LINE", "모르는 노선이에요.");
  // 레일포털이 먼저(2026-12-16부터 키 정상), 안 되면 열린데이터광장
  const viaSeoul = async () => { const r = await buildSeoul(line, day, L, ls); return save(line, day, stationsOf(L), r.trains, r.ok, r.fail, "seoul"); };
  if (!key()) { if (skey()) return viaSeoul(); throw new ApiError(503, "KEY", "시각표 인증키가 없어요."); }
  try { return await buildKric(line, day, L, ls); }
  catch (e) {
    if (skey() && !(e instanceof ApiError && e.code === "LIMIT")) { console.error("kric build failed, seoul fallback", e); return viaSeoul(); }
    throw e;
  }
}
async function buildKric(line: string, day: number, L: Line, ls: Line[]) {
  const all = await routes();
  const mine = mapLine(all, ls, line);
  if (!mine.length) throw new ApiError(502, "MAP", "레일포털 노선 구성에서 이 노선을 찾지 못했어요.");
  const names = stationsOf(L), idx = new Map(names.map((n, i) => [norm(n), i]));
  const got = await takeCalls(mine.length);
  if (got < mine.length) throw new ApiError(429, "LIMIT", "오늘 레일포털 호출 한도가 모자라요. 내일 다시 받아요.");
  // trains[번호] = { x: 급행, s: [역번호, 도착초, 출발초, ...] }
  const trains: Record<string, { x?: 1; s: number[] }> = {};
  let ok = 0, fail = 0, exp = true, sat9 = 0;
  await pool(mine, 4, async (st) => {     // 매크로처럼 몰아 부르지 않게 4개씩
    let rows: Row[] = [];
    const get = async (dc: number) => {
      const p = { railOprIsttCd: st.op, dayCd: String(dc), lnCd: st.ln, stinCd: st.cd };
      try { return await kric(exp ? "trainUseInfo/subwayTimetableExp" : "trainUseInfo/subwayTimetable", p); }
      catch (e) {
        if (e instanceof ApiError && (e.code === "LIMIT" || e.code === "KEY")) throw e;
        const r = await kric("trainUseInfo/subwayTimetable", p); exp = false; return r;
      }
    };
    try {
      rows = await get(day);
      // 레일포털엔 토요일(7) 시각표가 없는 역이 많아요(평일 8·휴일 9만) — 토요일은 휴일 시각표로 운행하니 9로 다시
      if (!rows.length && day === 7) { rows = await get(9); if (rows.length) sat9++; }
    } catch (e) { if (e instanceof ApiError && (e.code === "LIMIT" || e.code === "KEY")) throw e; fail++; return; }
    ok++;
    const i = idx.get(norm(st.nm)); if (i === undefined) return;
    for (const r of rows) {
      const no = s(r.trnNo); if (!no) continue;
      const a = toSec(r.arvTm), d = toSec(r.dptTm); if (a < 0 && d < 0) continue;
      const t = trains[no] ?? (trains[no] = { s: [] });
      if (s(r.exptCd) && !/^(0|N|일반)$/i.test(s(r.exptCd))) t.x = 1;
      t.s.push(i, a, d);
    }
  });
  if (!ok) throw new ApiError(502, "EMPTY", "시각표를 하나도 받지 못했어요.");
  // 열차가 하나도 없으면 저장하지 않고 실패로(열린데이터광장으로 넘어감) — 빈 시각표가 14일 동안 남지 않게
  if (!Object.keys(trains).length) throw new ApiError(502, "EMPTY", "레일포털에 이 요일 시각표가 없어요.");
  if (sat9) console.log(`${line} 토요일: ${sat9}개 역은 휴일 시각표로`);
  return save(line, day, names, trains, ok, fail, "kric");
}
async function save(line: string, day: number, names: string[], trains: Record<string, { x?: 1; s: number[] }>, ok: number, fail: number, src: string) {
  // 정차역을 시간 순으로, 같은 역이 겹치면 하나만
  for (const t of Object.values(trains)) {
    const st: [number, number, number][] = [];
    for (let k = 0; k < t.s.length; k += 3) st.push([t.s[k], t.s[k + 1], t.s[k + 2]]);
    st.sort((p, q) => (p[1] >= 0 ? p[1] : p[2]) - (q[1] >= 0 ? q[1] : q[2]));
    t.s = st.filter((x, k) => !k || x[0] !== st[k - 1][0] || Math.abs((x[1] >= 0 ? x[1] : x[2]) - (st[k - 1][1] >= 0 ? st[k - 1][1] : st[k - 1][2])) > 600).flat();
  }
  const data = { v: 1, src, st: names, tr: trains, fail, at: new Date().toISOString() };
  const n = Object.keys(trains).length;
  const r = await db("rail_timetable?on_conflict=line,day", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ line, day, data, stations: ok, trains: n, built_at: new Date().toISOString() }) });
  if (!r.ok) throw new ApiError(500, "DB", "시각표를 저장하지 못했어요.");
  return { stations: ok, fail, trains: n };
}
/* 같은 노선·요일을 여러 명이 동시에 열어도 한 번만 받게: rail_cache 에 "받는 중" 표시 (10분) */
async function buildOnce(line: string, day: number) {
  const k = `build:${line}:${day}`, c = await cacheGet(k);
  if (c && Date.now() - c.at < 10 * 60e3) return false;
  await cacheSet(k, { started: true });
  try { const r = await build(line, day); await cacheSet(k, { done: r }); }
  catch (e) { await cacheSet(k, { error: e instanceof Error ? e.message : String(e) }); }
  return true;
}

async function timetable(line: string, day: number) {
  if (![7, 8, 9].includes(day)) throw new ApiError(400, "DAY", "요일 코드는 7·8·9 중 하나예요.");
  if (!(await lines()).some((l) => l.name === line)) throw new ApiError(400, "LINE", "모르는 노선이에요.");
  const r = await db(`rail_timetable?line=eq.${encodeURIComponent(line)}&day=eq.${day}&select=data,built_at,stations,trains`);
  const row = r.ok ? (await r.json() as Row[])[0] : undefined;
  const built = row ? Date.parse(String(row.built_at)) : 0;
  // 레일포털로 바꾸기 전에 열린데이터광장으로 만든 시각표는 한 번 새로 받아요
  const oldSrc = !!row && key() !== "" && ((row.data ?? {}) as Row).src !== "kric" && built < KRIC_SINCE;
  const empty = !!row && !Number(row.trains);     // 열차 0개로 저장된 시각표(예전 토요일)는 다시 받아요
  const stale = !row || oldSrc || empty || Date.now() - built > STALE_DAYS * 864e5;
  let building = false, error = "";
  if (stale && (skey() || key())) {
    const k = `build:${line}:${day}`, c = await cacheGet(k);
    const st = (c?.data ?? {}) as Row;
    if (c && Date.now() - c.at < 10 * 60e3 && st.started) building = true;
    else if (c && Date.now() - c.at < 60 * 60e3 && st.error) error = String(st.error);     // 실패하면 한 시간 뒤에 다시
    else {
      building = true;
      const job = buildOnce(line, day);
      // deno-lint-ignore no-explicit-any
      const er = (globalThis as any).EdgeRuntime;
      if (er?.waitUntil) er.waitUntil(job); else await job;
    }
  }
  return { ok: true, line, day, building, error: error || undefined, configured: !!(skey() || key()), builtAt: row?.built_at ?? null, data: row?.data ?? null };
}

/* ---------- 혼잡도 (서울교통공사 역만, 평일, 분기마다 측정) — 역마다 90일 저장 ---------- */
async function congestion(line: string, station: string) {
  const ls = await lines(), L = ls.find((l) => l.name === line);
  if (!L || !stationsOf(L).includes(station)) throw new ApiError(400, "STATION", "이 노선에 없는 역이에요.");
  const k = `cong:${line}:${station}`, c = await cacheGet(k);
  if (c && Date.now() - c.at < KEEP_MS) return { ok: true, line, station, rows: c.data, fetchedAt: new Date(c.at).toISOString() };
  if (!key()) return { ok: true, line, station, rows: [], configured: false };
  const mine = mapLine(await routes(), ls, line).filter((x) => norm(x.nm) === norm(station) && x.op === "S1");
  const rows: Row[] = [];
  if (mine.length && (await takeCalls(mine.length)) === mine.length) {
    for (const st of mine) {
      try { rows.push(...(await kric("convenientInfo/stationCongestion", { railOprIsttCd: st.op, lnCd: st.ln, stinCd: st.cd }))); } catch (e) { if (e instanceof ApiError && e.code !== "UPSTREAM") throw e; }
    }
  }
  await cacheSet(k, rows);
  return { ok: true, line, station, rows, fetchedAt: new Date().toISOString() };
}

/* ---------- 역 정보 (편의·교통약자) — 역마다 90일 저장 ----------
   빠른하차(인접 계단·승강기 차량번호), 환승 거리, 화장실, 엘리베이터, 출구별 주요 시설. 운영사 상관없이 레일포털에 있는 역 모두 */
const ST_OPS: [string, string][] = [
  ["transfer", "convenientInfo/stationTransferInfo"], ["stairCar", "vulnerableUserInfo/stationStairCarNumber"], ["elevCar", "vulnerableUserInfo/stationElevatorCarNumber"],
  ["toilet", "convenientInfo/stationToilet"], ["elevator", "convenientInfo/stationElevator"], ["gate", "convenientInfo/stationGateInfo"],
];
const conv: Record<string, (r: Row) => Row> = {
  transfer: (r) => ({ line: s(r.chtnLn), dist: Number(s(r.chtnDst)) || null, from: s(r.stLocCont), to: s(r.clsLocCont) }),
  stairCar: (r) => ({ plf: s(r.plfNo), car: s(r.carOrdr), door: s(r.carEtrcNo), kind: s(r.trnClsfNm) }),
  elevCar: (r) => ({ plf: s(r.plfNo), car: s(r.carOrdr), door: s(r.carEtrcNo), kind: s(r.trnClsfNm) }),
  toilet: (r) => ({ gate: s(r.gateInotDvNm), floor: s(r.stinFlor), ground: s(r.grndDvNm), exit: s(r.exitNo), loc: s(r.dtlLoc), sex: s(r.mlFmlDvNm), n: Number(s(r.toltNum)) || null, diaper: Number(s(r.diapExchNum)) || 0 }),
  elevator: (r) => ({ exit: s(r.exitNo), loc: s(r.dtlLoc), from: [s(r.grndDvNmFr), s(r.runStinFlorFr)].filter(Boolean).join(" "), to: [s(r.grndDvNmTo), s(r.runStinFlorTo)].filter(Boolean).join(" ") }),
  gate: (r) => ({ exit: s(r.exitNo), fac: s(r.impFaclNm), dist: s(r.dst) }),
};
async function stationInfo(line: string, station: string) {
  const ls = await lines(), L = ls.find((l) => l.name === line);
  if (!L || !stationsOf(L).includes(station)) throw new ApiError(400, "STATION", "이 노선에 없는 역이에요.");
  const k = `stinfo:${line}:${station}`, c = await cacheGet(k);
  if (c && Date.now() - c.at < KEEP_MS) return { ok: true, line, station, ...(c.data as Row), fetchedAt: new Date(c.at).toISOString() };
  if (!key()) return { ok: true, line, station, configured: false };
  const mine = mapLine(await routes(), ls, line).filter((x) => norm(x.nm) === norm(station)).slice(0, 2);
  if (!mine.length) return { ok: true, line, station, notFound: true };
  if ((await takeCalls(mine.length * ST_OPS.length)) < mine.length * ST_OPS.length) throw new ApiError(429, "LIMIT", "오늘 레일포털 호출 한도를 다 썼어요.");
  const out: Record<string, Row[]> = {}, missing: string[] = [];
  let keyErr = 0;
  await Promise.all(ST_OPS.map(async ([name, op]) => {
    out[name] = [];
    for (const st of mine) {
      try { out[name].push(...(await kric(op, { railOprIsttCd: st.op, lnCd: st.ln, stinCd: st.cd })).map(conv[name])); }
      catch (e) { if (e instanceof ApiError && e.code === "KEY") { keyErr++; if (!missing.includes(name)) missing.push(name); } else if (e instanceof ApiError && e.code === "LIMIT") throw e; }
    }
    const seen = new Set<string>(); out[name] = out[name].filter((x) => { const j = JSON.stringify(x); return !seen.has(j) && seen.add(j); });
  }));
  const data = { ...out, missing, op: mine[0].op };
  if (keyErr < ST_OPS.length * mine.length) await cacheSet(k, data);      // 하나라도 받았으면 저장(신청 안 한 것은 missing)
  return { ok: true, line, station, ...data, fetchedAt: new Date().toISOString() };
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (b: unknown, status = 200, maxAge = 0) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const u = new URL(req.url), path = u.pathname.replace(/^.*\/rail/, "") || "/";
  try {
    await Promise.all([loadKey(), loadSeoulKey()]);
    if (path === "/status") {
      const q = await db(`rail_quota?day=eq.${new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10)}&select=calls`).then((r) => r.ok ? r.json() : []).catch(() => []) as Row[];
      if (u.searchParams.get("probe")) {     // 열린데이터광장 연결 확인(sample 키, 5줄)
        try { const p = await seoul("SearchSTNBySubwayLineInfo", 1, 2, [" ", " ", " "], "sample"); return json({ ok: true, probe: p.rows.length, total: p.total, seoul: !!skey() }); }
        catch (e) { return json({ ok: false, probe: String(e instanceof Error ? e.message : e) }); }
      }
      return json({ ok: true, configured: !!(skey() || key()), seoul: !!skey(), kric: !!key(), callsToday: Number(q[0]?.calls ?? 0), limit: DAILY_LIMIT });
    }
    if (path === "/timetable") {
      const d = await timetable(u.searchParams.get("line") ?? "", Number(u.searchParams.get("day")));
      return json(d, 200, d.data && !d.building ? 600 : 0);
    }
    if (path === "/station") return json(await stationInfo(u.searchParams.get("line") ?? "", u.searchParams.get("station") ?? ""), 200, 3600);
    if (path === "/congestion") return json(await congestion(u.searchParams.get("line") ?? "", u.searchParams.get("station") ?? ""), 200, 3600);
    return json({ ok: false, message: "없는 주소예요." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ ok: false, code: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ ok: false, message: "시각표 서버 오류예요." }, 500);
  }
});
