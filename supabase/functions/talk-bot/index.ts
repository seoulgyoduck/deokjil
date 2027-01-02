// 덕톡 봇·웹훅 서버 (verify_jwt 끔 — 아래에서 직접 확인)
//  GET /talk-bot/hooks/:id/:token  웹훅 정보(채널·서버) · POST  웹훅으로 보내기 (디스코드 웹훅과 같은 모양 {content, username, avatar_url, embeds})
//  /talk-bot/api/...                      봇 API — 헤더 Authorization: Bot tkb.… (S봇은 Authorization: Discord <디스코드 봇 토큰>)
//     GET me · GET servers · GET servers/:id/channels · GET servers/:id/members
//     GET channels/:id/messages?after=&before=&limit= · POST channels/:id/messages {content, reply_to, embeds}
//     PATCH messages/:id {content, embeds} · DELETE messages/:id · PUT|DELETE messages/:id/reactions/:emoji
//     GET updates?after=&wait=25 (새 메시지 길게 기다리기) · POST channels/:id/webhooks {name} · DELETE webhooks/:id · DELETE servers/:id/me
//  POST /talk-bot/manage {action: create|token|delete}  내 봇 만들기 — 헤더 Authorization: Bearer <덕톡 로그인 토큰>
const SB = Deno.env.get("SUPABASE_URL") ?? "";
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const H = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };

