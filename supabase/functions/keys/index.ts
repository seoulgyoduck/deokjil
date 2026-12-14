// 덕질역 — 운영자(profiles.role='admin')가 함수 비밀값·금고에 넣어 둔 API 인증키를 보는 함수
// · POST { action: 'list' }            → 이름과 가린 값(앞 4·뒤 4글자)만
// · POST { action: 'reveal', name, pw } → 비밀번호를 서버에서 다시 확인한 뒤 그 키 하나의 전체 값
// · 아래 KEYS 목록에 있는 "외부 API 인증키"만 보여 줘요. service_role·DB 주소·GitHub/디스코드 토큰은 절대 안 줘요.
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const KEYS: { name: string; label: string; env?: string[]; rpc?: string }[] = [
  { name: "SEOUL_ARRIVAL_KEY", label: "서울 실시간 지하철 — 도착정보", env: ["SEOUL_ARRIVAL_KEY"] },
  { name: "SEOUL_POSITION_KEY", label: "서울 실시간 지하철 — 열차 위치", env: ["SEOUL_POSITION_KEY", "SEOUL_SUBWAY_KEY"] },
  { name: "SEOUL_OPEN_KEY", label: "서울 열린데이터광장 일반 인증키 (시각표)", env: ["SEOUL_OPEN_KEY", "seoul_open_key"], rpc: "seoul_open_key" },
  { name: "BUS_DATA_KEY", label: "공공데이터포털 (서울·인천 버스, 서울교통공사)", env: ["BUS_DATA_KEY"] },
  { name: "METRO_DATA_KEY", label: "공공데이터포털 서울교통공사 (따로 넣었을 때)", env: ["METRO_DATA_KEY"] },
  { name: "GBIS_SERVICE_KEY", label: "경기버스 GBIS (협력 사이트 키)", env: ["GBIS_SERVICE_KEY"] },
  { name: "KRIC_SERVICE_KEY", label: "레일포털 (국가철도공단)", env: ["KRIC_SERVICE_KEY"], rpc: "kric_key" },
];
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

async function valueOf(k: typeof KEYS[number]): Promise<{ v: string; src: string }> {
  for (const e of k.env ?? []) { const v = Deno.env.get(e)?.trim(); if (v) return { v, src: "함수 비밀값 " + e }; }
  if (k.rpc) {
    try {
      const r = await fetch(`${SB_URL}/rest/v1/rpc/${k.rpc}`, { method: "POST", headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" }, body: "{}" });
      const v = r.ok ? String(await r.json() ?? "").trim() : "";
      if (v) return { v, src: "DB 금고(Vault)" };
    } catch (_) { /* 없음 */ }
  }
  return { v: "", src: "" };
}
const mask = (v: string) => v.length <= 10 ? "•".repeat(v.length) : v.slice(0, 4) + "•".repeat(Math.min(16, v.length - 8)) + v.slice(-4);

// 틀린 비밀번호: 사람마다 10분에 5번까지 (함수 인스턴스 메모리)
const fails = new Map<string, number[]>();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "POST만 돼요." }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  // 1) 로그인한 사람 · 2) 운영자인지 (사용자 토큰으로 is_admin)
  const ur = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } });
  if (!ur.ok) return json({ ok: false, message: "로그인이 필요해요." }, 401);
  const user = await ur.json() as { id: string; email?: string };
  const ar = await fetch(`${SB_URL}/rest/v1/rpc/is_admin`, { method: "POST", headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json" }, body: "{}" });
  if (!ar.ok || (await ar.json()) !== true) return json({ ok: false, message: "운영자만 볼 수 있어요." }, 403);

  let body: { action?: string; name?: string; pw?: string } = {};
  try { body = await req.json(); } catch (_) { /* 빈 요청 */ }
  if (body.action === "list") {
    const list = await Promise.all(KEYS.map(async (k) => { const { v, src } = await valueOf(k); return { name: k.name, label: k.label, set: !!v, masked: v ? mask(v) : "", len: v.length, src }; }));
    return json({ ok: true, list });
  }
  if (body.action === "reveal") {
    const k = KEYS.find((x) => x.name === body.name);
    if (!k) return json({ ok: false, message: "볼 수 없는 키예요." }, 400);
    const now = Date.now(), f = (fails.get(user.id) ?? []).filter((t) => now - t < 10 * 60e3);
    if (f.length >= 5) return json({ ok: false, message: "비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요." }, 429);
    // 비밀번호 다시 확인 (서버에서 로그인 시도)
    const pr = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: user.email, password: String(body.pw ?? "") }) });
    if (!pr.ok) { f.push(now); fails.set(user.id, f); return json({ ok: false, message: "비밀번호가 맞지 않아요." }, 403); }
    fails.delete(user.id);
    const { v, src } = await valueOf(k);
    if (!v) return json({ ok: false, message: "이 키는 아직 넣지 않았어요." }, 404);
    console.log(`keys: reveal ${k.name} by ${user.id}`);     // 누가 어떤 키를 봤는지만 (값은 안 남김)
    return json({ ok: true, name: k.name, value: v, src });
  }
  return json({ ok: false, message: "모르는 요청이에요." }, 400);
});
