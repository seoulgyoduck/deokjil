// 덕질역 — 디스코드 서버스탯: discord_counters 의 음성 채널 이름을 덕질역 숫자로 바꿔요 (v42).
// pg_cron 이 5분마다 불러요. 누가 불러도 하는 일은 "숫자가 바뀌었으면 이름 고치기"뿐이고, 채널마다 5분에 한 번까지만 바꿔요.
// 봇 토큰은 금고(Vault) 'discord_bot_token' 또는 함수 비밀값 DISCORD_BOT_TOKEN.
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
const GAP_MS = 5 * 60e3 - 20e3;
type Row = { channel_id: string; kind: string; template: string; last_name: string | null; last_at: string | null };

async function token(): Promise<string> {
  const env = Deno.env.get("DISCORD_BOT_TOKEN")?.trim(); if (env) return env;
  const r = await db("rpc/discord_token", { method: "POST", body: "{}" });
  return r.ok ? String(await r.json() ?? "").trim() : "";
}
const fmt = (n: number) => n.toLocaleString("ko-KR");

Deno.serve(async () => {
  const out: Record<string, unknown>[] = [];
  try {
    const rows = await (await db("discord_counters?select=*")).json() as Row[];
    if (!Array.isArray(rows) || !rows.length) return Response.json({ ok: true, note: "discord_counters 에 채널이 없어요." });
    const tk = await token();
    if (!tk) return Response.json({ ok: false, note: "봇 토큰이 없어요 (금고 discord_bot_token)." });
    const counts = await (await db("rpc/site_counts", { method: "POST", body: "{}" })).json() as Record<string, number>;
    for (const r of rows) {
      const n = Number(counts[r.kind] ?? 0);
      const name = r.template.replace("{n}", fmt(n)).slice(0, 100);
      if (name === r.last_name) { out.push({ ch: r.channel_id, name, skip: "같음" }); continue; }
      if (r.last_at && Date.now() - Date.parse(r.last_at) < GAP_MS) { out.push({ ch: r.channel_id, name, skip: "5분 안 됨" }); continue; }
      const res = await fetch(`https://discord.com/api/v10/channels/${r.channel_id}`, {
        method: "PATCH", headers: { Authorization: `Bot ${tk}`, "Content-Type": "application/json", "X-Audit-Log-Reason": "deokjil stats" },
        body: JSON.stringify({ name }), signal: AbortSignal.timeout(10000),
      });
      const err = res.ok ? null : `${res.status} ${(await res.text()).slice(0, 200)}`;
      await db(`discord_counters?channel_id=eq.${r.channel_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify(res.ok ? { last_name: name, last_at: new Date().toISOString(), last_error: null } : { last_error: err, last_at: res.status === 429 ? new Date().toISOString() : r.last_at }) });
      out.push({ ch: r.channel_id, name, ok: res.ok, err });
    }
    return Response.json({ ok: true, counts, out });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