class E extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function rpc(fn: string, body: Record<string, unknown>) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const t = await r.text(); let j: any = null; try { j = t ? JSON.parse(t) : null; } catch (_) { j = t; }
  if (!r.ok) {
    const m = String((j && j.message) || t || r.status).replace(/^(AUTH|FORBIDDEN|BAD|WEBHOOK|RATE): */, "");
    const code = /^AUTH/.test(j?.message) ? 401 : /^WEBHOOK/.test(j?.message) ? 404 : /^RATE|너무 빨라요/.test(j?.message) ? 429 : /^FORBIDDEN|권한/.test(j?.message) ? 403 : 400;
    throw new E(code, m);
  }
  return j;
}
const adm = (path: string, init: RequestInit = {}) => fetch(`${SB}/auth/v1/admin/${path}`, { ...init, headers: H });
const rand = (n: number) => { const a = crypto.getRandomValues(new Uint8Array(n)); return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
async function sha(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join(""); }
const UUID = /^[0-9a-f-]{36}$/i;

// 봇 계정(auth) 만들기 — 로그인할 방법 없는 주소
async function makeAuthUser(tag: string) {
  const r = await adm("users", { method: "POST", body: JSON.stringify({ email: `bot-${tag}-${rand(6).toLowerCase().replace(/[^a-z0-9]/g, "")}@bot.deokjil.site`, email_confirm: true, app_metadata: { tk_bot: true } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new E(500, "봇 계정을 만들지 못했어요. " + (j.msg || j.message || ""));
  return j.id as string;
}

// S봇: 디스코드 봇 토큰이 금고의 것과 같으면 공식 덕톡 봇으로
let sbotId: string | null = null;
async function discordBot(tok: string) {
  if (!(await rpc("discord_bot_ok", { p_token: tok }))) throw new E(401, "디스코드 봇 토큰이 맞지 않아요.");
  if (sbotId) return sbotId;
  const have = await rpc("tk_bot_discord", {});
  if (have) return (sbotId = have);
  const me = await (await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bot ${tok}` } })).json().catch(() => ({}));
  const uid = await makeAuthUser("sbot");
  const avatar = me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=256` : null;
  try {
    await rpc("tk_bot_register", { p_owner: null, p_uid: uid, p_handle: "sbot", p_name: me.global_name || me.username || "S봇", p_avatar: avatar, p_hash: null, p_public: true, p_discord: true });
  } catch (e) { await adm(`users/${uid}`, { method: "DELETE" }); throw e; }
  return (sbotId = uid);
}
async function botOf(req: Request) {
  const a = req.headers.get("Authorization") || "";
  let m = a.match(/^Bot\s+(tkb\.\S+)$/);
  if (m) { const id = await rpc("tk_bot_auth", { p_token: m[1] }); if (!id) throw new E(401, "봇 토큰이 틀려요."); return id as string; }
  m = a.match(/^Discord\s+(\S+)$/);
  if (m) return await discordBot(m[1]);
  throw new E(401, "Authorization: Bot <토큰> 헤더가 필요해요.");
}
const doBot = (bot: string, action: string, a: Record<string, unknown> = {}) => rpc("tk_bot_do", { p_bot: bot, p_action: action, a });

// 봇 온라인 표시: 부를 때마다(같은 봇은 30초에 한 번) tk_users.seen_at
const seenAt = new Map<string, number>();
function markSeen(bot: string) {
  const now = Date.now(); if (now - (seenAt.get(bot) || 0) < 30000) return; seenAt.set(bot, now);
  fetch(`${SB}/rest/v1/tk_users?id=eq.${bot}`, { method: "PATCH", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ seen_at: new Date().toISOString() }) }).catch(() => {});
}
async function api(req: Request, parts: string[], url: URL) {
  const bot = await botOf(req), M = req.method;
  markSeen(bot);
  const body = ["POST", "PATCH", "PUT"].includes(M) ? await req.json().catch(() => ({})) : {};
  const [a, b, c, d] = parts;
  if (a === "me" && M === "GET") return doBot(bot, "me");
  if (a === "servers" && !b && M === "GET") return doBot(bot, "servers");
  if (a === "servers" && UUID.test(b) && c === "channels" && M === "GET") return doBot(bot, "channels", { server: b });
  if (a === "servers" && UUID.test(b) && c === "members" && M === "GET") return doBot(bot, "members", { server: b, limit: +(url.searchParams.get("limit") || 100) });
  if (a === "servers" && UUID.test(b) && c === "me" && M === "DELETE") return doBot(bot, "leave", { server: b });
  if (a === "channels" && UUID.test(b) && c === "messages" && M === "GET") {
    const q: Record<string, unknown> = { channel: b, limit: +(url.searchParams.get("limit") || 50) };
    for (const k of ["after", "before"]) if (url.searchParams.get(k)) q[k] = url.searchParams.get(k);
    return doBot(bot, "messages", q);
  }
  if (a === "channels" && UUID.test(b) && c === "messages" && M === "POST") return doBot(bot, "send", { channel: b, content: body.content ?? "", reply_to: body.reply_to ?? null, embeds: body.embeds ?? null });
  if (a === "channels" && UUID.test(b) && c === "webhooks" && M === "POST") {
    const r = await doBot(bot, "webhook_create", { channel: b, name: body.name, avatar: body.avatar_url ?? body.avatar ?? null });
    return { ...r, url: `${SB}/functions/v1/talk-bot/hooks/${r.id}/${r.token}` };
  }
  if (a === "webhooks" && UUID.test(b) && M === "DELETE") return doBot(bot, "webhook_delete", { id: b });
  if (a === "messages" && /^\d+$/.test(b) && !c && M === "PATCH") return doBot(bot, "edit", { id: b, content: body.content ?? "", ...(body.embeds !== undefined ? { embeds: body.embeds } : {}) });
  if (a === "messages" && /^\d+$/.test(b) && !c && M === "DELETE") return doBot(bot, "delete", { id: b });
  if (a === "messages" && /^\d+$/.test(b) && c === "reactions" && d && (M === "PUT" || M === "DELETE")) return doBot(bot, "react", { id: b, emoji: decodeURIComponent(d), on: M === "PUT" });
  if (a === "updates" && M === "GET") {
    let after = +(url.searchParams.get("after") || 0);
    const wait = Math.min(Math.max(+(url.searchParams.get("wait") || 0), 0), 25) * 1000, until = Date.now() + wait;
    for (;;) {
      const r = await doBot(bot, "updates", { after });
      if (r.messages.length || after <= 0 || Date.now() >= until) return r;
      after = r.last;
      await new Promise(res => setTimeout(res, 1500));
    }
  }
  throw new E(404, "없는 API예요.");
}

async function hook(req: Request, id: string, token: string) {
  if (req.method === "GET") { const r = await rpc("tk_hook_info", { p_id: id, p_token: token }); if (!r) throw new E(404, "없는 웹훅이거나 토큰이 틀려요."); return r; }
  if (req.method !== "POST") throw new E(405, "POST만 돼요.");
  const ct = req.headers.get("content-type") || "";
  let b: any = {};
  if (ct.includes("application/json")) b = await req.json().catch(() => ({}));
  else if (ct.includes("form")) { const f = await req.formData(); b = f.get("payload_json") ? JSON.parse(String(f.get("payload_json"))) : Object.fromEntries(f); }
  else b = { content: await req.text() };
  const mid = await rpc("tk_hook_send", { p_id: id, p_token: token, p_content: String(b.content ?? b.text ?? ""), p_name: b.username ?? null, p_avatar: b.avatar_url ?? null, p_embeds: Array.isArray(b.embeds) ? b.embeds : null, p_src: b.src === "discord" ? "discord" : "hook" });
  return { id: mid };
}

async function manage(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const ur = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: SR, Authorization: auth } });
  if (!ur.ok) throw new E(401, "로그인이 필요해요.");
  const me = await ur.json();
  const tu = await (await fetch(`${SB}/rest/v1/tk_users?id=eq.${me.id}&select=id,bot`, { headers: H })).json();
  if (!tu.length || tu[0].bot) throw new E(403, "먼저 덕톡 프로필을 만들어 주세요.");
  const b = await req.json().catch(() => ({}));
  const owned = async (id: string) => { if (!UUID.test(id)) throw new E(400, "봇 ID가 이상해요."); const r = await (await fetch(`${SB}/rest/v1/tk_bots?id=eq.${id}&owner=eq.${me.id}&select=id`, { headers: H })).json(); if (!r.length) throw new E(403, "내 봇이 아니에요."); };
  if (b.action === "create") {
    const handle = String(b.handle || "").trim().toLowerCase(), name = String(b.name || "").trim().slice(0, 32);
    if (!/^[a-z0-9_.]{2,32}$/.test(handle)) throw new E(400, "사용자명은 영어 소문자·숫자·_·. 2~32자예요.");
    if (!name) throw new E(400, "봇 이름을 적어 주세요.");
    const uid = await makeAuthUser("u"), token = `tkb.${uid}.${rand(32)}`;
    try { await rpc("tk_bot_register", { p_owner: me.id, p_uid: uid, p_handle: handle, p_name: name, p_avatar: b.avatar || null, p_hash: await sha(token), p_public: !!b.public, p_discord: false }); }
    catch (e) { await adm(`users/${uid}`, { method: "DELETE" }); throw e; }
    return { id: uid, token };
  }
  if (b.action === "token") {
    await owned(b.id); const token = `tkb.${b.id}.${rand(32)}`;
    const r = await fetch(`${SB}/rest/v1/tk_bots?id=eq.${b.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ token_hash: await sha(token) }) });
    if (!r.ok) throw new E(500, "토큰을 바꾸지 못했어요.");
    return { token };
  }
  if (b.action === "delete") { await owned(b.id); await adm(`users/${b.id}`, { method: "DELETE" }); return { ok: true }; }
  throw new E(400, "모르는 동작이에요.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^.*?\/talk-bot\/?/, "").split("/").filter(Boolean);
  try {
    if (parts[0] === "hooks" && UUID.test(parts[1] || "") && parts[2]) return json(await hook(req, parts[1], parts[2]));
    if (parts[0] === "api") return json(await api(req, parts.slice(1), url));
    if (parts[0] === "manage" && req.method === "POST") return json(await manage(req));
    return json({ ok: true, name: "덕톡 봇 API", docs: "https://deokjil.xyz/talk/bots.html" });
  } catch (e) {
    const st = e instanceof E ? e.status : 500;
    return json({ ok: false, message: (e as Error).message || "오류" }, st);
  }
});
