// Decrypt a backup made by backup.mjs:  FIREBASE_SA='<the key json>' node backend/restore-decrypt.mjs firestore-YYYY-MM-DD.enc
import { createHash, createDecipheriv } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const sa = JSON.parse(process.env.FIREBASE_SA || '{}'), f = process.argv[2];
const b = readFileSync(f); if (b.subarray(0, 4).toString() !== 'TPB1') throw new Error('not a backup file');
const key = createHash('sha256').update('tp-backup-v1:' + sa.private_key).digest();
const d = createDecipheriv('aes-256-gcm', key, b.subarray(4, 16)); d.setAuthTag(b.subarray(16, 32));
writeFileSync(f.replace(/\.enc$/, '.json'), gunzipSync(Buffer.concat([d.update(b.subarray(32)), d.final()])));
console.log('decrypted →', f.replace(/\.enc$/, '.json'));
