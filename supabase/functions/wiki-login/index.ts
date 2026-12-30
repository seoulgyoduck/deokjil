// 덕질역 — 위키백과 계정으로 가입·로그인 (verify_jwt 끔)
// 브라우저가 메타위키 OAuth 2.0(PKCE)으로 받은 액세스 토큰을 보내면, 여기서 위키미디어에 그 토큰이 누구 것인지 물어봐서
// · login: 그 위키백과 계정과 이어진 덕질역 계정(없으면 새로 만듦)의 1회용 로그인 토큰(token_hash)을 돌려줌 → 화면이 verifyOtp(magiclink)
// · link: 로그인한 덕질역 계정(Authorization 헤더)에 위키백과 계정을 이음 · unlink: 끊음
// 위키 토큰은 확인에만 쓰고 저장하지 않음.
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const adm = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/auth/v1/admin/${path}`, { ...init, headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" } });

async function who(token: string) {
  const r = await fetch("https://meta.wikimedia.org/w/rest.php/oauth2/resource/profile", { headers: { Authorization: "Bearer " + token, "User-Agent": "Deokjil/1.0 (https://deokjil.xyz)" } });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  if (!j || !j.sub || !j.username || j.blocked) return j && j.blocked ? { blocked: true } : null;
  return { sub: String(j.sub), name: String(j.username) };
}
async function findUid(sub: string): Promise<string | null> {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/wm_find`, { method: "POST", headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_sub: sub }) });
  return r.ok ? (await r.json()) || null : null;
}
async function me(auth: string) {
  if (!/^Bearer .+/.test(auth)) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SR, Authorization: auth } });
  return r.ok ? await r.json() : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "POST만 돼요." }, 405);
  let b: { mode?: string; token?: string } = {};
  try { b = await req.json(); } catch (_) { /* 빈 몸 */ }
  const mode = b.mode || "login";

  if (mode === "unlink") {
    const u = await me(req.headers.get("Authorization") ?? ""); if (!u) return json({ ok: false, message: "로그인이 필요해요." }, 401);
    if (!u.email || /@deokjil\.site$/i.test(u.email)) return json({ ok: false, message: "이메일 인증을 마친 뒤에 끊을 수 있어요. (끊으면 로그인할 방법이 없어져요)" }, 400);
    await adm(`users/${u.id}`, { method: "PUT", body: JSON.stringify({ app_metadata: { wm_sub: null, wm_name: null } }) });
    return json({ ok: true });
  }

  const tok = String(b.token || "").trim(); if (tok.split(".").length !== 3) return json({ ok: false, message: "위키백과 토큰이 없어요." }, 400);
  const w = await who(tok);
  if (!w) return json({ ok: false, message: "위키백과 계정을 확인하지 못했어요. 다시 해 주세요." }, 401);
  if ("blocked" in w) return json({ ok: false, message: "위키미디어에서 차단된 계정이에요." }, 403);
  const owner = await findUid(w.sub);

  if (mode === "link") {
    const u = await me(req.headers.get("Authorization") ?? ""); if (!u) return json({ ok: false, message: "로그인이 필요해요." }, 401);
    if (owner && owner !== u.id) return json({ ok: false, message: `위키백과 ${w.name} 계정은 이미 다른 덕질역 계정과 이어져 있어요.` }, 409);
    const r = await adm(`users/${u.id}`, { method: "PUT", body: JSON.stringify({ app_metadata: { wm_sub: w.sub, wm_name: w.name } }) });
    if (!r.ok) return json({ ok: false, message: "연동하지 못했어요." }, 500);
    return json({ ok: true, name: w.name });
  }

  // login
  let uid = owner, email = "";
  if (uid) {
    const r = await adm(`users/${uid}`); const u = r.ok ? await r.json() : null;
    if (!u) return json({ ok: false, message: "계정을 찾지 못했어요." }, 500);
    email = u.email;
    if (u.app_metadata?.wm_name !== w.name) await adm(`users/${uid}`, { method: "PUT", body: JSON.stringify({ app_metadata: { wm_name: w.name } }) });
  } else {
    email = `wm${w.sub}.wiki@deokjil.site`;
    const r = await adm("users", { method: "POST", body: JSON.stringify({ email, email_confirm: true, app_metadata: { wm_sub: w.sub, wm_name: w.name }, user_metadata: { name: w.name, user_name: w.name, wiki: w.name } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({ ok: false, message: "계정을 만들지 못했어요. " + (j.msg || j.message || "") }, 500);
    uid = j.id;
  }
  const g = await adm("generate_link", { method: "POST", body: JSON.stringify({ type: "magiclink", email }) });
  const gj = await g.json().catch(() => ({}));
  const hash = gj.hashed_token || gj.properties?.hashed_token;
  if (!g.ok || !hash) return json({ ok: false, message: "로그인 토큰을 만들지 못했어요." }, 500);
  return json({ ok: true, token_hash: hash, name: w.name, created: !owner });
});
