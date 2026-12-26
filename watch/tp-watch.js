// tp-watch — the second watcher of the cloud alarm (tp-alarm). Its own Cloudflare Worker, every 10 minutes.
// GitHub runs its scheduled watchdog only a few times a day, so this one does the same check on time.
// tp-alarm writes system/beat every 10 minutes. Older than 25 minutes → the top managers' loud ntfy ring,
// again every 3 hours while it stays down, and once more when it is back. backend/watchdog.mjs stays as the
// reserve (in case Cloudflare itself is down); both share system/beat.alertedAt, so nobody is told twice.
// Secret: FIREBASE_SA (set by .github/workflows/watch.yml, never printed).
const PROJECT = 'three-pyramids-d8ce7';
const DB = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/`;
const STALE_MIN = 25, AGAIN_MIN = 180;

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function token(env, now, f) {
  const sa = JSON.parse(env.FIREBASE_SA || '{}');
  if (!sa.client_email || !sa.private_key) throw new Error('FIREBASE_SA is not set');
  const iat = Math.floor(now / 1000);
  const head = b64(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const body = b64(enc.encode(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 600 })));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + body)));
  const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + body + '.' + sig });
  if (!r.ok) throw new Error('Google refused the key: ' + r.status);
  return (await r.json()).access_token;
}
const val = v => !v ? undefined : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(val) : 'nullValue' in v ? null : undefined;
const doc = d => { const o = {}; Object.entries((d && d.fields) || {}).forEach(([k, v]) => { o[k] = val(v); }); return o; };

/** One check. Returns what it did (for the log and the tests). */
export async function run(env, now, fetcher) {
  const f = (u, o) => (fetcher ? fetcher(u, o) : fetch(u, o));
  const H = { authorization: 'Bearer ' + await token(env, now, f), 'content-type': 'application/json' };
  const get = async path => { const r = await f(DB + path, { headers: H }); if (r.status === 404) return null; if (!r.ok) throw new Error('get ' + path.split('/')[0] + ' ' + r.status); return doc(await r.json()); };
  const setAlerted = async at => {
    const r = await f(DB + 'system/beat?updateMask.fieldPaths=alertedAt', { method: 'PATCH', headers: H, body: JSON.stringify({ fields: { alertedAt: at === null ? { nullValue: null } : { integerValue: String(at) } } }) });
    if (!r.ok) throw new Error('patch beat ' + r.status);
  };
  const list = async col => {
    const out = []; let page = '';
    for (let i = 0; i < 10; i++) {
      const r = await f(DB + col + '?pageSize=300' + (page ? '&pageToken=' + encodeURIComponent(page) : ''), { headers: H });
      if (!r.ok) throw new Error(col + ' ' + r.status);
      const j = await r.json();
      (j.documents || []).forEach(d => out.push(Object.assign(doc(d), { id: String(d.name || '').split('/').pop() })));
      if (!j.nextPageToken) break; page = j.nextPageToken;
    }
    return out;
  };
  // everyone with all the permissions (an active management device): our own ring (tracker v11) and the ntfy topic
  const ring = async (title, message, priority) => {
    const devs = (await list('devices')).filter(d => d.active === true && d.kind === 'staff' && (d.perms || []).includes('all') && d.personId);
    let sent = 0;
    const own = await list('ring').catch(() => []);
    for (const x of own) {
      if (!x.fcm || !devs.some(d => d.id === x.id && d.personId === x.pid)) continue;
      const r = await f(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, { method: 'POST', headers: H, body: JSON.stringify({ message: { token: x.fcm,
        data: { ring: '1', type: 'watchdog', title, body: message, link: 'https://3pyramidstravel-dev.github.io/tp-driver/control/' }, android: { priority: 'HIGH', ttl: '600s' } } }) }).catch(() => null);
      if (r && r.ok) sent++;
    }
    for (const pid of new Set(devs.map(d => d.personId))) {
      const n = await get('ntfy/' + pid).catch(() => null); if (!n || !n.topic) continue;
      const r = await f('https://ntfy.sh/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic: n.topic, title, message, priority, tags: [priority === 5 ? 'rotating_light' : 'white_check_mark'] }) }).catch(() => null);
      if (r && r.ok) sent++;
    }
    return sent;
  };

  const beat = (await get('system/beat')) || {};
  if (!beat.at) return { did: 'no beat yet' };
  const age = Math.round((now - beat.at) / 60000);
  if (age > STALE_MIN) {
    if (beat.alertedAt && now - beat.alertedAt <= AGAIN_MIN * 60000) return { did: 'down, already told', age };
    const sent = await ring('🚨 المنبه السحابي واقف', `آخر مرة اشتغل من ${age} دقيقة. الصحيان والتنبيهات والرنة العالية مش شغالين لحد ما يرجع. افتح Cloudflare (Workers → tp-alarm → Logs) أو بلّغ المسؤول الفني.`, 5);
    if (sent) await setAlerted(now);   // nobody reached → tried again in 10 minutes
    return { did: 'rang', age, sent };
  }
  if (beat.alertedAt) {
    const sent = await ring('✅ المنبه السحابي رجع يشتغل', 'الصحيان والتنبيهات شغالين تاني.', 4);
    await setAlerted(null);
    return { did: 'back', age, sent };
  }
  return { did: 'ok', age };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env, Date.now()).then(r => console.log(JSON.stringify(r)), e => { console.log('ERROR ' + ((e && e.message) || e)); throw e; }));
  },
  /** /check — is the key in place and accepted? (no database reads, nothing sent) */
  async fetch(req, env) {
    if (new URL(req.url).pathname !== '/check') return new Response('tp-watch is running.');
    try { await token(env, Date.now(), (u, o) => fetch(u, o)); return Response.json({ ok: true, google: 'key accepted' }); }
    catch (e) { return Response.json({ ok: false, error: String((e && e.message) || e) }, { status: 500 }); }
  }
};
