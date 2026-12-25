/* ==========================================================================
   متابعة الرحلات (20 Dec) — every car on today's trips on one live map.
   Tap a car: captain, guest, route, speed, status, time on the road, last update.
   Positions come from the captains' trackers (the same live point the guest sees).
   ========================================================================== */
(function (TP) {
  'use strict';
  const { esc } = TP;
  const st = { list: [], unsub: null, pos: {}, rt: {}, people: {}, map: null, marks: {}, fitted: false, devs: [], unsubD: null, dmarks: {}, follow: null };
  const SKIP = ['cancelled', 'done'];

  // (25 Dec) "العربيات دلوقتي": every captain's last place (his phone every 2 min, the tracker every 10 min)
  function subDevs() {
    if (st.unsubD) return;
    st.unsubD = TP.fb.onCol('devices', { where: [['active', '==', true]] }, l => {
      st.devs = l.filter(d => d.personId && d.loc && isFinite(d.loc.lat) && TP.now() - (d.loc.at || 0) < 24 * 3600000);
      st.devs.forEach(d => { if (st.people[d.personId] === undefined) { st.people[d.personId] = null; TP.fb.get('people/' + d.personId).then(p => { st.people[d.personId] = p || {}; draw(); }).catch(() => {}); } });
      draw();
    }, () => {});
  }
  function sub() {
    subDevs();
    if (st.unsub) return;
    st.unsub = TP.fb.onCol('missions', { where: [['day', '==', TP.dayKey()]] }, l => {
      st.list = l.filter(m => !SKIP.includes(m.status) && (m.customers || []).some(c => c.h));
      st.list.forEach(m => {
        const h = (m.customers.find(c => c.h) || {}).h;
        if (h && !st.rt[h] && TP.fb.rtOn) st.rt[h] = TP.fb.rtOn('pos/' + h, v => { st.pos[h] = v || null; draw(); }, () => {});
        if (m.driverId && st.people[m.driverId] === undefined) { st.people[m.driverId] = null; TP.fb.get('people/' + m.driverId).then(p => { st.people[m.driverId] = p || {}; draw(); }).catch(() => {}); }
      });
      draw();   // update the map and list in place (a full re-render would rebuild the map)
    }, e => { console.warn('live', e && e.code); });
  }
  function leaflet() {
    if (window.L) return Promise.resolve();
    return new Promise((ok, no) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s);
    });
  }
  const brg = (a, b) => { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r); return (Math.atan2(y, x) / r + 360) % 360; };
  const hOf = m => (m.customers.find(c => c.h) || {}).h;
  function info(m) {
    const p = st.pos[hOf(m)], dr = st.people[m.driverId] || {}, c = m.customers[0] || {};
    const kmh = p && isFinite(Number(p.kmh)) ? Math.round(Number(p.kmh)) : null;
    const ago = p && p.at ? Math.max(0, Math.round((TP.now() - p.at) / 1000)) : null;
    const start = (m.events && m.events.start && m.events.start.at) || null, mins = start ? Math.round((TP.now() - start) / 60000) : null;
    const rows = [['الكابتن', (dr.code ? dr.code + ' · ' : '') + (dr.name || '—')], ['الضيف', c.name || '—'], ['من', (m.from && m.from.name) || '—'], ['إلى', (m.to && m.to.name) || '—'],
      ['السرعة', kmh === null ? '—' : kmh + ' كم/س' + (kmh > 120 ? ' ⚠️' : '')], ['الحالة', kmh !== null && kmh >= 5 ? 'متحركة' : 'واقفة'],
      ['مدة الرحلة', mins === null ? '—' : (mins >= 60 ? Math.floor(mins / 60) + ' س ' : '') + (mins % 60) + ' د'], ['آخر تحديث', ago === null ? '—' : ago < 60 ? 'من ' + ago + ' ث' : 'من ' + Math.round(ago / 60) + ' د'],
      ['الموبايل', dr.phone ? `<a href="${esc(TP.telLink ? TP.telLink(dr.phone) : 'tel:' + dr.phone)}">${esc(dr.phone)}</a>` : '—']];
    return `<div dir="rtl" style="font:600 13px Cairo,sans-serif;line-height:1.9;min-width:200px">${rows.map(r => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:#6b6760">${esc(r[0])}</span><b>${r[0] === 'الموبايل' ? r[1] : esc(r[1])}</b></div>`).join('')}</div>`;
  }
  function devInfo(pid) {
    const ds = st.devs.filter(d => d.personId === pid).sort((a, b) => b.loc.at - a.loc.at), d = ds[0]; if (!d) return '';
    const pr = st.people[pid] || {}, v = TP.q && TP.q.vehicle ? TP.q.vehicle(pr.vehicleId) || {} : {}, ago = Math.round((TP.now() - d.loc.at) / 60000);
    const trip = st.list.find(m => m.driverId === pid);
    const rows = [['الكابتن', (pr.code ? pr.code + ' · ' : '') + (pr.name || '—')], ['العربية', [v.model, v.plate].filter(Boolean).join(' — ') || '—'],
      ['السرعة', (d.loc.sp || 0) + ' كم/س'], ['الحالة', (d.loc.sp || 0) >= 8 && ago < 15 ? 'ماشية' : 'واقفة'], ['آخر تحديث', ago < 1 ? 'دلوقتي' : ago < 60 ? 'من ' + ago + ' د' : 'من ' + Math.round(ago / 60) + ' س'],
      ['المصدر', d.loc.src === 'tracker' ? 'برنامج التتبع' : 'تطبيق السواق'], ['مشوار النهارده', trip ? ((trip.from && trip.from.name) || '') + ' ← ' + ((trip.to && trip.to.name) || '') : 'مفيش'],
      ['الموبايل', pr.phone ? `<a href="${esc('tel:' + pr.phone)}">${esc(pr.phone)}</a>` : '—']];
    return `<div dir="rtl" style="font:600 13px Cairo,sans-serif;line-height:1.9;min-width:210px">${rows.map(r => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:#6b6760">${esc(r[0])}</span><span>${r[0] === 'الموبايل' ? r[1] : esc(r[1])}</span></div>`).join('')}</div>`;
  }
  function draw() {
    const L = window.L; if (!L || !st.map) return;
    const pts = [];
    st.list.forEach(m => {
      const h = hOf(m), p = st.pos[h];
      if (!p || !isFinite(p.lat)) return;   // (25 Dec) a missing point keeps the car where it was — it no longer vanishes
      pts.push([p.lat, p.lng]);
      // (25 Dec) facing: the road travelled (≥15 m) first, the phone's compass only when real and driving, else keep the last
      const old = st.marks[m.id], prev = old ? old._at : null, hdv = Number(p.hd), kmhv = Number(p.kmh) || 0;
      let deg = old && old._deg !== undefined ? old._deg : 0;
      if (prev && TP.ops && TP.ops.dist && TP.ops.dist({ lat: prev[0], lng: prev[1] }, { lat: p.lat, lng: p.lng }) >= 15) deg = brg(prev, [p.lat, p.lng]);
      else if (kmhv >= 15 && isFinite(hdv) && hdv > 0 && hdv < 360 && (!old || old._deg === undefined)) deg = hdv;
      if (old) { if (!prev || deg !== old._deg) { old._deg = deg; } if (!prev || TP.ops.dist({ lat: prev[0], lng: prev[1] }, { lat: p.lat, lng: p.lng }) >= 15) old._at = [p.lat, p.lng]; }
      const html = `<div style="position:relative;width:44px;height:44px"><div style="position:absolute;inset:-8px;border-radius:50%;background:radial-gradient(circle,rgba(201,162,77,.55),rgba(201,162,77,0) 70%)"></div><div data-rot style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;transform:rotate(${deg}deg);transition:transform .8s"><img src="../c/car-white.png?v=1" width="21" height="41" alt="" style="filter:drop-shadow(0 3px 4px rgba(0,0,0,.6))"></div></div>`;
      let mk = st.marks[m.id];
      if (!mk) { mk = st.marks[m.id] = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html, iconSize: [44, 44], iconAnchor: [22, 22] }) }).addTo(st.map); mk.bindPopup(() => info(m)); mk.on('click', () => { st.follow = m.id; }); mk._p = p.at; mk._t = Date.now(); mk._at = [p.lat, p.lng]; mk._deg = deg; }
      else {
        // (25 Dec) glide to the new point over the time between updates (no jumps), turn the car in place (no icon reload)
        const el = mk.getElement && mk.getElement(), rot = el && el.querySelector('[data-rot]');
        if (rot) rot.style.transform = 'rotate(' + deg + 'deg)';
        if (mk._p === p.at) { if (mk.isPopupOpen()) mk.setPopupContent(info(m)); return; }
        const from = mk.getLatLng(), to = L.latLng(p.lat, p.lng), dur = mk._t ? Math.min(3500, Math.max(900, Date.now() - mk._t)) : 1200, t0 = performance.now();
        mk._p = p.at; mk._t = Date.now(); cancelAnimationFrame(mk._a);
        const step = now => { const k = Math.min(1, (now - t0) / dur), c = L.latLng(from.lat + (to.lat - from.lat) * k, from.lng + (to.lng - from.lng) * k);
          mk.setLatLng(c); if (st.follow === m.id && st.map) st.map.setView(c, st.map.getZoom(), { animate: false });
          if (k < 1) mk._a = requestAnimationFrame(step); };
        mk._a = requestAnimationFrame(step);
        if (mk.isPopupOpen()) mk.setPopupContent(info(m));
      }
    });
    const onTrip = new Set(st.list.filter(m => { const p = st.pos[hOf(m)]; return p && p.at && TP.now() - p.at < 180000; }).map(m => m.driverId));
    const best = {};
    st.devs.forEach(d => { if (!best[d.personId] || d.loc.at > best[d.personId].loc.at) best[d.personId] = d; });
    Object.keys(st.dmarks).forEach(pid => { if (!best[pid] || onTrip.has(pid)) { st.map.removeLayer(st.dmarks[pid]); delete st.dmarks[pid]; } });
    Object.values(best).forEach(d => {
      if (onTrip.has(d.personId)) return;
      const pr = st.people[d.personId] || {}, age = TP.now() - d.loc.at, moving = (d.loc.sp || 0) >= 8 && age < 15 * 60000;
      const col = moving ? '#1f9d55' : age < 30 * 60000 ? '#c9a24d' : '#8a8a8a';
      pts.push([d.loc.lat, d.loc.lng]);
      const html = `<div style="display:flex;flex-direction:column;align-items:center"><div style="width:34px;height:34px;border-radius:50%;background:${col};border:2px solid #e8c56b;box-shadow:0 0 12px rgba(201,162,77,.6);display:flex;align-items:center;justify-content:center;font-size:15px">🚗</div><div style="margin-top:3px;background:rgba(18,16,14,.9);border:1px solid rgba(201,162,77,.5);border-radius:8px;padding:0 6px;font:700 11px Cairo,sans-serif;color:#e8c56b;box-shadow:0 1px 4px rgba(0,0,0,.3);white-space:nowrap">${esc(pr.code || '')} ${esc((pr.name || '').split(' ')[0])}</div></div>`;
      const icon = L.divIcon({ className: '', html, iconSize: [90, 56], iconAnchor: [45, 18] });
      let mk = st.dmarks[d.personId];
      if (!mk) { mk = st.dmarks[d.personId] = L.marker([d.loc.lat, d.loc.lng], { icon }).addTo(st.map); mk.bindPopup(() => devInfo(d.personId)); }
      else { mk.setLatLng([d.loc.lat, d.loc.lng]); mk.setIcon(icon); if (mk.isPopupOpen()) mk.setPopupContent(devInfo(d.personId)); }
    });
    const cnt = document.getElementById('liveCount');
    if (cnt) cnt.textContent = `${Object.keys(best).length} عربية على الخريطة · ${onTrip.size} في رحلة دلوقتي`;
    if (!st.fitted && pts.length) { st.fitted = true; if (pts.length > 1) st.map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); else st.map.setView(pts[0], 14); }
    const ls = document.getElementById('liveList');
    if (ls) ls.innerHTML = listHtml();
  }
  function listHtml() {
    if (!st.list.length) return '<p class="muted">مفيش رحلات شغالة النهارده.</p>';
    return st.list.map(m => { const p = st.pos[hOf(m)], dr = st.people[m.driverId] || {}, on = p && p.at && TP.now() - p.at < 180000;
      return `<button type="button" class="set-row" data-live="${esc(m.id)}" style="width:100%;text-align:right;background:none;border:0;padding:10px 0;cursor:pointer"><div><b>${esc(dr.name || '—')}</b><small>${esc(((m.customers[0] || {}).name || '') + ' · ' + ((m.from && m.from.name) || '') + ' ← ' + ((m.to && m.to.name) || ''))}</small></div><span class="st ${on ? 'st-ok' : 'st-warn'}">${on ? '● لايف' : 'مفيش إشارة'}</span></button>`; }).join('');
  }
  function bindSat() {
    const sb = document.getElementById('liveSat'); if (!sb || !st.map || !st.sat) return;
    const sat = st.sat; sb.textContent = st.map.hasLayer(sat) ? '🗺️ خريطة' : '🛰️ قمر صناعي';
    sb.onclick = () => { const on = st.map.hasLayer(sat); if (on) { st.map.removeLayer(sat); st.base.addTo(st.map); sb.textContent = '🛰️ قمر صناعي'; } else { st.map.removeLayer(st.base); sat.addTo(st.map); sb.textContent = '🗺️ خريطة'; } };
  }
  const shell = () => `<section class="card"><div class="card-head"><h3>العربيات دلوقتي</h3><span class="muted small" id="liveCount">دوس على أي عربية تشوف كل بياناتها</span><button type="button" class="btn btn-ghost btn-sm" id="liveSat">🛰️ قمر صناعي</button></div><p class="small muted" style="margin:-4px 0 8px">🟢 ماشية · 🟡 واقفة من قريب · ⚪ آخر مكان معروف · 🚘 في رحلة (لايف)</p>
        <div id="liveMap" style="height:62vh;min-height:360px;border-radius:16px;overflow:hidden;border:1px solid var(--line)"></div></section>
        <section class="card"><div class="card-head"><h3>رحلات النهارده — دوس على رحلة تتابعها لايف</h3></div><div id="liveList">${listHtml()}</div></section>`;
  TP.views = TP.views || {};
  TP.views.live = {
    deps: null,
    leave() { if (st.unsub) st.unsub(); if (st.unsubD) st.unsubD(); Object.values(st.rt).forEach(u => { try { u(); } catch (e) { /* gone */ } }); try { st.map && st.map.remove(); } catch (e) { /* gone */ } Object.assign(st, { list: [], unsub: null, pos: {}, rt: {}, map: null, marks: {}, fitted: false, devs: [], unsubD: null, dmarks: {}, follow: null, mapEl: null, mapRoot: null }); },
    render(root) {
      sub();
      // (25 Dec) a screen refresh keeps the same live map (it rebuilt it and jumped back to the overview while following a trip)
      if (st.map && st.mapRoot === root && root.querySelector('#liveMap') && root.contains(st.map.getContainer())) {
        const ls = document.getElementById('liveList'); if (ls) ls.innerHTML = listHtml(); draw(); return;
      }
      if (st.map && st.mapEl && st.mapRoot === root) {
        // the page was rebuilt: put the living map back into it
        root.innerHTML = shell();
        const slot = root.querySelector('#liveMap'); slot.replaceWith(st.mapEl); st.map.invalidateSize(); draw(); bindSat(); return;
      }
      st.mapRoot = root;
      root.innerHTML = shell();
      leaflet().then(() => {
        const L = window.L, el = document.getElementById('liveMap'); if (!el) return;
        if (st.map) { try { st.map.remove(); } catch (e) { /* old map */ } st.map = null; }
        if (el._leaflet_id) return;   // this container already has the map
        st.map = L.map(el, { zoomControl: true }).setView([30.06, 31.4], 10); st.marks = {}; st.fitted = false; st.mapEl = el;
        try { st.map.attributionControl.setPrefix(false); } catch (e) { /* old */ }
        const K = window.TP_TOMTOM_KEY, hd = (window.devicePixelRatio || 1) > 1.5;
        const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' });
        st.base = (K ? L.tileLayer('https://api.tomtom.com/map/1/tile/basic/night/{z}/{x}/{y}.png?tileSize=512&key=' + K, { tileSize: 512, detectRetina: hd, zoomOffset: -1, maxZoom: 20, attribution: '© TomTom' })
           : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' })).addTo(st.map);
        el.style.background = '#0b0a09';
        st.sat = sat; bindSat();
        const sb = null;
        if (sb) sb.onclick = () => { const on = st.map.hasLayer(sat); if (on) { st.map.removeLayer(sat); st.base.addTo(st.map); sb.textContent = '🛰️ قمر صناعي'; } else { st.map.removeLayer(st.base); sat.addTo(st.map); sb.textContent = '🗺️ خريطة'; } };
        st.map.on('dragstart', () => { st.follow = null; });
        draw();
      }).catch(e => { console.warn('live map', e); const el = document.getElementById('liveMap'); if (el) el.innerHTML = '<p class="muted" style="padding:20px">الخريطة مش عارفة تفتح — جرّب تاني.</p>'; });
      root.addEventListener('click', e => { const b = e.target.closest('[data-live]'); if (!b || !st.map) return; const mk = st.marks[b.dataset.live]; if (mk) { st.follow = b.dataset.live; st.map.setView(mk.getLatLng(), 16); mk.openPopup(); TP.toast('بتتابع الرحلة لايف — حرّك الخريطة علشان توقف المتابعة'); } else TP.toast('العربية دي مفيش لها إشارة دلوقتي', 'warn'); });
    }
  };
})(window.TP = window.TP || {});
