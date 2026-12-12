// 유튜브 도구 (discord-youtube · discord-panel 둘 다 같은 파일을 복사해서 씀 — 고치면 둘 다)
// · 키 없이 공개 RSS https://www.youtube.com/feeds/videos.xml?channel_id=UC… 로 최근 영상 15개를 봐요 (DB 서버 pg_net 이 받아 줌).
export const UA: Record<string, string> = { "User-Agent": "Mozilla/5.0 (compatible; DeokjilBot/1.0; +https://deokjil.xyz)", "Accept-Language": "ko,en;q=0.8", Cookie: "CONSENT=YES+1; SOCS=CAI" };
export type Vid = { id: string; title: string; published: string; author: string };
export type Sub = { id?: number; guild_id: string; yt_id: string; yt_name?: string | null; channel_id: string; message?: string | null; role_id?: string | null; shorts?: boolean; seen?: string[] };

const unx = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const pick = (s: string, re: RegExp) => (s.match(re) || [])[1] || "";

export type Feed = { name: string; vids: Vid[] };
export function parseFeed(x: string): Feed {
  const name = unx(pick(x, /<title>([^<]*)<\/title>/));
  const vids: Vid[] = [...x.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({
    id: pick(m[1], /<yt:videoId>([^<]+)<\/yt:videoId>/), title: unx(pick(m[1], /<title>([^<]*)<\/title>/)),
    published: pick(m[1], /<published>([^<]+)<\/published>/), author: unx(pick(m[1], /<name>([^<]*)<\/name>/)),
  })).filter((v) => v.id);
  return { name, vids };
}
/* 유튜브가 함수 서버의 RSS 요청을 막아서(503) DB 서버(pg_net)가 받아요 — v47b discord_yt_fetch/result.
   돌려주는 값: 채널 번호 → Feed 또는 오류 글자 */
type Db = (path: string, init?: RequestInit) => Promise<Response>;
export async function feeds(db: Db, ids: string[]): Promise<Map<string, Feed | string>> {
  const out = new Map<string, Feed | string>();
  ids = [...new Set(ids)].filter((i) => /^UC[\w-]{22}$/.test(i));
  if (!ids.length) return out;
  const call = async (name: string, body: unknown) => { const r = await db(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) throw new Error(`DB ${r.status} ${(await r.text()).slice(0, 120)}`); return r.json(); };
  const reqs = await call("discord_yt_fetch", { p_ids: ids }) as number[];
  let rows: { id: number; status: number | null; body: string | null; err: string | null }[] = [];
  for (let i = 0; i < 15; i++) {
    await new Promise((ok) => setTimeout(ok, i ? 1000 : 700));
    rows = await call("discord_yt_result", { p_reqs: reqs });
    if (rows.length >= reqs.length) break;
  }
  const byReq = new Map(rows.map((r) => [Number(r.id), r]));
  ids.forEach((id, i) => {
    const r = byReq.get(Number(reqs[i]));
    if (!r) out.set(id, "유튜브 응답이 늦어요");
    else if (r.status === 200 && r.body) out.set(id, parseFeed(r.body));
    else out.set(id, r.status === 404 ? "유튜브 채널을 찾을 수 없어요" : `유튜브 RSS 오류 ${r.status ?? r.err ?? ""}`);
  });
  return out;
}
export async function feed(db: Db, ytId: string): Promise<Feed> {
  const f = (await feeds(db, [ytId])).get(ytId);
  if (!f || typeof f === "string") throw new Error(f || "유튜브 RSS 를 못 받았어요");
  return f;
}

export async function isShort(id: string) {
  try {
    const r = await fetch(`https://www.youtube.com/shorts/${id}`, { method: "HEAD", redirect: "manual", headers: UA, signal: AbortSignal.timeout(8000) });
    return r.status === 200;
  } catch { return false; }
}

