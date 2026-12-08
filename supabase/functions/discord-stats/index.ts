// 덕질역 — 디스코드 서버스탯: discord_counters 의 채널 이름을 숫자로 바꿔요 (v42·v44).
// · kind: members·posts·today = 덕질역 (site_counts) / all·humans·bots = 그 디스코드 서버 (디스코드에 물어봄)
// pg_cron 이 5분마다 불러요. 누가 불러도 하는 일은 "숫자가 바뀌었으면 이름 고치기"뿐이고, 채널마다 5분에 한 번까지만 바꿔요.
// 봇 토큰은 금고(Vault) 'discord_bot_token' 또는 함수 비밀값 DISCORD_BOT_TOKEN.
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const DC = "https://discord.com/api/v10";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
const GAP_MS = 5 * 60e3 - 20e3;
type Row = { channel_id: string; kind: string; template: string; last_name: string | null; last_at: string | null; guild_id: string | null };

async function token(): Promise<string> {
  const env = Deno.env.get("DISCORD_BOT_TOKEN")?.trim(); if (env) return env;
  const r = await db("rpc/discord_token", { method: "POST", body: "{}" });
  return r.ok ? String(await r.json() ?? "").trim() : "";
}
const fmt = (n: number) => n.toLocaleString("ko-KR");

/* 디스코드 서버 인원: 전체는 with_counts, 사람·봇은 멤버 목록을 1000명씩 */
async function guildCounts(tk: string, gid: string, needSplit: boolean) {
  const h = { Authorization: `Bot ${tk}` };
  const g = await fetch(`${DC}/guilds/${gid}?with_counts=true`, { headers: h, signal: AbortSignal.timeout(10000) });
  if (!g.ok) throw new Error(`서버 정보 ${g.status}`);
  const gj = await g.json() as { approximate_member_count?: number };
  const out = { all: Number(gj.approximate_member_count ?? 0), humans: 0, bots: 0 };
  if (!needSplit) return out;
  let after = "0", total = 0;
  for (let i = 0; i < 20; i++) {          // 2만 명까지
    const r = await fetch(`${DC}/guilds/${gid}/members?limit=1000&after=${after}`, { headers: h, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(r.status === 403 ? "멤버 목록 권한 없음 (개발자 포털에서 Server Members Intent 켜기)" : `멤버 목록 ${r.status}`);
    const list = await r.json() as { user: { id: string; bot?: boolean } }[];
    for (const m of list) { if (m.user.bot) out.bots++; else out.humans++; }
    total += list.length;
    if (list.length < 1000) break;
    after = list[list.length - 1].user.id;
  }
  if (total) out.all = total;   // 목록을 다 셌으면 그게 더 정확해요
  return out;
}

Deno.serve(async () => {
  const out: Record<string, unknown>[] = [];
  try {
    const rows = await (await db("discord_counters?select=*")).json() as Row[];
    if (!Array.isArray(rows) || !rows.length) return Response.json({ ok: true, note: "discord_counters 에 채널이 없어요." });
    const tk = await token();
    if (!tk) return Response.json({ ok: false, note: "봇 토큰이 없어요 (금고 discord_bot_token)." });
    const site = rows.some((r) => ["members", "posts", "today"].includes(r.kind))
      ? await (await db("rpc/site_counts", { method: "POST", body: "{}" })).json() as Record<string, number> : {};
    const guilds = new Map<string, Promise<Record<string, number>>>();
    for (const r of rows) {
      let n: number;
      try {
        if (["all", "humans", "bots"].includes(r.kind)) {
          const gid = r.guild_id ?? "";
          if (!guilds.has(gid)) guilds.set(gid, guildCounts(tk, gid, rows.some((x) => x.guild_id === gid && x.kind !== "all")));
          n = Number((await guilds.get(gid)!)[r.kind] ?? 0);
        } else n = Number(site[r.kind] ?? 0);
      } catch (e) {
        await db(`discord_counters?channel_id=eq.${r.channel_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_error: String(e).slice(0, 200) }) });
        out.push({ ch: r.channel_id, err: String(e) }); continue;
      }
      const name = r.template.replace("{n}", fmt(n)).slice(0, 100);
      if (name === r.last_name) { out.push({ ch: r.channel_id, name, skip: "같음" }); continue; }
      if (r.last_at && Date.now() - Date.parse(r.last_at) < GAP_MS) { out.push({ ch: r.channel_id, name, skip: "5분 안 됨" }); continue; }
      const res = await fetch(`${DC}/channels/${r.channel_id}`, {
        method: "PATCH", headers: { Authorization: `Bot ${tk}`, "Content-Type": "application/json", "X-Audit-Log-Reason": "deokjil stats" },
        body: JSON.stringify({ name }), signal: AbortSignal.timeout(10000),
      });
      const err = res.ok ? null : `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (res.status === 404) {   // 채널을 지웠으면 등록도 지워요
        await db(`discord_counters?channel_id=eq.${r.channel_id}`, { method: "DELETE" });
        out.push({ ch: r.channel_id, removed: true }); continue;
      }
      await db(`discord_counters?channel_id=eq.${r.channel_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify(res.ok ? { last_name: name, last_at: new Date().toISOString(), last_error: null } : { last_error: err, last_at: res.status === 429 ? new Date().toISOString() : r.last_at }) });
      out.push({ ch: r.channel_id, name, ok: res.ok, err });
    }
    return Response.json({ ok: true, site, out });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
