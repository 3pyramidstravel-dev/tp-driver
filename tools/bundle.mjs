// Joins each page's scripts into one small file, so phones download 1 file instead of 28–54.
//   node tools/bundle.mjs          (needs: npm i --no-save esbuild)
// The list of scripts is in <page>/bundle.txt. After ANY change to one of them run this again —
// tests/run.mjs fails when a bundle is older than its scripts.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PAGES = ['control', 'driver', 'beta/control', 'beta/driver'];
export function sources(page) {
  const list = fs.readFileSync(path.join(ROOT, page, 'bundle.txt'), 'utf8').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  return list.map(f => ({ f, code: fs.readFileSync(path.join(ROOT, page, f), 'utf8') }));
}
export const srcHash = page => createHash('sha256').update(JSON.stringify(sources(page))).digest('hex').slice(0, 12);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { transformSync } = await import('esbuild');
  for (const page of PAGES) {
    const h = srcHash(page);
    // each script keeps its own fence: an error in one never stops the others (as with separate files)
    const js = sources(page).map(({ f, code }) => `try{\n${transformSync(code, { minify: true, charset: 'utf8', sourcefile: f }).code}}catch(e){console.error(${JSON.stringify(f)},e)}`).join('\n');
    fs.writeFileSync(path.join(ROOT, page, 'app.bundle.js'), `/* src:${h} — made by tools/bundle.mjs, do not edit */\n${js}\n`);
    const html = path.join(ROOT, page, 'index.html');
    fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/app\.bundle\.js\?v=\w+/, 'app.bundle.js?v=' + h));
    console.log(page, h, Math.round(js.length / 1024) + ' KB');
  }
}
