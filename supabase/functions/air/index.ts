// 덕질역 ✈️ 항공 — 실시간 비행기 위치 · 편명 노선 · 기체 정보
// · 위치: adsb.lol (키 없음, ODbL) https://api.adsb.lol/v2/…  (airplanes.live 는 키가 필요해서 안 씀)
// · 편명 → 출발·도착 공항: vrs-standing-data.adsb.lol 먼저, 없으면 adsbdb / 기체(등록번호·사진): adsbdb.com (키 없음)
// · 운항 예정 시간표 /sched?ap=ICN&io=d|a — 인천은 인천국제공항공사 statusOfAllFltDeOdp, 김포·제주·김해 등 14곳은 한국공항공사 flight-status(/depart·/arrival),
//   키 BUS_DATA_KEY(공공데이터포털, 두 API 활용신청 필요), rail_cache 'air:s:' 3분
// · 주소: /near?lat&lon&r(해리, 250까지)   /flight?q=KE645|KAL645   /routes?c=KAL645,AAR102   /ac?h=71c011   /hex?h=71c011
// · rail_cache 에 위치 10초 · 노선 1일 · 기체 30일 저장해 모두가 같이 봐요.
const LOL = "https://api.adsb.lol/v2/";
const DB = "https://api.adsbdb.com/v0/";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
type Row = Record<string, unknown>;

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
async function cached<T>(k: string, ttl: number, f: () => Promise<T>): Promise<T> {
  const c = await cacheGet(k);
  if (c && Date.now() - c.at < ttl) return c.data as T;
  try { const d = await f(); await cacheSet(k, d); return d; }
  catch (e) { if (c) return c.data as T; throw e; }
}
async function getJson(url: string, ms = 12000): Promise<Row | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { "User-Agent": "deokjil-air/1.0" } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return await r.json() as Row;
}

// adsb.lol 비행기 한 대 → 짧은 모양
const ac = (a: Row) => ({
  h: a.hex ?? "", f: String(a.flight ?? "").trim(), r: a.r ?? "", t: a.t ?? "", la: a.lat ?? null, lo: a.lon ?? null,
  al: a.alt_baro ?? null, gs: a.gs ?? null, tr: a.track ?? a.true_heading ?? null, vr: a.baro_rate ?? a.geom_rate ?? null,
  sq: a.squawk ?? "", c: a.category ?? "", e: a.emergency && a.emergency !== "none" ? a.emergency : "", s: a.seen_pos ?? a.seen ?? null,
});
const lol = async (path: string) => { const j = await getJson(LOL + path); return { at: Number(j?.now ?? Date.now()), ac: ((j?.ac ?? []) as Row[]).filter((a) => a.lat != null).map(ac) }; };

