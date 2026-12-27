// 덕질역 — 일본 전철 실시간 (공공교통 오픈데이터센터 ODPT)
// · 키 없이: 공개 API(api-public.odpt.org) — 도에이(都営) 지하철 4개 노선 · 도덴 아라카와선 · 닛포리-도네리 라이너
// · ODPT 개발자 키가 있으면(함수 비밀값 ODPT_KEY → 없으면 DB 금고 'odpt_key', v57 odpt_key()) 도쿄메트로·JR동일본 등도
// · 주소: /functions/v1/jp-rail/lines   /trains?r=odpt.Railway:Toei.Asakusa   /info   /status
// · 버스: /bus (도에이 버스 + 키가 있으면 세이부·도큐·요코하마시영·소테쓰, 정류장·노선 순서, 회사마다 7일 저장)   /bus/live?r=odpt.Busroute:Toei.To01 (버스 위치 20초)
// · 결과는 rail_cache 에 노선 1일 · 열차 20초 · 운행정보 60초 저장해 모두가 같이 봐요.
const PUB = "https://api-public.odpt.org/api/v4/";
const KEYED = "https://api.odpt.org/api/v4/";
const PUBLIC_OPS = new Set(["Toei"]);
// 키가 있을 때 더 불러올 회사 (ODPT 열차 위치를 주는 곳 위주)
const KEY_OPS = ["TokyoMetro", "JR-East", "TWR", "Yurikamome", "TamaMonorail", "TokyoMonorail", "Tokyu", "Odakyu", "Keio", "Seibu", "Tobu", "Keikyu", "Keisei", "Sotetsu", "MIR", "YokohamaMunicipal"];
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

let vaultKey = "", vaultAt = 0;
const envKey = () => (Deno.env.get("ODPT_KEY") ?? "").trim();
async function odptKey(): Promise<string> {
  if (envKey()) return envKey();
  if (Date.now() - vaultAt < 36e5) return vaultKey;
  try {
    const r = await db("rpc/odpt_key", { method: "POST", body: "{}" });
    vaultKey = r.ok ? String(await r.json() ?? "").trim() : "";
  } catch { vaultKey = ""; }
  vaultAt = Date.now();
  return vaultKey;
}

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

async function odpt(type: string, q: Record<string, string>, pub: boolean, ms = 9000): Promise<Row[]> {
  const p = new URLSearchParams(q);
  if (!pub) { const k = await odptKey(); if (!k) return []; p.set("acl:consumerKey", k); }
  const r = await fetch(`${pub ? PUB : KEYED}${type}?${String(p).replace(/%2C/g, ",")}`, { signal: AbortSignal.timeout(ms) });   // 쉼표는 그대로 (여러 개 묶어 묻기)
  if (r.status === 401 || r.status === 403) throw new Error(`ODPT 키 오류 ${r.status}`);
  if (!r.ok) throw new Error(`ODPT ${r.status}`);
  return await r.json() as Row[];
}
const opOf = (id: string) => String(id || "").split(":")[1]?.split(".")[0] ?? "";
const title = (o: unknown) => { const t = (o ?? {}) as Record<string, string>; return { ja: t.ja ?? "", en: t.en ?? "", ko: t.ko ?? "" }; };

async function lines() {
  const key = await odptKey();
  return await cached(`jp:lines:v1:${key ? 1 : 0}`, 864e5, async () => {
    const rows = [...await odpt("odpt:Railway", { "odpt:operator": "odpt.Operator:Toei" }, true)];
    if (key) {
      for (const op of KEY_OPS) {
        try { rows.push(...await odpt("odpt:Railway", { "odpt:operator": `odpt.Operator:${op}` }, false)); } catch (_) { /* 그 회사만 빼요 */ }
      }
    }
    return rows.map((r) => ({
      id: r["owl:sameAs"], op: opOf(String(r["odpt:operator"])), code: r["odpt:lineCode"] ?? "", color: r["odpt:color"] ?? "",
      ...title(r["odpt:railwayTitle"] ?? { ja: r["dc:title"] }),
      asc: r["odpt:ascendingRailDirection"] ?? "", des: r["odpt:descendingRailDirection"] ?? "",
      st: ((r["odpt:stationOrder"] ?? []) as Row[]).sort((a, b) => Number(a["odpt:index"]) - Number(b["odpt:index"]))
        .map((s) => ({ id: s["odpt:station"], ...title(s["odpt:stationTitle"]) })),
    }));
  });
}

