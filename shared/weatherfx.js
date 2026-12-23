/* (23 Dec) Weather warning card — public/weather, written by the cloud alarm the night before (free Open-Meteo).
   A live, drawn scene inside the card: real falling rain, drifting fog or blowing dust. Shown from 18:00 the night before
   until 11:00 on the day itself. Used by the driver app and the Control Tower (management + factory accounts). */
(function (TP) {
  'use strict';
  const BG = { rain: ['#1b2633', '#0b1118'], fog: ['#7d858c', '#4b5258'], dust: ['#b07a3c', '#6b4220'] };
  const EN = { rain: 'Heavy rain expected', fog: 'Dense fog expected', dust: 'Dust storm expected' };
  let W = null, sub = null, raf = 0;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dayKey = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const hour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hourCycle: 'h23' }).format(new Date())) % 24;
  // (23 Dec) a driver / manager can hide the card for himself — for that day only; the next warning shows again
  const hkey = () => 'tp-wx-hide-' + (W && W.day) + '-' + (W && W.kind);
  const hidden = () => { try { return localStorage.getItem(hkey()) === '1'; } catch (e) { return false; } };
  /** the warning to show now, or null */
  function current(all) {
    if (!W || !W.level || !W.kind || !BG[W.kind]) return null;
    if (!all && hidden()) return null;
    const now = Date.now(), h = hour(), today = dayKey(now), tomorrow = dayKey(now + 86400000);
    if (W.manual && (W.day === today || W.day === tomorrow)) return W;   // published by hand: shown at once
    if (W.day === tomorrow && h >= 18) return W;
    if (W.day === today && h < 11) return W;
    return null;
  }
  TP.wx = {
    /** start listening once; onChange re-renders the page */
    watch(onChange) {
      if (sub || !TP.fb || !TP.fb.onDoc) return;
      sub = TP.fb.onDoc('public/weather', d => { W = d || null; onChange && onChange(); }, () => {});
      setInterval(() => onChange && onChange(), 15 * 60000);   // the 18:00 / 11:00 edges
    },
    current,
    /** the card's markup; opts.en = an English line for factory managers */
    card(opts) {
      const w = current(); if (!w) return '';
      const o = opts || {}, red = w.level === 2;
      const tips = (w.tips || []).map(t => `<li>• ${esc(t)}</li>`).join('');
      return `<section class="tp-wx" data-wx="${esc(w.kind)}" style="position:relative;border-radius:18px;overflow:hidden;min-height:300px;margin:0 0 14px;color:#fff;background:${BG[w.kind][1]}">
        <canvas class="tp-wx-cv" role="img" aria-label="${esc(w.title)}" style="position:absolute;inset:0;width:100%;height:100%"></canvas>
        <div style="position:relative;padding:18px;display:flex;flex-direction:column;min-height:300px;box-sizing:border-box">
          <button type="button" class="tp-wx-x" aria-label="إخفاء" style="position:absolute;top:10px;left:10px;border:0;border-radius:20px;padding:6px 12px;background:rgba(0,0,0,.45);color:#fff;font:inherit;font-size:13px">✕ إخفاء</button>
          <span style="align-self:flex-start;font-size:13px;padding:4px 12px;border-radius:20px;font-weight:700;background:${red ? '#e24b4a' : '#ef9f27'}">${red ? 'تحذير درجة تانية' : 'تحذير درجة أولى'}</span>
          <h3 style="color:#fff;font-size:22px;margin:10px 0 2px">${esc(w.title)}</h3>
          <div style="font-size:14px;opacity:.92">${esc(w.sub)}</div>
          ${o.en ? `<div dir="ltr" style="font-size:13px;opacity:.9;margin-top:6px;text-align:left">Weather advisory: ${EN[w.kind]} — staff transport may run 20–30 min late. Our captains are briefed.</div>` : ''}
          <ul style="margin:auto 0 0;padding:12px 14px;list-style:none;background:rgba(0,0,0,.38);border-radius:12px;font-size:15px;line-height:1.9">${tips}</ul>
        </div></section>`;
    },
    /** start the scene in the card that was just rendered inside root */
    play(root) {
      cancelAnimationFrame(raf);
      const box = (root || document).querySelector('.tp-wx'); if (!box) return;
      const x0 = box.querySelector('.tp-wx-x');
      if (x0) x0.onclick = () => { try { localStorage.setItem(hkey(), '1'); } catch (e) { /* */ } box.remove(); };
      const cv = box.querySelector('canvas'), x = cv.getContext('2d'), k = box.dataset.wx, bg = BG[k];
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let w, h, P = [], fl = 0;
      const size = () => { w = cv.width = cv.offsetWidth * 2; h = cv.height = cv.offsetHeight * 2; };
      size();
      const n = k === 'rain' ? 260 : k === 'fog' ? 26 : 340;
      for (let i = 0; i < n; i++) P.push({ x: Math.random() * w, y: Math.random() * h, v: k === 'rain' ? 18 + Math.random() * 14 : k === 'fog' ? .4 + Math.random() * .6 : 6 + Math.random() * 8, r: k === 'fog' ? 120 + Math.random() * 160 : 1 + Math.random() * 2.5, l: 14 + Math.random() * 22, a: Math.random() });
      const frame = () => {
        if (!box.isConnected) return;
        if (cv.offsetWidth * 2 !== w) size();
        const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, bg[0]); g.addColorStop(1, bg[1]); x.fillStyle = g; x.fillRect(0, 0, w, h);
        if (k === 'rain') {
          if (Math.random() < .004) fl = 8;
          if (fl > 0) { x.fillStyle = `rgba(220,230,255,${fl * .04})`; x.fillRect(0, 0, w, h); fl--; }
          x.strokeStyle = 'rgba(190,215,240,.55)'; x.lineWidth = 2; x.beginPath();
          P.forEach(p => { x.moveTo(p.x, p.y); x.lineTo(p.x - 4, p.y + p.l * 2); p.y += p.v; p.x -= 1.2; if (p.y > h) { p.y = -40; p.x = Math.random() * w + 40; } });
          x.stroke();
        } else if (k === 'fog') {
          P.forEach(p => { const r = x.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r); r.addColorStop(0, 'rgba(235,238,240,.35)'); r.addColorStop(1, 'rgba(235,238,240,0)'); x.fillStyle = r; x.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); p.x += p.v; if (p.x - p.r > w) p.x = -p.r; });
        } else {
          P.forEach(p => { x.fillStyle = `rgba(240,200,140,${.3 + p.a * .5})`; x.beginPath(); x.arc(p.x, p.y, p.r, 0, 7); x.fill(); p.x -= p.v; p.y += Math.sin(p.x / 40) * .8; if (p.x < 0) { p.x = w; p.y = Math.random() * h; } });
        }
        if (!still) raf = requestAnimationFrame(frame);
      };
      frame();
    }
  };
})(window.TP = window.TP || {});
