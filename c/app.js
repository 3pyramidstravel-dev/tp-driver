/* ==========================================================================
   The customer's page — opened from his link (…/c/#TOKEN), no sign-in.
   Shows only his own trip: the company card of the driver (photo, name,
   code — and the car for airport trips), where the car is, the time left,
   then "العربية وصلت وجاهزة" on top of everything with sound until "تمام".
   He can say "مش راكب النهارده / بكره", allow notifications, and rate the ride.

   The token never leaves this page and the staff who sent it: the car's
   side lives in track/{sha256(token)} (+ live/{…} for its place while it
   comes), his own answers in ans/{token} — the cloud alarm copies them to
   the driver within a minute. So nobody else can answer in his name.
   ========================================================================== */
(function (TP) {
  'use strict';
  const { esc } = TP, O = TP.ops, FL = TP.flight, I = TP.i18n;
  // the guest page never signs in; only a browser already signed in to the Control Tower loads sign-in (management-only car details)
  let signedHere = false; try { signedHere = Object.keys(localStorage).some(k => k.indexOf('firebase:authUser:') === 0); } catch (e) { /* private mode */ }
  TP.fb.noAuth = !signedHere;

  const KEY = 'tp-c-token';
  let token = decodeURIComponent((location.hash || '').slice(1)).replace(/[^A-Za-z0-9]/g, '');
  const VIEW = new URLSearchParams(location.search).get('v') === '1';
  if (token) TP.store.set(KEY, token); else token = TP.store.get(KEY, '');
  const st = { h: '', doc: undefined, live: null, ans: undefined, card: null, cardFor: '', photo: null, info: null, rateStars: 0, rateNote: '',
    popKey: '', map: null, mapFail: false, busy: false, soundOk: false, sign: null, meet: null, meetPhoto: {}, lang: TP.store.get('tp-c-lang-' + token, '') };
  /* ---------- the guest's language: chosen by the staff for this trip, or by him on the page ---------- */
  // (agreed) guests on trips / airport work read English even when Arabic was left on the trip; fixed lines stay Arabic
  // (agreed) trips / airport work: no Arabic at all for the guest — even an Arabic choice saved on this phone reads English
  const lang = () => { const d = st.doc, l = I.ok(st.lang) ? st.lang : (d && I.ok(d.lang) ? d.lang : 'ar'); return d && d.kind === 'mission' && l === 'ar' ? 'en' : l; };
  function routeHtml(d) {
    const a = placeName(d.fromName, d.fromNameEn), b = d.toName ? placeName(d.toName, d.toNameEn) : '';
    if (lang() === 'ar') return `<bdi>${esc(a)}</bdi>${b ? ' ← <bdi>' + esc(b) + '</bdi>' : ''}`;
    if (a && b) return `<bdi>${esc(a)}</bdi> → <bdi>${esc(b)}</bdi>`;
    return a ? 'From ' + esc(a) : b ? 'To ' + esc(b) : '';
  }
  const placeName = (ar, en) => lang() === 'ar' ? (ar || '') : ((en && !/[\u0600-\u06FF]/.test(en) ? en : '') || (TP.placeEn && TP.placeEn(String(ar || '').replace(/[٠-٩]/g, x => '٠١٢٣٤٥٦٧٨٩'.indexOf(x)))) || '');
  const t = (k, v) => I.t(lang(), k, v);
  // new wording saved in "تعديل التطبيق" shows at once
  window.addEventListener('tp-texts', () => { try { render(); } catch (e) { /* next update redraws */ } });
  function applyLang() {
    const L = I.info(lang());
    document.documentElement.lang = L.id; document.documentElement.dir = L.dir;
    const f = TP.$('#cFoot'); if (f) f.textContent = 'Three Pyramids Travel · ' + t('onlyYou');
  }
  const timeOf = (day, hhmm) => { if (!hhmm) return ''; if (lang() === 'ar') return O.hm12(hhmm); const ms = O.cairoMs(day, hhmm); return ms ? I.fmtTime(lang(), ms) : hhmm; };
  const dayOf = day => lang() === 'ar' ? TP.fmtDay(day + 'T12:00:00') : I.fmtDay(lang(), Date.parse(day + 'T10:00:00Z'));

  const today = () => TP.dayKey(TP.now());
  const main = () => TP.$('#main');
  /** A line link is for every day: only today's status counts (an evening past midnight still shows). A trip link is for that trip only. */
  const isToday = d => !!d && (d.kind === 'mission' || d.day === today() || (d.day === O.addDays(today(), -1) && ['evening', 'picked', 'dropped'].includes(d.st) && O.hourOf(TP.now()) < 5));
  const status = d => (d && isToday(d) ? d.st : 'idle') || 'idle';
  /** His own answers: what he just pressed (ans/) wins over the copy on the link. */
  const mine = () => Object.assign({}, st.doc || {}, st.ans || {});
  const skipOn = day => O.skipsOn(mine(), day);

  /* ---------- sound until "تمام" (phones allow sound only after a tap on the page) ---------- */
  let audio = null, ringTimer = null;
  function unlockSound() {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); st.soundOk = true; } catch (e) { /* no sound */ }
  }
  // any tap unlocks the sound; the hint button just goes (no full redraw here — it would swallow the tap's click)
  document.addEventListener('pointerdown', () => { unlockSound(); if (st.soundOk) { const b = TP.$('#sOn'); if (b) setTimeout(() => b.remove(), 400); } }, { passive: true });
  function beep() {
    try {
      if (audio) for (let i = 0; i < 3; i++) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.3; o.type = 'sine'; o.frequency.value = i % 2 ? 880 : 660; g.gain.value = 0.18; o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.22); }
    } catch (e) { /* no sound */ }
    try { navigator.vibrate && navigator.vibrate([400, 150, 400]); } catch (e) { /* no vibration */ }
  }
  const ring = on => { if (on && !ringTimer) { beep(); ringTimer = setInterval(beep, 2500); } if (!on && ringTimer) { clearInterval(ringTimer); ringTimer = null; } };

  /* ---------- the driver's company card ---------- */
  async function loadCard(pid) {
    if (!pid || st.cardFor === pid) return;
    st.cardFor = pid; st.card = null; st.photo = null;
    try {
      st.card = await TP.fb.get('cards/' + pid);
      if (st.card && st.card.hasPhoto) { const p = await TP.fb.get('cardPhotos/' + pid); st.photo = p && p.photo; }
    } catch (e) { console.warn('card', e); }
    render();
  }
  function cardHtml(d) {
    const c = st.card; if (!c) return '';
    const car = d.kind === 'mission' && d.type === 'airport' && c.car;
    return `<div class="c-badge"><div class="c-ph">${st.photo ? `<img src="${esc(st.photo)}" alt="">` : TP.icon('user', 40)}</div>
      <div class="c-who"><span class="caps">${esc(t('card'))}</span><b>${esc(c.name || '')}</b>${c.code ? `<span class="tag gold">${esc(t('code', { n: c.code }))}</span>` : ''}
      ${car ? `<div class="small">${esc([car.model, car.color].filter(Boolean).join(' — '))}${car.plate ? ` · <b>${esc(car.plate)}</b>` : ''}</div>` : ''}</div></div>`;
  }

  /* ---------- map (free OpenStreetMap, only while the car comes) ---------- */
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (st.leaflet) return st.leaflet;
    st.leaflet = new Promise((res, rej) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
      s.onload = () => res(window.L); s.onerror = () => rej(new Error('leaflet')); document.head.appendChild(s);
      setTimeout(() => rej(new Error('timeout')), 15000);
    });
    st.leaflet.catch(() => { st.mapFail = true; });
    return st.leaflet;
  }
  // the car seen from above (company colours) and the customer's pin
  // (20 Dec) a real top view of our black Mercedes V-Class, front at the top (it turns with the drive)
  const CAR_SVG = '<div class="c-carwrap"><div class="c-halo"></div><div class="c-car"><img src="car-white.png?v=1" alt="" width="21" height="41" draggable="false"></div></div>';
  const PIN_SVG = '<svg viewBox="0 0 34 44" width="34" height="44" aria-hidden="true"><path d="M17 43s14-14.6 14-25.5A14 14 0 0 0 3 17.5C3 28.4 17 43 17 43z" fill="#c3853c" stroke="#fff" stroke-width="2"/><circle cx="17" cy="17.5" r="5.5" fill="#5e1e15"/></svg>';
  const bearing = (a, b) => { const r = Math.PI / 180, y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r), x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r); return (Math.atan2(y, x) / r + 360) % 360; };
  /** the real road from the car to the target (free OSRM, at most once a minute); falls back to the dashed line */
  function roadRoute(pos) {
    const mp = st.map; if (!mp || !mp.road || !mp.target || TP.now() - mp.road.at < 60000) return;
    mp.road.at = TP.now();
    fetch(`https://router.project-osrm.org/route/v1/driving/${pos.lng},${pos.lat};${mp.target.lng},${mp.target.lat}?overview=full&geometries=geojson`)
      .then(r => r.json()).then(j => {
        const c = j && j.routes && j.routes[0] && j.routes[0].geometry && j.routes[0].geometry.coordinates;
        if (!c || !c.length || st.map !== mp) return;
        const pts = c.map(p => [p[1], p[0]]);
        mp.road.under.setLatLngs(pts); mp.road.over.setLatLngs(pts); mp.routed = true;
        if (mp.line) { mp.m.removeLayer(mp.line); mp.line = null; }
      }).catch(() => {});
  }
  /** glide the car to its new place (no jumps) and turn it the way it is driving */
  function moveCar(pos) {
    const mp = st.map, from = mp.at;
    // (25 Dec) the car stays on the road: a reading that jumps impossibly far is skipped, small shakes are smoothed,
    // and a parked car does not wander (GPS drifts several metres near buildings and bridges)
    const raw = { lat: Number(pos.lat), lng: Number(pos.lng) }, kmhIn = Number(pos.kmh) || 0, acc = Number(pos.acc) || 0;
    if (!isFinite(raw.lat) || !isFinite(raw.lng)) return;
    if (mp.rawAt && O.dist) {
      const d = O.dist(mp.rawAt, raw), sec = Math.max(1, ((pos.at || TP.now()) - (mp.rawT || 0)) / 1000);
      if (acc > 60 && d < 80) return;                       // a poor reading near where it already is
      if (d / sec * 3.6 > 170 && d < 3000) return;          // an impossible jump — keep the car where it is
      if (kmhIn < 4 && d < 18) return;                      // parked: ignore the drift
    }
    mp.rawAt = raw; mp.rawT = pos.at || TP.now();
    const to = raw, gapMs = mp.lastMove ? Math.min(3500, Math.max(900, Date.now() - mp.lastMove)) : 1500; mp.lastMove = Date.now();
    const far = Math.abs(to.lat - from.lat) + Math.abs(to.lng - from.lng);
    // (20 Dec) turn the car only on a real move (GPS jitter made it face backwards); the phone's own heading wins when it is driving
    const kmh = Number(pos.kmh) || 0, hd = Number(pos.hd);
    // (25 Dec) the car faces where it really goes: the road travelled (15 m or more) first; the phone's compass only
    // while driving and only when it is a real value (it sent 0 / -1 when unknown, so the car showed sideways)
    const hdOk = kmh >= 15 && pos.hd !== undefined && pos.hd !== null && isFinite(hd) && hd > 0 && hd < 360;
    if (!mp.turnAt) mp.turnAt = from;
    const moved = O.dist ? O.dist(mp.turnAt, to) : 0;
    if (moved >= 15 || (hdOk && mp.deg === undefined)) {
      mp.deg = moved >= 15 ? bearing(mp.turnAt, to) : hd; mp.turnAt = to;
      const ic = mp.car.getElement && mp.car.getElement(), body = ic && ic.querySelector('.c-car');
      if (body) body.style.transform = 'rotate(' + mp.deg + 'deg)';
    }
    cancelAnimationFrame(mp.anim);
    const t0 = performance.now(), dur = far > 0.05 ? 0 : gapMs;   // a big jump (first fix, GPS reset): place it at once
    const step = now => {
      const k = dur ? Math.min(1, (now - t0) / dur) : 1, e = k;
      const cur = { lat: from.lat + (to.lat - from.lat) * e, lng: from.lng + (to.lng - from.lng) * e };
      mp.car.setLatLng([cur.lat, cur.lng]); mp.at = cur;
      if (mp.m && !(mp.userAt && Date.now() - mp.userAt < 20000)) { try { mp.m.setView([cur.lat, cur.lng], mp.m.getZoom(), { animate: false }); } catch (x) { /* map gone */ } }
      if (mp.line && mp.target && !mp.routed) mp.line.setLatLngs([[cur.lat, cur.lng], [mp.target.lat, mp.target.lng]]);
      if (k < 1) mp.anim = requestAnimationFrame(step);
      else follow(mp, cur);
    };
    mp.anim = requestAnimationFrame(step);
  }
  /** the camera follows the car like Uber; if the viewer moves the map himself, it waits 20 s, then follows again */
  function follow(mp, cur) {
    if (!mp || !mp.m || (mp.userAt && Date.now() - mp.userAt < 20000)) return;
    // (20 Dec) keep the car in the middle all the time — the viewer never has to look for it
    try { mp.m.panTo([cur.lat, cur.lng], { animate: true, duration: 0.8 }); } catch (e) { /* map gone */ }
  }
  // (20 Dec) management only: tap the car → speed, time on the road, last update (guests never see this).
  // The viewer counts as management when this browser is signed in to the Control Tower as active staff.
  TP.fb.load && TP.fb.configured && TP.fb.configured() && TP.fb.load().then(() => TP.fb.onAuth && TP.fb.onAuth(u => { st.staff = false; if (u && !u.isAnonymous) TP.fb.get('devices/' + u.uid).then(dv => { st.staff = !!(dv && dv.kind === 'staff' && dv.active === true); }).catch(() => {}); })).catch(() => {});
  function staffInfo() {
    if (!st.staff || !st.doc) return '';
    const d = st.doc, tm = d.times || {}, p = (st.rt && st.rt.day === d.day && st.rt) || (st.live && st.live.pos) || null;
    const kmh = p && isFinite(Number(p.kmh)) ? Math.round(Number(p.kmh)) : null, since = tm.near || d.stAt || 0;
    const mins = since ? Math.max(0, Math.round((TP.now() - since) / 60000)) : null, ago = p && p.at ? Math.max(0, Math.round((TP.now() - p.at) / 1000)) : null;
    const rows = [['الكابتن', (st.card && st.card.name) || '—'], ['السرعة', kmh === null ? '—' : kmh + ' كم/س' + (kmh > 120 ? ' ⚠️' : '')], ['الحالة', kmh !== null && kmh >= 5 ? 'متحركة' : 'واقفة'], ['مدة الرحلة', mins === null ? '—' : (mins >= 60 ? Math.floor(mins / 60) + ' س ' : '') + (mins % 60) + ' د'], ['آخر تحديث', ago === null ? '—' : ago < 60 ? 'من ' + ago + ' ث' : 'من ' + Math.round(ago / 60) + ' د']];
    return `<div dir="rtl" style="font:600 13px Cairo,sans-serif;line-height:1.9;min-width:170px"><b style="color:#9c7f4a">للإدارة فقط</b>${rows.map(r => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:#6b6760">${esc(r[0])}</span><b>${esc(r[1])}</b></div>`).join('')}</div>`;
  }
  // (20 Dec) even when the car stands still or the viewer dragged the map 20 s ago, bring the car back into view
  setInterval(() => { const mp = st.map; if (!mp || !mp.m || !mp.at || (mp.userAt && Date.now() - mp.userAt < 20000)) return; try { const b = mp.m.getBounds && mp.m.getBounds(); if (!b || !b.pad || !b.pad(-0.2).contains([mp.at.lat, mp.at.lng])) mp.m.panTo([mp.at.lat, mp.at.lng], { animate: true, duration: 0.8 }); } catch (e) { /* map gone */ } }, 5000);
  /* ---------- Google Maps with live traffic (when a key is set); same car, glide and follow as the free map ---------- */
  let gLoad = null;
  function loadGoogle() {
    if (window.google && google.maps && google.maps.Map) return Promise.resolve(google.maps);
    gLoad = gLoad || new Promise((ok, no) => {
      window.__tpG = () => ok(google.maps);
      const sc = document.createElement('script');
      sc.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(window.TP_GMAPS_KEY) + '&v=weekly&loading=async&callback=__tpG';
      sc.async = true; sc.onerror = () => no(new Error('gmaps')); document.head.appendChild(sc);
      setTimeout(() => no(new Error('gmaps-timeout')), 15000);
    });
    return gLoad;
  }
  async function drawGoogle(d, pos, s, target) {
    let el = TP.$('#cMap');
    const G = await loadGoogle();
    el = TP.$('#cMap'); if (!el) return;
    if (st.map && st.map.el !== el) { el.replaceWith(st.map.el); el = st.map.el; }
    if (!st.map) {
      const map = new G.Map(el, { center: { lat: pos.lat, lng: pos.lng }, zoom: 15, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false });
      new G.TrafficLayer().setMap(map);
      // the car: an HTML overlay so it keeps the same look and turns with the road
      class Car extends G.OverlayView {
        constructor(p) { super(); this.p = p; this.div = document.createElement('div'); this.div.className = 'c-mk'; this.div.style.cssText = 'position:absolute;width:58px;height:58px;transform:translate(-50%,-50%);z-index:9'; this.div.innerHTML = CAR_SVG; }
        onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.div); }
        draw() { const pt = this.getProjection() && this.getProjection().fromLatLngToDivPixel(new G.LatLng(this.p[0], this.p[1])); if (pt) { this.div.style.left = pt.x + 'px'; this.div.style.top = pt.y + 'px'; } }
        onRemove() { this.div.remove(); }
        setLatLng(p) { this.p = p; this.draw(); }
        getElement() { return this.div; }
      }
      const car = new Car([pos.lat, pos.lng]); car.setMap(map);
      const poly = o => { const l = new G.Polyline(Object.assign({ map, path: [] }, o)); l.setLatLngs = a => l.setPath(a.map(x => ({ lat: x[0], lng: x[1] }))); return l; };
      const me = target ? new G.Marker({ map, position: { lat: target.lat, lng: target.lng }, icon: { url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(PIN_SVG.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')), scaledSize: new G.Size(34, 44), anchor: new G.Point(17, 42) } }) : null;
      const line = target ? poly({ strokeColor: '#7a1f22', strokeOpacity: .55, strokeWeight: 3 }) : null;
      if (line) line.setLatLngs([[pos.lat, pos.lng], [target.lat, target.lng]]);
      const road = target ? { under: poly({ strokeColor: '#ffffff', strokeOpacity: .95, strokeWeight: 10, zIndex: 1 }), over: poly({ strokeColor: '#1a73e8', strokeOpacity: 1, strokeWeight: 6, zIndex: 2 }), at: 0 } : null;
      // a small adapter so moveCar / roadRoute / follow work unchanged
      const m = {
        g: map,
        getBounds: () => ({ pad: k => ({ contains: p => { const b = map.getBounds(); if (!b) return true; const ne = b.getNorthEast(), sw = b.getSouthWest(), dy = (ne.lat() - sw.lat()) * -k, dx = (ne.lng() - sw.lng()) * -k; return p[0] < ne.lat() - dy && p[0] > sw.lat() + dy && p[1] < ne.lng() - dx && p[1] > sw.lng() + dx; } }) }),
        panTo: p => map.panTo({ lat: p[0], lng: p[1] }),
        removeLayer: x => x && x.setMap && x.setMap(null),
        remove: () => { car.setMap(null); },
        invalidateSize: () => {}
      };
      st.map = { el, m, fitted: false, car, me, line, road, target, s, at: { lat: pos.lat, lng: pos.lng }, deg: 0, anim: 0 };
      map.addListener('dragstart', () => { st.map && (st.map.userAt = Date.now()); });
      if (target) { const b = new G.LatLngBounds(); b.extend({ lat: pos.lat, lng: pos.lng }); b.extend({ lat: target.lat, lng: target.lng }); map.fitBounds(b, 48); }
      st.map.fitted = true;
    }
    moveCar(pos);
    roadRoute(pos);
  }
  async function drawMap(d, pos, s) {
    let el = TP.$('#cMap'); if (!el || !pos) return;
    const target = s === 'picked' ? (d.kind === 'line' ? (d.factoryLoc || null) : (d.toLoc || null)) : (d.kind === 'line' ? d.pointLoc : d.fromLoc);
    if (st.map && st.map.s !== s) { try { st.map.m.remove(); } catch (e) { /* gone */ } st.map = null; }
    if (window.TP_GMAPS_KEY && !st.gFail) { try { return await drawGoogle(d, pos, s, target); } catch (e) { st.gFail = true; } }
    try {
      const L = await loadLeaflet();
      el = TP.$('#cMap'); if (!el) return;
      // keep the same map between screen refreshes (no flicker, no reload of the tiles)
      if (st.map && st.map.el !== el) { el.replaceWith(st.map.el); el = st.map.el; st.map.m.invalidateSize(); }
      if (!st.map) {
        const m = L.map(el, { zoomControl: false, attributionControl: true }); try { m.attributionControl.setPrefix(false); } catch (e) { /* old Leaflet */ }
        // Google-like street map (Esri, free, no key); if its tiles fail on a phone, switch to OpenStreetMap
        const osm = () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
        let fails = 0;
        const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri · © OpenStreetMap' });
        if (!window.TP_TOMTOM_KEY) esri.addTo(m);
        esri.on('tileerror', () => { if (++fails === 3) { m.removeLayer(esri); osm().addTo(m); } });
        // live traffic (TomTom, free, no card) over the map when a key is set — green / orange / red on the roads
        if (window.TP_TOMTOM_KEY) {
          // sharp (retina) TomTom street map + a real satellite view the viewer can switch to; live traffic on both
          const K = encodeURIComponent(window.TP_TOMTOM_KEY), hi = (window.devicePixelRatio || 1) > 1;
          const street = L.tileLayer('https://api.tomtom.com/map/1/tile/basic/night/{z}/{x}/{y}.png?tileSize=512&key=' + K, { tileSize: (window.devicePixelRatio || 1) > 1.5 ? 256 : 512, zoomOffset: (window.devicePixelRatio || 1) > 1.5 ? 0 : -1, maxZoom: 20, detectRetina: false, attribution: '© TomTom' }).addTo(m);
          const sat = L.layerGroup([
            L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri' }),
            L.tileLayer('https://api.tomtom.com/map/1/tile/labels/main/{z}/{x}/{y}.png?tileSize=512&key=' + K, { tileSize: 512, zoomOffset: -1, maxZoom: 20, zIndex: 4 })
          ]);
          L.tileLayer('https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?thickness=12&tileSize=512&key=' + K, { tileSize: 512, zoomOffset: -1, maxZoom: 20, maxNativeZoom: 18, opacity: .9, zIndex: 5 }).addTo(m);
          L.control.layers({ '🗺️ Map': street, '🛰️ Satellite': sat }, null, { position: 'topright', collapsed: false }).addTo(m);
          void hi;
        }
        const car = L.marker([pos.lat, pos.lng], { icon: L.divIcon({ className: 'c-mk', html: CAR_SVG, iconSize: [44, 44], iconAnchor: [22, 22] }), keyboard: false, zIndexOffset: 1000 }).addTo(m);
        car.on('click', () => { const h = staffInfo(); if (h) car.bindPopup(h, { className: 'c-staffpop', closeButton: true, autoPan: false }).openPopup(); });
        const me = target ? L.marker([target.lat, target.lng], { icon: L.divIcon({ className: 'c-mk', html: PIN_SVG, iconSize: [34, 44], iconAnchor: [17, 42] }), keyboard: false }).addTo(m) : null;
        const line = target ? L.polyline([[pos.lat, pos.lng], [target.lat, target.lng]], { color: '#e8c56b', weight: 3, opacity: .6, dashArray: '2 8', lineCap: 'round' }).addTo(m) : null;
        const road = target ? { under: L.polyline([], { color: '#c9a24d', weight: 11, opacity: .28, lineCap: 'round', lineJoin: 'round' }).addTo(m), over: L.polyline([], { color: '#e8c56b', weight: 4.5, opacity: .95, lineCap: 'round', lineJoin: 'round' }).addTo(m), at: 0 } : null;
        st.map = { el, m, fitted: false, car, me, line, road, target, s, at: { lat: pos.lat, lng: pos.lng }, deg: 0, anim: 0 };
        m.on('dragstart', () => { st.map && (st.map.userAt = Date.now()); });
        m.on('zoomstart', e => { if (e && e.originalEvent !== undefined) st.map && (st.map.userAt = Date.now()); });
      }
      moveCar(pos);
      roadRoute(pos);
      // fit once — then only the car moves (the customer may have zoomed)
      if (!st.map.fitted) {
        const pts = [[pos.lat, pos.lng]].concat(target ? [[target.lat, target.lng]] : []);
        if (pts.length > 1) st.map.m.fitBounds(pts, { padding: [36, 36], maxZoom: 16 }); else st.map.m.setView(pts[0], 15);
        st.map.fitted = true;
      }
    } catch (e) { el.hidden = true; }
  }

  /* ---------- writes (only the customer's own answers, at most one every few seconds) ---------- */
  // One write at a time; answers pressed meanwhile are merged into the next one. The rules accept one
  // write every 4 seconds per link, so the gap is counted from when the last write was confirmed.
  let pending = null, waiters = [], timer = null, busyWrite = false, lastOk = 0, retried = false;
  const GAP = 4600;
  function save(patch) {
    pending = Object.assign(pending || {}, patch);
    st.ans = Object.assign({}, st.ans || {}, patch);   // shows at once
    render();
    return new Promise((res, rej) => { waiters.push({ res, rej }); schedule(); });
  }
  function schedule(extra) { if (!timer && !busyWrite && pending) timer = setTimeout(flush, Math.max(0, lastOk + GAP - Date.now()) + (extra || 0)); }
  async function flush() {
    timer = null;
    if (busyWrite || !pending) return;
    const patch = pending, ws = waiters; pending = null; waiters = [];
    busyWrite = true;
    try {
      const data = Object.assign({}, patch, { at: TP.fb.ts(), dirty: true });
      if (st.ansExists) await TP.fb.update('ans/' + token, data);
      else { await TP.fb.set('ans/' + token, Object.assign({ h: st.h }, data), true); st.ansExists = true; }
      lastOk = Date.now(); retried = false;
      ws.forEach(w => w.res());
    } catch (e) {
      console.warn(e);
      if (!retried) {   // too soon after another write (or another phone of his): once more, a bit later
        retried = true; pending = Object.assign({}, patch, pending || {}); waiters = ws.concat(waiters); lastOk = Date.now();
      } else { retried = false; TP.toast(TP.errorText(e), 'warn'); ws.forEach(w => w.rej(e)); }
    } finally { busyWrite = false; }
    schedule();
  }
  async function ack() {
    const d = st.doc; if (!d) return;
    ring(false); st.popKey = d.day + ':' + d.seq;
    TP.$('#pop').hidden = true;
    await save({ ack: { seq: Number(d.seq) || 0, at: TP.now() } }).catch(() => {});
  }
  async function setSkip(day, on) {
    if (on && !(await TP.confirm('مش هتركب؟', day === today() ? 'هنبلّغ السواق إنك مش راكب النهارده، والمصنع هيعرف.' : 'هنبلّغ السواق إنك مش راكب بكره.', 'أيوه، مش راكب'))) return;   // lines only: their customers speak Arabic
    // one entry per day (today and tomorrow stay apart); old days drop off
    const keep = O.addDays(today(), -1), skips = {};
    Object.entries(mine().skips || {}).forEach(([k, v]) => { if (k >= keep && k !== day) skips[k] = v; });
    if (on) skips[day] = TP.now();
    await save({ skips }).then(() => TP.toast(on ? 'تمام — اتبلّغ ✓' : 'تمام — العربية هتعدي عليك ✓')).catch(() => {});
  }
  async function enablePush() {
    if (st.busy) return; st.busy = true;
    try {
      const t = await TP.fb.pushToken(true).catch(() => null);
      if (!t) { TP.toast(tx('pushFail'), 'warn', 15000); return; }   // long enough to follow the steps
      if (mine().fcm !== t) await save({ fcm: t, fcmAt: TP.now() });
      TP.toast(tx('pushOk'));
    } finally { st.busy = false; render(); }
  }
  async function airportSay(k) { await save({ cust: Object.assign({}, mine().cust || {}, { [k]: TP.now() }) }).then(() => TP.toast(tx('told'))).catch(() => {}); }
  async function rate() {
    const d = st.doc, stars = st.rateStars;
    if (!stars) return TP.toast(tx('pickStars'));
    // the cloud alarm files it for this ride's driver (once a day, only for a ride that happened)
    const note = st.rateNote.trim().slice(0, 300);
    await save({ rate: { day: d.day, stars, note }, rateDay: d.day }).then(() => { TP.toast(tx('rateThanks')); mailRating(d, stars, note); if (stars === 5) st.askGoogle = true; }).catch(() => {});
  }
  const tx = (k, v) => t(k, v);

  /* ---------- screen ---------- */
  const EMO = { near: '🚗', arrived: '✅', picked: '🛣️', dropped: '🏁', evening: '🚗', done: '🌟', skip: '📝', noshow: '⌛', cancelled: '✖' };
  const TEXT = new Proxy({}, { get: (o, k) => EMO[k] ? [t('st_' + k), EMO[k]] : undefined });
  /** (20 Dec) every step of the trip with its time, ✓ when done; on the road: the time it arrives (from the car's place and speed) */
  function stepsHtml(d, s, lv, view) {
    if (d.kind !== 'mission' || !isToday(d) || ['cancelled', 'noshow'].includes(s)) return '';
    const ar = lang() === 'ar', tm = d.times || {}, ORDER = ['idle', 'near', 'arrived', 'picked', 'dropped', 'done'], at = ORDER.indexOf(s === 'evening' ? 'dropped' : s);
    const hhmm = ms => ms ? (ar ? TP.fmtTime ? TP.fmtTime(ms) : I.fmtTime('en', ms) : I.fmtTime(lang(), ms)) : '';
    const f = d.flight, air = d.type === 'airport' && f && f.dir === 'arr', landAt = f && FL.when(f), landed = air && landAt && (/(arriv|land)/i.test(f.status || '') || TP.now() >= landAt);
    const L = ar ? { conf: 'السواق اتأكد', land: 'الطيارة نزلت', lands: 'الطيارة هتنزل', near: 'السواق في الطريق ليك', wait: air ? 'السواق مستنيك باليافطة باسمك' : 'السواق وصل ومستنيك', pick: 'ركبت العربية', way: 'في الطريق', arr: 'هتوصل', done: 'وصلت بالسلامة' }
      : view ? { conf: 'Driver confirmed', land: 'Flight landed', lands: 'Flight lands', near: 'Driver on the way to the guest', wait: air ? "Driver waiting with the guest's name sign" : 'Driver has arrived', pick: 'Guest picked up', way: 'On the way' + (d.toName ? ' to the destination' : ''), arr: 'Arriving', done: 'Arrived safely' }
      : { conf: 'Driver confirmed', land: 'Flight landed', lands: 'Flight lands', near: 'Driver on the way to you', wait: air ? 'Driver waiting with your name sign' : 'Driver has arrived', pick: 'Picked up', way: 'On the way' + (d.toName ? ' to your destination' : ''), arr: 'Arriving', done: 'Arrived safely' };
    let eta = '';
    if (s === 'picked' && lv && lv.pos && d.toLoc && O.etaMin) { const m = O.etaMin(lv.pos, d.toLoc, { speedKmh: lv.pos.kmh }); if (m !== null) eta = hhmm(TP.now() + m * 60000); }
    const rows = [];
    if (d.driverId) rows.push(['ok', L.conf, '']);
    if (air && landAt) rows.push([landed ? 'ok' : 'next', landed ? L.land : L.lands, hhmm(landAt)]);
    rows.push([at > 1 ? 'ok' : at === 1 ? 'now' : 'next', L.near, hhmm(tm.near)]);
    rows.push([at > 2 ? 'ok' : at === 2 ? 'now' : 'next', L.wait, hhmm(tm.arrived)]);
    rows.push([at > 3 ? 'ok' : 'next', L.pick, hhmm(tm.picked)]);
    rows.push([at === 3 ? 'now' : at > 3 ? 'ok' : 'next', L.way, at === 3 && eta ? L.arr + ' ' + eta : '']);
    rows.push([at >= 4 ? 'ok' : 'next', L.done, hhmm(tm.dropped || tm.done)]);
    return `<ol class="c-steps">${rows.map(([k, txt, time]) => `<li class="c-step ${k}"><span class="c-dot">${k === 'ok' ? '✓' : k === 'now' ? '●' : '○'}</span><span class="c-txt">${esc(txt)}</span><span class="c-time">${esc(time)}</span></li>`).join('')}</ol>`;
  }
  function etaText(lv) {
    if (!lv || !lv.eta) return '';
    const min = Math.max(0, Math.ceil((lv.eta - TP.now()) / 60000));
    const old = lv.pos && TP.now() - lv.pos.at > 3 * 60000 ? `<small class="muted">${esc(t('updated', { n: Math.round((TP.now() - lv.pos.at) / 60000) }))}</small>` : '';
    return `<div class="c-eta"><span>${esc(t('eta'))}</span><b>${esc(min <= 1 ? t('min1') : t('mins', { n: min }))}</b>${old}</div>`;
  }
  function flightHtml(f) {
    if (!f || !f.no) return '';
    const w = FL.when(f), L = lang();
    return `<div class="c-flight">✈ <b dir="ltr">${esc(f.no)}</b>${f.other ? ` · ${esc(t(f.dir === 'arr' ? 'from' : 'to'))} ${esc(f.other)}` : ''}${w ? ` · ${esc(t(f.dir === 'arr' ? 'landing' : 'takeoff'))} <b>${esc(L === 'ar' ? TP.fmtTime(w) : I.fmtTime(L, w))}</b>` : ''}${f.terminal ? ` · ${esc(t('terminal'))} <b>${esc(f.terminal)}</b>` : ''}${f.status ? ` · ${esc(L === 'ar' ? FL.statusName(f.status) : I.flightStatus(L, f.status))}` : ''}${f.status ? `<small style="display:block;opacity:.6;font-size:11px">${esc(t('flightData'))}</small>` : ''}</div>`;
  }
  /** Delays the guest should hear about (the driver knows and waits; a departure's pickup moved). */
  function delayHtml(d) {
    const f = d.flight; if (!f || !(Number(f.delayMin) >= 15) || ['done', 'cancelled', 'dropped', 'picked'].includes(status(d))) return '';
    const msg = f.dir === 'arr' ? t('delayed', { n: f.delayMin }) : t('delayedDep', { t: timeOf(d.day, d.time) });
    return `<div class="banner warn c-delay">${TP.icon('clock')}<span>${esc(msg)}</span></div>`;
  }
  /** Where to meet the driver at this terminal (written once per terminal by the company), and the sign photo. */
  const meetKey = f => { if (!f) return ''; const ap = String(f.airport || '').toUpperCase() || (/sphinx|سفنكس/i.test(f.airportName || '') ? 'SPX' : /cairo|القاهرة/i.test(f.airportName || '') ? 'CAI' : ''); if (ap === 'SPX') return 'SPX'; const n = String(f.terminal || '').match(/\d/); return ap === 'CAI' && n ? 'CAI-' + n[0] : ''; };
  function meetHtml(d) {
    const f = d.flight; if (!f || f.dir !== 'arr' || !['idle', 'near', 'arrived'].includes(status(d))) return '';
    let h = '';
    if (st.sign && st.sign.photo && st.sign.missionId === d.missionId && isToday(d)) h += `<div class="c-sign"><img src="${esc(st.sign.photo)}" alt=""><b>${esc(t('signWait'))}</b></div>`;
    const k = meetKey(f), m = k && st.meet && st.meet[k];
    if (m && (m.text || st.meetPhoto[k])) h += `<div class="c-meet"><span class="caps">${esc(t('meet'))}</span>${st.meetPhoto[k] ? `<img src="${esc(st.meetPhoto[k])}" alt="">` : ''}${m.text ? `<p dir="ltr">${esc(m.text)}</p>` : ''}</div>`;
    if (k && st.meet && st.meet[k] && st.meet[k].hasPhoto && st.meetPhoto[k] === undefined) { st.meetPhoto[k] = null; TP.fb.get('public/meetPhoto_' + k).then(p => { st.meetPhoto[k] = p && p.photo; render(); }).catch(() => {}); }
    return h;
  }
  function render() {
    const d = st.doc, m = main();
    applyLang();
    if (!token) {
      document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr';
      { const f = TP.$('#cFoot'); if (f) f.textContent = 'Three Pyramids Travel · This link is private to you — please do not share it'; }
      m.innerHTML = `<section class="glass card c-card c-nolink" dir="ltr">${GUIDE_SVG}<div><span class="caps">Your private trip page</span><h1>Please open your trip link from WhatsApp</h1><p class="c-sub">Your personal link is in the message from Three Pyramids Travel. Tap it once, and this phone will open your trip directly next time.</p></div>${waTeamBtn()}</section>`;
      return;
    }
    if (d === undefined) return;
    if (d === null) { m.innerHTML = `<section class="glass card c-card"><h1>${esc(t('linkDead'))}</h1><p class="muted">${esc(t('linkDead2'))}</p>${opsBtn()}</section>`; return; }
    const s = status(d), me = mine();
    // "Vehicle Tracking" (?v=1): a view-only English page for anyone the trip's owner passes it to — map and status, no numbers or buttons
    if (VIEW) {
      document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; document.title = 'Vehicle Tracking — Three Pyramids Travel';
      { const f = TP.$('#cFoot'); if (f) f.textContent = 'Three Pyramids Travel · Premium Chauffeur & Executive Travel'; }
      let lv0 = st.live && st.live.day === d.day ? st.live : null;
      if (st.rt && st.rt.day === d.day && (!lv0 || !lv0.pos || st.rt.at > (lv0.pos.at || 0))) lv0 = Object.assign({}, lv0 || { day: d.day }, { pos: { lat: st.rt.lat, lng: st.rt.lng, at: st.rt.at, hd: st.rt.hd, kmh: st.rt.kmh } });
      const ST = { idle: ['🕒', 'Trip scheduled'], near: ['🚗', 'The car is on its way'], arrived: ['📍', 'The car has arrived'], picked: ['🛣️', 'On the road'], dropped: ['✅', 'Arrived safely'], done: ['✅', 'Trip completed'], evening: ['✅', 'Arrived safely'], cancelled: ['—', 'Trip cancelled'], noshow: ['—', 'Trip closed'] }[s] || ['🚗', 'Trip'];
      const live = ['idle', 'near', 'arrived', 'picked'].includes(s) && isToday(d) && lv0 && lv0.pos;
      const ago = live ? Math.max(0, Math.round((TP.now() - lv0.pos.at) / 60000)) : 0;
      let v = `<section class="glass card c-card" dir="ltr" style="text-align:left"><div class="c-hello">Vehicle Tracking</div><p class="muted small" style="margin:-4px 0 10px">Shared by your guest — Three Pyramids Travel</p>`;
      v += `<div class="c-state c-${esc(s)}"><span class="c-ico">${ST[0]}</span><span>${esc(ST[1])}</span></div>`;
      if (live && !st.mapFail) v += `<p class="muted small" style="text-align:center">${ago >= 3 ? '⏳ Weak signal — last known position' : '● Live'} · updated ${ago < 1 ? 'just now' : ago + ' min ago'}${TP.cairoTemp && TP.cairoTemp() ? ' · Cairo ' + esc(TP.cairoTemp()) : ''}</p><div class="c-map" id="cMap"></div>`;
      else if (['idle'].includes(s)) v += '<p class="muted" style="text-align:center">The car will appear here once the captain starts the trip.</p>';
      v += stepsHtml(d, s, lv0, true);   // (20 Dec) the same trip steps for whoever follows the car
      v += '</section>';
      m.innerHTML = v;
      if (live) drawMap(d, lv0.pos, s);
      return;
    }
    // a line customer who said "مش راكب" sees that (the driver's copy arrives within a minute)
    const shown = d.kind === 'line' && s === 'idle' && skipOn(today()) ? 'skip' : s;
    if (d.driverId && isToday(d)) loadCard(d.driverId);
    const name = I.honor(lang(), d.name, d.sex);
    let h = `<section class="glass card c-card">${langPick()}<div class="c-hello">${esc(t('hello', { n: name }))}</div>`;
    if (d.kind === 'line') h += `<div class="c-sub">${esc(d.lineName || '')}${d.factoryName ? ' — ' + esc(d.factoryName) : ''}<br>نقطتك: <b>${esc(d.pointName || '')}</b>${d.morningTime ? ` · العربية بتبدأ الساعة ${esc(O.hm12(d.morningTime))}` : ''}</div>`;
    else h += `<div class="c-sub"><b>${esc(lang() === 'ar' ? (d.title || t('yourRide')) : t('yourRide'))}</b><br>${esc(dayOf(d.day))}${d.time ? ' · ' + esc(timeOf(d.day, d.time)) : ''}<br>${routeHtml(d)}</div>${flightHtml(d.flight)}${delayHtml(d)}`;
    const air = d.kind === 'mission' && d.type === 'airport' && d.flight && d.flight.dir === 'arr';
    if (TEXT[shown] && shown !== 'idle') h += `<div class="c-state s-${shown}"><span class="c-emo">${TEXT[shown][1]}</span><b>${esc(shown === 'arrived' && air ? t('st_arrivedAir') : TEXT[shown][0])}</b></div>`;
    else if (d.kind === 'line') h += `<div class="c-state s-idle"><span class="c-emo">🕐</span><b>${esc(t('st_idleLine'))}</b></div>`;
    let lv = st.live && st.live.day === d.day ? st.live : null;
    if (st.rt && st.rt.day === d.day && (!lv || !lv.pos || st.rt.at > (lv.pos.at || 0))) lv = Object.assign({}, lv || { day: d.day }, { pos: { lat: st.rt.lat, lng: st.rt.lng, at: st.rt.at, hd: st.rt.hd, kmh: st.rt.kmh } });
    if (s === 'near') h += etaText(lv) + (lv && lv.pos && !st.mapFail ? '<div class="c-map" id="cMap"></div>' : '');
    if (['idle', 'arrived', 'picked'].includes(s) && isToday(d) && lv && lv.pos && !st.mapFail) h += `<p class="muted small" style="text-align:center">${lang() === 'ar' ? (TP.now() - lv.pos.at > 180000 ? '⏳ الإشارة ضعيفة عند الكابتن — آخر مكان وصلنا' : '🚗 العربية على الخريطة دلوقتي') + ' · آخر تحديث ' + esc(O.hm12 ? O.hm12(new Date(lv.pos.at).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' })) : '') : (TP.now() - lv.pos.at > 180000 ? '⏳ Weak signal — last known position' : '🚗 Your car on the map now') + ' · updated ' + esc(I.fmtTime(lang(), lv.pos.at))}</p><div class="c-map" id="cMap"></div>`;
    h += stepsHtml(d, s, lv);
    if (d.kind === 'mission') h += meetHtml(d);   // (20 Dec) the map comes first, right under the photo — the meeting point after it
    if (isToday(d) && ['near', 'arrived', 'picked', 'evening'].includes(s)) h += cardHtml(d);
    // sound needs one tap on the page first (phone rule)
    if (!st.soundOk && isToday(d) && ['idle', 'near'].includes(s)) h += `<button type="button" class="btn btn-ghost btn-block c-sound" id="sOn">${esc(t('sound'))}</button>`;
    // the airport arrivals hall: tell the driver where you are
    if (d.kind === 'mission' && d.type === 'airport' && d.flight && d.flight.dir === 'arr' && ['near', 'arrived'].includes(s)) {
      const c = me.cust || {};
      h += `<div class="c-acts">${c.landed ? `<span class="st st-ok">${esc(t('landedOk'))}</span>` : `<button type="button" class="btn btn-primary btn-lg btn-block" id="aLanded">${esc(t('landed'))}</button>`}
        ${c.out ? `<span class="st st-ok">${esc(t('outOk'))}</span>` : `<button type="button" class="btn ${c.landed ? 'btn-primary' : 'btn-ghost'} btn-lg btn-block" id="aOut">${esc(t('out'))}</button>`}</div>`;
    }
    // "مش راكب": lines only, before the car reached him (today and tomorrow are separate)
    if (d.kind === 'line' && !(isToday(d) && ['arrived', 'picked', 'dropped', 'evening', 'done', 'noshow'].includes(d.st))) {
      const tm = O.addDays(today(), 1);
      h += `<div class="c-acts">${skipOn(today()) ? '<button type="button" class="btn btn-ghost btn-block" id="sUndo">لأ، هركب النهارده</button>'
        : '<button type="button" class="btn btn-ghost btn-block" id="sToday">مش هركب النهارده / أنا أجازة</button>'}
        ${skipOn(tm) ? '<button type="button" class="btn btn-ghost btn-block" id="sUndoT">لأ، هركب بكره</button>' : '<button type="button" class="btn btn-ghost btn-block" id="sTomorrow">مش هركب بكره</button>'}</div>`;
    }
    // rating after the ride (once a day)
    if (isToday(d) && ['dropped', 'evening', 'done'].includes(s) && me.rateDay !== d.day && d.driverId) {
      h += `<div class="c-rate"><b>${esc(t('rateQ'))}</b><div class="stars">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" class="${n <= st.rateStars ? 'on' : ''}" aria-label="${n}">★</button>`).join('')}</div>
        <input class="input" id="rNote" maxlength="300" placeholder="${esc(t('rateNote'))}" value="${esc(st.rateNote)}"><button type="button" class="btn btn-primary btn-block" id="rGo">${esc(t('rateSend'))}</button></div>`;
    } else if (isToday(d) && me.rateDay === d.day) {
      h += `<p class="muted small" style="text-align:center">${esc(t('rateThanks'))}</p>`;
      if (st.askGoogle) h += lang() === 'ar' ? `<div class="c-google"><b>شكرًا على الخمس نجوم!</b><span>ممكن تشارك تجربتك على جوجل؟ مش هتاخد غير 20 ثانية.</span><a class="btn btn-gold btn-block" href="${esc(GOOGLE_REVIEW)}" target="_blank" rel="noopener">قيّمنا على جوجل</a></div>` : `<div class="c-google" dir="ltr"><b>Thank you for the five stars!</b><span>Would you share your experience on Google? It takes 20 seconds.</span><a class="btn btn-gold btn-block" href="${esc(GOOGLE_REVIEW)}" target="_blank" rel="noopener">Review us on Google</a></div>`;
    }
    // notifications
    const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
    if (!me.fcm && perm !== 'unsupported' && !['done', 'cancelled'].includes(s)) h += `<div class="banner warn c-push">${TP.icon('bell')}<span class="grow">${esc(t('pushBanner'))}</span><button type="button" class="btn btn-primary btn-sm" id="pushOn">${esc(t('pushOn'))}</button></div>`;
    else if (perm === 'unsupported' && !['done', 'cancelled'].includes(s)) h += `<p class="muted small">${esc(t('pushNo'))}${/iP(hone|ad)/.test(navigator.userAgent) ? esc(t('pushIos')) : ''}.</p>`;
    const sos = sosBtn(d, s);   // emergency already opens WhatsApp to the company — no second WhatsApp button then
    h += (sos ? '' : waTeamBtn()) + opsBtn() + sos + installHtml() + '</section>';
    // keep the typed note and the focus while the page refreshes
    const focused = document.activeElement && document.activeElement.id;
    m.innerHTML = h;
    TP.hydrateIcons(m);
    if (focused === 'rNote' && TP.$('#rNote')) { const el = TP.$('#rNote'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    const on = (id, fn) => { const el = TP.$('#' + id); if (el) el.onclick = fn; };
    on('sToday', () => setSkip(today(), true)); on('sTomorrow', () => setSkip(O.addDays(today(), 1), true));
    on('sUndo', () => setSkip(today(), false)); on('sUndoT', () => setSkip(O.addDays(today(), 1), false));
    noteTripDay(d.day);
    on('instNo', () => { TP.store.set('tp-c-install-no', 1); render(); });
    on('instGo', async () => { if (installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { /* dismissed */ } installEvt = null; } else TP.toast('Open your browser menu and choose “Add to Home screen”.'); render(); });
    on('pushOn', enablePush); on('rGo', rate); on('sOn', () => { unlockSound(); beep(); render(); });
    on('aLanded', () => airportSay('landed')); on('aOut', () => airportSay('out'));
    const ls = TP.$('#lSel'); if (ls) ls.onchange = () => { st.lang = ls.value; TP.store.set('tp-c-lang-' + token, st.lang); st.map = null; render(); };
    const note = TP.$('#rNote'); if (note) note.oninput = () => { st.rateNote = note.value; };
    TP.$$('[data-star]', m).forEach(b => b.onclick = () => { st.rateStars = Number(b.dataset.star); TP.$$('[data-star]', m).forEach(x => x.classList.toggle('on', Number(x.dataset.star) <= st.rateStars)); });
    if (['idle', 'near', 'arrived', 'picked'].includes(s) && isToday(d) && lv && lv.pos) drawMap(d, lv.pos, s); else if (st.map) { try { st.map.m.remove(); } catch (e) { /* gone */ } st.map = null; }
    popup(d, s);
  }
  const GUIDE_SVG = `<img class="c-guide" src="host.webp?v=1" width="150" height="150" alt="Our guest relations host pointing to WhatsApp">`;
  const OLD_SVG = `<svg class="c-guide" viewBox="0 0 200 200" role="img" aria-label="Our guest relations host pointing to your WhatsApp link"><circle cx="100" cy="100" r="96" fill="#18181b" stroke="#c9a96e" stroke-width="2"/><path d="M60 196c2-40 14-62 40-66s38 26 40 66" fill="#0e0e10" stroke="#c9a96e" stroke-width="2"/><path d="M86 130l14 22 14-22" fill="none" stroke="#c9a96e" stroke-width="2"/><circle cx="100" cy="88" r="24" fill="#e9cfb3"/><path d="M76 86c0-22 12-32 26-32 16 0 26 12 24 34-6-12-14-18-26-18-10 0-18 6-24 16z" fill="#2a1d14"/><path d="M76 86c-4 18 0 34 6 40M124 86c4 18 0 34-6 40" fill="none" stroke="#2a1d14" stroke-width="6" stroke-linecap="round"/><path d="M138 150l26-34" stroke="#e9cfb3" stroke-width="9" stroke-linecap="round"/><path d="M132 160l8-12" stroke="#0e0e10" stroke-width="14" stroke-linecap="round"/><g transform="translate(150 40)"><rect x="0" y="0" width="40" height="40" rx="12" fill="#c9a96e"/><path d="M20 9a11 11 0 0 0-9.5 16.6L9 31l5.6-1.5A11 11 0 1 0 20 9z" fill="none" stroke="#0e0e10" stroke-width="2.4"/></g><path d="M164 112l-4-26" stroke="#c9a96e" stroke-width="2" stroke-dasharray="3 4"/></svg>`;
  const TEAM_PHONE = '01000899003';
  function waTeamBtn() {
    const ph = (st.info && st.info.opsPhone) || TEAM_PHONE;
    const wa = TP.waLink ? TP.waLink(ph, 'Hello Three Pyramids guest team,') : 'https://wa.me/201000899003';
    const ar = st.doc && lang() === 'ar';
    return wa ? `<a class="btn btn-gold btn-block c-wa" href="${esc(wa)}" target="_blank" rel="noopener">${ar ? 'كلّم فريق خدمة الضيوف على واتساب' : 'WhatsApp our guest team'}</a>` : '';
  }
  const GOOGLE_REVIEW = 'https://search.google.com/local/writereview?placeid=ChIJqXN6ji4H-BQR3wA5PvzFEiY';
  /** Every rating also reaches management by email (free relay; first message asks the inbox owner to confirm once). */
  function mailRating(d, stars, note) {
    try {
      const low = stars <= 3, drv = (st.card && st.card.name) || '';
      const body = { _subject: (low ? '⚠️ Low rating ' : '⭐ New rating ') + stars + '/5 — ' + (d.fromName || '') + ' → ' + (d.toName || ''), _template: 'table', _captcha: 'false',
        Stars: stars + ' / 5', Comment: note || '—', Captain: drv || '—', Route: (d.fromName || '') + ' → ' + (d.toName || ''), Date: d.day || '', Client: d.factoryName || d.lineName || '—', Type: d.kind || '' };
      fetch('https://formsubmit.co/ajax/ahmedsamir@3pyramidstravel.com', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
    } catch (e) { /* the rating is saved anyway */ }
  }
  /** After the 3rd trip day on this phone, invite frequent clients to add the app to their home screen. */
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  function tripDays() { const days = TP.store.get('tp-c-days', []) || []; return Array.isArray(days) ? days : []; }
  function noteTripDay(day) { if (!day) return; const days = tripDays(); if (!days.includes(day)) { days.push(day); TP.store.set('tp-c-days', days.slice(-30)); } }
  function installHtml() {
    const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    if (standalone || tripDays().length < 3 || TP.store.get('tp-c-install-no', 0)) return '';
    const ios = /iP(hone|ad)/.test(navigator.userAgent);
    if (lang() === 'ar') return `<div class="c-install"><b>بتستخدم خدمتنا كتير؟</b><span>ضيف ثري بيراميدز على موبايلك وافتح كل رحلة بضغطة واحدة.</span>${ios ? '<small>اضغط مشاركة، وبعدين "إضافة إلى الشاشة الرئيسية".</small>' : '<button type="button" class="btn btn-gold btn-sm" id="instGo">ضيفه على الموبايل</button>'}<button type="button" class="link c-install-x" id="instNo">مش دلوقتي</button></div>`;
    return `<div class="c-install" dir="ltr"><b>Using our service often?</b><span>Add Three Pyramids to your phone and open every trip in one tap.</span>${ios ? '<small>Tap Share, then “Add to Home Screen”.</small>' : '<button type="button" class="btn btn-gold btn-sm" id="instGo">Add to phone</button>'}<button type="button" class="link c-install-x" id="instNo">Not now</button></div>`;
  }
  function opsBtn() {
    const ph = st.info && st.info.opsPhone;
    return ph ? `<a class="btn btn-ghost btn-block c-ops" href="${esc(TP.telLink(ph))}">${TP.icon('phone', 18)}${esc(t('call'))}</a>` : '';
  }
  /** Emergency: a WhatsApp message to the company in the guest's language, with his name and flight. */
  function sosBtn(d, s) {
    const ph = st.info && st.info.opsPhone;
    if (!ph || d.kind !== 'mission' || ['done', 'cancelled'].includes(s)) return '';
    const f = d.flight && d.flight.no ? t('flightTag', { f: d.flight.no }) : '';
    const wa = TP.waLink(ph, t('emergencyMsg', { n: d.name || '', f }));
    return wa ? `<a class="btn btn-danger btn-block c-sos" id="sosWa" href="${esc(wa)}" target="_blank" rel="noopener">${esc(t('emergency'))}</a>` : '';
  }
  function langPick() {
    return `<label class="c-lang">${TP.icon('grid', 15)}<select id="lSel" aria-label="${esc(t('lang'))}">${I.LANGS.filter(l => !(st.doc && st.doc.kind === 'mission' && l.id === 'ar')).map(l => `<option value="${l.id}" ${l.id === lang() ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>`;
  }
  /** "العربية وصلت وجاهزة" — over everything, with sound, until "تمام". */
  function popup(d, s) {
    const pop = TP.$('#pop'), me = mine();
    const need = isToday(d) && ['arrived', 'evening'].includes(s) && !(me.ack && me.ack.seq === d.seq) && st.popKey !== d.day + ':' + d.seq;
    if (!need) { pop.hidden = true; ring(false); return; }
    const air = d.kind === 'mission' && d.type === 'airport' && d.flight && d.flight.dir === 'arr';
    const title = s === 'evening' ? (lang() === 'ar' ? 'العربية مستنياك قدام المصنع' : t('st_evening')) : air ? t('st_arrivedAir') : t('st_arrived');
    if (pop.hidden || pop.dataset.key !== d.day + ':' + d.seq) {
      pop.dataset.key = d.day + ':' + d.seq;
      pop.innerHTML = `<div class="c-pop-card"><div class="c-pop-car">🚗</div><h2>${esc(title)}</h2>
        ${air && d.flight.terminal ? `<p>${esc(t('withSign', { t: d.flight.terminal }))}</p>` : d.kind === 'line' && s === 'arrived' ? `<p>عند <b>${esc(d.pointName || '')}</b></p>` : ''}
        ${air && st.sign && st.sign.photo ? `<img class="c-pop-sign" src="${esc(st.sign.photo)}" alt="">` : ''}
        <div id="popCard"></div><button type="button" class="btn btn-gold btn-lg btn-block" id="popOk">${esc(t('okComing'))}</button></div>`;
      pop.hidden = false;
      TP.$('#popOk', pop).onclick = ack;
    }
    const pc = TP.$('#popCard', pop), ch = cardHtml(d);   // the card may arrive after the message
    if (pc && pc.dataset.v !== ch) { pc.innerHTML = ch; pc.dataset.v = ch; TP.hydrateIcons(pc); }
    ring(true);
  }

  /** Added to the home screen, the app must still open this customer's own link. */
  function personalManifest() {
    try {
      const base = new URL('./', location.href).href, icon = new URL('../shared/icon-192.png', location.href).href;
      const man = { name: 'Three Pyramids — عربيتك', short_name: 'عربيتك', lang: 'ar', dir: 'rtl', start_url: base + '#' + token, scope: base, display: 'standalone',
        background_color: '#0e0e10', theme_color: '#0e0e10', icons: [{ src: icon, sizes: '192x192', type: 'image/png', purpose: 'any' }] };
      const link = document.querySelector('link[rel="manifest"]');
      if (link) link.href = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: 'application/manifest+json' }));
    } catch (e) { /* the plain manifest stays */ }
  }

  /* ---------- start ---------- */
  if (!token) { render(); return; }
  document.body.classList.add('c-has-trip');
  if (!TP.fb.configured()) { main().innerHTML = '<section class="glass card c-card"><p>الخدمة مش متظبطة.</p></section>'; return; }
  personalManifest();
  Promise.all([TP.fb.load(), TP.sha256(token)]).then(([, h]) => {
    st.h = h;
    TP.fb.onDoc('track/' + h, d => { st.doc = d; render(); }, e => { console.warn(e); st.doc = null; render(); });
    // a phone that slept with the page open can keep an old picture — coming back after a minute reloads it fresh
    let hidAt = 0;
    document.addEventListener('visibilitychange', () => { if (document.hidden) hidAt = Date.now(); else if (hidAt && Date.now() - hidAt > 60000) location.reload(); });
    setInterval(() => { if (!document.hidden && st.doc) render(); }, 60000);
    // the smooth stream (every 2 s): move the car straight away, no full page refresh
    TP.fb.rtOn('pos/' + h, v => {
      st.rt = v && isFinite(v.lat) && isFinite(v.lng) ? v : null;
      const sNow = st.doc && status(st.doc);
      if (!st.rt || !st.doc || st.rt.day !== st.doc.day || !['idle', 'near', 'arrived', 'picked'].includes(sNow)) return;
      if (st.map && TP.$('#cMap')) { moveCar(st.rt); roadRoute(st.rt); } else render();
    }, () => {});
    TP.fb.onDoc('live/' + h, d => { st.live = d; if (st.doc && ['idle', 'near', 'arrived', 'picked'].includes(status(st.doc))) render(); }, () => {});
    TP.fb.onDoc('ans/' + token, a => { st.ansExists = !!a; if (!pending) { st.ans = a || null; render(); } }, () => { st.ans = null; });
    TP.fb.get('public/info').then(i => { st.info = i; render(); }).catch(() => {});
    // guests at the airport: the photo of the driver's sign, and where to meet him at this terminal
    TP.fb.onDoc('signs/' + h, d => { st.sign = d; render(); }, () => {});
    TP.fb.get('public/meet').then(m => { st.meet = m || {}; render(); }).catch(() => { st.meet = {}; });
    // notifications already allowed on this phone → keep the token fresh
    if ('Notification' in window && Notification.permission === 'granted') setTimeout(() => { TP.fb.pushToken(false).then(t => { if (t && st.doc && mine().fcm !== t) save({ fcm: t, fcmAt: TP.now() }).catch(() => {}); }).catch(() => {}); }, 1500);
  }).catch(e => { console.error(e); main().innerHTML = `<section class="glass card c-card"><h1>${esc(t('noNet'))}</h1><p class="muted">${esc(t('noNet2'))}</p></section>`; });
  document.addEventListener('tp:push', () => render());
  setInterval(() => { if (st.doc && ['idle', 'near', 'arrived', 'picked'].includes(status(st.doc))) render(); }, 20000);   // the time left counts down
  window.addEventListener('hashchange', () => location.reload());
})(window.TP = window.TP || {});