async function trains(rid: string) {
  const op = opOf(rid), pub = PUBLIC_OPS.has(op);
  if (!pub && !await odptKey()) return { needKey: true, trains: [] };
  return await cached(`jp:t:${rid}`, 20e3, async () => {
    const rows = await odpt("odpt:Train", { "odpt:railway": rid }, pub);
    return {
      at: new Date().toISOString(),
      trains: rows.map((t) => ({
        no: t["odpt:trainNumber"] ?? "", type: String(t["odpt:trainType"] ?? "").split(".").pop() ?? "",
        from: t["odpt:fromStation"] ?? "", to: t["odpt:toStation"] ?? "", dir: String(t["odpt:railDirection"] ?? ""),
        dest: t["odpt:destinationStation"] ?? [], origin: t["odpt:originStation"] ?? [], delay: Number(t["odpt:delay"] ?? 0),
        owner: opOf(String(t["odpt:trainOwner"] ?? "")), cars: t["odpt:carComposition"] ?? null, date: t["dc:date"] ?? "",
      })),
    };
  });
}

async function info() {
  const key = await odptKey();
  return await cached(`jp:info:${key ? 1 : 0}`, 60e3, async () => {
    const rows = [...await odpt("odpt:TrainInformation", {}, true)];
    if (key) { try { rows.push(...(await odpt("odpt:TrainInformation", {}, false)).filter((r) => !PUBLIC_OPS.has(opOf(String(r["odpt:operator"]))))); } catch (_) { /* 공개분만 */ } }
    return rows.map((r) => ({
      r: r["odpt:railway"] ?? "", op: opOf(String(r["odpt:operator"])), text: title(r["odpt:trainInformationText"]),
      status: title(r["odpt:trainInformationStatus"]), at: r["dc:date"] ?? "",
    }));
  });
}


