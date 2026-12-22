// Safety checks for the Three Pyramids apps. Run: node tests/run.mjs
// Reads the code only — it never touches Firebase or the live site.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let fails = 0, passes = 0;
const ok = (cond, name) => { if (cond) passes++; else { fails++; console.log('  ✗ ' + name); } };
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const walk = (dir, ext) => fs.existsSync(path.join(ROOT, dir)) ? fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name)] : []) : [];
const APPS = ['shared', 'driver', 'control', 'c', 'portal', 'r', 'beta'];

// 1. every app script parses (a typo anywhere would blank a screen)
console.log('1) syntax');
for (const f of [...APPS.flatMap(d => walk(d, '.js')), 'firebase-messaging-sw.js']) {
  try { new vm.Script(read(f), { filename: f }); ok(true); } catch (e) { ok(false, `${f}: ${e.message}`); }
}
for (const f of walk('backend', '.mjs')) {
  try { execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' }); ok(true); } catch (e) { ok(false, `${f}: ${String(e.stderr).split('\n')[4] || 'syntax'}`); }
}

// 2. every local <script>/<link> an HTML page loads exists (a missing file = a dead app)
console.log('2) page files');
for (const page of ['driver/index.html', 'control/index.html', 'c/index.html', 'portal/index.html', 'r/index.html', 'index.html', 'beta/control/index.html', 'beta/driver/index.html']) {
  if (!fs.existsSync(path.join(ROOT, page))) continue;
  const html = read(page);
  for (const m of html.matchAll(/(?:src|href)="([^"#:]+?\.(?:js|css|webmanifest))(?:\?[^"]*)?"/g)) {
    const target = path.join(path.dirname(page), m[1]);
    ok(fs.existsSync(path.join(ROOT, target)), `${page} loads missing ${m[1]}`);
  }
}

// 3. security basics
console.log('3) security');
const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT }).toString().split('\n').filter(Boolean);
for (const f of tracked) {
  if (/\.(png|jpe?g|webp|mp4|apk|enc|ico|zip)$/i.test(f)) continue;
  const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
  ok(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t), `private key inside ${f}`);
  ok(!/"private_key"\s*:\s*"-----/.test(t), `service-account key inside ${f}`);
}
const rules = read('backend/firestore.rules');
ok(!/allow\s+(read|write|list)[^;]*:\s*if\s+true/.test(rules), 'firestore.rules: a whole collection is open (read/write/list if true)');
ok(/match \/\{document=\*\*\}[\s\S]{0,120}allow read, write: if false/.test(rules) || !/match \/\{document=\*\*\}/.test(rules), 'firestore.rules: catch-all must deny');
for (const page of ['driver/index.html', 'control/index.html']) ok(/Content-Security-Policy/.test(read(page)), `${page}: CSP missing`);

// 4. pure logic the captains and customers depend on
console.log('4) logic');
const sandbox = { console, Intl, Date, Math, JSON };
sandbox.self = sandbox; sandbox.globalThis = sandbox; sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['shared/fleetcore.js', 'shared/wakecore.js', 'shared/flightcore.js']) vm.runInContext(read(f), sandbox, { filename: f });
const FL = sandbox.TPFleet, W = sandbox.TPWake;
ok(FL && W && sandbox.TPFlight, 'core modules load');
ok(FL.daysBetween('2026-12-01', '2026-12-11') === 10, 'daysBetween');
ok(FL.docStage('2026-12-01', '2026-12-11') === 'expired' && FL.docStage('2026-12-20', '2026-12-11') === 'soon' && FL.docStage('', '2026-12-11') === 'none', 'docStage');
const sal = FL.salaryNet({ base: 5000, extra: { a: { amount: 250.5 } }, ded: { b: { amount: 100 } } });
ok(sal.net === 5150.5 && sal.extra === 250.5 && sal.ded === 100, 'salaryNet');
const msg = FL.scheduleMessage('Corolla', [{ when: 'بكرة', day: '2026-12-12', dayFull: 'السبت، 12 ديسمبر', time: '08:00', type: 'مشوار', from: 'التجمع', to: 'المطار', client: 'Test', phone: '+201000000000' }]);
ok(msg.includes('التشغيل غداً كالتالي') && msg.includes('المشوار الأول') && msg.includes('التجمع') && msg.includes('8:00'), 'scheduleMessage text');
ok(W.addDays('2026-12-31', 1) === '2027-01-01', 'addDays across the year');
ok(W.dayKey(W.cairoMs('2026-12-11', '23:30')) === '2026-12-11' && W.hm(W.cairoMs('2026-12-11', '07:05')) === '07:05', 'Cairo time');

// training schedule (Sunday + Wednesday, paused while off) — whichever copy has it
for (const f of ['shared/training-content.js', 'beta/shared/training-content.js']) {
  const box = { Intl, Date, Math, JSON, Set, String }; box.window = box; vm.createContext(box);
  vm.runInContext(read(f), box, { filename: f });
  const T = box.TP && box.TP.trainingContent; if (!T || !T.phraseCount) continue;
  const at = s => Date.parse(s + 'T10:00:00Z'), st0 = at('2026-12-14');
  ok(T.phraseCount(st0, null, at('2026-12-24')) === 4, f + ': phrases on Sun/Wed');
  ok(T.phraseCount(st0, { on: false, offSince: at('2026-12-18') }, at('2026-12-24')) === 2, f + ': paused while off');
  ok(T.phraseCount(st0, { on: true, pauses: [{ a: at('2026-12-18'), b: at('2026-12-21') }] }, at('2026-12-24')) === 3, f + ': carries on after a pause');
  ok(T.phraseCount(at('2026-12-01'), null, at('2026-12-13')) === 6 + 1, f + ': old captains keep their phrases');
  ok(new Set(T.PHRASES.map(p => p[0].toLowerCase())).size === T.PHRASES.length && new Set(T.FINAL.map(q => q.q)).size === T.FINAL.length, f + ': no repeated phrases/questions');
}
// 5. the one-file bundles are up to date with their scripts
console.log('5) bundles');
const { PAGES, srcHash } = await import('../tools/bundle.mjs');
for (const page of PAGES) {
  const h = srcHash(page);
  ok(read(page + '/app.bundle.js').startsWith('/* src:' + h) && read(page + '/index.html').includes('app.bundle.js?v=' + h), page + ': old bundle — run node tools/bundle.mjs');
}
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
