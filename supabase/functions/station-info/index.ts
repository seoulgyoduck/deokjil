// 덕질역 — 역 정보·혼잡도 (서울 열린데이터광장, 서울교통공사 역만)
// 레일포털 키가 안 될 때를 위해 따로 만든 함수예요. 화면 모양은 rail /station·/congestion 과 같아요.
// · /station?line=4호선&station=사당  화장실(getFcRstrm)·엘리베이터(getFcElvtr)·빠른하차 계단/승강기 문(getFstExit)·환승 거리(subwayTrans)
// · /congestion?line=4호선&station=사당  열차 혼잡도(subwConfusion, 30분 단위, 평일·토·일)
// 자료는 통째로 받아 역 이름별로 묶어 rail_cache 에 7일 저장(키 'sinfo:v1') — 요청마다 부르지 않아요.
// 키: 함수 비밀값 SEOUL_OPEN_KEY 또는 seoul_open_key (열린데이터광장 일반 인증키, 하루 호출 제한 없음)
const SEOUL = "http://openapi.seoul.go.kr:8088/";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const KEY = () => (Deno.env.get("SEOUL_OPEN_KEY") ?? Deno.env.get("seoul_open_key") ?? "").trim();
const CACHE = "sinfo:v1", TTL = 7 * 864e5;

type Row = Record<string, unknown>;
class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const s = (v: unknown) => v == null ? "" : String(v).trim();
const norm = (x: string) => String(x || "").replace(/\(.*?\)/g, "").replace(/역$/, "").replace(/\s+/g, "");
const lineKey = (x: string) => norm(x).replace(/선$/, "").replace(/^0/, "");
const sameLine = (a: string, b: string) => { const x = lineKey(a), y = lineKey(b); return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x)); };
const lineNo = (x: string) => (x.match(/^(\d+)호선$/) || [])[1] ?? "";

const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
async function cacheGet(k: string): Promise<{ data: unknown; at: number } | null> {
  try { const r = await db(`rail_cache?key=eq.${encodeURIComponent(k)}&select=data,fetched_at`); const rows = r.ok ? await r.json() as Row[] : []; return rows[0] ? { data: rows[0].data, at: Date.parse(String(rows[0].fetched_at)) } : null; } catch { return null; }
}
async function cacheSet(k: string, data: unknown) {
  await db("rail_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: k, data, fetched_at: new Date().toISOString() }) }).catch(() => {});
}

/* 열린데이터광장: 예전 모양({서비스:{RESULT,row}})과 새 모양({response:{header,body:{items:{item}}}}) 둘 다 */
async function page(svc: string, a: number, b: number): Promise<Row[]> {
  let r: Response;
  try { r = await fetch(`${SEOUL}${encodeURIComponent(KEY())}/json/${svc}/${a}/${b}/`, { signal: AbortSignal.timeout(20000) }); }
  catch { throw new ApiError(502, "UPSTREAM", "열린데이터광장에 연결하지 못했어요."); }
  const j = await r.json().catch(() => null) as Row | null;
  if (!j) throw new ApiError(502, "UPSTREAM", "열린데이터광장 응답을 읽지 못했어요.");
  const old = j[svc] as Row | undefined;
  const res = ((old?.RESULT ?? j.RESULT) ?? {}) as Row, code = s(res.CODE);
  if (code === "INFO-200") return [];
  if (code === "INFO-100") throw new ApiError(503, "KEY", "열린데이터광장 인증키를 확인해 주세요.");
  if (code && code !== "INFO-000") throw new ApiError(502, "UPSTREAM", `열린데이터광장 오류: ${s(res.MESSAGE) || code}`);
  if (old) return (old.row ?? []) as Row[];
  const resp = (j.response ?? {}) as Row, h = (resp.header ?? {}) as Row, hc = s(h.resultCode);
  if (hc && !/^0+$/.test(hc)) { if (/03|없/.test(hc + s(h.resultMsg))) return []; throw new ApiError(502, "UPSTREAM", `열린데이터광장 오류: ${s(h.resultMsg) || hc}`); }
  const it = (((resp.body ?? {}) as Row).items as Row | undefined)?.item;
  return Array.isArray(it) ? it as Row[] : it ? [it as Row] : [];
}
async function all(svc: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let a = 1; a < 30000; a += 1000) { const l = await page(svc, a, a + 999); out.push(...l); if (l.length < 1000) break; }
  return out;
}
// 층: "B1"은 그대로, 숫자만 오면 지하면 B붙이고 지상이면 "층"
const flr = (g: unknown, f: unknown) => { const b = s(f); if (!b) return s(g); return /^\d+$/.test(b) ? (s(g) === "지하" ? "B" + b : b + "층") : b; };

