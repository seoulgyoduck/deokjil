// 덕질전송 '서버 거쳐 받기' 임시 파일 지우기 (v48) — pg_cron 'xfer-clean' 매시 17분, verify_jwt 끔
// 1시간 지난 xfer 버킷 파일을 Storage API 로 지워요 (storage.objects 를 SQL 로 바로 지우면 안 돼요).
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };

Deno.serve(async () => {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/xfer_old`, { method: "POST", headers: H, body: "{}" });
    if (!r.ok) return Response.json({ ok: false, error: await r.text() }, { status: 500 });
    const names = (await r.json() as (string | { xfer_old: string })[]).map((x) => typeof x === "string" ? x : x.xfer_old).filter(Boolean);
    let removed = 0;
    for (let i = 0; i < names.length; i += 100) {
      const d = await fetch(`${SB_URL}/storage/v1/object/xfer`, { method: "DELETE", headers: H, body: JSON.stringify({ prefixes: names.slice(i, i + 100) }) });
      if (d.ok) removed += (await d.json()).length ?? 0;
    }
    return Response.json({ ok: true, old: names.length, removed });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
