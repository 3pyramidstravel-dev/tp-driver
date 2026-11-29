// Daily encrypted backup of the Firestore data (agreed 29 Nov). Runs on GitHub Actions — free.
// Reads every collection with the FIREBASE_SA key, encrypts the whole dump with AES-256-GCM using a key derived
// from that same secret (so nothing new to set up), and keeps it as a private workflow artifact for 30 days.
// The repository is public, so the file is ALWAYS encrypted. Restore: node backend/restore-decrypt.mjs file.enc
import { createSign, createHash, createCipheriv, randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const PROJECT = 'three-pyramids-d8ce7';
const DB = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/`;
// short-lived / regenerated data is skipped to stay inside the free daily reads
const SKIP = new Set(['live', 'presence', 'track', 'ttsCache', 'wake', 'wakeAcks', 'watch', 'watchAcks', 'ntfy', 'cardPhotos']);

const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.client_email || !sa.private_key) { console.log('FIREBASE_SA is not set — skipping'); process.exit(0); }
const b64 = s => Buffer.from(s).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
const body = b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 1800 }));
const sig = createSign('RSA-SHA256').update(head + '.' + body).sign(sa.private_key).toString('base64url');
const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + body + '.' + sig });
if (!tr.ok) throw new Error('Google refused the key: ' + tr.status);
const H = { authorization: 'Bearer ' + (await tr.json()).access_token, 'content-type': 'application/json' };

const ids = await (await fetch(DB.slice(0, -1) + ':listCollectionIds', { method: 'POST', headers: H, body: JSON.stringify({ pageSize: 500 }) })).json();
const out = { at: new Date().toISOString(), project: PROJECT, collections: {} };
let total = 0;
for (const c of (ids.collectionIds || [])) {
  if (SKIP.has(c)) continue;
  const docs = []; let tok = '';
  do {
    const r = await fetch(DB + c + '?pageSize=300' + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''), { headers: H });
    if (!r.ok) throw new Error('read ' + c + ' ' + r.status);
    const j = await r.json(); (j.documents || []).forEach(d => docs.push(d)); tok = j.nextPageToken || '';
  } while (tok);
  out.collections[c] = docs; total += docs.length; console.log(c, docs.length);
}
const key = createHash('sha256').update('tp-backup-v1:' + sa.private_key).digest();
const iv = randomBytes(12), ci = createCipheriv('aes-256-gcm', key, iv);
const enc = Buffer.concat([ci.update(gzipSync(JSON.stringify(out))), ci.final()]);
mkdirSync('backup', { recursive: true });
writeFileSync('backup/firestore-' + out.at.slice(0, 10) + '.enc', Buffer.concat([Buffer.from('TPB1'), iv, ci.getAuthTag(), enc]));
console.log('done:', total, 'documents, encrypted');
