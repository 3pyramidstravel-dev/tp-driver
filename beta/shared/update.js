/* (26 Dec) "تحديث" inside the app: when a newer version is on the site, a bar with one button brings it — nothing is sent
   to anyone from outside. It only compares the version in the page's own index.html (GitHub Pages) — no database reads. */
(function (TP) {
  'use strict';
  const RE = /app\.bundle\.js\?v=(\w+)/;
  const EVERY = 10 * 60000, GAP = 2 * 60000, LATER = 60 * 60000;
  const tag = document.querySelector('script[src*="app.bundle.js?v="]');
  const mine = tag ? (RE.exec(tag.getAttribute('src')) || [])[1] : '';
  let checkedAt = 0, laterUntil = 0;
  const page = () => location.pathname.replace(/index\.html$/, '');
  async function latest(mode) {
    const r = await fetch(page() + (mode ? '' : '?u=' + Date.now()), { cache: mode || 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    return (RE.exec(await r.text()) || [])[1] || '';
  }
  function bar() {
    if (document.getElementById('tpUpd') || Date.now() < laterUntil) return;
    const b = document.createElement('div'); b.id = 'tpUpd'; b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));max-width:460px;margin:0 auto;z-index:9000;display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:16px;background:#0e0e10;color:#fff;font:700 15px Cairo,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35)';
    b.innerHTML = '<span style="flex:1">🔄 فيه نسخة جديدة من التطبيق</span><button type="button" id="tpUpdNo" style="background:none;border:0;color:#bbb;font:14px Cairo,sans-serif;text-decoration:underline;padding:10px 4px">بعدين</button><button type="button" id="tpUpdGo" style="border:0;border-radius:12px;padding:11px 20px;background:#c9a96e;color:#0e0e10;font:700 16px Cairo,sans-serif">تحديث</button>';
    document.body.appendChild(b);
    b.querySelector('#tpUpdNo').onclick = () => { laterUntil = Date.now() + LATER; b.remove(); };
    b.querySelector('#tpUpdGo').onclick = async e => {
      const go = e.currentTarget; go.disabled = true; go.textContent = 'بيحدّث…';
      try { await latest('reload'); } catch (err) { go.disabled = false; go.textContent = 'تحديث'; if (TP.toast) TP.toast('مفيش نت — حاول تاني', 'warn'); return; }
      location.reload();
    };
  }
  async function check() {
    if (!mine || document.hidden || Date.now() - checkedAt < GAP) return;
    checkedAt = Date.now();
    try { const v = await latest(); if (v && v !== mine) bar(); } catch (e) { /* offline — next time */ }
  }
  TP.update = { check, version: mine };
  setTimeout(check, 15000);
  setInterval(check, EVERY);
  document.addEventListener('visibilitychange', check);
})(window.TP = window.TP || {});