// ---------- 가나 → 한글 (tools/jp_rail.py kana_ko 를 옮김: 어두 거센소리 없음·장음 안 씀·ん=ㄴ·っ=ㅅ) ----------
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
const VV: Record<string, string> = { a: "ㅏ", i: "ㅣ", u: "ㅜ", e: "ㅔ", o: "ㅗ" };
const KK: Record<string, [string, string, string, string]> = {};
const krow = (kana: string, c0: string, c1: string, vs: string[] | string, kind = "") => [...kana].forEach((ch, i) => { KK[ch] = [c0, c1, vs[i], kind]; });
krow("あいうえお", "ㅇ", "ㅇ", "aiueo"); krow("かきくけこ", "ㄱ", "ㅋ", "aiueo"); krow("がぎぐげご", "ㄱ", "ㄱ", "aiueo");
krow("させそ", "ㅅ", "ㅅ", "aeo"); KK["す"] = ["ㅅ", "ㅅ", "ㅡ", ""]; KK["し"] = ["ㅅ", "ㅅ", "i", "sh"];
krow("ざぜぞ", "ㅈ", "ㅈ", "aeo"); KK["ず"] = ["ㅈ", "ㅈ", "ㅡ", ""]; KK["づ"] = ["ㅈ", "ㅈ", "ㅡ", ""]; KK["じ"] = ["ㅈ", "ㅈ", "i", "j"]; KK["ぢ"] = ["ㅈ", "ㅈ", "i", "j"];
krow("たてと", "ㄷ", "ㅌ", "aeo"); KK["ち"] = ["ㅈ", "ㅊ", "i", "j"]; KK["つ"] = ["ㅆ", "ㅆ", "ㅡ", ""];
krow("だでど", "ㄷ", "ㄷ", "aeo"); krow("なにぬねの", "ㄴ", "ㄴ", "aiueo"); krow("はひふへほ", "ㅎ", "ㅎ", "aiueo");
krow("ばびぶべぼ", "ㅂ", "ㅂ", "aiueo"); krow("ぱぴぷぺぽ", "ㅍ", "ㅍ", "aiueo"); krow("まみむめも", "ㅁ", "ㅁ", "aiueo");
krow("やゆよ", "ㅇ", "ㅇ", ["ㅑ", "ㅠ", "ㅛ"]); krow("らりるれろ", "ㄹ", "ㄹ", "aiueo");
KK["わ"] = ["ㅇ", "ㅇ", "ㅘ", ""]; KK["を"] = ["ㅇ", "ㅇ", "o", ""]; KK["ゐ"] = ["ㅇ", "ㅇ", "i", ""]; KK["ゑ"] = ["ㅇ", "ㅇ", "e", ""]; KK["ゔ"] = ["ㅂ", "ㅂ", "u", ""];
const SMALL_Y: Record<string, [string, string]> = { "ゃ": ["ㅑ", "ㅏ"], "ゅ": ["ㅠ", "ㅜ"], "ょ": ["ㅛ", "ㅗ"] };
const SMALL_V: Record<string, string> = { "ぁ": "ㅏ", "ぃ": "ㅣ", "ぅ": "ㅜ", "ぇ": "ㅔ", "ぉ": "ㅗ" };
const FIX_CONS: Record<string, string> = { "て": "ㅌ", "で": "ㄷ", "ふ": "ㅍ", "う": "ㅇ", "ゔ": "ㅂ", "し": "ㅅ", "じ": "ㅈ", "ち": "ㅊ", "つ": "ㅊ" };
function kanaKo(src: string): string {
  const s = [...(src || "")].map((c) => c >= "ァ" && c <= "ヶ" ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c);
  const out: (number[] | string)[] = []; let initial = true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], last = out[out.length - 1];
    if (ch === "ー") continue;
    if (ch === "ん") { if (Array.isArray(last) && !last[2]) last[2] = 4; else out.push([CHO.indexOf("ㅇ"), JUNG.indexOf("ㅡ"), 4]); continue; }
    if (ch === "っ") { if (Array.isArray(last) && !last[2]) last[2] = 19; continue; }
    const k = KK[ch];
    if (k) {
      const [c0, c1, v0, kind] = k; let c = initial ? c0 : c1, v = v0;
      const nx = s[i + 1] ?? "";
      if (SMALL_Y[nx]) { v = kind === "j" ? SMALL_Y[nx][1] : SMALL_Y[nx][0]; i++; }
      else if (SMALL_V[nx]) {
        c = FIX_CONS[ch] ?? c; v = SMALL_V[nx];
        if (ch === "う") v = nx === "ぃ" ? "ㅟ" : nx === "ぇ" ? "ㅞ" : nx === "ぉ" ? "ㅝ" : v;
        i++;
      }
      const vv = VV[v] ?? v;
      const prev = Array.isArray(last) ? last : null;
      if ("うお".includes(ch) && prev && !prev[2] && !SMALL_V[nx] && !SMALL_Y[nx]) {
        const pv = JUNG[prev[1]];
        if ((ch === "う" && "ㅗㅛㅜㅠ".includes(pv)) || (ch === "お" && "ㅗㅛ".includes(pv))) { initial = false; continue; }
      }
      out.push([CHO.indexOf(c), JUNG.includes(vv) ? JUNG.indexOf(vv) : JUNG.indexOf("ㅡ"), 0]); initial = false;
    } else { out.push(ch); initial = " ・()（）-－·".includes(ch); }
  }
  return out.map((x) => Array.isArray(x) ? String.fromCharCode(0xac00 + (x[0] * 21 + x[1]) * 28 + x[2]) : x).join("");
}

