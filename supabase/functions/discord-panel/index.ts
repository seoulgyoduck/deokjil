// 덕질역 — 디스코드 서버 관리 패널 (#/discord) 서버 (v45)
// 로그인: 디스코드에서 !otp · /otp → S봇이 6자리 번호 DM → 여기 {action:'login', code} → 세션 토큰(24시간, DB 엔 해시만)
// 그다음 요청은 헤더 x-panel-token. 서버마다 매번 디스코드에 그 사람의 지금 권한을 물어봐요(서버 관리 또는 관리자만).
// 디스코드 API 는 S봇 토큰(금고 'discord_bot_token')으로 불러요. 익명 메시지는 보낸 사람을 어디에도 남기지 않아요.
import { feed, post, resolve, DEF_MSG, type Sub } from "./yt.ts";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const DC = "https://discord.com/api/v10";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-panel-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
const rpc = async (name: string, body: unknown) => { const r = await db(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Fail(j?.message ?? `DB ${r.status}`); return j; };
class Fail extends Error { constructor(m: string, public status = 400) { super(m); } }

// 권한 비트
const P = { KICK: 1n << 1n, BAN: 1n << 2n, ADMIN: 1n << 3n, MANAGE_CHANNELS: 1n << 4n, MANAGE_GUILD: 1n << 5n, VIEW: 1n << 10n, SEND: 1n << 11n,
  MENTION_ALL: 1n << 17n, CONNECT: 1n << 20n, MANAGE_ROLES: 1n << 28n, MODERATE: 1n << 40n };
const ALL = (1n << 53n) - 1n;

let TK = "", BOT_ID = "";
async function botToken() {
  if (TK) return TK;
  TK = Deno.env.get("DISCORD_BOT_TOKEN")?.trim() || String(await rpc("discord_token", {}) ?? "").trim();
  if (!TK) throw new Fail("봇 토큰이 없어요.", 500);
  return TK;
}
async function dc(method: string, path: string, body?: unknown, reason?: string, form?: FormData) {
  const h: Record<string, string> = { Authorization: `Bot ${await botToken()}` };
  if (reason) h["X-Audit-Log-Reason"] = encodeURIComponent(reason.slice(0, 400));
  if (body !== undefined && !form) h["Content-Type"] = "application/json";
  for (let i = 0; i < 2; i++) {
    const r = await fetch(DC + path, { method, headers: h, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(15000) });
    if (r.status === 429 && i === 0) { const j = await r.json().catch(() => ({})); await new Promise((ok) => setTimeout(ok, Math.min(3000, (j.retry_after ?? 1) * 1000))); continue; }
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const m = j?.message ?? r.statusText;
      throw new Fail(r.status === 403 ? `디스코드가 거절했어요 (봇 권한 부족: ${m})` : r.status === 404 ? `디스코드에서 못 찾았어요 (${m})` : `디스코드 오류 ${r.status}: ${m}`);
    }
    return j;
  }
}
const avatarUrl = (u: { id: string; avatar?: string | null }, gid?: string, gav?: string | null) =>
  gav && gid ? `https://cdn.discordapp.com/guilds/${gid}/users/${u.id}/avatars/${gav}.png?size=64`
    : u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;

async function sha(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
type Sess = { user_id: string; name: string; avatar: string; guilds: { id: string; name: string; icon?: string }[]; expires_at: string };
async function session(req: Request): Promise<Sess> {
  const t = req.headers.get("x-panel-token") ?? "";
  if (!/^[0-9a-f]{64}$/.test(t)) throw new Fail("로그인이 필요해요.", 401);
  const r = await db(`discord_panel_sessions?token_hash=eq.${await sha(t)}&expires_at=gt.${new Date().toISOString()}&select=*`);
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) throw new Fail("로그인이 끝났어요. 다시 !otp 해 주세요.", 401);
  return rows[0];
}

