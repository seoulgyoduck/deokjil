// 덕질역 — 디스코드 유튜브 새 영상 알림 (v47)
// 유튜브가 함수 서버의 RSS 요청을 막아서 두 단계예요(v47c):
//   ① pg_cron 'discord-youtube-fetch' (0,5,10…분) : DB 함수 discord_yt_queue() 가 pg_net 으로 RSS 를 받아 둠 (discord_yt_reqs 에 요청 번호)
//   ② pg_cron 'discord-youtube' (1,6,11…분) : 이 함수가 받아 둔 RSS 를 읽어서 처음 보는 영상(3일 안)을 그 디스코드 채널에 알림
// 등록할 때 그때 있던 영상은 seen 에 넣어 두니까 옛날 영상이 한꺼번에 오지 않아요. 한 번에 채널마다 3개까지.
import { parseFeed, isShort, post, type Feed, type Sub } from "./yt.ts";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
async function token() {
  const env = Deno.env.get("DISCORD_BOT_TOKEN")?.trim(); if (env) return env;
  const r = await db("rpc/discord_token", { method: "POST", body: "{}" });
  return r.ok ? String(await r.json() ?? "").trim() : "";
}
type Row = Sub & { id: number; seen: string[] };

Deno.serve(async () => {
  const log: Record<string, unknown>[] = [];
  try {
    const rows = await (await db("discord_yt_subs?select=*&order=id")).json() as Row[];
    if (!Array.isArray(rows) || !rows.length) return Response.json({ ok: true, note: "등록된 채널이 없어요." });
    const tk = await token();
    if (!tk) return Response.json({ ok: false, note: "봇 토큰이 없어요." });
    const reqs = await (await db("discord_yt_reqs?select=yt_id,req_id")).json() as { yt_id: string; req_id: number }[];
    const res = reqs.length ? await (await db("rpc/discord_yt_result", { method: "POST", body: JSON.stringify({ p_reqs: reqs.map((x) => x.req_id) }) })).json() as { id: number; status: number | null; body: string | null; err: string | null }[] : [];
    const byReq = new Map((Array.isArray(res) ? res : []).map((x) => [Number(x.id), x]));
    const got = new Map<string, Feed | string>();
    for (const q of reqs) {
      const x = byReq.get(Number(q.req_id)); if (!x) continue;   // 아직 안 받았으면 다음 차례에
      got.set(q.yt_id, x.status === 200 && x.body ? parseFeed(x.body) : x.status === 404 ? "유튜브 채널을 찾을 수 없어요" : `유튜브 RSS 오류 ${x.status ?? x.err ?? ""}`);
    }
    const shorts = new Map<string, Promise<boolean>>();
    for (const r of rows) {
      const patch: Record<string, unknown> = { checked_at: new Date().toISOString() };
      try {
        if (!got.has(r.yt_id)) { log.push({ sub: r.id, wait: true }); continue; }
        const f = got.get(r.yt_id)!;
        if (typeof f === "string") throw new Error(f);
        if (f.name && f.name !== r.yt_name) patch.yt_name = f.name;
        const seen = new Set(r.seen || []);
        const fresh = f.vids.filter((v) => !seen.has(v.id) && Date.now() - Date.parse(v.published) < 3 * 864e5).reverse().slice(-3);
        const done: string[] = [];
        let err: string | null = null;
        for (const v of fresh) {
          if (!r.shorts) {
            if (!shorts.has(v.id)) shorts.set(v.id, isShort(v.id));
            if (await shorts.get(v.id)) { done.push(v.id); log.push({ sub: r.id, skip: "쇼츠", v: v.id }); continue; }
          }
          try { await post(tk, r, v, f.name); done.push(v.id); patch.last_title = v.title; patch.last_at = new Date().toISOString(); log.push({ sub: r.id, sent: v.id }); }
          catch (e) { err = String((e as Error).message ?? e); log.push({ sub: r.id, err }); break; }
        }
        // 3일 넘은 처음 보는 영상도 본 것으로 (다시 볼 필요 없음)
        for (const v of f.vids) if (!seen.has(v.id) && !fresh.includes(v)) done.push(v.id);
        if (done.length) patch.seen = [...done, ...(r.seen || [])].slice(0, 40);
        patch.last_error = err;
      } catch (e) {
        patch.last_error = String((e as Error).message ?? e).slice(0, 200);
        log.push({ sub: r.id, err: patch.last_error });
      }
      await db(`discord_yt_subs?id=eq.${r.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
    }
    return Response.json({ ok: true, log });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
