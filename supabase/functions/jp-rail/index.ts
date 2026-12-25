// 덕질역 — 일본 전철 실시간 (공공교통 오픈데이터센터 ODPT)
// · 키 없이: 공개 API(api-public.odpt.org) — 도에이(都営) 지하철 4개 노선 · 도덴 아라카와선 · 닛포리-도네리 라이너
// · ODPT 개발자 키가 있으면(함수 비밀값 ODPT_KEY → 없으면 DB 금고 'odpt_key', v57 odpt_key()) 도쿄메트로·JR동일본 등도
// · 주소: /functions/v1/jp-rail/lines   /trains?r=odpt.Railway:Toei.Asakusa   /info   /status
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

async function odpt(type: string, q: Record<string, string>, pub: boolean): Promise<Row[]> {
  const p = new URLSearchParams(q);
  if (!pub) { const k = await odptKey(); if (!k) return []; p.set("acl:consumerKey", k); }
  const r = await fetch(`${pub ? PUB : KEYED}${type}?${p}`, { signal: AbortSignal.timeout(9000) });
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
    if (path === "/status") return json({ key: !!await odptKey() });
    return json({ error: "없는 주소" }, 404);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