/* 채널 주소(@핸들 · /channel/UC… · /c/ · /user/ · 영상 주소 · UC 번호)를 채널 번호로 */
export async function resolve(input: string): Promise<{ id: string; thumb: string }> {
  let s = String(input || "").trim().replace(/^<|>$/g, "");
  if (!s) throw new Error("주소가 비었어요");
  let id = /^UC[\w-]{22}$/.test(s) ? s : "", thumb = "";
  if (!id) {
    if (/^@[^\s/]+$/.test(s)) s = "https://www.youtube.com/" + s;
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    let u: URL; try { u = new URL(s); } catch { throw new Error("주소 모양이 이상해요"); }
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (host !== "youtube.com" && host !== "youtu.be") throw new Error("유튜브 주소가 아니에요");
    let path = u.pathname + u.search;
    if (host === "youtu.be") path = "/watch?v=" + u.pathname.slice(1).split("/")[0];
    id = pick(u.pathname, /^\/channel\/(UC[\w-]{22})/);
    if (!id && /^\/(watch|shorts\/|live\/|embed\/)/.test(path)) {   // 영상 주소 → oEmbed 로 채널 주소 (영상 페이지는 서버에서 막혀요)
      const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com" + path), { headers: UA, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(r.status === 404 || r.status === 400 ? "그런 영상이 없어요" : r.status === 401 || r.status === 403 ? "비공개·퍼가기 금지 영상이라 채널을 못 찾았어요 (채널 주소를 넣어 주세요)" : `유튜브 오류 ${r.status}`);
      const au = String((await r.json()).author_url ?? "");
      if (!/^https:\/\/www\.youtube\.com\//.test(au)) throw new Error("영상의 채널을 못 찾았어요 (채널 주소를 넣어 주세요)");
      return resolve(au);
    }
    if (!id) {
      const r = await fetch("https://www.youtube.com" + path, { headers: UA, signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(r.status === 404 ? "그런 유튜브 채널이 없어요" : `유튜브 오류 ${r.status}`);
      const h = await r.text();
      id = pick(h, /<meta itemprop="identifier" content="(UC[\w-]{22})"/) || pick(h, /"externalId":"(UC[\w-]{22})"/)
        || pick(h, /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)
        || pick(h, /"videoDetails":\{[^}]*?"channelId":"(UC[\w-]{22})"/) || pick(h, /"channelId":"(UC[\w-]{22})"/);
      thumb = unx(pick(h, /<meta property="og:image" content="([^"]+)"/));
    }
  }
  if (!id) throw new Error("채널 번호를 찾지 못했어요 (채널 주소를 넣어 주세요)");
  return { id, thumb };
}

export const DEF_MSG = "{mention}\n📺 **{channel}** 채널에 새 영상이 올라왔어요!\n**{title}**\n{url}";
export function render(sub: Sub, v: Vid, name: string) {
  const role = sub.role_id || "";
  const mention = role === "everyone" ? "@everyone" : /^\d+$/.test(role) ? `<@&${role}>` : "";
  const content = (sub.message || DEF_MSG).replace(/\{(mention|channel|title|url)\}/g, (_, k) =>
    ({ mention, channel: name || v.author, title: v.title, url: `https://www.youtube.com/watch?v=${v.id}` } as Record<string, string>)[k]).trim().slice(0, 2000);
  const allowed = role === "everyone" ? { parse: ["everyone"] } : mention ? { parse: [] as string[], roles: [role] } : { parse: [] as string[] };
  return { content, allowed_mentions: allowed };
}
export async function post(tk: string, sub: Sub, v: Vid, name: string) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(`https://discord.com/api/v10/channels/${sub.channel_id}/messages`, {
      method: "POST", headers: { Authorization: `Bot ${tk}`, "Content-Type": "application/json" }, body: JSON.stringify(render(sub, v, name)), signal: AbortSignal.timeout(10000) });
    if (r.status === 429 && i === 0) { const j = await r.json().catch(() => ({})); await new Promise((ok) => setTimeout(ok, Math.min(3000, (j.retry_after ?? 1) * 1000))); continue; }
    if (r.ok) return await r.json();
    const j = await r.json().catch(() => ({}));
    throw new Error(r.status === 403 ? "봇이 그 채널에 글을 쓸 권한이 없어요" : r.status === 404 ? "디스코드 채널이 없어요" : `디스코드 오류 ${r.status}: ${j.message ?? ""}`);
  }
}