/* ---------- 서버 + 그 사람 권한 ---------- */
type Role = { id: string; name: string; permissions: string; position: number; color: number; managed: boolean };
type G = { id: string; name: string; icon: string | null; owner_id: string; roles: Role[]; approximate_member_count?: number; approximate_presence_count?: number };
type Ctx = { g: G; uid: string; perms: bigint; top: number; owner: boolean; roles: string[]; botTop: number };
async function ctxOf(gid: string, uid: string, need = P.MANAGE_GUILD): Promise<Ctx> {
  if (!/^\d{5,25}$/.test(gid)) throw new Fail("서버 번호가 이상해요.");
  const g = await dc("GET", `/guilds/${gid}?with_counts=true`) as G;
  let m: { roles: string[] };
  try { m = await dc("GET", `/guilds/${gid}/members/${uid}`); } catch { throw new Fail("이 서버의 멤버가 아니에요.", 403); }
  const owner = g.owner_id === uid;
  const byId = new Map(g.roles.map((r) => [r.id, r]));
  let perms = BigInt(byId.get(gid)?.permissions ?? "0"), top = 0;
  for (const id of m.roles) { const r = byId.get(id); if (r) { perms |= BigInt(r.permissions); top = Math.max(top, r.position); } }
  if (owner || perms & P.ADMIN) perms = ALL;
  if (!(perms & need) && !(perms & P.ADMIN)) throw new Fail(need === P.MANAGE_GUILD ? "이 서버의 '서버 관리' 권한이 없어요." : "이 일을 할 권한이 없어요.", 403);
  if (!BOT_ID) BOT_ID = (await dc("GET", "/users/@me")).id;
  const bm = await dc("GET", `/guilds/${gid}/members/${BOT_ID}`) as { roles: string[] };
  const botTop = Math.max(0, ...bm.roles.map((id) => byId.get(id)?.position ?? 0));
  return { g, uid, perms, top: owner ? 1e9 : top, owner, roles: m.roles, botTop };
}
const has = (c: Ctx, p: bigint) => (c.perms & p) === p || (c.perms & P.ADMIN) === P.ADMIN;
type Ow = { id: string; type: number; allow: string; deny: string };
type Ch = { id: string; name: string; type: number; parent_id: string | null; position: number; permission_overwrites?: Ow[] };
function chanPerms(c: Ctx, ch: Ch) {
  if (c.perms === ALL) return ALL;
  let p = c.perms; const ow = ch.permission_overwrites ?? [];
  const ev = ow.find((o) => o.id === c.g.id); if (ev) p = (p & ~BigInt(ev.deny)) | BigInt(ev.allow);
  let a = 0n, d = 0n; for (const o of ow) if (o.type === 0 && c.roles.includes(o.id)) { a |= BigInt(o.allow); d |= BigInt(o.deny); }
  p = (p & ~d) | a;
  const me = ow.find((o) => o.type === 1 && o.id === c.uid); if (me) p = (p & ~BigInt(me.deny)) | BigInt(me.allow);
  return p;
}
async function channel(c: Ctx, id: string) {
  const ch = await dc("GET", `/channels/${id}`) as Ch & { guild_id?: string };
  if (ch.guild_id !== c.g.id) throw new Fail("이 서버의 채널이 아니에요.");
  if (!(chanPerms(c, ch) & P.VIEW)) throw new Fail("내가 볼 수 없는 채널이에요.", 403);
  return ch;
}
const mentions = (c: Ctx, ch: Ch) => ({ parse: chanPerms(c, ch) & P.MENTION_ALL ? ["users", "roles", "everyone"] : ["users"] });