type Data = { toilet: Record<string, Row[]>; elev: Record<string, Row[]>; exit: Record<string, Row[]>; trans: Record<string, Row[]>; conf: Record<string, Row[]> };
const push = (m: Record<string, Row[]>, k: string, v: Row) => { (m[k] ??= []).push(v); };
let MEMO: { at: number; d: Data } | null = null;
async function data(): Promise<Data> {
  if (MEMO && Date.now() - MEMO.at < 36e5) return MEMO.d;
  const c = await cacheGet(CACHE);
  if (c && Date.now() - c.at < TTL && c.data && (c.data as Data).toilet) { MEMO = { at: Date.now(), d: c.data as Data }; return MEMO.d; }
  if (!KEY()) throw new ApiError(503, "KEY", "열린데이터광장 인증키가 없어요.");
  const [toi, ev, ex, tr, cf] = await Promise.all(["getFcRstrm", "getFcElvtr", "getFstExit", "subwayTrans", "subwConfusion"].map((x) => all(x).catch((e) => { if (c?.data) return null; throw e; })));
  const old = (c?.data ?? {}) as Partial<Data>;
  const d: Data = { toilet: {}, elev: {}, exit: {}, trans: {}, conf: {} };
  if (toi) for (const r of toi) push(d.toilet, norm(s(r.stnNm)), { ln: s(r.lineNm), gate: s(r.gateInoutSe) === "내부" ? "개찰구 안" : s(r.gateInoutSe) === "외부" ? "개찰구 밖" : "", ground: s(r.grndUdgdSe), floor: s(r.stnFlr), exit: /^\d/.test(s(r.vcntEntrcNo)) ? s(r.vcntEntrcNo) : "", loc: s(r.dtlPstn), sex: s(r.rstrmInfo), wc: s(r.whlchrAcsPsbltyYn) === "Y" ? 1 : 0 });
  else d.toilet = old.toilet ?? {};
  if (ev) for (const r of ev) { if (s(r.oprtngSitu) === "D") continue; push(d.elev, norm(s(r.stnNm)), { ln: s(r.lineNm), exit: /^\d/.test(s(r.vcntEntrcNo)) ? s(r.vcntEntrcNo) : "", loc: s(r.dtlPstn), from: flr(r.bgngFlrGrndUdgdSe, r.bgngFlr), to: flr(r.endFlrGrndUdgdSe, r.endFlr), st: s(r.oprtngSitu) }); }
  else d.elev = old.elev ?? {};
  if (ex) for (const r of ex) push(d.exit, norm(s(r.stnNm)), { ln: s(r.lineNm), dir: s(r.drtnInfo), ud: s(r.upbdnbSe), door: s(r.qckgffVhclDoorNo), fac: s(r.plfmCmgFac), pos: s(r.facPstnNm) });
  else d.exit = old.exit ?? {};
  if (tr) for (const r of tr) push(d.trans, norm(s(r.TRFSTN_NM)), { ln: s(r.LINE), to: s(r.TRAS_RTE), dist: Number(s(r.TRAS_DSTNC)) || 0, hr: s(r.TRAS_REQ_HR) });
  else d.trans = old.trans ?? {};
  if (cf) for (const r of cf) { const t: [string, number][] = []; for (const [k, v] of Object.entries(r)) { const m = k.match(/^TIME(\d{4})$/); if (m && v != null && v !== "") t.push([m[1], Number(v)]); } t.sort((a, b) => ((+a[0] < 500 ? 2400 : 0) + +a[0]) - ((+b[0] < 500 ? 2400 : 0) + +b[0])); push(d.conf, norm(s(r.DPTRE_STTN)), { ln: s(r.LINE), dow: s(r.DOW_SE), dir: s(r.UP_DOWN_SE), t }); }
  else d.conf = old.conf ?? {};
  await cacheSet(CACHE, d);
  MEMO = { at: Date.now(), d };
  return d;
}

