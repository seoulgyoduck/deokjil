// 덕톡 — 디스코드 서버 구조 복제용 (talk/import.js). verify_jwt 끔.
// {action:'template', code}  : 디스코드 서버 템플릿 링크(discord.new/…)의 공개 구조 — 로그인 없이
// {action:'login', code}     : S봇 /otp 6자리 → 디스코드 관리 패널과 같은 세션 토큰(discord_panel_login)
// {action:'guilds'}          : 헤더 x-panel-token → 로그인 때 받은 '서버 관리' 서버 목록
// {action:'export', guild}   : S봇이 들어간 서버의 역할·채널·권한 덮어쓰기 (그 사람이 지금도 '서버 관리'·관리자·주인일 때만)
// 메시지·멤버·이모지는 가져오지 않아요.
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const DC = "https://discord.com/api/v10";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-panel-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
class Fail extends Error { constructor(m: string, public status = 400) { super(m); } }
const rpc = async (name: string, body: unknown) => { const r = await db(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Fail(j?.message ?? `DB ${r.status}`); return j; };
const ADMIN = 1n << 3n, MANAGE_GUILD = 1n << 5n;

let TK = "";
async function botToken() {
  if (TK) return TK;
  TK = Deno.env.get("DISCORD_BOT_TOKEN")?.trim() || String(await rpc("discord_token", {}) ?? "").trim();
  if (!TK) throw new Fail("봇 토큰이 없어요.", 500);
  return TK;
}
async function dc(path: string) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(DC + path, { headers: { Authorization: `Bot ${await botToken()}` }, signal: AbortSignal.timeout(15000) });
    if (r.status === 429 && i === 0) { const j = await r.json().catch(() => ({})); await new Promise((ok) => setTimeout(ok, Math.min(3000, (j.retry_after ?? 1) * 1000))); continue; }
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Fail(r.status === 403 ? "S봇이 이 서버를 볼 권한이 없어요." : r.status === 404 ? "디스코드에서 못 찾았어요 (S봇이 그 서버에 없거나 멤버가 아니에요)." : `디스코드 오류 ${r.status}`, r.status === 404 ? 404 : 502);
    return j;
  }
}
async function sha(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
type Sess = { user_id: string; name: string; avatar: string; guilds: { id: string; name: string; icon?: string }[]; expires_at: string };
async function session(req: Request): Promise<Sess> {
  const t = req.headers.get("x-panel-token") ?? "";
  if (!/^[0-9a-f]{64}$/.test(t)) throw new Fail("로그인이 필요해요.", 401);
  const rows = await (await db(`discord_panel_sessions?token_hash=eq.${await sha(t)}&expires_at=gt.${new Date().toISOString()}&select=*`)).json();
  if (!Array.isArray(rows) || !rows.length) throw new Fail("로그인이 끝났어요. 디스코드에서 /otp 를 다시 해 주세요.", 401);
  return rows[0];
}

/* 디스코드 서버 구조를 한 모양으로 */
function dump(d: any) {
  const str = (v: unknown) => v == null ? null : String(v);
  return {
    src: d.src, name: String(d.name ?? "디스코드 서버").slice(0, 100), description: d.description ? String(d.description).slice(0, 300) : null, icon: d.icon ?? null,
    everyone_id: String(d.everyone_id), system_channel_id: str(d.system_channel_id),
    roles: (d.roles ?? []).map((r: any, i: number) => ({ id: String(r.id), name: String(r.name ?? ""), color: Number(r.color ?? 0), hoist: !!r.hoist, mentionable: !!r.mentionable, permissions: String(r.permissions ?? "0"), position: Number(r.position ?? i) })),
    channels: (d.channels ?? []).filter((c: any) => ![1, 3, 10, 11, 12].includes(Number(c.type))).map((c: any) => ({
      id: String(c.id), type: Number(c.type), name: String(c.name ?? ""), topic: c.topic ?? null, position: Number(c.position ?? 0), parent_id: str(c.parent_id),
      nsfw: !!c.nsfw, slowmode: Number(c.rate_limit_per_user ?? 0),
      tags: (c.available_tags ?? []).slice(0, 20).map((t: any) => ({ id: String(t.id ?? t.name ?? "").slice(0, 24), name: String(t.name ?? "").slice(0, 20), emoji: t.emoji_name ? String(t.emoji_name).slice(0, 8) : "" })),
      ow: (c.permission_overwrites ?? []).filter((o: any) => Number(o.type) === 0).map((o: any) => ({ id: String(o.id), allow: String(o.allow ?? "0"), deny: String(o.deny ?? "0") })),
    })),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return out({ error: "POST 만 받아요." }, 405);
  try {
    const q = await req.json().catch(() => ({})) as Record<string, any>;
    const act = String(q.action ?? "");
    if (act === "template") {
      const code = (String(q.code ?? "").trim().match(/(?:discord\.new\/|discord(?:app)?\.com\/template\/)?([\w-]{2,64})\/?$/) ?? [])[1];
      if (!code) throw new Fail("템플릿 링크가 이상해요. 예) https://discord.new/AbCdEf");
      const r = await fetch(`${DC}/guilds/templates/${code}`, { headers: { "User-Agent": "DeokjilBot (https://deokjil.xyz, 1.0)" }, signal: AbortSignal.timeout(15000) });
      if (r.status === 404 || r.status === 400) throw new Fail("없는 템플릿이에요. 링크를 다시 확인해 주세요.", 404);
      if (!r.ok) throw new Fail(`디스코드가 응답하지 않았어요 (${r.status}).`, 502);
      const t = await r.json() as any; const g = t.serialized_source_guild ?? {};
      return out(dump({ src: "template", name: g.name ?? t.name, description: g.description ?? t.description, everyone_id: "0", system_channel_id: g.system_channel_id, roles: g.roles, channels: g.channels }));
    }
    if (act === "login") {
      const code = String(q.code ?? "").replace(/\D/g, "");
      if (code.length !== 6) throw new Fail("인증번호 6자리를 넣어 주세요.");
      const r = await rpc("discord_panel_login", { p_code: code });
      if (r?.error) throw new Fail(r.error, 401);
      return out(r);
    }
    const s = await session(req);
    if (act === "guilds") return out({ user: { id: s.user_id, name: s.name, avatar: s.avatar }, guilds: s.guilds });
    if (act === "export") {
      const gid = String(q.guild ?? "");
      if (!/^\d{5,25}$/.test(gid) || !s.guilds.some((g) => g.id === gid)) throw new Fail("로그인할 때 받은 서버 목록에 없어요. 그 서버에서 /otp 를 다시 해 주세요.", 403);
      const g = await dc(`/guilds/${gid}`) as any;
      let m: { roles: string[] };
      try { m = await dc(`/guilds/${gid}/members/${s.user_id}`); } catch { throw new Fail("이 서버의 멤버가 아니에요.", 403); }
      let perms = 0n; const byId = new Map((g.roles ?? []).map((r: any) => [r.id, r]));
      for (const id of [gid, ...m.roles]) { const r: any = byId.get(id); if (r) perms |= BigInt(r.permissions); }
      if (g.owner_id !== s.user_id && !(perms & ADMIN) && !(perms & MANAGE_GUILD)) throw new Fail("이 서버의 '서버 관리' 권한이 있어야 복제할 수 있어요.", 403);
      const chans = await dc(`/guilds/${gid}/channels`) as any[];
      return out(dump({ src: "guild", name: g.name, description: g.description, icon: g.icon ? `https://cdn.discordapp.com/icons/${gid}/${g.icon}.png?size=256` : null,
        everyone_id: gid, system_channel_id: g.system_channel_id, roles: (g.roles ?? []).filter((r: any) => !r.managed), channels: chans }));
    }
    throw new Fail("모르는 요청이에요.");
  } catch (e) {
    const f = e instanceof Fail ? e : new Fail("서버 오류: " + (e as Error).message, 500);
    return out({ error: f.message }, f.status);
  }
});
