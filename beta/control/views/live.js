/* ==========================================================================
   متابعة الرحلات (20 Dec) — every car on today's trips on one live map.
   Tap a car: captain, guest, route, speed, status, time on the road, last update.
   Positions come from the captains' trackers (the same live point the guest sees).
   ========================================================================== */
(function (TP) {
  'use strict';
  const { esc } = TP;
  const st = { list: [], unsub: null, pos: {}, rt: {}, people: {}, map: null, marks: {}, fitted: false };
  const SKIP = ['cancelled', 'done'];

  function sub() {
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
  const hOf = m => (m.customers.find(c => c.h) || {}).h;
  function info(m) {
    const p = st.pos[hOf(m)], dr = st.people[m.driverId] || {}, c = m.customers[0] || {};
    const kmh = p && isFinite(Number(p.kmh)) ? Math.round(Number(p.kmh)) : null;
    const ago = p && p.at ? Math.round((TP.now() - p.at) / 1000) : null;
    const start = (m.events && m.events.start && m.events.start.at) || null, mins = start ? Math.round((TP.now() - start) / 60000) : null;
    const rows = [['الكابتن', (dr.code ? dr.code + ' · ' : '') + (dr.name || '—')], ['الضيف', c.name || '—'], ['من', (m.from && m.from.name) || '—'], ['إلى', (m.to && m.to.name) || '—'],
      ['السرعة', kmh === null ? '—' : kmh + ' كم/س' + (kmh > 120 ? ' ⚠️' : '')], ['الحالة', kmh !== null && kmh >= 5 ? 'متحركة' : 'واقفة'],
      ['مدة الرحلة', mins === null ? '—' : (mins >= 60 ? Math.floor(mins / 60) + ' س ' : '') + (mins % 60) + ' د'], ['آخر تحديث', ago === null ? '—' : ago < 60 ? 'من ' + ago + ' ث' : 'من ' + Math.round(ago / 60) + ' د'],
      ['الموبايل', dr.phone ? `<a href="${esc(TP.telLink ? TP.telLink(dr.phone) : 'tel:' + dr.phone)}">${esc(dr.phone)}</a>` : '—']];
    return `<div dir="rtl" style="font:600 13px Cairo,sans-serif;line-height:1.9;min-width:200px">${rows.map(r => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:#6b6760">${esc(r[0])}</span><b>${r[0] === 'الموبايل' ? r[1] : esc(r[1])}</b></div>`).join('')}</div>`;
  }
  function draw() {
    const L = window.L; if (!L || !st.map) return;
    const pts = [];
    st.list.forEach(m => {
      const h = hOf(m), p = st.pos[h];
      if (!p || !isFinite(p.lat)) { if (st.marks[m.id]) { st.map.removeLayer(st.marks[m.id]); delete st.marks[m.id]; } return; }
      pts.push([p.lat, p.lng]);
      const deg = isFinite(Number(p.hd)) ? Number(p.hd) : 0;
      const html = `<div style="width:58px;height:58px;display:flex;align-items:center;justify-content:center;transform:rotate(${deg}deg)"><img src="../c/car.png?v=1" width="30" height="58" alt="" style="filter:drop-shadow(0 3px 4px rgba(0,0,0,.45))"></div>`;
      let mk = st.marks[m.id];
      if (!mk) { mk = st.marks[m.id] = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html, iconSize: [58, 58], iconAnchor: [29, 29] }) }).addTo(st.map); mk.bindPopup(() => info(m)); }
      else { mk.setLatLng([p.lat, p.lng]); mk.setIcon(L.divIcon({ className: '', html, iconSize: [58, 58], iconAnchor: [29, 29] })); if (mk.isPopupOpen()) mk.setPopupContent(info(m)); }
    });
    if (!st.fitted && pts.length) { st.fitted = true; if (pts.length > 1) st.map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); else st.map.setView(pts[0], 14); }
    const ls = document.getElementById('liveList');
    if (ls) ls.innerHTML = listHtml();
  }
  function listHtml() {
    if (!st.list.length) return '<p class="muted">مفيش رحلات شغالة النهارده.</p>';
    return st.list.map(m => { const p = st.pos[hOf(m)], dr = st.people[m.driverId] || {}, on = p && p.at && TP.now() - p.at < 180000;
      return `<button type="button" class="set-row" data-live="${esc(m.id)}" style="width:100%;text-align:right;background:none;border:0;padding:10px 0;cursor:pointer"><div><b>${esc(dr.name || '—')}</b><small>${esc(((m.customers[0] || {}).name || '') + ' · ' + ((m.from && m.from.name) || '') + ' ← ' + ((m.to && m.to.name) || ''))}</small></div><span class="st ${on ? 'st-ok' : 'st-warn'}">${on ? '● لايف' : 'مفيش إشارة'}</span></button>`; }).join('');
  }
  TP.views = TP.views || {};
  TP.views.live = {
    deps: null,
    leave() { if (st.unsub) st.unsub(); Object.values(st.rt).forEach(u => { try { u(); } catch (e) { /* gone */ } }); Object.assign(st, { list: [], unsub: null, pos: {}, rt: {}, map: null, marks: {}, fitted: false }); },
    render(root) {
      sub();
      root.innerHTML = `<section class="card"><div class="card-head"><h3>متابعة الرحلات — لايف</h3><span class="muted small">دوس على أي عربية تشوف كل بياناتها</span></div>
        <div id="liveMap" style="height:62vh;min-height:360px;border-radius:16px;overflow:hidden;border:1px solid var(--line)"></div></section>
        <section class="card"><div class="card-head"><h3>رحلات النهارده</h3></div><div id="liveList">${listHtml()}</div></section>`;
      leaflet().then(() => {
        const L = window.L, el = document.getElementById('liveMap'); if (!el) return;
        if (st.map) { try { st.map.remove(); } catch (e) { /* old map */ } st.map = null; }
        if (el._leaflet_id) return;   // this container already has the map
        st.map = L.map(el, { zoomControl: true }).setView([30.06, 31.4], 10); st.marks = {}; st.fitted = false;
        try { st.map.attributionControl.setPrefix(false); } catch (e) { /* old */ }
        const K = window.TP_TOMTOM_KEY;
        (K ? L.tileLayer('https://api.tomtom.com/map/1/tile/basic/main/{z}/{x}/{y}.png?tileSize=512&key=' + K, { tileSize: 512, zoomOffset: -1, maxZoom: 20, attribution: '© TomTom' })
           : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' })).addTo(st.map);
        draw();
      }).catch(e => { console.warn('live map', e); const el = document.getElementById('liveMap'); if (el) el.innerHTML = '<p class="muted" style="padding:20px">الخريطة مش عارفة تفتح — جرّب تاني.</p>'; });
      root.addEventListener('click', e => { const b = e.target.closest('[data-live]'); if (!b || !st.map) return; const mk = st.marks[b.dataset.live]; if (mk) { st.map.setView(mk.getLatLng(), 16); mk.openPopup(); } else TP.toast('العربية دي مفيش لها إشارة دلوقتي', 'warn'); });
    }
  };
})(window.TP = window.TP || {});
