/* ==========================================================================
   كشف الرادارات (24 Dec) — an optional full-screen driving view the captain opens
   from the bottom bar during a trip. 3D satellite map that follows his GPS, his speed,
   and spoken warnings (Karim's natural voice) ahead of:
     • speed cameras and bumps — OpenStreetMap (free), refreshed as he moves
     • accidents, jams and closed roads — TomTom traffic incidents (our key)
     • reports from our own captains — roadReports (one tap, seen by all for 3 h)
   It changes nothing in the trip steps or the tracking; closing it returns to the app.
   ========================================================================== */
(function (TP) {
  'use strict';
  const ML_JS = 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.js';
  const ML_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.css';
  const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const KIND = {
    cam: { ic: '📡', n: 'رادار', near: 500, again: 200 },
    bump: { ic: '⚠️', n: 'مطب', near: 200 },
    jam: { ic: '🚗', n: 'زحمة', near: 1500 },
    crash: { ic: '💥', n: 'حادثة', near: 1500 },
    closed: { ic: '⛔', n: 'طريق مقفول', near: 1500 },
    police: { ic: '👮', n: 'لجنة', near: 600 }
  };
  let S = null;   // the open screen's state

  const loadCss = h => new Promise(r => { if (document.querySelector(`link[href="${h}"]`)) return r(); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.onload = r; l.onerror = r; document.head.appendChild(l); });
  const loadJs = s => new Promise((r, j) => { if (window.maplibregl) return r(); const e = document.createElement('script'); e.src = s; e.onload = r; e.onerror = j; document.head.appendChild(e); });
  const R = Math.PI / 180;
  const dist = (a, b) => { const dLa = (b[1] - a[1]) * R, dLo = (b[0] - a[0]) * R, x = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin(dLo / 2) ** 2; return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); };
  const brg = (a, b) => { const y = Math.sin((b[0] - a[0]) * R) * Math.cos(b[1] * R), x = Math.cos(a[1] * R) * Math.sin(b[1] * R) - Math.sin(a[1] * R) * Math.cos(b[1] * R) * Math.cos((b[0] - a[0]) * R); return (Math.atan2(y, x) / R + 360) % 360; };
  const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const words = m => m >= 1000 ? `${Math.round(m / 100) / 10} كيلو`.replace('.0 ', ' ') : `${Math.round(m / 50) * 50} متر`;

  function say(text) {
    chime();
    setTimeout(() => { try { TP.voice && TP.voice.speak ? TP.voice.speak(text, { urgent: true }) : null; } catch (e) { /* */ } }, 600);
  }
  function chime() {
    try {
      const a = S.actx || (S.actx = new (window.AudioContext || window.webkitAudioContext)());
      [[880, 0], [1320, .18]].forEach(([f, t]) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(.0001, a.currentTime + t); g.gain.exponentialRampToValueAtTime(.45, a.currentTime + t + .02); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + t + .3); o.connect(g).connect(a.destination); o.start(a.currentTime + t); o.stop(a.currentTime + t + .32); });
    } catch (e) { /* */ }
  }

  /* ---------- data ---------- */
  async function loadOsm(p) {
    const r = 0.15, bb = [p[1] - r, p[0] - r, p[1] + r, p[0] + r].join(',');
    const q = `[out:json][timeout:20];(node["highway"="speed_camera"](${bb});node["enforcement"="maxspeed"](${bb});node["traffic_calming"](${bb}););out;`;
    try {
      const d = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q) }).then(x => x.json());
      S.osm = (d.elements || []).map(e => ({ id: 'o' + e.id, k: e.tags && e.tags.traffic_calming ? 'bump' : 'cam', p: [e.lon, e.lat], lim: Number(((e.tags || {}).maxspeed || '').replace(/\D/g, '')) || null }));
      S.osmAt = p;
    } catch (e) { /* offline: keep what we had */ }
  }
  async function loadTraffic(p) {
    const key = window.TP_TOMTOM_KEY; if (!key) return;
    const r = 0.12, bb = [p[0] - r, p[1] - r, p[0] + r, p[1] + r].join(',');
    const f = '{incidents{type,geometry{type,coordinates},properties{iconCategory,delay}}}';
    try {
      const d = await fetch(`https://api.tomtom.com/traffic/services/5/incidentDetails?key=${key}&bbox=${bb}&fields=${encodeURIComponent(f)}&language=ar&timeValidityFilter=present`).then(x => x.json());
      S.tt = (d.incidents || []).map((x, i) => {
        const c = x.geometry.type === 'Point' ? x.geometry.coordinates : x.geometry.coordinates[0], cat = x.properties.iconCategory;
        return { id: 't' + i + c.join(), k: cat === 1 ? 'crash' : cat === 6 ? 'jam' : cat === 8 || cat === 7 ? 'closed' : null, p: c, delay: Math.round((x.properties.delay || 0) / 60) };
      }).filter(x => x.k);
    } catch (e) { /* */ }
  }
  function watchReports() {
    if (!TP.fb || !TP.fb.onCol) return;
    try {
      S.unsubRep = TP.fb.onCol('roadReports', { where: [['at', '>', TP.now() - 3 * 3600000]] }, list => { S.rep = (list || []).map(r => ({ id: 'r' + r.id, k: r.kind, p: [r.lng, r.lat], by: r.name })); }, () => {});
    } catch (e) { /* */ }
  }

  /* ---------- the screen ---------- */
  function html() {
    return `<div id="rdMap" style="position:absolute;inset:0"></div>
      <div style="position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(0,0,0,.55) 0%,rgba(0,0,0,0) 28%,rgba(0,0,0,0) 60%,rgba(0,0,0,.8) 100%)"></div>
      <div id="rdAlert" style="position:absolute;top:calc(12px + env(safe-area-inset-top));right:12px;left:12px;display:none;align-items:center;gap:14px;padding:12px 16px;border-radius:18px;background:linear-gradient(135deg,#d7261e,#8e1410);box-shadow:0 10px 30px rgba(215,38,30,.45)"></div>
      <div id="rdNext" style="position:absolute;top:calc(96px + env(safe-area-inset-top));right:12px;display:flex;flex-direction:column;gap:6px"></div>
      <div id="rdWait" style="position:absolute;top:45%;left:0;right:0;text-align:center;font-size:15px;opacity:.85">بيحدد مكانك…</div>
      <div style="position:absolute;left:50%;top:75%;transform:translate(-50%,-60%);width:0;height:0;border-left:20px solid transparent;border-right:20px solid transparent;border-bottom:46px solid #fff;filter:drop-shadow(0 0 14px rgba(201,162,77,.95)) drop-shadow(0 6px 6px rgba(0,0,0,.6))"></div>
      <div id="rdLim" style="position:absolute;bottom:136px;right:146px;width:62px;height:62px;border-radius:50%;background:#fff;border:7px solid #e0261d;color:#111;display:none;align-items:center;justify-content:center;font-size:22px;font-weight:800"></div>
      <div id="rdSpd" style="position:absolute;bottom:112px;right:16px;width:118px;height:118px;border-radius:50%;background:radial-gradient(circle at 50% 35%,#2b2b30,#0c0c0e);border:3px solid #c9a24d;box-shadow:0 0 0 6px rgba(201,162,77,.18);display:flex;flex-direction:column;align-items:center;justify-content:center"><div id="rdV" style="font-size:44px;font-weight:800;line-height:1">0</div><small style="font-size:12px;opacity:.7">كم/س</small></div>
      <div style="position:absolute;bottom:0;right:0;left:0;padding:12px 12px calc(16px + env(safe-area-inset-bottom));display:grid;grid-template-columns:2fr 1fr;gap:10px">
        <button type="button" id="rdRep" style="font:inherit;font-size:16px;font-weight:700;border:0;border-radius:16px;padding:15px;background:linear-gradient(135deg,#e8c56b,#b88a2c);color:#2a1214">بلّغ: رادار · مطب · حادثة</button>
        <button type="button" id="rdClose" style="font:inherit;font-size:16px;font-weight:700;border:0;border-radius:16px;padding:15px;background:rgba(255,255,255,.16);color:#fff">قفل</button></div>`;
  }

  function hazards() { return [].concat(S.osm || [], S.tt || [], S.rep || []); }

  function tick() {
    if (!S || !S.pos) return;
    const p = S.pos, hd = S.heading, ahead = [];
    hazards().forEach(h => {
      const d = dist(p, h.p); if (d > 10000) return;
      // ahead of him (within ±40° of where he drives), or very close when we don't know his heading yet
      if (hd !== null && angDiff(brg(p, h.p), hd) > 40 && d > 60) return;
      ahead.push(Object.assign({ d }, h));
    });
    ahead.sort((a, b) => a.d - b.d);
    // spoken warnings — each hazard at its distance, once (a camera again at 200 m if he is still over the limit)
    ahead.forEach(h => {
      const K = KIND[h.k]; if (!K) return;
      if (h.d <= K.near && !S.said[h.id]) {
        S.said[h.id] = 1;
        const lim = h.lim ? ` سرعة ${h.lim}` : '';
        say(h.k === 'cam' ? `انتبه يا كابتن… رادار${lim}، بعد ${words(h.d)}. هدّي السرعة.`
          : h.k === 'bump' ? `انتبه… مطب، بعد ${words(h.d)}. هدّي.`
          : h.k === 'jam' ? `زحمة قدامك، بعد ${words(h.d)}.${h.delay ? ` الطريق هياخد ${h.delay} دقايق زيادة.` : ''}`
          : h.k === 'crash' ? `حادثة على الطريق، بعد ${words(h.d)}. خلّي بالك.`
          : h.k === 'closed' ? `الطريق مقفول قدامك، بعد ${words(h.d)}.`
          : `لجنة على الطريق، بعد ${words(h.d)}.`);
      } else if (h.k === 'cam' && K.again && h.d <= K.again && !S.said[h.id + 'b'] && h.lim && S.speed > h.lim) {
        S.said[h.id + 'b'] = 1; say(`سرعتك أعلى من المسموح. المسموح ${h.lim}.`);
      }
    });
    const first = ahead.find(h => KIND[h.k] && h.d <= 2000), box = document.getElementById('rdAlert');
    if (box) {
      if (first) {
        const K = KIND[first.k];
        box.style.display = 'flex';
        box.style.background = first.k === 'cam' || first.k === 'crash' || first.k === 'closed' ? 'linear-gradient(135deg,#d7261e,#8e1410)' : 'linear-gradient(135deg,#e39a1c,#9a5a06)';
        box.innerHTML = `<div style="width:52px;height:52px;border-radius:14px;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center;font-size:28px">${K.ic}</div><div style="font-size:34px;font-weight:800;line-height:1">${first.d >= 1000 ? (Math.round(first.d / 100) / 10) + '<small style="font-size:14px"> كم</small>' : Math.round(first.d / 10) * 10 + '<small style="font-size:14px"> م</small>'}</div><div><b style="display:block;font-size:17px">${K.n}${first.lim ? ' ' + first.lim : ''}</b><span style="font-size:13px;opacity:.9">${first.by ? 'بلاغ من كابتن' : first.k === 'cam' ? 'هدّي السرعة' : 'خلّي بالك'}</span></div>`;
      } else box.style.display = 'none';
    }
    const nx = document.getElementById('rdNext');
    if (nx) nx.innerHTML = ahead.filter(h => KIND[h.k] && h !== first).slice(0, 3).map(h => `<div style="background:rgba(15,15,18,.8);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:6px 12px;font-size:13px">${KIND[h.k].ic} <span style="color:#f2c14e">${KIND[h.k].n}</span> بعد ${h.d >= 1000 ? (Math.round(h.d / 100) / 10) + ' كم' : Math.round(h.d / 10) * 10 + ' م'}</div>`).join('');
    const lim = first && first.k === 'cam' && first.lim, L = document.getElementById('rdLim');
    if (L) { L.style.display = lim ? 'flex' : 'none'; L.textContent = lim || ''; }
    const spd = document.getElementById('rdSpd'); if (spd) spd.style.borderColor = lim && S.speed > lim ? '#e0261d' : '#c9a24d';
  }

  function onPos(g) {
    const p = [g.coords.longitude, g.coords.latitude], prev = S.pos;
    S.speed = g.coords.speed !== null && g.coords.speed >= 0 ? Math.round(g.coords.speed * 3.6) : (S.speed || 0);
    if (g.coords.heading !== null && !Number.isNaN(g.coords.heading) && S.speed > 5) S.heading = g.coords.heading;
    else if (prev && dist(prev, p) > 15) S.heading = brg(prev, p);
    S.pos = p;
    const v = document.getElementById('rdV'); if (v) v.textContent = S.speed;
    const w = document.getElementById('rdWait'); if (w) w.remove();
    if (S.map) S.map.easeTo({ center: p, bearing: S.heading || S.map.getBearing(), duration: 900, easing: t => t });
    if (!S.osmAt || dist(S.osmAt, p) > 8000) loadOsm(p);
    if (!S.ttAt || TP.now() - S.ttAt > 3 * 60000) { S.ttAt = TP.now(); loadTraffic(p); }
    tick();
  }

  function report() {
    const btn = k => `<button type="button" class="btn" data-rk="${k}" style="font-size:18px;padding:16px">${KIND[k].ic} ${KIND[k].n}</button>`;
    TP.openModal('بلّغ عن حاجة على الطريق', `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${['cam', 'bump', 'crash', 'jam', 'police', 'closed'].map(btn).join('')}</div><p class="muted small" style="margin-top:8px">البلاغ بيظهر لكل الكباتن 3 ساعات.</p>`, null, { noSave: true });
    TP.$$('#tp-modal [data-rk]').forEach(b => b.onclick = async () => {
      if (!S || !S.pos) { TP.toast('لسه بيحدد مكانك', 'warn'); return; }
      const me = (TP.session && TP.session.person) || {};
      try {
        await TP.fb.add('roadReports', { kind: b.dataset.rk, lat: S.pos[1], lng: S.pos[0], at: TP.now(), by: (me && me.id) || '', name: (me && me.name) || '' });
        TP.toast('البلاغ وصل لكل الكباتن ✓'); TP.closeModal && TP.closeModal();
      } catch (e) { TP.toast('البلاغ ماوصلش — جرّب تاني', 'warn'); }
    });
  }

  function close() {
    if (!S) return;
    try { navigator.geolocation.clearWatch(S.watch); } catch (e) { /* */ }
    try { S.unsubRep && S.unsubRep(); } catch (e) { /* */ }
    clearInterval(S.int);
    try { S.wake && S.wake.release(); } catch (e) { /* */ }
    try { S.map && S.map.remove(); } catch (e) { /* */ }
    S.el.remove(); S = null;
  }

  TP.radar = {
    async open() {
      if (S) return;
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;inset:0;z-index:9000;background:#000;color:#fff;font-family:inherit;direction:rtl;overflow:hidden';
      el.innerHTML = html(); document.body.appendChild(el);
      S = { el, said: {}, heading: null, speed: 0, osm: [], tt: [], rep: [] };
      el.querySelector('#rdClose').onclick = close;
      el.querySelector('#rdRep').onclick = report;
      try { S.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* the screen may dim — fine */ }
      watchReports();
      S.watch = navigator.geolocation.watchPosition(onPos, () => { const w = document.getElementById('rdWait'); if (w) w.textContent = 'شغّل الموقع (GPS) علشان الرادار يشتغل'; }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
      S.int = setInterval(tick, 2000);
      try {
        await Promise.all([loadCss(ML_CSS), loadJs(ML_JS)]);
        if (!S) return;
        const map = S.map = new window.maplibregl.Map({
          container: 'rdMap', interactive: false, attributionControl: { compact: true }, pitch: 68, zoom: 16.4, center: S.pos || [31.74, 30.29],
          style: { version: 8, sources: { sat: { type: 'raster', tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: 'Esri' }, ofm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
            layers: [{ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-saturation': -0.25, 'raster-brightness-max': 0.75, 'raster-contrast': 0.15 } }] }
        });
        map.setPadding({ top: innerHeight * 0.5, bottom: 0, left: 0, right: 0 });
        map.on('load', () => {
          try {
            map.addLayer({ id: 'bld', type: 'fill-extrusion', source: 'ofm', 'source-layer': 'building', minzoom: 14, paint: { 'fill-extrusion-color': '#d9c9a8', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12], 'fill-extrusion-opacity': 0.85 } });
            map.addLayer({ id: 'roadGlow', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: ['in', 'class', 'motorway', 'trunk', 'primary'], paint: { 'line-color': '#ffd76a', 'line-width': 5, 'line-opacity': 0.55, 'line-blur': 2 } });
          } catch (e) { /* buildings are a bonus */ }
        });
      } catch (e) {
        const w = document.getElementById('rdWait'); if (w) w.textContent = 'الخريطة مش فاتحة (النت ضعيف) — التنبيهات الصوتية شغالة';
      }
    },
    close
  };
})(window.TP = window.TP || {});