/* ---------- 메시지 ---------- */
type Emb = { title?: string; description?: string; color?: string; image?: string; footer?: string };
function buildEmbed(e?: Emb | null, fileName?: string) {
  if (!e || !(e.title || e.description || e.image)) return null;
  const o: Record<string, unknown> = {};
  if (e.title) o.title = String(e.title).slice(0, 256);
  if (e.description) o.description = String(e.description).slice(0, 4000);
  const col = parseInt(String(e.color ?? "").replace("#", ""), 16); o.color = Number.isFinite(col) ? col : 0x3182f6;
  if (e.image === "@file" && fileName) o.image = { url: `attachment://${fileName}` };
  else if (e.image && /^https:\/\//.test(e.image)) o.image = { url: e.image };
  if (e.footer) o.footer = { text: String(e.footer).slice(0, 200) };
  return o;
}
const safeName = (n: string) => String(n ?? "").replace(/[^\w.\-가-힣]/g, "_").slice(0, 80) || "file";
type FileIn = { name: string; type?: string; b64: string };
function formWith(payload: Record<string, unknown>, f: FileIn) {
  const bytes = Uint8Array.from(atob(f.b64), (ch) => ch.charCodeAt(0));
  if (bytes.length > 8 * 1024 * 1024) throw new Fail("파일은 8MB까지예요.");
  const name = safeName(f.name);
  const fd = new FormData();
  fd.append("payload_json", JSON.stringify({ ...payload, attachments: [{ id: 0, filename: name }] }));
  fd.append("files[0]", new Blob([bytes], { type: f.type || "application/octet-stream" }), name);
  return { fd, name };
}
const msgView = (m: { id: string; content: string; embeds: { title?: string; description?: string; color?: number; image?: { url: string } }[]; attachments: { filename: string; url: string }[]; timestamp: string; edited_timestamp: string | null }) => ({
  id: m.id, content: m.content, at: m.timestamp, edited: m.edited_timestamp,
  embed: m.embeds?.[0] ? { title: m.embeds[0].title ?? "", description: m.embeds[0].description ?? "", color: m.embeds[0].color, image: m.embeds[0].image?.url } : null,
  files: (m.attachments ?? []).map((a) => ({ name: a.filename, url: a.url })),
});

/* ---------- 봇 주인 전용: 감사 로그 ---------- */
let OWNERS: Set<string> | null = null;
async function owners() {
  if (OWNERS) return OWNERS;
  const a = await dc("GET", "/oauth2/applications/@me") as { owner?: { id: string }; team?: { owner_user_id: string; members: { user: { id: string }; role?: string; membership_state: number }[] } };
  const set = new Set<string>(["1522745175636709496"]);   // S봇 config.OWNER_ID (서울교덕) + 봇 앱 주인
  if (a.team) { set.add(a.team.owner_user_id); for (const m of a.team.members ?? []) if (m.membership_state === 2 && (!m.role || m.role === "admin")) set.add(m.user.id); }
  else if (a.owner?.id) set.add(a.owner.id);
  return (OWNERS = set);
}
const isOwner = async (s: Sess) => (await owners()).has(s.user_id);
const VIEW_AUDIT = 1n << 7n;
type AUser = { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean };
async function auditOf(gid: string, q: Record<string, any>) {
  if (!/^\d{5,25}$/.test(gid)) throw new Fail("서버 번호가 이상해요.");
  const p = new URLSearchParams({ limit: String(Math.min(100, Math.max(1, Number(q.limit) || 50))) });
  if (/^\d{5,25}$/.test(String(q.before ?? ""))) p.set("before", String(q.before));
  if (/^\d{1,3}$/.test(String(q.type ?? ""))) p.set("action_type", String(q.type));
  if (/^\d{5,25}$/.test(String(q.user ?? ""))) p.set("user_id", String(q.user));
  const [log, chans, g] = await Promise.all([
    dc("GET", `/guilds/${gid}/audit-logs?${p}`) as Promise<{ audit_log_entries: any[]; users: AUser[]; webhooks: { id: string; name: string }[]; threads: { id: string; name: string }[]; integrations: { id: string; name: string }[]; application_commands?: { id: string; name: string }[]; auto_moderation_rules?: { id: string; name: string }[]; guild_scheduled_events?: { id: string; name: string }[] }>,
    dc("GET", `/guilds/${gid}/channels`).catch(() => []) as Promise<Ch[]>,
    dc("GET", `/guilds/${gid}`) as Promise<G>,
  ]);
  const names: Record<string, string> = {};
  for (const c of chans) names[c.id] = (c.type === 4 ? "📁 " : c.type === 2 || c.type === 13 ? "🔊 " : "#") + c.name;
  for (const r of g.roles) names[r.id] = "@" + (r.id === gid ? "everyone" : r.name);
  for (const k of ["webhooks", "threads", "integrations", "application_commands", "auto_moderation_rules", "guild_scheduled_events"] as const)
    for (const x of (log as any)[k] ?? []) names[x.id] = (k === "threads" ? "🧵 " : "") + x.name;
  return {
    entries: log.audit_log_entries.map((e) => ({ id: e.id, type: e.action_type, user: e.user_id, target: e.target_id, reason: e.reason ?? "", changes: e.changes ?? [], options: e.options ?? null, at: new Date(Number((BigInt(e.id) >> 22n) + 1420070400000n)).toISOString() })),
    users: Object.fromEntries(log.users.map((u) => [u.id, { name: u.global_name || u.username, username: u.username, bot: !!u.bot, avatar: avatarUrl(u) }])),
    names,
    roles: g.roles.filter((r) => r.id !== gid).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.color })),
  };
}

/* ---------- 통계 채널 숫자 ---------- */
async function countFor(gid: string, kind: string, g: G) {
  if (["members", "posts", "today"].includes(kind)) return Number((await rpc("site_counts", {}))[kind] ?? 0);
  if (kind === "all") return Number(g.approximate_member_count ?? 0);
  let after = "0", h = 0, b = 0;
  for (let i = 0; i < 20; i++) {
    const list = await dc("GET", `/guilds/${gid}/members?limit=1000&after=${after}`) as { user: { id: string; bot?: boolean } }[];
    for (const m of list) m.user.bot ? b++ : h++;
    if (list.length < 1000) break; after = list[list.length - 1].user.id;
  }
  return kind === "bots" ? b : h;
}
const TPL: Record<string, string> = { members: "👥 덕질역 회원: {n}명", posts: "📝 덕질역 글: {n}개", today: "🆕 오늘 가입: {n}명", all: "👪 전체 인원: {n}명", humans: "🙋 사람: {n}명", bots: "🤖 봇: {n}개" };

