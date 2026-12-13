// 덕질전송 서버 파일 지우기 (v48·v49) — pg_cron 'xfer-clean' 15분마다, verify_jwt 끔
// · xfer   : '서버 거쳐 받기' 임시 파일 (1시간)
// · xshare : '☁️ 서버 보관' — 보관 시간이 끝났거나, 올리다 만(1시간) 것, 보관 줄이 없는 파일
// storage.objects 를 SQL 로 바로 지우면 안 돼서 Storage API 로 지우고, 끝난 보관 줄은 xfer_purge() 로.
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };
const rpc = async (n: string) => { const r = await fetch(`${SB_URL}/rest/v1/rpc/${n}`, { method: "POST", headers: H, body: "{}" }); if (!r.ok) throw new Error(`${n} ${r.status} ${await r.text()}`); return r.json(); };

Deno.serve(async () => {
  try {
    const rows = await rpc("xfer_old") as { bucket: string; name: string }[];
    const by: Record<string, string[]> = {};
    for (const x of rows) (by[x.bucket] ??= []).push(x.name);
    const removed: Record<string, number> = {};
    for (const [b, names] of Object.entries(by)) {
      removed[b] = 0;
      for (let i = 0; i < names.length; i += 100) {
        const d = await fetch(`${SB_URL}/storage/v1/object/${b}`, { method: "DELETE", headers: H, body: JSON.stringify({ prefixes: names.slice(i, i + 100) }) });
        if (d.ok) removed[b] += ((await d.json()) as unknown[]).length ?? 0;
      }
    }
    const purged = await rpc("xfer_purge");
    return Response.json({ ok: true, old: rows.length, removed, purged });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
