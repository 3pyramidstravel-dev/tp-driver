import { chromium } from 'playwright';
const b = await chromium.launch(), S = 'https://3pyramidstravel-dev.github.io/tp-driver/';
for (const p of ['control/', 'driver/', 'portal/', 'beta/control/', 'beta/driver/']) {
  const c = await b.newContext({ viewport: { width: 390, height: 800 }, locale: 'ar-EG', timezoneId: 'Africa/Cairo' }), g = await c.newPage(), er = [], bad = [];
  g.on('pageerror', e => er.push(String(e).slice(0, 160))); g.on('console', m => { if (m.type() === 'error') er.push('console: ' + m.text().slice(0, 160)); }); g.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url().slice(0, 120)); });
  await g.goto(S + p, { waitUntil: 'domcontentloaded' }); await g.waitForTimeout(12000);
  console.log('@@', p, 'version', await g.evaluate(() => window.TP && TP.update && TP.update.version), '| text:', (await g.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 220), '| errors', JSON.stringify(er.slice(0, 5)), '| failed', JSON.stringify(bad.slice(0, 5)));
}
await b.close();