const lineOk = (rowLn: string, line: string) => sameLine(rowLn, line) || (!!lineNo(line) && rowLn === lineNo(line));
const toSec = (hr: string) => { const m = hr.match(/^(\d+):(\d{1,2})$/); return m ? +m[1] * 60 + +m[2] : 0; };
async function station(line: string, st: string) {
  const d = await data(), k = norm(st);
  const pick = (m: Record<string, Row[]>) => (m[k] ?? []).filter((r) => lineOk(s(r.ln), line));
  const toilet = pick(d.toilet), elevator = pick(d.elev), ex = pick(d.exit);
  const transfer = pick(d.trans).map((r) => ({ line: s(r.to), dist: Number(r.dist) || null, sec: toSec(s(r.hr)) || null }));
  const car = (r: Row) => { const [c, dr] = s(r.door).split("-"); return { car: c ?? "", door: dr ?? "", plf: "", kind: [s(r.dir) && s(r.dir) + " 방면", /에스컬/.test(s(r.fac)) ? "에스컬레이터" : ""].filter(Boolean).join(" · ") }; };
  const stairCar = ex.filter((r) => /계단|에스컬/.test(s(r.fac))).map(car), elevCar = ex.filter((r) => /엘리|승강/.test(s(r.fac))).map(car);
  if (!toilet.length && !elevator.length && !ex.length && !transfer.length) return { ok: true, line, station: st, src: "seoul", notFound: true };
  const strip = (l: Row[]) => l.map(({ ln: _ln, ...x }) => x);
  return { ok: true, line, station: st, src: "seoul", transfer, stairCar, elevCar, toilet: strip(toilet), elevator: strip(elevator), gate: [], missing: [] };
}
async function congestion(line: string, st: string) {
  const d = await data();
  const rows = (d.conf[norm(st)] ?? []).filter((r) => lineOk(s(r.ln), line)).map(({ ln: _ln, ...x }) => x);
  return { ok: true, line, station: st, src: "seoul", rows };
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (b: unknown, status = 200, maxAge = 0) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const u = new URL(req.url), path = u.pathname.replace(/^.*\/station-info/, "") || "/";
  const line = u.searchParams.get("line") ?? "", st = u.searchParams.get("station") ?? "";
  try {
    if (path === "/status") { const d = await data(); return json({ ok: true, stations: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Object.keys(v).length])), dows: [...new Set(Object.values(d.conf).flat().map((r) => s(r.dow)))], dirs: [...new Set(Object.values(d.conf).flat().map((r) => s(r.dir)))], lines: [...new Set(Object.values(d.toilet).flat().map((r) => s(r.ln)))] }); }
    if (!line || !st) return json({ ok: false, message: "노선과 역을 골라 주세요." }, 400);
    if (path === "/station") return json(await station(line, st), 200, 3600);
    if (path === "/congestion") return json(await congestion(line, st), 200, 3600);
    return json({ ok: false, message: "없는 주소예요." }, 404);
  } catch (e) {
    if (e instanceof ApiError) return json({ ok: false, code: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ ok: false, message: "역 정보 서버 오류예요." }, 500);
  }
});