async function settingsOf(gid: string) {
  const r = await (await db(`discord_guild_settings?guild_id=eq.${gid}&select=data`)).json();
  return (Array.isArray(r) && r[0]?.data) || {};
}
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

/* ---------- 요청 ---------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return out({ error: "POST 만 받아요." }, 405);
  try {
    const q = await req.json().catch(() => ({})) as Record<string, any>;
    const act = String(q.action ?? "");
    if (act === "login") {
      const code = String(q.code ?? "").replace(/\D/g, "");
      if (code.length !== 6) throw new Fail("인증번호 6자리를 넣어 주세요.");
      const r = await rpc("discord_panel_login", { p_code: code });
      if (r?.error) throw new Fail(r.error, 401);
      if (r?.user?.id) r.owner = await owners().then((o) => o.has(String(r.user.id))).catch(() => false);
      return out(r);
    }
    const s = await session(req);
    if (act === "me") return out({ user: { id: s.user_id, name: s.name, avatar: s.avatar }, guilds: s.guilds, expires: s.expires_at, owner: await isOwner(s).catch(() => false) });
    // ----- 봇 주인 전용: S봇이 들어가 있는 모든 서버의 감사 로그 -----
    if (act === "audit_guilds" || act === "audit") {
      if (!await isOwner(s)) throw new Fail("S봇 주인만 쓸 수 있어요.", 403);
      if (act === "audit") return out(await auditOf(String(q.guild ?? ""), q));
      const list: { id: string; name: string; icon: string | null; permissions: string; approximate_member_count?: number }[] = [];
      let after = "0";
      for (let i = 0; i < 5; i++) {
        const page = await dc("GET", `/users/@me/guilds?with_counts=true&limit=200&after=${after}`) as typeof list;
        list.push(...page); if (page.length < 200) break; after = page[page.length - 1].id;
      }
      return out({ guilds: list.map((g) => {
        const p = BigInt(g.permissions ?? "0");
        return { id: g.id, name: g.name, icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64` : null, members: g.approximate_member_count ?? 0, audit: !!(p & VIEW_AUDIT) || !!(p & P.ADMIN) };
      }) });
    }
    if (act === "logout") { await db(`discord_panel_sessions?token_hash=eq.${await sha(req.headers.get("x-panel-token")!)}`, { method: "DELETE" }); return out({ ok: true }); }

    const gid = String(q.guild ?? "");
    if (!s.guilds.some((g) => g.id === gid)) throw new Fail("로그인할 때 받은 서버 목록에 없어요. 그 서버에서 !otp 를 다시 해 주세요.", 403);

    // ----- 서버 개요 -----
    if (act === "guild") {
      const c = await ctxOf(gid, s.user_id);
      const chans = await dc("GET", `/guilds/${gid}/channels`) as Ch[];
      const cats = new Map(chans.filter((x) => x.type === 4).map((x) => [x.id, x]));
      const counters = await (await db(`discord_counters?select=channel_id,kind,template,last_name,last_at,last_error,guild_id`)).json() as { channel_id: string }[];
      const ids = new Set(chans.map((x) => x.id));
      return out({
        guild: { id: gid, name: c.g.name, icon: c.g.icon ? `https://cdn.discordapp.com/icons/${gid}/${c.g.icon}.png?size=128` : null, members: c.g.approximate_member_count, online: c.g.approximate_presence_count, owner: c.owner },
        can: { kick: has(c, P.KICK), ban: has(c, P.BAN), moderate: has(c, P.MODERATE), channels: has(c, P.MANAGE_CHANNELS), roles: has(c, P.MANAGE_ROLES) },
        channels: chans.filter((x) => x.type !== 4).sort((a, b) => (cats.get(a.parent_id ?? "")?.position ?? -1) - (cats.get(b.parent_id ?? "")?.position ?? -1) || a.position - b.position)
          .map((x) => { const p = chanPerms(c, x); return { id: x.id, name: x.name, type: x.type, parent: cats.get(x.parent_id ?? "")?.name ?? "", view: !!(p & P.VIEW), send: !!(p & P.SEND) }; }).filter((x) => x.view),
        categories: [...cats.values()].sort((a, b) => a.position - b.position).map((x) => ({ id: x.id, name: x.name })),
        roles: c.g.roles.filter((r) => r.id !== gid).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position, managed: r.managed, below: r.position < c.top && r.position < c.botTop })),
        counters: counters.filter((x) => ids.has(x.channel_id)),
        settings: await settingsOf(gid),
      });
    }
    const c = await ctxOf(gid, s.user_id);

    // ----- 익명 메시지 -----
    if (act === "send" || act === "edit") {
      const ch = await channel(c, String(q.channel ?? ""));
      const content = String(q.content ?? "").slice(0, 2000);
      const file = q.file as FileIn | undefined;
      const embed = buildEmbed(q.embed, file?.b64 ? safeName(file.name) : undefined);
      if (!content.trim() && !embed && !file && act === "send") throw new Fail("보낼 내용이 없어요.");
      const payload: Record<string, unknown> = { content, embeds: embed ? [embed] : [], allowed_mentions: mentions(c, ch) };
      if (act === "send") {
        let m;
        if (file?.b64) { const { fd } = formWith(payload, file); m = await dc("POST", `/channels/${ch.id}/messages`, undefined, undefined, fd); }
        else m = await dc("POST", `/channels/${ch.id}/messages`, payload);
        return out({ ok: true, id: m.id, url: `https://discord.com/channels/${gid}/${ch.id}/${m.id}` });
      }
      const old = await dc("GET", `/channels/${ch.id}/messages/${String(q.message ?? "")}`);
      if (old.author?.id !== BOT_ID) throw new Fail("봇이 보낸 메시지만 고칠 수 있어요.");
      if (embed && typeof q.embed?.image === "string") {   // 원래 붙인 그림은 그대로 (CDN 주소는 시간이 지나면 끊겨요)
        const a = (old.attachments ?? []).find((x: { url: string }) => x.url.split("?")[0] === q.embed.image.split("?")[0]);
        if (a) (embed as Record<string, unknown>).image = { url: `attachment://${a.filename}` };
      }
      const m = await dc("PATCH", `/channels/${ch.id}/messages/${old.id}`, payload);
      return out({ ok: true, message: msgView(m) });
    }
    if (act === "messages") {
      const ch = await channel(c, String(q.channel ?? ""));
      const list = await dc("GET", `/channels/${ch.id}/messages?limit=50`) as any[];
      return out({ messages: list.filter((m) => m.author?.id === BOT_ID && !m.interaction && !m.interaction_metadata).slice(0, 20).map(msgView) });
    }
    if (act === "delete_msg") {
      const ch = await channel(c, String(q.channel ?? ""));
      const old = await dc("GET", `/channels/${ch.id}/messages/${String(q.message ?? "")}`);
      if (old.author?.id !== BOT_ID) throw new Fail("봇이 보낸 메시지만 지울 수 있어요.");
      await dc("DELETE", `/channels/${ch.id}/messages/${old.id}`);
      return out({ ok: true });
    }

    // ----- 통계 채널 -----
    if (act === "stat_add") {
      if (!has(c, P.MANAGE_CHANNELS)) throw new Fail("'채널 관리' 권한이 있어야 해요.", 403);
      const kind = String(q.kind ?? "");
      if (!TPL[kind]) throw new Fail("종류가 이상해요.");
      const tpl = String(q.template ?? "").includes("{n}") ? String(q.template).slice(0, 90) : TPL[kind];
      const name = tpl.replace("{n}", (await countFor(gid, kind, c.g)).toLocaleString("ko-KR")).slice(0, 100);
      const body: Record<string, unknown> = { name, type: 2, permission_overwrites: [
        { id: gid, type: 0, allow: String(P.VIEW), deny: String(P.CONNECT) },
        { id: BOT_ID, type: 1, allow: String(P.VIEW | P.CONNECT | P.MANAGE_CHANNELS), deny: "0" }] };
      if (q.parent && /^\d+$/.test(q.parent)) body.parent_id = q.parent; else body.position = 0;
      const ch = await dc("POST", `/guilds/${gid}/channels`, body, "덕질역 패널 서버스탯");
      const r = await db("discord_counters", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ channel_id: ch.id, kind, template: tpl, guild_id: ["all", "humans", "bots"].includes(kind) ? gid : null, last_name: name }) });
      if (!r.ok) throw new Fail(`등록 실패: ${await r.text()}`);
      return out({ ok: true, channel: ch.id, name });
    }
    if (act === "stat_del") {
      if (!has(c, P.MANAGE_CHANNELS)) throw new Fail("'채널 관리' 권한이 있어야 해요.", 403);
      const id = String(q.channel ?? "");
      const ch = await dc("GET", `/channels/${id}`).catch(() => null);
      if (ch && ch.guild_id !== gid) throw new Fail("이 서버의 채널이 아니에요.");
      await db(`discord_counters?channel_id=eq.${id}`, { method: "DELETE" });
      if (ch && q.remove) await dc("DELETE", `/channels/${id}`, undefined, "덕질역 패널 서버스탯 지우기");
      return out({ ok: true });
    }

    // ----- 📺 유튜브 새 영상 알림 (v47) -----
    if (act.startsWith("yt_")) {
      const subsOf = async () => await (await db(`discord_yt_subs?guild_id=eq.${gid}&select=id,yt_id,yt_name,yt_thumb,channel_id,message,role_id,shorts,last_title,last_at,last_error,checked_at,created_at&order=id`)).json() as (Sub & { id: number })[];
      const one = async (id: unknown) => {
        const r = await (await db(`discord_yt_subs?id=eq.${Number(id) || 0}&guild_id=eq.${gid}&select=*`)).json();
        if (!Array.isArray(r) || !r[0]) throw new Fail("그 알림이 없어요."); return r[0] as Sub & { id: number; seen: string[] };
      };
      const check = async (chId: string, role: string) => {   // 채널·멘션이 괜찮은지
        const ch = await channel(c, chId);
        if (![0, 5].includes(ch.type)) throw new Fail("채팅 채널(# 채널)만 고를 수 있어요.");
        if (role === "everyone" && !(chanPerms(c, ch) & P.MENTION_ALL)) throw new Fail("그 채널에서 @everyone 을 쓸 권한이 없어요.", 403);
        if (role && role !== "everyone" && !c.g.roles.some((r) => r.id === role && r.id !== gid)) throw new Fail("그 역할이 없어요.");
        return ch;
      };
      const msgOf = (m: unknown) => { const t = String(m ?? "").trim().slice(0, 1500); return t && t !== DEF_MSG ? t : null; };
      if (act === "yt_list") return out({ subs: await subsOf(), def: DEF_MSG });
      if (act === "yt_add") {
        const role = String(q.role ?? ""), chId = String(q.channel ?? "");
        await check(chId, role);
        const urls = (Array.isArray(q.urls) ? q.urls : String(q.urls ?? "").split(/[\s,]+/)).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 10);
        if (!urls.length) throw new Fail("유튜브 채널 주소를 넣어 주세요.");
        const have = await subsOf();
        const results: { url: string; ok: boolean; name?: string; error?: string }[] = [];
        let count = have.length;
        for (const url of urls) {
          try {
            const y = await resolve(url);
            const dup = have.some((h) => h.yt_id === y.id && h.channel_id === chId);
            if (!dup && count >= 30) throw new Error("서버마다 30개까지예요");
            const f = await feed(db, y.id);
            const row = { guild_id: gid, yt_id: y.id, yt_name: f.name || y.id, yt_thumb: y.thumb || null, channel_id: chId, message: msgOf(q.message), role_id: role, shorts: q.shorts !== false, seen: f.vids.map((v) => v.id), last_error: null, created_by: s.name };
            const r = await db("discord_yt_subs?on_conflict=guild_id,yt_id,channel_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
            if (!r.ok) throw new Error(`저장 실패 (${r.status})`);
            if (!dup) count++;
            results.push({ url, ok: true, name: f.name || y.id });
          } catch (e) { results.push({ url, ok: false, error: String((e as Error).message ?? e) }); }
        }
        return out({ results, subs: await subsOf() });
      }
      if (act === "yt_edit") {
        const row = await one(q.id), role = String(q.role ?? ""), chId = String(q.channel ?? row.channel_id);
        await check(chId, role);
        const r = await db(`discord_yt_subs?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ channel_id: chId, message: msgOf(q.message), role_id: role, shorts: q.shorts !== false, last_error: null }) });
        if (!r.ok) throw new Fail(r.status === 409 ? "같은 유튜브 채널이 그 디스코드 채널에 이미 있어요." : `저장 실패 (${r.status})`);
        return out({ ok: true, subs: await subsOf() });
      }
      if (act === "yt_del") {
        const row = await one(q.id);
        await db(`discord_yt_subs?id=eq.${row.id}`, { method: "DELETE" });
        return out({ ok: true, subs: await subsOf() });
      }
      if (act === "yt_test") {   // 가장 최근 영상으로 지금 한 번 보내 보기
        const row = await one(q.id);
        const f = await feed(db, row.yt_id);
        if (!f.vids.length) throw new Fail("이 채널엔 아직 영상이 없어요.");
        try { await post(await botToken(), row, f.vids[0], f.name); } catch (e) { throw new Fail(String((e as Error).message ?? e)); }
        return out({ ok: true, title: f.vids[0].title });
      }
      throw new Fail("모르는 요청이에요.");
    }

    // ----- 출석 -----
    if (act === "attend") {
      const by = q.by === "streak" ? "streak" : "total";
      const t = today(), y = new Date(Date.parse(t) - 864e5).toISOString().slice(0, 10);
      let rank = `discord_attend_users?guild_id=eq.${gid}&select=user_id,name,total,best,streak,last_day&limit=50`;
      rank += by === "streak" ? `&last_day=gte.${y}&order=streak.desc,best.desc` : "&order=total.desc,best.desc";
      const [rows, todays, users] = await Promise.all([
        db(rank).then((r) => r.json()),
        db(`discord_attend?guild_id=eq.${gid}&day=eq.${t}&select=user_id,at&order=at.asc&limit=200`).then((r) => r.json()),
        db(`discord_attend_users?guild_id=eq.${gid}&select=user_id&limit=1`, { headers: { Prefer: "count=exact" } }).then((r) => Number(r.headers.get("content-range")?.split("/")[1] ?? 0)),
      ]);
      const names = new Map((rows as any[]).map((x) => [x.user_id, x.name]));
      const miss = (todays as any[]).filter((x) => !names.has(x.user_id)).map((x) => x.user_id);
      if (miss.length) for (const x of await (await db(`discord_attend_users?guild_id=eq.${gid}&user_id=in.(${miss.join(",")})&select=user_id,name`)).json()) names.set(x.user_id, x.name);
      return out({ rows: (rows as any[]).map((x) => ({ ...x, streak: x.last_day >= y ? x.streak : 0 })), today: (todays as any[]).map((x) => ({ ...x, name: names.get(x.user_id) ?? x.user_id })), people: users, settings: await settingsOf(gid) });
    }
    if (act === "settings") {
      const cur = await settingsOf(gid), inp = q.data ?? {};
      const next: Record<string, unknown> = { ...cur };
      if ("attend_channel" in inp) {
        const id = String(inp.attend_channel ?? "");
        if (id) await channel(c, id);
        next.attend_channel = id || null;
      }
      if ("attend_msg" in inp) next.attend_msg = String(inp.attend_msg ?? "").slice(0, 300) || null;
      if ("attend_role" in inp) {
        const id = String(inp.attend_role ?? "");
        if (id) {
          if (!has(c, P.MANAGE_ROLES)) throw new Fail("'역할 관리' 권한이 있어야 보상 역할을 정할 수 있어요.", 403);
          const r = c.g.roles.find((x) => x.id === id);
          if (!r || r.managed || r.id === gid) throw new Fail("그 역할은 줄 수 없어요.");
          if (r.position >= c.top) throw new Fail("내 가장 높은 역할보다 낮은 역할만 정할 수 있어요.");
          if (r.position >= c.botTop) throw new Fail("봇 역할보다 낮은 역할만 줄 수 있어요. 서버 설정 > 역할에서 S봇 역할을 위로 올려 주세요.");
        }
        next.attend_role = id || null;
      }
      if ("attend_role_at" in inp) next.attend_role_at = Math.min(3650, Math.max(1, Number(inp.attend_role_at) || 7));
      for (const kind of ["welcome", "goodbye"]) {   // 환영·작별 인사 (S봇 cogs/greet.py 가 읽음)
        const v = inp[kind];
        if (!v || typeof v !== "object") continue;
        const ch = String(v.channel ?? "");
        if (ch) await channel(c, ch);
        if (v.on && !ch) throw new Fail("인사를 보낼 채널을 골라 주세요.");
        const str = (x: unknown, n: number) => String(x ?? "").slice(0, n);
        next[kind] = { on: !!v.on, channel: ch || null, text: str(v.text, 1500), card: v.card !== false,
          theme: ["sunset", "peach", "night", "dark", "rail", "mint"].includes(v.theme) ? v.theme : (kind === "welcome" ? "sunset" : "dark"),
          bg: /^https:\/\/\S+$/.test(String(v.bg ?? "")) ? str(v.bg, 500) : "", title: str(v.title, 40), subtitle: str(v.subtitle, 60), footer: str(v.footer, 80) };
      }
      const r = await db("discord_guild_settings", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ guild_id: gid, data: next, updated_at: new Date().toISOString() }) });
      if (!r.ok) throw new Fail(`저장 실패: ${await r.text()}`);
      return out({ ok: true, settings: next });
    }
    if (act === "attend_reset") {
      const uid = String(q.user ?? "");
      if (!/^\d+$/.test(uid)) throw new Fail("멤버가 이상해요.");
      await db(`discord_attend?guild_id=eq.${gid}&user_id=eq.${uid}`, { method: "DELETE" });
      await db(`discord_attend_users?guild_id=eq.${gid}&user_id=eq.${uid}`, { method: "DELETE" });
      return out({ ok: true });
    }

    // ----- 멤버 -----
    if (act === "members") {
      const word = String(q.q ?? "").trim();
      const list = word ? await dc("GET", `/guilds/${gid}/members/search?query=${encodeURIComponent(word)}&limit=50`)
        : await dc("GET", `/guilds/${gid}/members?limit=100&after=${/^\d+$/.test(q.after ?? "") ? q.after : "0"}`);
      const pos = new Map(c.g.roles.map((r) => [r.id, r]));
      return out({ members: (list as any[]).map((m) => {
        const top = m.user.id === c.g.owner_id ? 1e9 : Math.max(0, ...m.roles.map((id: string) => pos.get(id)?.position ?? 0));
        return { id: m.user.id, name: m.nick || m.user.global_name || m.user.username, username: m.user.username, bot: !!m.user.bot, avatar: avatarUrl(m.user, gid, m.avatar),
          joined: m.joined_at, timeout: m.communication_disabled_until && Date.parse(m.communication_disabled_until) > Date.now() ? m.communication_disabled_until : null,
          roles: m.roles.map((id: string) => pos.get(id)).filter(Boolean).sort((a: Role, b: Role) => b.position - a.position).map((r: Role) => ({ name: r.name, color: r.color })),
          lower: m.user.id !== c.uid && m.user.id !== c.g.owner_id && top < c.top && top < c.botTop };
      }) });
    }
    if (act === "bans") {
      if (!has(c, P.BAN)) throw new Fail("'멤버 차단' 권한이 있어야 해요.", 403);
      const list = await dc("GET", `/guilds/${gid}/bans?limit=200`) as any[];
      return out({ bans: list.map((b) => ({ id: b.user.id, name: b.user.global_name || b.user.username, username: b.user.username, avatar: avatarUrl(b.user), reason: b.reason })) });
    }
    if (act === "mod") {
      const op = String(q.op ?? ""), uid = String(q.user ?? "");
      if (!/^\d+$/.test(uid)) throw new Fail("멤버가 이상해요.");
      const need = { kick: P.KICK, ban: P.BAN, unban: P.BAN, timeout: P.MODERATE, untimeout: P.MODERATE }[op];
      if (!need) throw new Fail("할 일이 이상해요.");
      if (!has(c, need)) throw new Fail({ kick: "'멤버 추방'", ban: "'멤버 차단'", unban: "'멤버 차단'", timeout: "'타임아웃'", untimeout: "'타임아웃'" }[op] + " 권한이 있어야 해요.", 403);
      const why = `덕질역 패널 · ${s.name}${q.reason ? ": " + String(q.reason).slice(0, 200) : ""}`;
      if (op === "unban") { await dc("DELETE", `/guilds/${gid}/bans/${uid}`, undefined, why); return out({ ok: true }); }
      if (uid === c.uid) throw new Fail("나 자신에게는 못 해요.");
      if (uid === c.g.owner_id) throw new Fail("서버 주인에게는 못 해요.");
      const m = await dc("GET", `/guilds/${gid}/members/${uid}`).catch(() => null) as { roles: string[] } | null;
      if (m) {
        const top = Math.max(0, ...m.roles.map((id) => c.g.roles.find((r) => r.id === id)?.position ?? 0));
        if (top >= c.top) throw new Fail("나보다 높거나 같은 역할의 멤버예요.");
        if (top >= c.botTop) throw new Fail("봇 역할보다 높은 멤버라 봇이 할 수 없어요.");
      } else if (op !== "ban") throw new Fail("서버에 없는 멤버예요.");
      if (op === "kick") await dc("DELETE", `/guilds/${gid}/members/${uid}`, undefined, why);
      else if (op === "ban") await dc("PUT", `/guilds/${gid}/bans/${uid}`, { delete_message_seconds: Math.min(604800, Math.max(0, Number(q.deleteDays) || 0) * 86400) }, why);
      else {
        const min = op === "untimeout" ? 0 : Math.min(40320, Math.max(1, Number(q.minutes) || 10));
        await dc("PATCH", `/guilds/${gid}/members/${uid}`, { communication_disabled_until: min ? new Date(Date.now() + min * 60e3).toISOString() : null }, why);
      }
      return out({ ok: true });
    }
    throw new Fail("모르는 요청이에요.");
  } catch (e) {
    if (e instanceof Fail) return out({ error: e.message }, e.status);
    console.error(e);
    return out({ error: "서버 오류: " + String(e) }, 500);
  }
});
