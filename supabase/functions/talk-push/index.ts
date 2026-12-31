// 덕톡 📱 푸시 알림 (Web Push, 외부 라이브러리 없이 WebCrypto로 VAPID 서명 + aes128gcm 암호화 RFC 8291)
// GET  /talk-push/key            → VAPID 공개 키 (처음이면 만들어 tk_push_vapid에 저장)
// POST /talk-push {msg}          → DB 트리거(pg_net)가 부름. tk_push_targets(msg)가 받을 구독을 줌(메시지마다 한 번만)
// POST /talk-push {test:true}    → 로그인한 사람(Bearer) 기기들에 시험 알림
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(URL_, KEY, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const te = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

let vapid: { pub: string; key: CryptoKey } | null = null;
async function getVapid() {
  if (vapid) return vapid;
  let { data } = await sb.from('tk_push_vapid').select('pub,jwk').eq('id', 1).maybeSingle();
  if (!data) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    await sb.from('tk_push_vapid').upsert({ id: 1, pub, jwk }, { onConflict: 'id', ignoreDuplicates: true });
    ({ data } = await sb.from('tk_push_vapid').select('pub,jwk').eq('id', 1).maybeSingle());
  }
  const key = await crypto.subtle.importKey('jwk', data!.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return (vapid = { pub: data!.pub, key });
}
async function vapidAuth(endpoint: string) {
  const v = await getVapid(), aud = new URL(endpoint).origin;
  const h = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const p = b64u(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://deokjil.xyz/talk/' })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.key, te.encode(h + '.' + p)));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${v.pub}`;
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
export async function encrypt(payload: Uint8Array, p256dh: string, auth: string) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const ikm = await hkdf(secret, ecdh, cat(te.encode('WebPush: info\0'), ua, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, cat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
type Sub = { id: number; endpoint: string; p256dh: string; auth: string };
async function sendAll(subs: Sub[], data: unknown) {
  const body = te.encode(JSON.stringify(data)), gone: number[] = [], ok: number[] = [];
  await Promise.all(subs.map(async s => {
    try {
      const r = await fetch(s.endpoint, { method: 'POST', headers: { Authorization: await vapidAuth(s.endpoint), TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }, body: await encrypt(body, s.p256dh, s.auth) });
      if (r.status === 404 || r.status === 410) gone.push(s.id); else if (r.ok) ok.push(s.id); else console.warn('push', r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.warn('push err', String(e)); }
  }));
  if (gone.length) await sb.from('tk_push_subs').delete().in('id', gone);
  if (ok.length) await sb.from('tk_push_subs').update({ last_ok: new Date().toISOString() }).in('id', ok);
  return { sent: ok.length, gone: gone.length, total: subs.length };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    const path = new URL(req.url).pathname.replace(/^.*\/talk-push/, '');
    if (req.method === 'GET' && path === '/key') return json({ key: (await getVapid()).pub });
    if (req.method !== 'POST') return json({ message: '없는 주소예요.' }, 404);
    const b = await req.json().catch(() => ({}));
    if (b.test) {
      const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
      const { data: u } = await sb.auth.getUser(tok);
      if (!u || !u.user) return json({ message: '로그인이 필요해요.' }, 401);
      const { data: subs } = await sb.from('tk_push_subs').select('id,endpoint,p256dh,auth').eq('uid', u.user.id);
      if (!subs || !subs.length) return json({ message: '이 계정에 푸시를 켠 기기가 없어요.' }, 400);
      return json(await sendAll(subs, { title: '덕톡 🔔 시험 알림', body: '이 기기에서 푸시 알림이 잘 와요!', url: '/talk/', tag: 'tk-test', test: true }));
    }
    const msg = Number(b.msg); if (!msg) return json({ message: 'msg가 필요해요.' }, 400);
    const { data: t, error } = await sb.rpc('tk_push_targets', { p_msg: msg });
    if (error) throw error;
    if (!t) return json({ sent: 0 });
    const { subs, ...data } = t;
    return json(await sendAll(subs, data));
  } catch (e) { console.error(e); return json({ message: String((e as Error).message || e) }, 500); }
});