const apt = (o: Row | undefined) => o ? [o.iata_code ?? "", o.icao_code ?? "", o.name ?? "", o.municipality ?? "", o.country_iso_name ?? "", o.latitude ?? null, o.longitude ?? null] : null;
// 노선은 vrs-standing-data(adsb.lol 이 쓰는 공동체 노선 자료, 자주 고쳐짐)가 먼저 — adsbdb 노선은 오래된 게 많아요(JNA462 를 제주→여수로 줌, 실제 후쿠오카→인천)
const VRS = "https://vrs-standing-data.adsb.lol/routes/";
const vApt = (o: Row | undefined) => o ? [o.iata ?? "", o.icao ?? "", o.name ?? "", o.location ?? "", o.countryiso2 ?? "", o.lat ?? null, o.lon ?? null] : null;
async function vrs(icao: string) {
  if (!/^[A-Z]{3}\d/.test(icao)) return null;
  const j = await getJson(VRS + icao.slice(0, 2) + "/" + icao + ".json", 8000).catch(() => null);
  const ap = (j?._airports ?? []) as Row[];
  if (ap.length < 2) return null;
  return { o: vApt(ap[0]), d: vApt(ap[ap.length - 1]), via: ap.slice(1, -1).map(vApt) };
}
async function route(cs: string) {
  return await cached(`air:r2:${cs}`, 864e5, async () => {
    const j = await getJson(DB + "callsign/" + encodeURIComponent(cs)).catch(() => null);
    const fr = ((j?.response ?? {}) as Row).flightroute as Row | undefined;
    const icao = String(fr?.callsign_icao ?? cs);
    const v = await vrs(icao);
    if (!fr && !v) return null;
    const al = (fr?.airline ?? {}) as Row;
    return { icao, iata: fr?.callsign_iata ?? "", al: al.name ? [al.name, al.icao ?? "", al.iata ?? "", al.country_iso ?? ""] : null,
      o: v ? v.o : apt(fr!.origin as Row), d: v ? v.d : apt(fr!.destination as Row), via: v ? v.via : [], src: v ? "vrs" : "adsbdb" };
  });
}
async function aircraft(hex: string) {
  return await cached(`air:a:${hex}`, 30 * 864e5, async () => {
    const j = await getJson(DB + "aircraft/" + hex);
    const a = ((j?.response ?? {}) as Row).aircraft as Row | undefined;
    if (!a) return null;
    return { type: a.type ?? "", it: a.icao_type ?? "", mf: a.manufacturer ?? "", reg: a.registration ?? "", own: a.registered_owner ?? "", cc: a.registered_owner_country_iso_name ?? "", ph: a.url_photo ?? "", th: a.url_photo_thumbnail ?? "" };
  });
}
async function pool<T, U>(xs: T[], n: number, f: (x: T) => Promise<U>): Promise<U[]> {
  const out: U[] = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); } }));
  return out;
}