// ---------- 버스 (노선 모양·정류장 순서) ----------
// 키 없이: 도에이 버스(都営バス) · 키가 있으면 BUS_KEY_OPS 도 (2026-12 ODPT에 버스 자료가 있는 회사 = 도에이·세이부·도큐·요코하마시영·소테쓰 — 니시테쓰 등 도쿄권 밖은 ODPT에 없음)
const BUS_KEY_OPS = ["SeibuBus", "TokyuBus", "YokohamaMunicipal", "SotetsuBus"];   // KeioBus·OdakyuBus·NishiTokyoBus 는 회사 목록엔 있지만 정류장·계통 자료가 0개 (2026-12)
const BUS_NAME: Record<string, string> = { Toei: "도에이버스", SeibuBus: "세이부버스", TokyuBus: "도큐버스", YokohamaMunicipal: "요코하마시영버스", SotetsuBus: "소테쓰버스", KeioBus: "게이오버스", OdakyuBus: "오다큐버스", NishiTokyoBus: "니시도쿄버스" };
type BusOp = { op: string; s: [string, string, number, number][]; r: [string, string, string, string, number[]][]; poles: Record<string, number> };
type BusData = { at: string; ops: string[]; s: [string, string, number, number][]; r: [string, string, string, number, string, number[]][]; poles: Record<string, number>; pats: Record<string, number> };
async function pool<T, U>(xs: T[], n: number, f: (x: T) => Promise<U>): Promise<U[]> {
  const out: U[] = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); } }));
  return out;
}
// 회사 하나 = 7일 저장 (한 번에 다 받다 함수 시간이 넘지 않게 회사마다 따로)
// 키 API는 결과가 1000개에서 잘림 → 정류장 기둥에 적힌 계통 패턴 중 빠진 것(left)을 10개씩(ODPT 한도) owl:sameAs 로 더 받음.
// 함수 시간(150초) 안에 다 못 받으면 받은 데까지 저장하고 다음 요청이 이어 받음.
type BusOpC = BusOp & { left: string[] };
async function busOp(op: string, pub: boolean, until: number): Promise<BusOpC> {
  const k = `jp:busop:v5:${op}`, c = await cacheGet(k);
  let d = c && Date.now() - c.at < 7 * 864e5 ? c.data as BusOpC : null;
  if (d && !d.left?.length) return d;
  if (!d) {
    const q = { "odpt:operator": `odpt.Operator:${op}` };
    const [P, R0] = await Promise.all([odpt("odpt:BusstopPole", q, pub, 60000), odpt("odpt:BusroutePattern", q, pub, 60000)]);
    d = { op, s: [], r: [], poles: {}, left: [] };
    const grp = new Map<string, number>(), acc: [number, number, number][] = [];
    for (const p of P) {
      const id = String(p["owl:sameAs"] ?? ""), lat = Number(p["geo:lat"]), lng = Number(p["geo:long"]);
      if (!id || !isFinite(lat) || !isFinite(lng)) continue;
      const t = (p.title ?? {}) as Record<string, string>, ja = String(t.ja ?? p["dc:title"] ?? "").normalize("NFKC");
      const parts = id.split(":")[1]?.split(".") ?? [], g = parts.length >= 4 ? parts[parts.length - 2] : ja;
      let i = grp.get(g);
      if (i == null) { i = d.s.length; grp.set(g, i); d.s.push([ja, kanaKo(String(t["ja-Hrkt"] ?? p["odpt:kana"] ?? "")) || ja, 0, 0]); acc.push([0, 0, 0]); }
      acc[i][0] += lat; acc[i][1] += lng; acc[i][2]++;
      d.poles[id] = i;
    }
    acc.forEach(([la, lo, n], i) => { d!.s[i][2] = Math.round(la / n * 1e5); d!.s[i][3] = Math.round(lo / n * 1e5); });
    addPats(d, R0);
    if (R0.length >= 1000) {
      const have = new Set(R0.map((x) => String(x["owl:sameAs"]))), miss = new Set<string>();
      for (const p of P) for (const id of (p["odpt:busroutePattern"] ?? []) as string[]) if (!have.has(String(id))) miss.add(String(id));
      d.left = [...miss];
    }
  }
  if (d.left.length) {
    const chunks: string[][] = [];
    for (let i = 0; i < d.left.length; i += 10) chunks.push(d.left.slice(i, i + 10));
    const done = new Set<string>();
    await pool(chunks, 8, async (ch) => {
      if (Date.now() > until) return;
      try { addPats(d!, await odpt("odpt:BusroutePattern", { "owl:sameAs": ch.join(",") }, pub, 20000)); ch.forEach((x) => done.add(x)); } catch { /* 다음에 다시 */ }
    });
    d.left = d.left.filter((x) => !done.has(x));
  }
  if (!d.r.length) throw new Error(`${op} 버스 자료가 비었어요`);
  await cacheSet(k, d);
  return d;
}
function addPats(d: BusOp, R: Row[]) {
  for (const p of R) {
    const order = ((p["odpt:busstopPoleOrder"] ?? []) as Row[]).sort((a, b) => Number(a["odpt:index"]) - Number(b["odpt:index"]));
    const st: number[] = [];
    for (const o of order) { const i = d.poles[String(o["odpt:busstopPole"])]; if (i != null && st[st.length - 1] !== i) st.push(i); }
    if (st.length < 2) continue;
    const title = String(p["dc:title"] ?? "").normalize("NFKC"), sp = title.indexOf(" ");
    const name = sp > 0 ? title.slice(0, sp) : title || (String(p["odpt:busroute"] ?? "").split(".").pop() ?? "");
    d.r.push([name, sp > 0 ? title.slice(sp + 1) : "", String(p["odpt:busroute"] ?? ""), String(p["owl:sameAs"] ?? ""), st]);
  }
}
async function busData(): Promise<BusData> {
  const key = await odptKey();
  const ck = `jp:bus:v7:${key ? 1 : 0}`, c = await cacheGet(ck);
  if (c) { const d = c.data as BusData, age = Date.now() - c.at; if (age < 864e5 && (d.at || age < 6e4)) return d; }   // 덜 모은 것은 1분만 (다음 요청이 이어 받음)
  try { const d = await build(); await cacheSet(ck, d); return d; } catch (e) { if (c) return c.data as BusData; throw e; }
  async function build(): Promise<BusData> {
    const ops: [string, boolean][] = [["Toei", true], ...(key ? BUS_KEY_OPS.map((o) => [o, false] as [string, boolean]) : [])];
    const until = Date.now() + 90e3;
    const got = await Promise.all(ops.map(async ([op, pub]) => { try { return await busOp(op, pub, until); } catch (e) { console.warn("bus", op, String(e)); return null; } }));
    const D: BusData = { at: new Date().toISOString(), ops: [], s: [], r: [], poles: {}, pats: {} };
    let part = false;
    for (const o of got) {
      if (!o) continue;
      if (o.left?.length) part = true;
      const base = D.s.length, opi = D.ops.push(o.op) - 1;
      D.s.push(...o.s);
      for (const [id, i] of Object.entries(o.poles)) D.poles[id] = base + i;
      for (const [name, dest, rid, pid, st] of o.r) { D.pats[pid] = D.r.length; D.r.push([name, dest, rid, opi, BUS_NAME[o.op] ?? o.op, st.map((x) => base + x)]); }
    }
    if (!D.r.length) throw new Error("버스 자료가 비었어요");
    if (part || D.ops.length < ops.length) D.at = "";   // 덜 받았으면 다음에 다시 모음
    return D;
  }
}
async function busLive(rid: string) {
  const op = opOf(rid), pub = op === "Toei";
  if (!pub && !await odptKey()) return { needKey: true, buses: [] };
  const B = await busData();
  return await cached(`jp:b:${rid}`, 20e3, async () => {
    const rows = await odpt("odpt:Bus", { "odpt:busroute": rid }, pub);
    return {
      at: new Date().toISOString(),
      buses: rows.map((b) => ({
        p: B.pats[String(b["odpt:busroutePattern"] ?? "")] ?? -1, from: B.poles[String(b["odpt:fromBusstopPole"] ?? "")] ?? -1,
        to: B.poles[String(b["odpt:toBusstopPole"] ?? "")] ?? -1, no: String(b["odpt:busNumber"] ?? ""), date: b["dc:date"] ?? "",
      })).filter((b) => b.p >= 0),
    };
  });
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (b: unknown, status = 200, maxAge = 0) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const u = new URL(req.url), path = u.pathname.replace(/^.*\/jp-rail/, "") || "/";
  try {
    if (path === "/lines") return json({ key: !!await odptKey(), lines: await lines() }, 200, 600);
    if (path === "/trains") {
      const r = u.searchParams.get("r") ?? "";
      if (!/^odpt\.Railway:[\w-]+\.[\w-]+$/.test(r)) return json({ error: "r 이 이상해요" }, 400);
      return json(await trains(r), 200, 10);
    }
    if (path === "/info") return json({ info: await info() }, 200, 30);
    if (path === "/bus") { const { at, ops, s: st, r } = await busData(); return json({ at, ops, s: st, r }, 200, at ? 3600 : 60); }
    if (path === "/bus/live") {
      const r = u.searchParams.get("r") ?? "";
      if (!/^odpt\.Busroute:[\w-]+\.[\w.-]+$/.test(r)) return json({ error: "r 이 이상해요" }, 400);
      return json(await busLive(r), 200, 10);
    }
    if (path === "/status") return json({ key: !!await odptKey() });
    return json({ error: "없는 주소" }, 404);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