// ---------- 운항 예정 시간표 (한국 공항만) ----------
const rawKey = () => (Deno.env.get("BUS_DATA_KEY") || "").trim();
const svcKey = () => { const k = rawKey(); try { return k.includes("%") ? decodeURIComponent(k) : k; } catch { return k; } };
const KAC = new Set(["GMP", "CJU", "PUS", "TAE", "CJJ", "KWJ", "MWX", "RSU", "USN", "KPO", "YNY", "WJU", "HIN", "KUV"]);
const kst = () => new Date(Date.now() + 9 * 36e5);
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
class KeyErr extends Error {}
async function gov(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const t = await r.text();
  if (/SERVICE_KEY_IS_NOT_REGISTERED|SERVICE_ACCESS_DENIED|등록되지 않은 서비스키|SERVICE_KEY_IS_NULL/.test(t)) throw new KeyErr("key");
  if (!r.ok) throw new Error(`공공데이터포털 ${r.status}`);
  let j: Row; try { j = JSON.parse(t); } catch { throw new Error("공공데이터포털 응답을 못 읽었어요"); }
  const body = ((j.response as Row)?.body ?? j.body ?? {}) as Row;
  let it = (body.items as Row)?.item ?? body.items ?? [];
  if (!Array.isArray(it)) it = it ? [it] : [];
  return it as Row[];
}
const S = (v: unknown) => v == null ? "" : String(v).trim();
async function schedule(ap: string, io: "d" | "a") {
  const k = encodeURIComponent(svcKey()), day = ymd(kst());
  if (ap === "ICN") {
    const op = io === "d" ? "getFltDeparturesDeOdp" : "getFltArrivalsDeOdp";
    const it = await gov(`https://apis.data.go.kr/B551177/statusOfAllFltDeOdp/${op}?serviceKey=${k}&type=json&numOfRows=2000&pageNo=1&searchDate=${day}&searchFrom=0000&searchTo=2400&passengerOrCargo=P`);
    return it.map((x) => ({ f: S(x.flightId), al: S(x.airline), cs: S(x.codeshare) === "Slave" ? S(x.masterFlightId) : "", oc: S(x.airportCode), on: S(x.airport),
      t: S(x.scheduleDatetime), e: S(x.estimatedDatetime), st: S(x.remark), g: S(x.gateNumber), tm: ({ P01: "T1", P02: "탑승동", P03: "T2" } as Record<string, string>)[S(x.terminalId)] ?? S(x.terminalId),
      ck: S(x.chkinRange), bl: S(x.carousel), ty: S(x.aircraftSubtype), rg: S(x.aircraftRegNo) }));
  }
  const op = io === "d" ? "depart" : "arrival";
  const it = await gov(`https://apis.data.go.kr/B551178/flight-status/${op}?serviceKey=${k}&type=json&numOfRows=1000&pageNo=1&searchday=${day}&from_time=0000&to_time=2359&airport_code=${ap}`);
  return it.map((x) => {
    const d = io === "d";
    return { f: S(x.flightid), al: S(x.airline), cs: S(x.codeshare) === "Y" && S(x.masterflightid) && S(x.masterflightid) !== S(x.flightid) ? S(x.masterflightid) : "",
      oc: S(d ? (x.arrvAirportCode ?? x.arrAirportCode) : x.depAirportCode), on: S(d ? x.arrAirport : x.depAirport), t: S(x.scheduledatetime), e: S(x.estimateddatetime), st: S(x.rmkKor), line: S(x.line) };
  });
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (b: unknown, status = 200, maxAge = 0) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });
const CS = /^[A-Z0-9]{2,8}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const u = new URL(req.url), path = u.pathname.replace(/^.*\/air/, "") || "/", q = u.searchParams;
  try {
    if (path === "/near") {
      const lat = Number(q.get("lat")), lon = Number(q.get("lon")), r = Math.max(5, Math.min(250, Math.round(Number(q.get("r")) || 60)));
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: "lat·lon 이 이상해요" }, 400);
      const la = lat.toFixed(1), lo = lon.toFixed(1);
      return json(await cached(`air:n:${la}:${lo}:${r}`, 10e3, () => lol(`lat/${la}/lon/${lo}/dist/${r}`)), 200, 5);
    }
    if (path === "/flight") {
      const s = String(q.get("q") ?? "").toUpperCase().replace(/[\s-]/g, "");
      if (!CS.test(s)) return json({ error: "편명을 확인해 주세요 (예: KE645, KAL645)" }, 400);
      const rt = await route(s).catch(() => null);
      const icao = String(rt?.icao ?? s);
      const live = await cached(`air:c:${icao}`, 10e3, () => lol(`callsign/${icao}`)).catch(() => ({ at: Date.now(), ac: [] }));
      return json({ q: s, icao, route: rt, ...live }, 200, 5);
    }
    if (path === "/sched") {
      const ap = String(q.get("ap") ?? "").toUpperCase(), io = q.get("io") === "a" ? "a" : "d";
      if (ap !== "ICN" && !KAC.has(ap)) return json({ ap, io, rows: null, err: "none" }, 200, 3600);
      if (!rawKey()) return json({ ap, io, rows: null, err: "key" });
      try { return json({ ap, io, src: ap === "ICN" ? "icn" : "kac", day: ymd(kst()), rows: await cached(`air:s:${ap}:${io}:${ymd(kst())}`, 180e3, () => schedule(ap, io)) }, 200, 60); }
      catch (e) { return json({ ap, io, rows: null, err: e instanceof KeyErr ? "key" : String((e as Error).message) }); }
    }
    if (path === "/routes") {
      const cs = [...new Set(String(q.get("c") ?? "").toUpperCase().split(",").map((x) => x.trim()).filter((x) => CS.test(x)))].slice(0, 40);
      const got = await pool(cs, 6, (c) => route(c).catch(() => null));
      return json({ r: Object.fromEntries(cs.map((c, i) => [c, got[i]])) }, 200, 600);
    }
    if (path === "/ac") {
      const h = String(q.get("h") ?? "").toLowerCase();
      if (!/^~?[0-9a-f]{6}$/.test(h)) return json({ error: "h 가 이상해요" }, 400);
      return json({ ac: h.startsWith("~") ? null : await aircraft(h).catch(() => null) }, 200, 3600);
    }
    if (path === "/hex") {
      const h = String(q.get("h") ?? "").toLowerCase();
      if (!/^[0-9a-f]{6}$/.test(h)) return json({ error: "h 가 이상해요" }, 400);
      return json(await cached(`air:h:${h}`, 10e3, () => lol(`hex/${h}`)), 200, 5);
    }
    return json({ error: "없는 주소" }, 404);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
