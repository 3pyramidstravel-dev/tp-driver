/* ==========================================================================
   Driver app
     النهارده : the line day, step by step (arrive / leave each point, the
                factory morning & evening, end of day) + overtime request,
                and the customers of every point (رکب / مجاش / واتساب)
     المشاوير : one-off trips and airport transfers (name sign, cash, expenses)
     حسابي    : the month — days, waiting, overtime, trips (money only when
                the accounts are on and the driver may see his pay)
   Presses keep the phone's time and are queued when there is no internet.
   While the app is open, GPS records arrive / leave by itself, and tells
   the customer who is next: "العربية في الطريق" with the time left, then
   "العربية وصلت وجاهزة".
   ========================================================================== */
(function (TP) {
  'use strict';
  const { esc } = TP, S = TP.session, O = TP.ops;
  TP.fb.offline = true;                      // local copy + queued writes on the phone

  const st = {
    tab: 'today', settings: Object.assign({}, TP.DEFAULT_SETTINGS),
    linesMain: [], linesSub: [], companies: {}, daysByMonth: {}, missionsByMonth: {}, missionPay: {}, dayOff: [], myIncidents: [],
    fix: null, gps: 'wait', armed: null, pending: 0, online: navigator.onLine, acks: {}, openedAt: TP.now(),
    outside: {}, inflight: new Set(), acct: { month: null, data: null, loading: false, error: '' }, subsKey: '',
    track: {}, live: {}, speed: 0, lastFix: null, myExpenses: []
  };
  let trackSubs = {};
  let unsubs = [], watchId = null, armTimer = null, renderQueued = false;

  const me = () => S.person.id;
  const kind = () => S.person.driverKind || 'line';
  const seesMoney = () => kind() !== 'tourism' && TP.financeOn(st.settings);
  const R = () => Number(st.settings.geofenceM) || 300;

  /* ---------- data ---------- */
  function stop() { unsubs.forEach(u => { try { u(); } catch (e) { /* ignore */ } }); unsubs = []; }
  function subscribe() {
    const today = TP.dayKey(TP.now()), M = O.monthOf(today);
    const dayMonths = [M], missionMonths = [M];
    if (today.endsWith('-01')) dayMonths.push(O.addMonths(M, -1));        // yesterday's evening may still be open
    if (Number(today.slice(8)) >= 20) missionMonths.push(O.addMonths(M, 1)); // trips booked for next month
    if (TP.dvCar) TP.dvCar.start();                                      // the car's trip order (month changes too)
    const key = [today, dayMonths, missionMonths, seesMoney()].join('|');
    if (key === st.subsKey) return;
    stop(); st.subsKey = key;
    st.daysByMonth = {}; st.missionsByMonth = {}; st.missionPay = {};
    const on = (u) => unsubs.push(u);
    const warn = what => e => { console.warn(what, e && e.code); };
    on(TP.fb.onDoc('system/settings', s => {
      const before = seesMoney();
      st.settings = Object.assign({}, TP.DEFAULT_SETTINGS, s || {});
      if (seesMoney() !== before) { setTimeout(() => { subscribe(); if (st.tab === 'account') loadAccount(st.acct.month || O.monthOf(TP.dayKey(TP.now()))); }, 0); return; }   // the accounts were switched on / off
      queue();
    }, warn('settings')));
    on(TP.fb.onCol('companies', null, l => { st.companies = {}; l.forEach(c => { st.companies[c.id] = c; }); queue(); }, warn('companies')));
    on(TP.fb.onCol('lines', { where: [['driverId', '==', me()]] }, l => { st.linesMain = l; queue(); }, warn('lines')));
    on(TP.fb.onCol('lines', { where: [['subDriverId', '==', me()]] }, l => { st.linesSub = l; queue(); }, warn('lines-sub')));
    dayMonths.forEach(m => on(TP.fb.onCol('days', { where: [['driverId', '==', me()], ['month', '==', m]] }, l => { st.daysByMonth[m] = l; queue(); }, warn('days'))));
    missionMonths.forEach(m => {
      on(TP.fb.onCol('missions', { where: [['driverId', '==', me()], ['month', '==', m]] }, l => { st.missionsByMonth[m] = l; queue(); }, warn('missions')));
      if (seesMoney()) on(TP.fb.onCol('missionDriver', { where: [['driverId', '==', me()], ['month', '==', m]] }, l => { l.forEach(x => { st.missionPay[x.id] = x.amount; }); queue(); }, warn('missionDriver')));
    });
    on(TP.fb.onCol('dayOff', { where: [['day', '>=', today]] }, l => { st.dayOff = l; queue(); }, warn('dayOff')));
    pcQuery(); if (TP.wx) TP.wx.watch(queue);
    st.acks = {};
    [today, O.addDays(today, 1)].forEach(d => on(TP.fb.onCol('wakeAcks', { where: [['driverId', '==', me()], ['day', '==', d]] }, l => { st.acks[d] = l[0] || null; queue(); }, warn('wakeAcks'))));
    on(TP.fb.onCol('watch', { where: [['driverId', '==', me()], ['state', '==', 'asked']] }, l => { st.watchAsk = l; checkWatch(); }, warn('watch')));
    on(TP.fb.onDoc('watchAcks/' + me(), d => { st.watchAck = d || null; st.watchAckLoaded = true; checkWatch(); }, warn('watchAck')));
    on(TP.fb.onCol('incidents', { where: [['driverId', '==', me()], ['status', '==', 'open']] }, l => { st.myIncidents = l; queue(); }, warn('incidents')));
    on(TP.fb.onCol('expenses', { where: [['driverId', '==', me()], ['month', '==', M]] }, l => { st.myExpenses = l.sort((a, b) => (b.at || 0) - (a.at || 0)); queue(); }, warn('expenses')));
  }
  function stopTrack() { Object.values(trackSubs).forEach(u => { try { u(); } catch (e) { /* ignore */ } }); trackSubs = {}; st.track = {}; }
  /** Live copies of today's customers' link documents (to see "مش راكب", who read the message, who allowed pushes). */
  function syncTrack() {
    const want = new Set(myCustomers().map(c => c.h).filter(Boolean));
    Object.keys(trackSubs).forEach(t => { if (!want.has(t)) { trackSubs[t](); delete trackSubs[t]; delete st.track[t]; } });
    want.forEach(t => { if (!trackSubs[t]) trackSubs[t] = TP.fb.onDoc('track/' + t, d => { st.track[t] = d; queue(); }, () => {}); });
  }
  /** Every customer the driver may meet today: his lines' points and his trips of today. */
  function myCustomers() {
    const out = [], today = TP.dayKey(TP.now());
    todayEntries().forEach(en => { if (!en.replaced) O.lineCustomers(en.line).forEach(c => { if (c.h) out.push(Object.assign({ kind: 'line', lineId: en.line.id, day: en.day }, c)); }); });
    allMissions().filter(m => m.status !== 'cancelled' && (m.day === today || m.status === 'active')).forEach(m => (m.customers || []).forEach(c => { if (c.h) out.push(Object.assign({ kind: 'mission', missionId: m.id, day: m.day }, c)); }));
    return out;
  }
  const allDays = () => Object.values(st.daysByMonth).flat();
  const getDay = id => allDays().find(d => d.id === id) || null;
  const allMissions = () => Object.values(st.missionsByMonth).flat();

  /** The lines this driver works today (regular or as a one-day substitute). */
  const isOpen = d => !!(d && d.events && d.events.fm_arr && !d.events.fe_dep && !d.events.end);
  function todayEntries() {
    const today = TP.dayKey(TP.now()), now = TP.now(), seen = new Set(), out = [];
    const rollover = Number(st.settings.dayRolloverHour) || 5, y = O.addDays(today, -1);
    st.linesMain.concat(st.linesSub).forEach(line => {
      if (seen.has(line.id) || line.active === false) return;
      seen.add(line.id);
      // an evening that went past midnight: keep yesterday open until it is finished
      // (before the rollover hour, and well before today's own start on this line)
      if (O.hourOf(now) < rollover) {
        const yd = getDay(O.dayId(line.id, y));
        const beforeStart = !line.morningTime || now < O.cairoMs(today, line.morningTime) - 3600000;
        if (isOpen(yd) && beforeStart) { out.push({ line, day: y, doc: yd, isSub: line.driverId !== me() }); return; }
      }
      const isMain = line.driverId === me();
      const subToday = line.subDay === today && !!line.subDriverId;
      if (isMain && subToday && line.subDriverId !== me()) { out.push({ line, replaced: true }); return; }
      if (!isMain && !(line.subDriverId === me() && line.subDay === today)) return;
      out.push({ line, day: today, doc: getDay(O.dayId(line.id, today)), isSub: !isMain });
    });
    return out;
  }

  /* ---------- GPS ---------- */
  function startGps() {
    if (!navigator.geolocation) { st.gps = 'none'; return; }
    if (watchId !== null) return;
    watchId = navigator.geolocation.watchPosition(p => {
      st.fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy || 9999, t: Date.now() };
      // speed on the way (km/h), smoothed — for the customer's "time left"
      const lf = st.lastFix, f = st.fix;
      if (isFinite(p.coords.speed) && p.coords.speed !== null && p.coords.speed >= 0) st.speed = st.speed ? st.speed * 0.6 + p.coords.speed * 3.6 * 0.4 : p.coords.speed * 3.6;
      else if (lf && f.t - lf.t >= 5000 && f.acc < 80) { const v = O.dist(lf, f) / ((f.t - lf.t) / 1000) * 3.6; if (v < 150) st.speed = st.speed ? st.speed * 0.6 + v * 0.4 : v; }
      speedCheck();
      // (25 Dec) "العربيات دلوقتي" in the Control Tower: the phone's place every 2 minutes (every 20 s on a trip)
      { const u = TP.fb.user(), gap = Object.keys(st.rt || {}).length ? 20000 : 120000;
        if (u && f.acc < 200 && (!st.locSent || f.t - st.locSent >= gap)) { st.locSent = f.t;
          TP.fb.update('devices/' + u.uid, { loc: { lat: Math.round(f.lat * 1e5) / 1e5, lng: Math.round(f.lng * 1e5) / 1e5, sp: Math.round(st.speed || 0), hd: isFinite(p.coords.heading) && p.coords.heading !== null ? Math.round(p.coords.heading) : -1, at: f.t, src: 'app' } }).catch(() => {}); } }
      if (!lf || f.t - lf.t >= 5000) st.lastFix = f;
      const was = st.gps; st.gps = 'ok';
      if (was !== 'ok') renderStatus();
      updateDistances();
      autoCheck();
      liveTick();
      outTick();
    }, e => {
      st.gps = e && e.code === 1 ? 'denied' : 'weak';
      renderStatus();
      if (e && e.code === 1 && watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
  }
  function freshFix() {
    if (st.fix && Date.now() - st.fix.t < 30000) return Promise.resolve(st.fix);
    if (!navigator.geolocation) return Promise.resolve(null);
    return new Promise(res => {
      let done = false;
      const finish = v => { if (!done) { done = true; res(v); } };
      setTimeout(() => finish(st.fix && Date.now() - st.fix.t < 180000 ? st.fix : null), 8000);
      navigator.geolocation.getCurrentPosition(p => {
        st.fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy || 9999, t: Date.now() };
        st.gps = 'ok'; finish(st.fix);
      }, () => finish(null), { enableHighAccuracy: true, timeout: 7500, maximumAge: 15000 });
    });
  }
  /** One press: the phone's time, where it was, how far from the target, and flags. No undefined fields. */
  function pressData(fix, loc, auto, kind) {
    const ev = { at: TP.now(), sv: TP.fb.ts(), by: 'driver' };
    if (auto) ev.auto = true;
    if (fix) {
      ev.lat = Math.round(fix.lat * 1e6) / 1e6; ev.lng = Math.round(fix.lng * 1e6) / 1e6; ev.acc = Math.round(fix.acc);
      const d = O.dist(fix, loc);
      // an automatic "left the point" is by definition outside the circle — not a warning
      if (d !== null) { ev.dist = d; ev.far = !(auto && kind === 'dep') && d > R(); }
    } else ev.noGps = true;
    return ev;
  }

  /** Records arrive / leave by itself while the app is open (agreed: helps the driver who forgets). */
  function autoCheck() {
    const fix = st.fix;
    if (st.settings.autoGps === false || !fix || fix.acc > 150) return;
    const now = TP.now(), rad = R(), margin = Math.max(50, fix.acc);
    todayEntries().forEach(en => {
      if (en.replaced) return;
      const line = en.line, f = st.companies[line.factoryId], ev = (en.doc && en.doc.events) || {};
      const steps = stepsOf(line, en.day, ev);
      const s = steps[O.nextIndex(steps, ev)];
      // remember whether the car was last seen outside the factory (for the evening arrival)
      const okey = line.id + '|' + en.day, fd = O.dist(fix, f && f.location);
      const wasOutside = !!st.outside[okey];
      if (fd !== null) { if (fd > rad + margin) st.outside[okey] = true; else if (fd <= rad) st.outside[okey] = false; }
      if (!s || !s.loc || !isFinite(s.loc.lat)) return;
      const d = O.dist(fix, s.loc);
      const morning = line.morningTime ? O.cairoMs(en.day, line.morningTime) : null;
      let evening = line.eveningTime ? O.cairoMs(en.day, line.eveningTime) : null;
      if (evening && morning && evening < morning) evening += 86400000;
      let fire = false;
      if (s.phase === 'm') {
        if (!morning || now < morning - (Number(st.settings.morningAutoLeadMin) || 90) * 60000 || now > morning + 8 * 3600000) return;
        fire = s.kind === 'arr' ? d <= rad : d > rad + margin;
      } else if (s.key === 'fe_arr') {
        // only when the car comes back in — never while it stayed parked at the factory (that would add waiting)
        if (!evening || now < evening - (Number(st.settings.eveningAutoWindowMin) || 30) * 60000 || now > evening + 6 * 3600000) return;
        fire = d <= rad && wasOutside;
      } else if (s.key === 'fe_dep') {
        fire = d > rad + margin;
      }
      if (fire && autoOn('lines')) recordLine(line, en.day, s, true);   // the chairman may switch this to the driver's own press (8 Nov)
    });
    // trips: reaching the customer and the destination are recorded by themselves too
    allMissions().filter(m => m.status === 'active').forEach(m => {
      const steps = O.missionSteps(m), next = steps[O.nextIndex(steps, m.events || {})];
      // "اتحركت بالعميل" forgotten: reaching the destination still records "وصلت الوجهة" by itself
      const tgt = next && next.key === 'depart' ? steps.find(x => x.key === 'arrive') : next;
      if (autoOn('trips') && tgt && (tgt.key === 'pickup' || tgt.key === 'arrive') && tgt.loc && isFinite(tgt.loc.lat) && O.dist(fix, tgt.loc) <= rad) recordMission(m, tgt, true);
    });
  }
  function updateDistances() {
    TP.$$('[data-dist]').forEach(el => {
      const [lat, lng] = el.dataset.dist.split(',').map(Number);
      const d = O.dist(st.fix, { lat, lng });
      el.textContent = d === null ? '' : (d <= R() ? 'إنت جوّه المكان' : 'على بعد ' + O.fmtDist(d));
    });
  }

  /* ---------- writes ---------- */
  function track(p, okMsg) {
    st.pending++; renderStatus();
    if (!navigator.onLine) TP.toast('اتسجلت على الموبايل — هتتبعت أول ما النت يرجع');
    else if (okMsg) TP.toast(okMsg);
    p.catch(e => { console.error(e); TP.toast(TP.errorText(e), 'warn'); })
      .finally(() => { st.pending = Math.max(0, st.pending - 1); renderStatus(); });
  }
  /** Who of this point's customers said "مش راكب" for this day (on his link). */
  const skipsDay = (c, day) => O.skipsOn(st.track[c.h], day);
  /** Points the car need not pass: every customer there said "مش راكب". */
  function skipSet(line, day) {
    const out = new Set();
    (line.points || []).forEach((p, i) => { const cs = O.custsOf(p).filter(c => c.h); if (cs.length && cs.every(c => skipsDay(c, day))) out.add(i); });
    return out;
  }
  const stepsOf = (line, day, ev) => O.steps(line, st.companies[line.factoryId], skipSet(line, day), ev);

  /** "التسجيل التلقائي" (تعديل التطبيق, 8 Nov): GPS records by itself unless the chairman chose "من خلال السواق" */
  const autoOn = kind => { const a = (TP.appTexts && TP.appTexts.auto) || {}; return a[kind] !== false; };
  async function recordLine(line, day, step, auto) {
    const id = O.dayId(line.id, day), flight = id + '/' + step.key;
    const doc = getDay(id);
    if ((doc && doc.events && doc.events[step.key]) || st.inflight.has(flight)) return;
    const fa = doc && doc.events && doc.events.fe_arr;
    if (step.key === 'fe_dep' && fa && TP.now() - fa.at > 6 * 3600000) {
      // the system accepts at most 6 hours of evening waiting from the phone
      if (!auto) TP.toast('الانتظار عدّى 6 ساعات — كلّم الإدارة تسجّلها', 'warn');
      return;
    }
    st.inflight.add(flight);
    try {
      const fix = auto ? st.fix : await freshFix();
      const ev = pressData(fix, step.loc, auto, step.kind);
      const picked = pickedFor(line, day, step, doc);
      const p = doc
        ? TP.fb.update('days/' + id, Object.assign({ ['events.' + step.key]: ev, lastKey: step.key, updatedAt: TP.fb.ts() }, Object.fromEntries(Object.entries(picked).map(([k, v]) => ['picked.' + k, v]))))
        : TP.fb.set('days/' + id, Object.assign({ lineId: line.id, factoryId: line.factoryId, driverId: me(), day, month: O.monthOf(day), events: { [step.key]: ev }, lastKey: step.key, updatedAt: TP.fb.ts() }, Object.keys(picked).length ? { picked } : {}), true);
      track(p, (auto ? 'اتسجل تلقائي: ' : 'اتسجل: ') + step.label);
      onLineStep(line, day, step, Object.assign({}, (doc && doc.events) || {}, { [step.key]: ev }));
      offerOut({ kind: 'line', lineId: line.id, text: lineGroupText(line, day, step, Object.assign({}, (doc && doc.events) || {}, { [step.key]: ev }), doc), group: line.waGroup || '' }, auto);
      // first press of the day on a line with customer links: they follow the car from now on
      if (!auto && !doc && O.lineCustomers(line).some(c => c.h)) keepOpenNote();
      await p.catch(() => {});
    } finally { st.inflight.delete(flight); }
  }
  /** Who rode, written with the press: leaving a point = its customers rode (unless "مجاش" / they said "مش راكب"). */
  function pickedFor(line, day, step, doc) {
    const out = {}, now = TP.now();
    if (!(step.kind === 'dep' && step.target === 'point')) return out;
    O.lineCustomers(line).forEach(c => {
      if (!c.id || c.pointIdx !== step.i || O.riderOf(doc, c.id) || skipsDay(c, day)) return;
      out[c.id] = { at: now, n: nm(c) };
    });
    return out;
  }
  const first = n => String(n || '').trim().split(/\s+/)[0] || '';
  /** The customer's name is kept on the record, so reports still name him after he leaves the line. */
  const nm = c => String((c && c.name) || '').slice(0, 60);

  /* ---------- the customer's link: status, push, position ---------- */
  /** Changes one customer's status for the day (each change has a number the customer's "تمام" answers). */
  function custStatus(h, stName, day, push, extra, again) {
    const cur = st.track[h];
    // not loaded yet (cold start / offline): read it (the offline copy is enough), then apply
    if (!cur) { if (!again && h) TP.fb.get('track/' + h).then(d => { if (d) { st.track[h] = st.track[h] || d; custStatus(h, stName, day, push, extra, true); } }).catch(() => {}); return; }
    const sameDay = cur.day === day;
    if (sameDay && cur.st === stName) return;
    if (sameDay && ['skip', 'noshow'].includes(cur.st) && !['noshow'].includes(stName)) return;   // keep "مش راكب" / "مجاش"
    if (!sameDay && O.skipsOn(cur, day) && stName !== 'skip') return;
    const seq = (Number(cur.seq) || 0) + 1, now = TP.now();
    const patch = { day, st: stName, stAt: now, seq, driverId: me() };
    patch.times = Object.assign({}, sameDay && cur.times && typeof cur.times === 'object' ? cur.times : {}, { [stName]: now });   // (20 Dec) each step's time for the guest's timeline
    // (agreed) trip / airport guests get the driver's messages in English; fixed-line customers keep Arabic
    if (push && cur.kind === 'mission') push = ({ near: { t: 'Your driver is on the way 🚗', b: 'Open your link to follow the car live.' }, arrived: { t: 'Your driver has arrived 🚗', b: 'Your driver is waiting for you now.' }, noshow: { t: 'Your driver waited and left', b: 'If you need anything, please contact Three Pyramids Travel.' } })[stName] || push;
    if (push && cur.fcm) Object.assign(patch, { pq: { seq, t: push.t, b: push.b }, pqAt: now });
    st.track[h] = Object.assign({}, cur, patch);
    TP.fb.update('track/' + h, patch).then(() => {
      // the time left / the car's place live apart (only the customer's page reads them)
      const eta = extra && extra.eta ? extra.eta : null;
      if (stName === 'near' || st.live[h]) return TP.fb.set('live/' + h, { driverId: me(), day, eta, pos: null, at: now });
    }).catch(e => console.warn('track', e && e.code));
    if (stName !== 'near') delete st.live[h];
    if (['dropped', 'done', 'noshow', 'cancelled', 'evening', 'skip'].includes(stName)) { if (st.rt) delete st.rt[h]; if (TP.fb.rtSet && TP.fb.user()) TP.fb.rtSet('pos/' + h, null).catch(() => {}); }
  }
  const nearMsg = (min, where) => ({ t: 'العربية في الطريق ليك 🚗', b: (min ? `هتوصل ${where ? where + ' ' : ''}في حوالي ${min} دقيقة` : 'السواق اتحرك ليك') + ' — افتح اللينك تتابعها' });
  function onLineStep(line, day, step, ev) {
    const custs = O.lineCustomers(line).filter(c => c.h), drv = first(S.person.name);
    const live = (c, fn) => { if (!skipsDay(c, day)) fn(st.track[c.h] || {}); };
    if (step.target === 'point' && step.kind === 'arr') custs.filter(c => c.pointIdx === step.i).forEach(c => live(c, () => custStatus(c.h, 'arrived', day, { t: 'العربية وصلت وجاهزة 🚗', b: `السواق ${drv} مستنيك عند ${step.name}` })));
    if (step.target === 'point' && step.kind === 'dep') {
      custs.filter(c => c.pointIdx === step.i).forEach(c => live(c, t => { if (!(t.day === day && t.st === 'noshow')) custStatus(c.h, 'picked', day); }));
      const steps = stepsOf(line, day, ev), next = steps.find(x => x.target === 'point' && x.kind === 'arr' && !ev[x.key]);
      if (next) custs.filter(c => c.pointIdx === next.i).forEach(c => live(c, () => {
        const eta = etaTo(line, day, next.i, next.loc);
        custStatus(c.h, 'near', day, nearMsg(eta, ''), eta ? { eta: TP.now() + eta * 60000 } : null);
      }));
    }
    if (step.key === 'fm_arr') custs.forEach(c => live(c, t => { if (t.day === day && t.st === 'picked') custStatus(c.h, 'dropped', day); }));
    if (step.key === 'fe_arr') custs.forEach(c => live(c, t => { if (t.day === day && ['picked', 'dropped'].includes(t.st)) custStatus(c.h, 'evening', day, { t: 'العربية مستنياك قدام المصنع 🚗', b: `السواق ${drv} وصل للرجوع` }); }));
    if (step.key === 'fe_dep' || step.key === 'end') custs.forEach(c => live(c, t => { if (t.day === day && ['picked', 'dropped', 'evening'].includes(t.st)) custStatus(c.h, 'done', day); }));
  }
  /** Minutes to a line point: distance & speed, blended with how long this stretch usually takes. */
  function etaTo(line, day, i, loc) {
    if (!st.fix || !loc || !isFinite(loc.lat)) return null;
    const days = allDays().filter(d => d.lineId === line.id && d.day !== day);
    const prev = i > 0 ? (line.points || [])[i - 1] : null;
    return O.etaMin(st.fix, loc, { radius: R(), speedKmh: st.speed, histMin: O.usualLeg(days, i), histDist: prev ? O.dist(prev.location, loc) : null });
  }
  /**
   * While the car goes to a customer: "في الطريق" (once) and its position + time left every few seconds.
   * Lines: the next point (the first one from a while before the line's time). Trips: after "اتحركت".
   */
  function liveTick() {
    const fix = st.fix; if (!fix || fix.acc > 200) return;
    const now = TP.now(), every = Math.min(30, Math.max(15, Number(st.settings.liveEverySec) || 30)) * 1000, targets = [];
    todayEntries().forEach(en => {
      if (en.replaced) return;
      if (st.dayOff.some(o => o.day === en.day && (o.factoryId === 'all' || o.factoryId === en.line.factoryId))) return;   // holiday / cancelled day
      const line = en.line, ev = (en.doc && en.doc.events) || {}, steps = stepsOf(line, en.day, ev);
      const ni = O.nextIndex(steps, ev), next = steps[ni];
      if (!next || next.target !== 'point' || next.kind !== 'arr' || !next.loc || !isFinite(next.loc.lat)) return;
      const morning = line.morningTime ? O.cairoMs(en.day, line.morningTime) : null;
      if (ni === 0 && (!morning || now < morning - (Number(st.settings.nearLeadMin) || 45) * 60000 || now > morning + 4 * 3600000)) return;
      if (O.dist(fix, next.loc) <= R()) return;
      O.lineCustomers(line).filter(c => c.h && c.pointIdx === next.i && !skipsDay(c, en.day)).forEach(c => targets.push({ c, day: en.day, loc: next.loc, eta: () => etaTo(line, en.day, next.i, next.loc) }));
    });
    allMissions().filter(m => m.status === 'active').forEach(m => {
      const ev = m.events || {}, steps = O.missionSteps(m), next = steps[O.nextIndex(steps, ev)];
      if (!next || next.key !== 'pickup') return;
      const loc = next.loc && isFinite(next.loc.lat) ? next.loc : null;
      (m.customers || []).filter(c => c.h).forEach(c => targets.push({ c, day: m.day, loc, eta: () => loc ? O.etaMin(fix, loc, { radius: R(), speedKmh: st.speed }) : null }));
    });
    targets.forEach(({ c, day, loc, eta }) => {
      const t = st.track[c.h]; if (!t) return;
      const min = eta();
      if (!(t.day === day && ['near', 'arrived', 'picked', 'dropped', 'evening', 'done', 'noshow', 'skip'].includes(t.st))) { custStatus(c.h, 'near', day, nearMsg(min, ''), min ? { eta: now + min * 60000 } : null); st.live[c.h] = { at: now, lat: fix.lat, lng: fix.lng, min }; return; }
      if (t.st !== 'near') return;   // no pickup location set → the customer still sees the car (no time left)
      const last = st.live[c.h];
      if (last && now - last.at < every) return;
      if (last && O.dist(last, fix) < 80 && last.min === min) return;   // standing still: nothing new for the customer
      st.live[c.h] = { at: now, lat: fix.lat, lng: fix.lng, min };
      TP.fb.set('live/' + c.h, { driverId: me(), day, pos: { lat: Math.round(fix.lat * 1e5) / 1e5, lng: Math.round(fix.lng * 1e5) / 1e5, at: now }, eta: min ? now + min * 60000 : null, at: now }).catch(() => {});
    });
    // on board (agreed 2 Dec): the customer's link keeps showing the car like Uber until the drop — every 30 s
    // or when it moved; "وصّلت" / the end of the trip clears the place (custStatus), so nobody follows the captain after
    const ride = Math.min(every, 30000), dk = TP.dayKey(now);
    // also (agreed 2 Dec) from the moment the captain accepts a trip (at most 2 h before its time) and while he waits at the customer
    const early = new Set();
    allMissions().forEach(m => {
      if (m.day !== dk || !m.ack || ['done', 'cancelled'].includes(m.status)) return;
      const at = /^\d{2}:\d{2}$/.test(m.time || '') ? O.cairoMs(m.day, m.time) : null;
      if (at && now < at - 2 * 3600000) return;
      (m.customers || []).forEach(c => { if (c.h) early.add(c.h); });
    });
    Object.keys(st.track).forEach(h => {
      const t = st.track[h]; if (!t || (t.driverId && t.driverId !== me())) return;
      const ok = (t.day === dk && ['near', 'arrived', 'picked'].includes(t.st)) || (early.has(h) && (!t.st || t.st === 'idle' || t.day !== dk));
      if (!ok) return;
      // the smooth stream (Realtime Database): every 2 s when the car moved 5 m, else every 30 s
      st.rt = st.rt || {};
      const r = st.rt[h], uid = TP.fb.user() && TP.fb.user().uid;
      if (uid && TP.fb.rtSet && (!r || (now - r.at >= 2000 && (O.dist(r, fix) >= 5 || now - r.at >= 30000)))) {
        st.rt[h] = { at: now, lat: fix.lat, lng: fix.lng };
        TP.fb.rtSet('pos/' + h, { lat: Math.round(fix.lat * 1e6) / 1e6, lng: Math.round(fix.lng * 1e6) / 1e6, at: now, day: dk, u: uid }).catch(() => {});
      }
      const last = st.live[h];
      if (last && now - last.at < ride) return;
      if (last && last.lat != null && now - last.at < 120000 && O.dist(last, fix) < 80) return;
      st.live[h] = { at: now, lat: fix.lat, lng: fix.lng };
      TP.fb.set('live/' + h, { driverId: me(), day: dk, pos: { lat: Math.round(fix.lat * 1e5) / 1e5, lng: Math.round(fix.lng * 1e5) / 1e5, at: now }, eta: null, at: now }).catch(() => {});
    });
  }
  /** "مجاش": the car waited at the point and the customer did not come (the place is recorded as proof). */
  async function noShow(kindOf, owner, c, day) {
    if (!(await TP.confirm('العميل مجاش', `${c.name} مجاش؟ هيتسجل عند الإدارة والمصنع ومكانك هيتسجل معاه.`, 'أيوه، مجاش', true))) return;
    const fix = await freshFix(), r = { at: TP.now(), n: nm(c) };
    if (fix) { r.lat = Math.round(fix.lat * 1e6) / 1e6; r.lng = Math.round(fix.lng * 1e6) / 1e6; r.acc = Math.round(fix.acc); }
    const path = kindOf === 'line' ? 'days/' + O.dayId(owner.id, day) : 'missions/' + owner.id;
    track(TP.fb.update(path, { ['noshow.' + c.id]: r, updatedAt: TP.fb.ts() }), 'اتسجل: ' + c.name + ' مجاش');
    custStatus(c.h, 'noshow', day, { t: 'العربية استنتك ومشيت', b: 'لو محتاج حاجة كلّم الشركة' });
  }
  /** A trip customer got in. */
  function picked(m, c) {
    track(TP.fb.update('missions/' + m.id, { ['picked.' + c.id]: { at: TP.now(), n: nm(c) }, updatedAt: TP.fb.ts() }), c.name + ' ركب ✓');
    custStatus(c.h, 'picked', m.day);
  }

  async function recordMission(m, step, auto) {
    const flight = 'm/' + m.id + '/' + step.key;
    if ((m.events && m.events[step.key]) || st.inflight.has(flight)) return;
    st.inflight.add(flight);
    try {
      const ev = pressData(auto ? st.fix : await freshFix(), step.key === 'done' || step.key === 'start' || step.key === 'depart' ? null : step.loc, auto, step.key === 'start' || step.key === 'depart' ? 'dep' : 'arr');
      const patch = { ['events.' + step.key]: ev, lastKey: step.key, status: step.key === 'done' ? 'done' : 'active', updatedAt: TP.fb.ts() };
      // arriving at the destination / ending the trip: whoever was not marked rode
      if (step.key === 'depart' || step.key === 'arrive' || step.key === 'done') (m.customers || []).forEach(c => { if (c.id && !O.riderOf(m, c.id)) patch['picked.' + c.id] = { at: TP.now(), n: nm(c) }; });
      const p = TP.fb.update('missions/' + m.id, patch);
      track(p, (auto ? 'اتسجل تلقائي: ' : 'اتسجل: ') + step.label);
      onMissionStep(m, step);
      if (step.key === 'done' && !auto) say('vDone');                                  // "عاش يا كابتن" (agreed 8 Nov)
      // the messages: pressed by hand, or "وصلت الوجهة" recorded by GPS (agreed 18 Oct — the group hears it either way); later if driving
      if ((!auto && ['start', 'pickup'].includes(step.key)) || step.key === 'arrive') { if (moving()) offerOut({ kind: 'trip', missionId: m.id, stepKey: step.key }, true); else tellCustomers(m, step); }
      if (!auto && ['depart', 'done'].includes(step.key)) tellCustomers(m, step);      // "we are on our way" / "mission completed" (agreed)
      if (step.key === 'start' && (m.customers || []).some(c => c.h)) keepOpenNote();
      await p.catch(() => {});
    } finally { st.inflight.delete(flight); }
  }
  /** After "اتحركت": the customer follows the car live only while this app stays open (GPS stops in the background, iPhone above all). */
  function keepOpenNote() {
    const show = () => TP.toast('🚗 العميل شايف عربيتك على الخريطة دلوقتي — خلي التطبيق مفتوح لحد ما توصل له', 'warn');
    show(); setTimeout(show, 3000);
  }
  /** After "اتحركت" / "وصلت": a WhatsApp message to each guest, one tap each (WhatsApp opens with the text ready). */
  /** After each trip step: the ready WhatsApp messages (agreed 18 Oct) — "للعميل" for each guest with a number,
      and ONE message with every name for the trip's group (its own button when the dispatcher chose the group).
      Shown even when no guest has a number, so the group always gets it. */
  function tellCustomers(m, step) {
    if (!['start', 'pickup', 'depart', 'arrive', 'done'].includes(step.key)) return;
    const car = (TP.dvCar && TP.dvCar.vehicle && TP.dvCar.vehicle()) || '';
    const here = (m.customers || []).filter(c => !(st.track[c.h] && st.track[c.h].st === 'noshow'));
    const list = here.filter(c => c.phone && TP.phoneIntl(c.phone))
      .map(c => ({ c, text: TP.guest.stepMessage(m, c, step.key, S.person, car) })).filter(x => x.text);
    const gText = TP.guest.groupMessage(Object.assign({}, m, { customers: here }), step.key, S.person, car);
    const g = m.waGroup && /^https:\/\/chat\.whatsapp\.com\//.test(m.waGroup.link || '') ? m.waGroup : null;
    if (!list.length && !gText) return;
    TP.openModal(({ start: 'بلّغ العميل إنك اتحركت', pickup: 'بلّغ العميل إنك وصلت', depart: 'بلّغ العميل إنكم اتحركتوا', arrive: 'بلّغ إن العميل وصل', done: 'ابعت رسالة نهاية المهمة' })[step.key], `
      ${gText ? `<div class="gm"><div class="gm-h"><b>👥 الجروب</b></div>
        <div class="gm-acts" style="display:grid;gap:6px;margin:6px 0">
          ${g ? `<button type="button" class="btn btn-primary btn-block" id="tgOpen">📤 ابعت لجروب ${esc(g.name || '')}</button>` : ''}
          <a class="btn ${g ? 'btn-ghost' : 'btn-primary'} btn-block" href="${esc('https://wa.me/?text=' + encodeURIComponent(gText))}" target="_blank" rel="noopener">👥 لجروب${g ? ' تاني' : ''}</a>
        </div>
        ${g ? '<p class="small muted">الرسالة بتتنسخ والجروب بيفتح — دوس مطوّل في خانة الكتابة ← لصق ← ابعت.</p>' : ''}
        <p class="gm-t" dir="ltr">${esc(gText)}</p></div>` : ''}
      ${list.map(x => `<div class="gm"><div class="gm-h"><b>${esc(x.c.name)}</b><a class="btn btn-primary btn-sm" href="${esc(TP.waLink(x.c.phone, x.text))}" target="_blank" rel="noopener">📱 للعميل</a></div><p class="gm-t" dir="${TP.i18n.info(TP.i18n.ok(x.c.lang) ? x.c.lang : 'ar').dir}">${esc(x.text)}</p></div>`).join('')}`, null, { noSave: true, noFocus: true });
    const go = TP.$('#tgOpen');
    if (go) go.onclick = () => { copyText(gText); setTimeout(() => window.open(g.link, '_blank', 'noopener'), 400); };
  }
  function onMissionStep(m, step) {
    const drv = first(S.person.name), air = m.type === 'airport' && m.flight;
    (m.customers || []).filter(c => c.h).forEach(c => {
      const t = st.track[c.h] || {}, gone = t.st === 'noshow';
      if (step.key === 'start') custStatus(c.h, 'near', m.day, nearMsg(null, ''));
      if (step.key === 'pickup' && !gone) custStatus(c.h, 'arrived', m.day, air && air.dir === 'arr'
        ? { t: 'السواق وصل المطار ومستنيك 🚗', b: `${air.terminal ? 'صالة ' + air.terminal + ' — ' : ''}معاه لافتة باسمك` }
        : { t: 'العربية وصلت وجاهزة 🚗', b: `السواق ${drv} مستنيك` });
      if (step.key === 'depart' && !gone) custStatus(c.h, 'picked', m.day);
      if (step.key === 'arrive' && !gone) custStatus(c.h, 'dropped', m.day);
      if (step.key === 'done' && !gone) custStatus(c.h, 'done', m.day);
    });
  }

  /* first tap arms the button, second tap records (no accidental presses) */
  function armOrRun(key, run) {
    clearTimeout(armTimer);
    if (st.armed === key) { st.armed = null; run(); render(); return; }
    st.armed = key; render();
    armTimer = setTimeout(() => { st.armed = null; render(); }, 4000);
  }

  /* ---------- rendering ---------- */
  /* ---------- WhatsApp after each step: the line group (line drivers) / the trip customer (tourism) ----------
     Never while driving: the message waits ("مش دلوقتي — علشان انت سايق") and the app reminds the driver
     when the car has stood still for half a minute. Waiting messages of the line go out together. */
  const outKey = () => 'tp-dv-outbox-' + ((S.person && S.person.id) || '');
  const moving = () => !!(st.fix && Date.now() - st.fix.t < 20000 && st.speed > 10);
  let stillSince = 0, remindAt = 0;
  function outbox() {
    const today = TP.dayKey(TP.now()), o = TP.store.get(outKey(), null);
    return o && o.day === today && Array.isArray(o.items) ? o : { day: today, items: [] };
  }
  function saveOut(o) { TP.store.set(outKey(), o); renderOut(); }
  const drivingNote = () => TP.toast(`⏸️ مش دلوقتي — علشان انت سايق يا ${first(S.person.name)}. الرسالة محفوظة، وهفكّرك تبعتها أول ما تقف`, 'warn');
  function offerOut(item, later) {
    const o = outbox(); o.items.push(Object.assign({ at: TP.now() }, item)); saveOut(o);
    if (later || moving()) { drivingNote(); return; }
    openOut();
  }
  const waShare = text => 'https://wa.me/?text=' + encodeURIComponent(text || '');
  function openOut() {
    const o = outbox(); if (!o.items.length) return;
    if (moving()) { drivingNote(); return; }
    const trip = o.items.find(x => x.kind === 'trip');
    if (trip) {
      o.items = o.items.filter(x => x !== trip); saveOut(o);
      const m = allMissions().find(x => x.id === trip.missionId), step = m && O.missionSteps(m).find(x => x.key === trip.stepKey);
      if (m && step) tellCustomers(m, step);
      return;
    }
    const items = o.items.filter(x => x.kind === 'line'); if (!items.length) return;
    const text = items.map(x => x.text).join('\n\n'), group = (items.find(x => x.group) || {}).group || '';
    const done = () => { const o2 = outbox(); o2.items = o2.items.filter(x => x.kind !== 'line'); saveOut(o2); TP.closeModal(); };
    TP.openModal('📤 ابعت لجروب الخط', `
      <div class="gm-pre">${esc(text)}</div>
      <p class="modal-text">دوس "ابعت للجروب" — واتساب هيفتح والرسالة مكتوبة، اختار جروب الخط ودوس إرسال.</p>
      <div class="gm-acts">
        <a class="btn btn-primary btn-block" id="oSend" href="${esc(waShare(text))}" target="_blank" rel="noopener">📤 ابعت للجروب</a>
        ${group ? `<a class="btn btn-ghost btn-block" id="oGroup" href="${esc(group)}" target="_blank" rel="noopener">📋 انسخ الرسالة وافتح جروب الخط</a>` : ''}
        <button type="button" class="btn btn-ghost btn-block" id="oLater">⏸️ مش دلوقتي — علشان انت سايق يا ${esc(first(S.person.name))}</button>
      </div>`, null, { noSave: true });
    TP.$('#oSend').onclick = done;
    const g = TP.$('#oGroup'); if (g) g.onclick = () => { copyText(text); done(); };
    TP.$('#oLater').onclick = () => { remindAt = Date.now(); TP.closeModal(); TP.toast('الرسالة محفوظة — هفكّرك أول ما تقف 👍'); };
  }
  function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(text).then(() => TP.toast('اتنسخت ✓ — في الجروب دوس مطوّل والصق'), () => {}); return; } } catch (e) { /* fall back */ }
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); TP.toast('اتنسخت ✓ — في الجروب دوس مطوّل والصق'); } catch (e) { /* ignore */ } t.remove();
  }
  /** GPS tick: the car stood still for 30 s with a message waiting → remind (at most every 3 minutes). */
  function outTick() {
    if (moving()) stillSince = 0; else if (!stillSince) stillSince = Date.now();
    const o = outbox();
    if (o.items.length && stillSince && Date.now() - stillSince > 30000 && Date.now() - remindAt > 180000) {
      remindAt = Date.now();
      try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) { /* ignore */ }
      TP.toast(o.items.some(x => x.kind === 'trip') ? '📤 فيه رسالة للعميل مستنياك — دوس عليها تحت' : '📤 فيه رسالة للجروب مستنياك — دوس عليها تحت', 'warn');
    }
    renderOut();
  }
  function renderOut() {
    let el = TP.$('#dvOut');
    if (!el) { el = document.createElement('button'); el.type = 'button'; el.id = 'dvOut'; el.className = 'dv-out'; el.onclick = openOut; document.body.appendChild(el); }
    const n = outbox().items.length, mv = moving();
    el.hidden = !n;
    el.classList.toggle('mv', mv);
    el.textContent = !n ? '' : mv ? `⏸️ ${n === 1 ? 'رسالة' : n + ' رسايل'} مستنية — ابعتها لما تقف` : `📤 ${n === 1 ? 'فيه رسالة' : 'فيه ' + n + ' رسايل'} مستنياك — دوس وابعت`;
  }
  /** The line group's message for one step: what happened, when, how long since the last point, who rode. */
  function lineGroupText(line, day, step, ev, doc) {
    const at = (ev[step.key] && ev[step.key].at) || TP.now(), t = TP.fmtTime(at), f = st.companies[line.factoryId] || {}, fname = f.name || 'المصنع';
    const mins = (a, b) => Math.max(0, Math.round((b - a) / 60000));
    const steps = stepsOf(line, day, ev), idx = steps.findIndex(x => x.key === step.key);
    const prev = idx > 0 ? steps.slice(0, idx).reverse().find(x => ev[x.key] && x.phase === step.phase) : null;
    const leg = prev && step.kind === 'arr' ? ` (${mins(ev[prev.key].at, at)} دقيقة من ${prev.target === 'factory' ? fname : prev.name})` : '';
    const who = c => TP.i18n.honor('ar', c.name, c.sex);
    let body;
    if (step.target === 'point' && step.kind === 'arr') body = `📍 وصلت *${step.name}* — ${t}${leg}`;
    else if (step.target === 'point' && step.kind === 'dep') {
      const cs = O.lineCustomers(line).filter(c => c.pointIdx === step.i), arr = ev['p' + step.i + '_arr'];
      const ns = cs.filter(c => doc && doc.noshow && doc.noshow[c.id]), sk = cs.filter(c => !ns.includes(c) && skipsDay(c, day)), rd = cs.filter(c => !ns.includes(c) && !sk.includes(c));
      body = [`✅ اتحركت من *${step.name}* — ${t}${arr ? ` (استنيت ${mins(arr.at, at)} دقيقة)` : ''}`,
        rd.length ? `ركب: ${rd.map(who).join('، ')}` : '', ns.length ? `⏳ مجاش: ${ns.map(who).join('، ')}` : '', sk.length ? `📝 مش راكب النهارده: ${sk.map(who).join('، ')}` : ''].filter(Boolean).join('\n');
    } else if (step.key === 'fm_arr') {
      const ats = steps.filter(x => x.phase === 'm' && x.key !== 'fm_arr' && ev[x.key]).map(x => ev[x.key].at);
      body = `🏭 وصلت *${fname}* — ${t}${leg}${ats.length ? `\nمدة الرحلة: ${mins(Math.min(...ats), at)} دقيقة` : ''}`;
    } else if (step.key === 'fe_arr') body = `🏭 وصلت *${fname}* للرجوع — ${t}`;
    else if (step.key === 'fe_dep') body = `🚗 اتحركت من *${fname}* (الرجوع) — ${t}`;
    else body = `🏁 خلصت اليوم — ${t}`;
    return `🚗 *${line.name}* — الكابتن ${first(S.person.name)}\n${body}`;
  }
  function queue() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); }
  function render() {
    if (!S.ready || !S.person) return;
    syncTrack();
    renderStatus();
    renderOut();
    checkNew();
    checkWatch();
    TP.$$('.dv-nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
    // "عربيتي" (trip order, custody, fuel, salary) only for a driver who has it
    const car = !!(TP.dvCar && TP.dvCar.available()), carBtn = TP.$('.dv-nav [data-tab="car"]');
    if (carBtn) carBtn.hidden = !car;
    // "حسابي" is pay per trip / shift — a tourism driver has a monthly salary (in "عربيتي")
    const acct = S.person.driverKind !== 'tourism', acctBtn = TP.$('.dv-nav [data-tab="account"]');
    if (acctBtn) acctBtn.hidden = !acct;
    // "التدريب" — tourism captains only (training.js)
    const train = !!(TP.dvTrain && TP.dvTrain.available()), trBtn = TP.$('.dv-nav [data-tab="train"]');
    if (trBtn) trBtn.hidden = !train;
    const tb = TP.$('#tBadge'); if (tb) tb.hidden = !(train && TP.dvTrain.newPhrase());
    // "كلّم كريم" — tourism captains only (karim.js)
    const kc = !!(TP.dvKarim && TP.dvKarim.available()), kcBtn = TP.$('.dv-nav [data-tab="karim"]');
    if (kcBtn) kcBtn.hidden = !kc;
    if (kc) TP.dvKarim.start();
    const kb = TP.$('#kBadge'); if (kb) kb.hidden = !(kc && TP.dvKarim.hasReply());
    TP.$('.dv-nav').style.gridTemplateColumns = `repeat(${2 + (car ? 1 : 0) + (acct ? 1 : 0) + (train ? 1 : 0) + (kc ? 1 : 0)}, 1fr)`;
    if (st.tab === 'car' && !car) st.tab = 'today';
    if (st.tab === 'account' && !acct) st.tab = 'today';
    if (st.tab === 'train' && !train) st.tab = 'today';
    if (st.tab === 'karim' && !kc) st.tab = 'today';
    ['today', 'missions', 'account', 'car', 'train', 'karim'].forEach(t => { const el = TP.$('#tab-' + t); if (el) el.hidden = st.tab !== t; });
    if (st.tab === 'today') renderToday(); else if (st.tab === 'missions') renderMissions(); else if (st.tab === 'car') renderCar(); else if (st.tab === 'train') TP.dvTrain.render(TP.$('#tab-train')); else if (st.tab === 'karim') TP.dvKarim.render(TP.$('#tab-karim')); else renderAccount();
    const openM = allMissions().filter(m => (m.status === 'assigned' || m.status === 'active') && m.day <= TP.dayKey(TP.now())).length;
    const b = TP.$('#mBadge'); b.hidden = !openM; b.textContent = openM;
    TP.hydrateIcons(TP.$('#app'));
    updateDistances();
    checkWake();
  }
  /** "عربيتي" — drawn by fleet.js; never redrawn under the driver's fingers while he types. */
  function renderCar() {
    const root = TP.$('#tab-car'), a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    TP.dvCar.keep(root);
    TP.dvCar.render(root);
  }
  function renderStatus() {
    const el = TP.$('#status'); if (!el) return;
    const net = st.online ? (st.pending ? `<span class="st st-warn">بيتبعت ${st.pending}…</span>` : '<span class="st st-ok">متصل</span>')
      : `<span class="st st-danger">مفيش نت${st.pending ? ` — ${st.pending} مستنية` : ''}</span>`;
    const gps = { ok: '<span class="st st-ok">الموقع شغال</span>', wait: '<span class="st st-info">بيدوّر على الموقع…</span>', weak: '<span class="st st-warn">إشارة الموقع ضعيفة</span>', denied: '<span class="st st-danger">الموقع مقفول</span>', none: '<span class="st st-off">الموبايل مفيهوش موقع</span>' }[st.gps] || '';
    const clock = Math.abs(TP.clockSkew || 0) > 5 * 60000 ? '<span class="st st-warn">ساعة الموبايل مش مظبوطة — التطبيق بيصححها</span>' : '';
    el.innerHTML = net + gps + clock;
  }

  function stepBadges(e) {
    if (!e) return '';
    return [e.auto ? '<span class="badge-s auto">تلقائي</span>' : '', e.far ? `<span class="badge-s far">بعيد ${esc(O.fmtDist(e.dist))}</span>` : '',
      e.noGps ? '<span class="badge-s nogps">بدون موقع</span>' : '', e.by === 'staff' ? '<span class="badge-s staff">سجلتها الإدارة</span>' : ''].join('');
  }
  const mapLink = (loc, label) => { const u = TP.mapsUrl(loc); return u ? `<a class="link" href="${esc(u)}" target="_blank" rel="noopener">${TP.icon('pin', 15)}${esc(label || 'الخريطة')}</a>` : ''; };
  const distSpan = loc => loc && isFinite(loc.lat) ? `<span data-dist="${loc.lat},${loc.lng}"></span>` : '';

  /* ---------- (23 Dec) "جهّز موبايلك": one red card with every missing phone permission or setting, each with its own button ---------- */
  const PC = { perm: {}, sent: '' };
  const android = () => /Android/i.test(navigator.userAgent || '');
  function pcQuery() {
    if (!navigator.permissions || !navigator.permissions.query) return;
    ['geolocation', 'microphone'].forEach(n => navigator.permissions.query({ name: n }).then(r => {
      const up = () => { if (PC.perm[n] !== r.state) { PC.perm[n] = r.state; if (S.ready) render(); } };
      up(); r.onchange = up;
    }).catch(() => {}));
  }
  function pushJoined() {
    const t = TP.dayKey(TP.now());
    [t, O.addDays(t, 1)].forEach(day => TP.fb.set('wake/' + day, { rebuildDriver: true, day }, true).catch(() => {}));
  }
  /** (23 Dec) the fixed, ordered steps of a company phone — each one ok / missing / unknown (still checking) */
  function pcAll() {
    const push = TP.push.state(), L = [];
    // (v8) the tracker reads the phone's real settings from Android itself — trusted over Chrome's guesses when fresh
    const np = trk && trk.perms && TP.now() - (trk.perms.at || 0) < 3 * 3600000 ? trk.perms : null;
    const add = (k, t, d, b, ok) => { if (ok !== null) L.push({ k, t, d, b, ok: !!ok }); };
    add('inst', 'تثبيت البرنامج', 'على الشاشة الرئيسية', 'ثبّت', TP.install ? TP.install.installed() : true);
    add('push', 'التنبيهات', 'علشان منبه الصحيان والمشاوير يوصلك', 'فعّل', push === 'unsupported' ? null : push === 'granted');
    add('gps', 'الموقع (GPS)', 'اختار "سماح"', 'فعّل', np && np.loc === false ? false : st.gps === 'denied' ? false : PC.perm.geolocation ? PC.perm.geolocation === 'granted' : null);
    add('mic', 'المايك', 'للتدريب و"قول لكريم"', 'فعّل', np && np.mic !== null && np.mic !== undefined ? (np.mic || TP.store.get('tp-mic-ok', false)) : PC.perm.microphone === 'granted' || TP.store.get('tp-mic-ok', false) || (trk && trk.ok && (trk.ver || 0) >= 6) ? true : PC.perm.microphone ? false : null);
    if (android()) {
      const alive = trk ? !!(trk.ok && (!trk.seen || TP.now() - trk.seen < 36 * 3600000)) : null;
      add('trk', 'برنامج التتبع', 'افتحه ووافق على كل الأذونات', 'افتح', alive);
      add('trkUp', 'منبه الصحيان (التتبع نسخة ' + TRK_MIN + ')', 'حدّث برنامج التتبع', 'حدّث', alive ? (trk.ver || 0) >= TRK_MIN : alive === false ? false : null);
    }
    if (TP.loud) add('loud', 'صوت التنبيه العالي', 'يرن زي المنبه', 'ظبّط', TP.loud.done());
    if (kind() !== 'line') add('ring', 'تنبيه المشوار زي المكالمة', 'صوت Chrome = رنة مكالمة', 'ظبّط', TP.store.get('tp-soundset', false));
    if (TP.voice && TP.voice.available() && TP.voice.cfg().on) add('tts', 'الصوت العربي', 'علشان التطبيق يكلمك بالعربي', 'ظبّط', TP.voice.hasArabic() || (np && np.ttsAr === true) || TP.store.get('tp-tts-ok', false));
    return L;
  }
  const pcItems = () => pcAll().filter(i => !i.ok);
  function phoneCard() {
    const all = pcAll(), items = all.filter(i => !i.ok), done = all.length - items.length;
    // management sees what is missing on each driver's phone (devices/{uid}.permsOk)
    const sig = items.map(i => i.k).join(',');
    if (sig !== PC.sent && TP.fb.user()) { PC.sent = sig; TP.fb.update('devices/' + TP.fb.user().uid, { permsOk: { missing: items.map(i => i.k), done, total: all.length, at: TP.now() } }).catch(() => {}); }
    if (!items.length) return '';
    const pct = Math.round(done / all.length * 100);
    return `<section class="card" style="border:2px solid var(--danger);background:#fff1ef;position:sticky;top:6px;z-index:5">
      <div class="wake-row"><span style="font-size:26px">📱</span><div style="flex:1"><b style="color:var(--danger)">جهّز موبايلك — خلّصت ${done} من ${all.length} · فاضل ${items.length}</b><div class="small muted">إجباري — دوس على الخطوة اللي عليها ⚠️ ووافق على اللي يطلع لك</div></div></div>
      <div style="height:8px;border-radius:8px;background:#f3d3cf;margin-top:8px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--ok)"></div></div>
      ${all.map((i, n) => `<div class="wake-row" style="margin-top:8px;border-top:1px solid #f3d3cf;padding-top:8px;${i.ok ? 'opacity:.55' : ''}"><b style="min-width:22px">${n + 1}</b><span>${i.ok ? '✅' : '⚠️'}</span><div style="flex:1"><b>${i.t}</b>${i.ok ? '' : `<div class="small muted">${i.d}</div>`}</div>${i.ok ? '' : `<button type="button" class="btn btn-primary btn-sm" data-pc="${i.k}">${i.b}</button>`}</div>`).join('')}
    </section>`;
  }
  const pcSteps = (title, steps, done) => TP.openModal(title, `<ol class="modal-text" style="padding-inline-start:20px;line-height:2">${steps.map(s => `<li>${s}</li>`).join('')}</ol>`, done || null, done ? { saveLabel: 'خلصت ✓' } : { noSave: true });
  function pcBind(root) {
    root.querySelectorAll('[data-pc]').forEach(b => b.onclick = async () => {
      const k = b.dataset.pc;
      if (k === 'push') {
        if (TP.push.state() === 'denied') return pcSteps('افتح التنبيهات', ['دوس على علامة 🔒 أو ⓘ جنب عنوان الموقع فوق', 'اختار <b>الأذونات</b> ← <b>الإشعارات</b>', 'اختار <b>سماح</b>', 'ارجع للبرنامج']);
        const ok = await TP.push.enable(); if (ok) pushJoined();
        TP.toast(ok ? 'التنبيهات اتفعلت ✓' : 'دوس "سماح" لما يطلع لك السؤال', ok ? '' : 'warn'); render();
      } else if (k === 'gps') {
        if (PC.perm.geolocation === 'denied' || st.gps === 'denied') return pcSteps('افتح الموقع', ['دوس على علامة 🔒 أو ⓘ جنب عنوان الموقع فوق', 'اختار <b>الأذونات</b> ← <b>الموقع</b>', 'اختار <b>سماح</b>', 'وتأكد إن الـ GPS شغال في الموبايل']);
        navigator.geolocation.getCurrentPosition(() => { st.gps = 'ok'; render(); }, () => render(), { enableHighAccuracy: true, timeout: 15000 });
      } else if ((k === 'mic' || k === 'gps') && trk && trk.perms && (trk.perms[k === 'mic' ? 'mic' : 'loc'] === false)) {
        location.href = 'tpsync://browser';
        setTimeout(() => pcSteps(k === 'mic' ? 'افتح المايك' : 'افتح الموقع', ['في الصفحة اللي اتفتحت: <b>الأذونات</b>', k === 'mic' ? '<b>الميكروفون</b> ← <b>السماح أثناء استخدام التطبيق</b>' : '<b>الموقع</b> ← <b>السماح أثناء استخدام التطبيق</b>', 'ارجع للتطبيق ودوس <b>خلصت</b>'], () => { if (k === 'mic') TP.store.set('tp-mic-ok', true); render(); }), 800);
      } else if (k === 'mic') {
        if (PC.perm.microphone === 'denied') return pcSteps('افتح المايك', ['دوس على علامة 🔒 أو ⓘ جنب عنوان الموقع فوق', 'اختار <b>الأذونات</b> ← <b>الميكروفون</b>', 'اختار <b>سماح</b>', 'ارجع للتطبيق ودوس <b>خلصت</b>'], () => { TP.store.set('tp-mic-ok', true); render(); });
        try { const m = await navigator.mediaDevices.getUserMedia({ audio: true }); m.getTracks().forEach(t => t.stop()); TP.store.set('tp-mic-ok', true); TP.toast('المايك اتفعل ✓'); } catch (e) {
          // the mic would not open: the steps, and "خلصت" closes the step for good
          pcSteps('افتح المايك', ['افتح <b>الإعدادات</b> في الموبايل ← <b>التطبيقات</b> ← <b>Chrome</b>', 'ادخل <b>الأذونات</b> ← <b>الميكروفون</b> ← <b>السماح أثناء استخدام التطبيق</b>', 'ارجع لـ Chrome: 🔒 جنب العنوان ← <b>الأذونات</b> ← <b>الميكروفون: سماح</b>', 'ارجع للتطبيق ودوس <b>خلصت</b>'], () => { TP.store.set('tp-mic-ok', true); render(); });
        }
        render();
      } else if (k === 'trk') {
        location.href = setupLink();   // opens the tracker (or downloads it when it isn't there) and links it
      } else if (k === 'tts') {
        try { location.href = 'intent:#Intent;action=com.android.settings.TTS_SETTINGS;end'; } catch (e) { /* */ }
        setTimeout(() => pcSteps('الصوت العربي', ['في الصفحة اللي اتفتحت: اختار <b>محرك Google</b>', 'دوس ⚙️ جنبه ← <b>تثبيت بيانات الصوت</b>', 'اختار <b>العربية</b> ونزّلها', 'ارجع للتطبيق ودوس <b>خلصت</b>'], () => { TP.store.set('tp-tts-ok', true); render(); }), 800);
      } else if (k === 'trkUp') {
        location.href = APK;
        setTimeout(() => pcSteps('تسطيب برنامج التتبع', ['استنى التحميل يخلص', 'افتح الملف <b>TP-Tracker.apk</b> من الإشعارات', 'لو سألك: اختار <b>الإعدادات</b> ← شغّل <b>السماح من المصدر ده</b>', 'دوس <b>تثبيت</b> أو <b>تحديث</b>', 'افتح البرنامج ووافق على كل الأذونات (الموقع: <b>طول الوقت</b>)']), 1200);
      } else if (k === 'loud') TP.loud.guide();
      else if (k === 'ring') soundGuide();
      else if (k === 'bat') pcSteps('البطارية', ['افتح <b>الإعدادات</b> في الموبايل', 'ادخل <b>التطبيقات</b> ← <b>Chrome</b> ← <b>البطارية</b>', 'اختار <b>غير مقيّد</b>', 'كرّر نفس الخطوات لبرنامج <b>TP Tracker</b>'], () => { TP.store.set('tp-battery', true); render(); });
      else if (k === 'inst') { await TP.install.prompt(); render(); }
    });
  }
  /* (23 Dec) the tracker (v7) rings the wake-up itself like the clock app: it reads trk/{uid}/alarm */
  let alarmSent = '';
  function syncAlarm() {
    if (!TP.fb.rtSet && !TP.fb.rtUpdate) return;
    const w = myWake(), u = TP.fb.user(); if (!u) return;
    const ok = !!(w && w.ack && w.ack.awakeAt && w.ack.awakeAt >= w.wakeAt - 30 * 60000 && w.ack.method !== 'opened');
    const a = w ? { at: w.wakeAt, day: w.day, label: `${w.job.afternoon ? 'جاهز للمشوار؟ ' : ''}${w.job.label} — ${TP.fmtTime(w.job.at)}`, done: ok } : null;
    const key = JSON.stringify(a); if (key === alarmSent) return;
    const cur = trk && trk.alarm;
    if (a && cur && cur.at === a.at && cur.done && !a.done) a.done = true;   // pressed on the phone alarm: keep it off
    alarmSent = key;
    (TP.fb.rtUpdate ? TP.fb.rtUpdate('trk/' + u.uid, { alarm: a }) : TP.fb.rtSet('trk/' + u.uid + '/alarm', a)).catch(() => { alarmSent = ''; });
  }
  function renderToday() {
    const root = TP.$('#tab-today'), entries = todayEntries(), today = TP.dayKey(TP.now());
    let html = '';
    html += phoneCard(); syncAlarm();
    if (TP.wx) html += TP.wx.card();
    if (st.gps === 'denied') html += `<div class="banner danger">${TP.icon('pin')}<span>الموقع مقفول. افتحه من إعدادات الموبايل للمتصفح ده، علشان التسجيل التلقائي وعلشان الإدارة تعرف إنك وصلت.</span></div>`;
    if (st.myIncidents.length) html += `<div class="banner danger">${TP.icon('bell')}<span>بلاغك وصل للإدارة (${esc(O.incidentName(st.myIncidents[0].kind))}) — هيكلموك حالاً.</span></div>`;
    if (TP.dvCar) html += TP.dvCar.custodyBanner();
    // step 1 of the phone setup: install the app (keeps the sign-in and the alarms), then the notifications in the wake card
    html += S.googleBar({ dismiss: false });
    html += wakeCard();
    if (TP.dvKarim && TP.dvKarim.available()) html += `<section class="glass card"><b>🤖 كريم:</b> ${new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير'} يا كابتن ${esc((S.person.name || '').split(' ')[0])}، أنا معاك أي وقت، ومتابع رحلتك لحظة بلحظة علشان أساعدك.<div style="margin-top:8px"><button type="button" class="btn btn-primary" data-talkk>💬 اضغط هنا وكلّمني</button></div></section>`;
    // tourism / trips drivers: make the new-trip notification ring like a call (one-time phone setting)
    if (false) html += `<section class="glass card"><div class="wake-row">${TP.icon('bell', 26)}<div style="flex:1"><b>خلّي تنبيه المشوار يرن زي المكالمة</b><div class="small muted">مرة واحدة بس — علشان متفوتكش أي رحلة</div></div><button type="button" class="btn btn-primary btn-sm" id="soundHow">إزاي؟</button></div></section>`;
    html += `<div class="banner info" style="justify-content:space-between"><b>${esc(TP.fmtDay(TP.now()))}</b><span class="muted small">خلي التطبيق مفتوح وإنت شغال</span></div>`;
    if (!entries.length) {
      html += `<section class="glass card"><div class="empty">مفيش خط عليك النهارده.<br><span class="small">لو عندك مشاوير هتلاقيها في "المشاوير".</span></div></section>`;
    }
    entries.forEach(en => { html += lineCard(en, today); });
    root.innerHTML = html;
    if (TP.wx) TP.wx.play(root);
    root.querySelectorAll('[data-talkk]').forEach(b => b.onclick = () => { const k = TP.$('.dv-nav [data-tab="karim"]'); if (k) k.click(); });
    root.querySelectorAll('[data-press]').forEach(b => b.onclick = () => {
      const [lid, day, key] = b.dataset.press.split('|');
      const en = todayEntries().find(x => x.line.id === lid && x.day === day); if (!en) return;
      const step = stepsOf(en.line, day, (en.doc && en.doc.events) || {}).find(s => s.key === key); if (!step) return;
      armOrRun(b.dataset.press, () => recordLine(en.line, day, step, false));
    });
    bindCustomers(root);
    if (TP.dvCar) TP.dvCar.bindBanner(root);
    root.querySelectorAll('[data-ot]').forEach(b => b.onclick = () => askOvertime(b.dataset.ot));
    const wr = root.querySelector('#wReady'); if (wr) wr.onclick = () => markReady();
    const wc = root.querySelector('#wChange'); if (wc) wc.onclick = () => changeWake();
    const wph = root.querySelector('#wPhone'); if (wph) wph.onclick = () => phoneAlarm();
    const sh = root.querySelector('#soundHow'); if (sh) sh.onclick = soundGuide;
    if (TP.install) TP.install.bind(root);
    if (TP.loud) TP.loud.bind(root);
    S.googleBind(root);
    pcBind(root);
    const wp = root.querySelector('#wPush'); if (wp) wp.onclick = () => TP.push.enable().then(ok => { if (ok) pushJoined(); TP.toast(ok ? 'التنبيهات اتفعلت ✓' : TP.i18n.t('ar', 'pushFail'), ok ? '' : 'warn', ok ? 0 : 15000); render(); });
  }

  function lineCard(en, today) {
    const line = en.line, f = st.companies[line.factoryId] || {};
    if (en.replaced) {
      return `<section class="glass card"><div class="dv-h"><div><h2>${esc(line.name)}</h2><div class="sub">${esc(f.name || '')}</div></div></div>
        <div class="banner warn">${TP.icon('users')}<span>النهارده فيه سواق بديل على الخط ده. مش مطلوب منك تسجّل.</span></div></section>`;
    }
    const ev = (en.doc && en.doc.events) || {}, steps = stepsOf(line, en.day, ev), ni = O.nextIndex(steps, ev), part = O.part(ev);
    const off = st.dayOff.find(o => o.day === en.day && (o.factoryId === 'all' || o.factoryId === line.factoryId));
    const chip = part === 'full' ? '<span class="st st-ok">يوم كامل</span>' : part === 'half' ? '<span class="st st-info">نص يوم</span>' : '<span class="st st-off">لسه مبدأش</span>';
    let html = `<section class="glass card"><div class="dv-h"><div><h2>${esc(line.name)}</h2><div class="sub">${esc(f.name || '')}${line.morningTime ? ' · الصبح ' + esc(O.hm12(line.morningTime)) : ''}${line.eveningTime ? ' · الرجوع ' + esc(O.hm12(line.eveningTime)) : ''}</div></div>${chip}</div>`;
    if (en.isSub) html += `<div class="banner warn" style="margin-bottom:10px">${TP.icon('users')}<span>إنت السواق البديل على الخط ده النهارده.</span></div>`;
    if (en.day !== today) html += `<div class="banner info" style="margin-bottom:10px">${TP.icon('clock')}<span>ده يوم امبارح — لسه مخلصش.</span></div>`;
    if (off) html += `<div class="banner warn" style="margin-bottom:10px">${TP.icon('calendar')}<span>${off.type === 'cancelled' ? 'الإدارة لغت شغل النهارده' : 'النهارده إجازة'}${off.note ? ' — ' + esc(off.note) : ''}</span></div>`;
    if (line.notes) html += `<p class="small muted" style="margin-bottom:10px">${TP.icon('file', 15)} ${esc(line.notes)}</p>`;
    const next = steps[ni];
    if (next) {
      const pk = `${line.id}|${en.day}|${next.key}`, armed = st.armed === pk;
      const sub = armed ? 'دوس تاني للتأكيد' : (next.guests && next.guests.length && next.kind === 'arr' ? next.guests.length + ' عميل: ' + next.guests.slice(0, 4).join('، ') + (next.guests.length > 4 ? '…' : '') : (next.note || ''));
      html += `<button type="button" class="act ${armed ? 'armed' : ''}" data-press="${esc(pk)}">${TP.icon(next.kind === 'end' ? 'check' : next.kind === 'dep' ? 'arrow' : 'pin', 30)}<span><b>${esc(next.label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}${armed ? '' : `<small>${distSpan(next.loc)}</small>`}</span></button>`;
      if (next.target === 'point') html += pointCustomers(line, en, next, ev);
    } else {
      html += `<div class="banner ok">${TP.icon('check')}<span>اليوم خلص — متشكرين.</span></div>`;
    }
    // live evening wait + overtime
    const pills = [];
    if (ev.fe_arr) {
      const mins = ev.fe_dep ? O.waitMin(ev) : Math.max(0, Math.round((TP.now() - ev.fe_arr.at) / 60000));
      pills.push(`<div class="pill"><span>انتظار المسا${ev.fe_dep ? '' : ' (شغال)'}</span><strong>${mins} دقيقة</strong></div>`);
    }
    const ot = en.doc && en.doc.ot;
    if (ot) {
      const s = O.OT_STATUS[ot.status] || ['', 'st-off'];
      pills.push(`<div class="pill"><span>السهرة ${esc(O.otTierLabel(ot.tier, st.settings))}</span><strong><span class="st ${s[1]}">${s[0]}</span></strong></div>`);
    }
    if (pills.length) html += `<div class="sum-row">${pills.join('')}</div>`;
    if (!ot && ev.fm_arr && en.doc) html += `<button type="button" class="btn btn-ghost btn-block" style="margin-top:12px" data-ot="${esc(en.doc.id)}">${TP.icon('clock', 18)}طلب سهرة</button>`;
    const skipped = (line.points || []).filter((p, i) => skipSet(line, en.day).has(i) && !ev[`p${i}_arr`]);
    if (skipped.length) html += `<div class="banner info" style="margin-top:10px">${TP.icon('users')}<span>مش هتعدي على: ${skipped.map(p => esc(p.name)).join('، ')} — العملاء قالوا مش راكبين النهارده.</span></div>`;
    // timeline
    html += `<ol class="tl">${steps.map((s, i) => {
      const e = ev[s.key], cls = e ? 'done' : i === ni ? 'next' : i < ni ? 'skipped' : '';
      const pk = `${line.id}|${en.day}|${s.key}`;
      const locked = s.phase === 'e' && !ev.fm_arr;   // the evening comes after the morning factory arrival
      const right = e ? `<span class="time">${esc(TP.fmtTime(e.at))}</span>`
        : i === ni || locked ? '' : `<button type="button" class="rec ${st.armed === pk ? 'armed' : ''}" data-press="${esc(pk)}">${st.armed === pk ? 'أكّد' : 'سجّل'}</button>`;
      const guests = s.kind === 'arr' && s.target === 'point' && s.guests.length ? `<div class="guests">${s.custs.map(c => esc(c.name) + (c.h && skipsDay(c, en.day) ? ' <span class="badge-s nogps">مش راكب</span>' : '')).join(' · ')}</div>` : '';
      return `<li class="${cls}"><span class="dot">${e ? '✓' : i + 1}</span><div><b>${esc(s.label)}</b>
        <div class="meta">${stepBadges(e)}${!e && s.kind !== 'end' ? mapLink(s.loc, s.target === 'factory' ? 'لوكيشن المصنع' : 'لوكيشن النقطة') : ''}${!e && i < ni ? '<span class="badge-s far">اتعدّت</span>' : ''}</div>${guests}</div>${right}</li>`;
    }).join('')}</ol></section>`;
    return html;
  }

  /** The customers of the point the car is going to / standing at: call, WhatsApp, "مجاش". */
  function pointCustomers(line, en, step, ev) {
    const cs = O.custsOf((line.points || [])[step.i]).filter(c => c.name);
    if (!cs.length) return '';
    const arr = ev[`p${step.i}_arr`], waited = arr ? (TP.now() - arr.at) / 60000 : 0, doc = en.doc || {};
    return `<div class="custs">${cs.map(c => custRow(c, en.day, {
      noshowOk: !!arr && !ev[`p${step.i}_dep`] && waited >= (Number(st.settings.noShowWaitMin) || 5) && !O.riderOf(doc, c.id),
      rider: O.riderOf(doc, c.id), key: `l|${line.id}|${en.day}|${c.id}`, where: step.name, arrived: !!arr
    })).join('')}</div>`;
  }
  function custRow(c, day, o) {
    const t = c.h ? st.track[c.h] : null, today = t && t.day === day;
    const skip = !!c.h && O.skipsOn(t, day);
    const seen = today && t.ack && t.ack.seq === t.seq && ['arrived', 'evening', 'near'].includes(t.st);
    const rider = o.rider;
    const chip = skip ? '<span class="st st-off">قال مش راكب</span>' : rider && rider.s === 'noshow' ? '<span class="st st-danger">مجاش</span>' : rider && rider.s === 'picked' ? '<span class="st st-ok">ركب</span>'
      : seen ? '<span class="st st-ok">شاف الرسالة ✓</span>' : today && t.st === 'arrived' ? '<span class="st st-warn">لسه مشافش</span>' : '';
    const msg = o.arrived ? TP.i18n.t('ar', 'lineArrived', { where: o.where || '' }) : TP.i18n.t('ar', 'lineOnWay');
    // trips and airports: always English, VIP (the GM's design) — lines stay as they are
    const wa = !c.phone ? '' : o.m && TP.vipDriverMsg ? TP.waLink(c.phone, TP.vipDriverMsg(o.m, S.person, o.arrived, c)) : TP.waLink(c.phone, `${msg}\nالسواق ${S.person.name}${S.person.code ? ' — كود ' + S.person.code : ''} من Three Pyramids Travel\nتابع العربية من اللينك اللي وصلك من الشركة.`);
    const noPush = c.h && t && !t.fcm;
    const said = t && t.cust ? (t.cust.out ? '<span class="st st-ok">العميل طالع من الصالة ✓</span>' : t.cust.landed ? '<span class="st st-info">العميل نزل من الطيارة ✓</span>' : '') : '';
    const home = c.home && isFinite(c.home.lat) ? ` <a class="small" href="https://www.google.com/maps/search/?api=1&query=${c.home.lat},${c.home.lng}" target="_blank" rel="noopener">البيت 📍</a>` : '';
    return `<div class="cust"><div class="cust-n"><b>${esc(c.name)}</b>${home}${chip}${said}${noPush && !skip ? '<small class="muted">ماعندوش إشعارات — ابعتله واتساب</small>' : ''}</div>
      <div class="cust-a">${c.phone ? `<a class="icon-btn" href="${esc(TP.telLink(c.phone))}" title="اتصل">${TP.icon('phone', 18)}</a>` : ''}${wa ? `<a class="btn btn-sm ${noPush ? 'btn-primary' : 'btn-ghost'}" href="${esc(wa)}" target="_blank" rel="noopener">واتساب</a>` : ''}
        ${o.pickOk ? `<button type="button" class="btn btn-sm btn-primary ${st.armed === 'pk' + o.key ? 'armed' : ''}" data-pick="${esc(o.key)}">${st.armed === 'pk' + o.key ? 'أكّد' : 'ركب'}</button>` : ''}
        ${o.noshowOk && !skip ? `<button type="button" class="btn btn-sm btn-ghost" data-noshow="${esc(o.key)}">مجاش</button>` : ''}
        ${o.m && c.lang && c.lang !== 'ar' ? `<button type="button" class="btn btn-sm btn-gold" data-guestm="${esc(o.key)}">${esc(TP.i18n.info(c.lang).name)} — رسالة</button>` : ''}</div></div>`;
  }
  function bindCustomers(root) {
    root.querySelectorAll('[data-noshow]').forEach(b => b.onclick = () => {
      const [k, oid, day, cid] = b.dataset.noshow.split('|');
      if (k === 'l') { const en = todayEntries().find(x => x.line.id === oid && x.day === day); const c = en && O.lineCustomers(en.line).find(x => x.id === cid); if (c) noShow('line', en.line, c, day).catch(e => TP.toast(TP.errorText(e), 'warn')); }
      else { const m = allMissions().find(x => x.id === oid); const c = m && (m.customers || []).find(x => x.id === cid); if (c) noShow('mission', m, c, m.day).catch(e => TP.toast(TP.errorText(e), 'warn')); }
    });
    root.querySelectorAll('[data-guestm]').forEach(b => b.onclick = () => {
      const [, oid, , cid] = b.dataset.guestm.split('|'), m = allMissions().find(x => x.id === oid), c = m && (m.customers || []).find(x => x.id === cid);
      if (c) TP.guest.compose(m, c, null, S.person, (TP.dvCar && TP.dvCar.vehicle && TP.dvCar.vehicle()) || '');   // the driver has no link to send — the ready messages + "ترجم وابعت"
    });
    root.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const [, oid, , cid] = b.dataset.pick.split('|'), m = allMissions().find(x => x.id === oid), c = m && (m.customers || []).find(x => x.id === cid);
      if (c) armOrRun('pk' + b.dataset.pick, () => picked(m, c));
    });
  }

  function askOvertime(dayId) {
    let tier = 0;
    const tiers = [1, 2, 3];
    TP.openModal('طلب سهرة', `<p class="modal-text" style="margin-bottom:10px">اختار السهرة لحد إمتى. الطلب بيروح للإدارة للموافقة.</p>
      <div class="opt-list">${tiers.map(t => `<button type="button" class="opt" data-tier="${t}">${TP.icon('clock', 18)}${esc(O.otTierLabel(t, st.settings))}</button>`).join('')}</div>`, () => {
      if (!tier) { TP.toast('اختار شريحة السهرة'); return false; }
      const p = TP.fb.update('days/' + dayId, { ot: { tier, status: 'pending', reqAt: TP.now(), by: 'driver' }, updatedAt: TP.fb.ts() });
      track(p, 'طلب السهرة اتبعت للإدارة ✓');
    }, { saveLabel: 'ابعت الطلب', noFocus: true });
    TP.$$('#tp-modal [data-tier]').forEach(b => b.onclick = () => { tier = Number(b.dataset.tier); TP.$$('#tp-modal [data-tier]').forEach(x => x.classList.toggle('on', x === b)); });
  }

  /* ---------- missions ---------- */
  function flightHtml(m) {
    const fl = m.flight; if (!fl || !fl.no) return '';
    const t = TP.flight.when(fl);
    return `<div class="flight"><b dir="ltr">✈ ${esc(fl.no)}</b><span>${fl.dir === 'arr' ? 'استقبال' : 'توصيل'}${fl.other ? (fl.dir === 'arr' ? ' — جاية من ' : ' — رايحة ') + esc(fl.other) : ''}</span>
      ${t ? `<span>${fl.dir === 'arr' ? 'الهبوط' : 'الإقلاع'} <b>${esc(TP.fmtTime(t))}</b>${fl.delayMin >= 10 ? ` <span class="badge-s far">متأخرة ${fl.delayMin} د</span>` : ''}</span>` : '<span class="muted">الميعاد لسه جاي</span>'}
      ${fl.terminal ? `<span>صالة <b>${esc(fl.terminal)}</b></span>` : ''}<a class="btn btn-ghost btn-sm" href="https://airportinfo.live/flight/${encodeURIComponent(String(fl.no).toLowerCase().replace(/[^a-z0-9]/g, ''))}" target="_blank" rel="noopener">✈ متابعة الرحلة ↗</a>${fl.status ? `<span class="muted">${esc(TP.flight.statusName(fl.status))}</span>` : ''}${fl.src === 'api' ? '<span class="muted" style="font-size:11px">بيانات الرحلات: AeroDataBox</span>' : ''}</div>`;
  }
  function renderMissions() {
    const root = TP.$('#tab-missions'), today = TP.dayKey(TP.now());
    const list = allMissions().filter(m => m.status !== 'cancelled').sort((a, b) => (a.day + (a.time || '')).localeCompare(b.day + (b.time || '')));
    const open = list.filter(m => m.status !== 'done'), done = list.filter(m => m.status === 'done').reverse().slice(0, 15);
    const card = m => {
      const f = st.companies[m.factoryId], steps = O.missionSteps(m);
      const ev = m.events || {}, ni = O.nextIndex(steps, ev), next = steps[ni];
      const s = O.MISSION_STATUS[m.status] || ['', 'st-off'];
      const pay = seesMoney() && st.missionPay[m.id] !== undefined ? `<span class="tag gold">${esc(TP.money(st.missionPay[m.id]))}</span>` : '';
      const active = m.status === 'active' || (m.status === 'assigned' && m.day <= today);
      let action = '';
      if (next && m.status !== 'done') {
        if (m.day > today) action = `<div class="banner info" style="margin-top:10px">${TP.icon('calendar')}<span>ميعاده ${esc(TP.fmtDay(m.day + 'T12:00:00'))}</span></div>`;
        else {
          const pk = 'm|' + m.id + '|' + next.key, armed = st.armed === pk;
          action = `<button type="button" class="act ${armed ? 'armed' : ''}" data-mpress="${esc(pk)}">${TP.icon(next.key === 'done' ? 'check' : next.key === 'start' ? 'arrow' : 'pin', 26)}<span><b>${esc(next.label)}</b><small>${armed ? 'دوس تاني للتأكيد' : distSpan(next.loc)}</small></span></button>`;
        }
      }
      // customers: after "وصلت مكان العميل" each one is "ركب" or "مجاش"
      const atPickup = !!ev.pickup && !ev.depart && !ev.arrive, waited = ev.pickup ? (TP.now() - ev.pickup.at) / 60000 : 0;
      const custs = (m.customers || []).length && active ? `<div class="custs">${(m.customers || []).map(c => custRow(c, m.day, {
        rider: O.riderOf(m, c.id), key: `m|${m.id}|${m.day}|${c.id}`, arrived: !!ev.pickup, where: (m.from && m.from.name) || '', m,
        pickOk: atPickup && !O.riderOf(m, c.id), noshowOk: atPickup && waited >= (Number(st.settings.noShowWaitMin) || 5) && !O.riderOf(m, c.id)
      })).join('')}</div>` : (m.customers || []).length ? `<div class="small"><b>العملاء:</b> ${(m.customers || []).map(c => esc(c.name)).join('، ')}</div>` : '';
      const air = m.type === 'airport' && m.flight;
      const extras = active && m.status !== 'done' || (m.status === 'done' && m.day === today) ? `<div class="ms-tools">
          ${air && air.dir === 'arr' && (m.customers || []).length ? `<button type="button" class="btn btn-gold btn-sm" data-sign="${esc(m.id)}">${TP.icon('users', 16)}لافتة الاسم</button><label class="btn btn-ghost btn-sm">${TP.icon('plus', 16)}صوّر اللافتة للضيف<input type="file" accept="image/*" capture="environment" data-signph="${esc(m.id)}" hidden></label>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-exp="${esc(m.id)}">${TP.icon('money', 16)}مصروف (باركينج / كارتة)</button></div>` : '';
      const cash = m.cash ? (m.cashGot ? `<div class="banner ok" style="margin-top:8px">${TP.icon('check')}<span>استلمت ${esc(TP.money(m.cash.amount))} كاش ✓</span></div>`
        : `<div class="banner warn" style="margin-top:8px">${TP.icon('money')}<span class="grow">استلم من العميل <b>${esc(TP.money(m.cash.amount))}</b> كاش${m.cash.note ? ' — ' + esc(m.cash.note) : ''}</span>${ev.pickup || ev.arrive || ev.done ? `<button type="button" class="btn btn-primary btn-sm ${st.armed === 'cash' + m.id ? 'armed' : ''}" data-cash="${esc(m.id)}">${st.armed === 'cash' + m.id ? 'أكّد' : 'استلمت'}</button>` : ''}</div>`) : '';
      return `<div class="ms"><div class="ms-when"><b>${esc(TP.fmtDay(m.day + 'T12:00:00'))}${m.time ? ' · ' + esc(O.hm12(m.time)) : ''}</b><span class="st ${s[1]}">${s[0]}</span></div>
        <div style="font-weight:900;font-size:16px">${air ? '✈ ' : ''}${esc(m.title || 'مشوار')} ${pay}</div>
        ${f || m.client ? `<div class="muted small">${esc(f ? f.name : m.client)}</div>` : ''}
        ${flightHtml(m)}
        <div class="ms-route">${TP.icon('pin', 16)}<div>من: ${esc((m.from && m.from.name) || '—')} ${mapLink(m.from && m.from.location, '')}</div>
          ${TP.icon('map', 16)}<div>إلى: ${esc((m.to && m.to.name) || '—')} ${mapLink(m.to && m.to.location, '')}</div></div>
        ${m.guests ? `<div class="small"><b>الضيوف:</b> ${esc(m.guests)}</div>` : ''}
        ${m.notes ? `<div class="small muted">${esc(m.notes)}</div>` : ''}
        ${Object.keys(ev).length ? `<div class="meta small muted" style="margin-top:6px">${steps.filter(x => ev[x.key]).map(x => `${esc(x.short)} ${esc(TP.fmtTime(ev[x.key].at))} ${stepBadges(ev[x.key])}`).join(' · ')}</div>` : ''}
        ${custs}${cash}${action}${extras}</div>`;
    };
    // the next trip big on top (the one under way first), the rest one line each by time — a tap opens one
    const focus = open.find(m => m.status === 'active') || open[0];
    const mini = m => `<button type="button" class="ms-mini" data-mopen="${esc(m.id)}"><b>${m.day === today ? '' : esc(TP.fmtDay(m.day + 'T12:00:00')) + ' · '}${m.time ? esc(O.hm12(m.time)) : '—'}</b><span>${m.type === 'airport' ? '✈ ' : ''}${esc(m.title || 'مشوار')}</span><small class="muted">${esc((m.from && m.from.name) || '')}${m.to && m.to.name ? ' ← ' + esc(m.to.name) : ''}</small></button>`;
    const rest = open.filter(m => m !== focus);
    root.innerHTML = `<section class="glass card"><div class="dv-h"><h2>${rest.length ? 'المشوار الجاي' : 'المشاوير'}</h2></div>${focus ? card(focus) : '<div class="empty">مفيش مشاوير عليك دلوقتي.</div>'}</section>
      ${rest.length ? `<section class="glass card"><div class="dv-h"><h2>بعده (${rest.length})</h2></div>${rest.map(m => st.mOpen === m.id ? card(m) : mini(m)).join('')}</section>` : ''}
      ${st.myExpenses.length ? `<section class="glass card"><div class="dv-h"><h2>مصاريفي الشهر ده</h2></div>${st.myExpenses.map(x => `<div class="exp-row"><span>${esc((EXP[x.kind] || x.kind))} — ${esc(TP.money(x.amount))}<small class="muted"> ${esc(x.day)}</small></span><span class="st ${x.status === 'approved' ? 'st-ok' : x.status === 'rejected' ? 'st-danger' : 'st-warn'}">${x.status === 'approved' ? 'اتقبل' : x.status === 'rejected' ? 'اترفض' + (x.decisionNote ? ': ' + esc(x.decisionNote) : '') : 'مستني'}</span></div>`).join('')}</section>` : ''}
      ${done.length ? `<section class="glass card"><div class="dv-h"><h2>اللي خلص</h2></div>${done.map(card).join('')}</section>` : ''}`;
    const find = id => allMissions().find(x => x.id === id);
    root.querySelectorAll('[data-mopen]').forEach(b => b.onclick = () => { st.mOpen = b.dataset.mopen; renderMissions(); TP.hydrateIcons(root); });
    root.querySelectorAll('[data-mpress]').forEach(b => b.onclick = () => {
      const [, mid, key] = b.dataset.mpress.split('|');
      const m = find(mid), step = m && O.missionSteps(m).find(x => x.key === key);
      if (m && step) armOrRun(b.dataset.mpress, () => recordMission(m, step));
    });
    root.querySelectorAll('[data-sign]').forEach(b => b.onclick = () => showSign(find(b.dataset.sign)));
    root.querySelectorAll('[data-signph]').forEach(i => i.onchange = () => { const f = i.files && i.files[0]; if (f) signPhoto(find(i.dataset.signph), f); });
    root.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => addExpense(find(b.dataset.exp)));
    root.querySelectorAll('[data-cash]').forEach(b => b.onclick = () => { const m = find(b.dataset.cash); if (!m || !m.cash) return; armOrRun('cash' + m.id, () => track(TP.fb.update('missions/' + m.id, { cashGot: { at: TP.now(), sv: TP.fb.ts(), amount: m.cash.amount }, updatedAt: TP.fb.ts() }), 'اتسجل استلام الكاش ✓')); });
    bindCustomers(root);
  }
  /** Arrivals hall: the phone becomes a big name board. */
  function showSign(m) {
    if (!m) return;
    let o = TP.$('#signOv');
    if (!o) { o = document.createElement('div'); o.id = 'signOv'; o.className = 'sign-ov'; document.body.appendChild(o); }
    o.innerHTML = `<img src="../shared/logo.png" alt="Three Pyramids Travel"><div class="sign-names">${(m.customers || []).map(c => `<div>${esc(c.name)}</div>`).join('')}</div>
      <div class="sign-sub">THREE PYRAMIDS TRAVEL</div><button type="button" class="btn btn-ghost" id="signClose">قفل</button>`;
    o.hidden = false;
    try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* not allowed */ }
    TP.$('#signClose', o).onclick = () => { o.hidden = true; try { document.fullscreenElement && document.exitFullscreen(); } catch (e) { /* ignore */ } };
  }
  /**
   * The photo of the sign in the arrivals hall: it shows on each guest's page with
   * "Your driver is waiting for you in front of the arrivals hall", and can go to the car's group.
   */
  async function signPhoto(m, file) {
    if (!m) return;
    let photo;
    try { photo = await TP.compressImage(file, 1000, 0.6); if (photo.length > 380000) photo = await TP.compressImage(file, 720, 0.5); } catch (e) { return TP.toast('الصورة مش مقروءة', 'warn'); }
    if (photo.length > 380000) return TP.toast('الصورة كبيرة — صوّرها تاني من قريب', 'warn');
    const hs = (m.customers || []).map(c => c.h).filter(h => /^[0-9a-f]{64}$/.test(h || ''));
    track(Promise.all(hs.map(h => TP.fb.set('signs/' + h, { photo, missionId: m.id, driverId: me(), at: TP.now() }))), 'الصورة وصلت للضيف ✓');
    // to the car's group too (the phone's share sheet → WhatsApp)
    try {
      const blob = await (await fetch(photo)).blob(), f = new File([blob], 'sign.jpg', { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [f] }) && await TP.confirm('تبعتها للجروب؟', 'الصورة وصلت لصفحة الضيف. تحب تبعتها لجروب العربية كمان؟', 'ابعت')) await navigator.share({ files: [f], text: `لافتة ${(m.customers || []).map(c => c.name).join('، ')} — ${(m.flight && m.flight.no) || ''}` });
    } catch (e) { /* sharing cancelled or not available */ }
  }
  const EXP = { parking: 'باركينج', toll: 'كارتة', fuel: 'بنزين', other: 'مصروف تاني' };
  /** Parking / toll paid by the driver: amount + the receipt photo → management approves. */
  function addExpense(m) {
    let photo = null, kindSel = 'parking';
    TP.openModal('تسجيل مصروف', `<div class="opt-list" style="grid-template-columns:repeat(2,1fr)">${Object.keys(EXP).map(k => `<button type="button" class="opt ${k === 'parking' ? 'on' : ''}" data-ek="${k}">${esc(EXP[k])}</button>`).join('')}</div>
      <label class="fld" style="margin-top:10px">المبلغ (جنيه)<input class="input" id="eAmt" inputmode="decimal" dir="ltr"></label>
      <label class="fld" style="margin-top:10px">ملاحظة (اختياري)<input class="input" id="eNote" maxlength="200"></label>
      <label class="btn btn-ghost btn-block" style="margin-top:10px">${TP.icon('plus', 18)}صوّر الإيصال<input type="file" accept="image/*" capture="environment" id="ePhoto" hidden></label>
      <div id="ePrev" class="muted small" style="margin-top:6px"></div>`, async () => {
      const amt = TP.num(TP.ui_val('eAmt'));
      if (!(amt > 0 && amt <= 100000)) { TP.toast('اكتب المبلغ'); return false; }
      if (!photo && !(await TP.confirm('من غير إيصال؟', 'المصروف من غير صورة الإيصال ممكن يترفض. تكمل؟', 'كمّل'))) return false;
      const day = TP.dayKey(TP.now()), data = { driverId: me(), missionId: m ? m.id : '', lineId: '', day, month: O.monthOf(day), kind: kindSel, amount: Math.round(amt * 100) / 100, note: TP.ui_val('eNote').slice(0, 200), at: TP.now(), sv: TP.fb.ts(), status: 'pending' };
      if (photo) data.photo = photo;
      track(TP.fb.add('expenses', data), 'المصروف اتبعت للإدارة ✓');
    }, { saveLabel: 'ابعت', noFocus: true });
    TP.$$('#tp-modal [data-ek]').forEach(b => b.onclick = () => { kindSel = b.dataset.ek; TP.$$('#tp-modal [data-ek]').forEach(x => x.classList.toggle('on', x === b)); });
    TP.$('#ePhoto').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { photo = await TP.compressImage(f, 1000, 0.6); if (photo.length > 380000) photo = await TP.compressImage(f, 700, 0.5); if (photo.length > 380000) { photo = null; TP.toast('الصورة كبيرة — صوّرها تاني من قريب', 'warn'); return; } TP.$('#ePrev').innerHTML = `<img src="${esc(photo)}" alt="" style="max-width:100%;max-height:180px;border-radius:12px">`; } catch (err) { TP.toast('الصورة مش مقروءة', 'warn'); }
    };
  }

  /* ---------- حسابي ---------- */
  async function loadAccount(month) {
    st.acct = { month, data: null, loading: true, error: '' }; render();
    try {
      // فترات الحساب: the month follows his factory's dates (Mondelēz 26 → 25…); tourism = the calendar month
      TP.period.set(await TP.fb.get('system/periods').catch(() => null));
      const per = TP.period.forDriver(S.person, st.linesMain, month);
      const w = [['driverId', '==', me()], per.months.length > 1 ? ['month', 'in', per.months] : ['month', '==', per.months[0] || month]];
      const [days, missions, pay, rates, adj, dpay] = await Promise.all([
        TP.fb.list('days', { where: w }), TP.fb.list('missions', { where: w }),
        seesMoney() ? TP.fb.list('missionDriver', { where: w }) : [],
        seesMoney() ? TP.fb.get('driverRates/' + me()) : null,
        seesMoney() ? TP.fb.list('adjustments', { where: w }) : [],
        seesMoney() ? TP.fb.list('dayPay', { where: w }) : []
      ]);
      const missionPay = {}; pay.forEach(x => { missionPay[x.id] = x.amount; });
      const dayPay = {}; dpay.forEach(x => { dayPay[x.id] = x.amount; });
      if (st.acct.month !== month) return;
      const k = per.pick({ days, missions, adjustments: adj, dayPay, missionPay });
      st.acct.data = O.statement({ days: k.days, missions: k.missions, missionPay: k.missionPay, rateHistory: (rates && rates.history) || [], adjustments: k.adjustments, dayPay: k.dayPay, manualDays: kind() === 'external' });
      st.acct.per = k;
    } catch (e) { console.error(e); st.acct.error = TP.errorText(e); }
    st.acct.loading = false; render();
  }
  function renderAccount() {
    const root = TP.$('#tab-account'), M = TP.period.monthOf(TP.period.homeKey(S.person, st.linesMain), TP.dayKey(TP.now()));
    if (!st.acct.month) {
      // the month he is in now by his factory's dates (after the 25th a Mondelēz driver is already in the next one)
      st.acct.month = M; st.acct.loading = true;
      TP.fb.get('system/periods').catch(() => null).then(d => { TP.period.set(d); loadAccount(TP.period.monthOf(TP.period.homeKey(S.person, st.linesMain), TP.dayKey(TP.now()))); });
      root.innerHTML = '<section class="glass card"><div class="spinner"></div></section>'; return;
    }
    const months = [M, O.addMonths(M, -1), O.addMonths(M, -2)], a = st.acct, d = a.data, money = seesMoney();
    let body = '';
    if (a.loading) body = '<div class="spinner"></div>';
    else if (a.error) body = `<div class="banner danger">${esc(a.error)}</div>`;
    else if (d) body = (a.per ? O.periodHtml(a.per) : '') + O.statementHtml(d, money);
    root.innerHTML = `<section class="glass card"><div class="dv-h"><div><h2>حسابي</h2><div class="sub">${esc(O.monthName(a.month))}</div></div><button type="button" class="icon-btn" id="acRefresh" title="تحديث">${TP.icon('refresh', 18)}</button></div>
      <div class="month-pick">${months.map(m => `<button type="button" class="chip ${m === a.month ? 'active' : ''}" data-month="${m}">${esc(O.monthName(m))}</button>`).join('')}</div>${body}</section>`;
    root.querySelectorAll('[data-month]').forEach(b => b.onclick = () => loadAccount(b.dataset.month));
    root.querySelector('#acRefresh').onclick = () => loadAccount(a.month);
  }


  /* ---------- wake-up ---------- */
  const WK = () => TP.wakeCore;
  /** My next wake-up: the first job of today (if not over) or tomorrow. */
  function myWake() {
    const now = TP.now(), today = TP.dayKey(now), s = Object.assign({}, WK().DEFAULTS, st.settings);
    const seen = new Set(), lines = st.linesMain.concat(st.linesSub).filter(l => !seen.has(l.id) && seen.add(l.id));
    for (const day of [today, O.addDays(today, 1)]) {
      const job = WK().firstJob(day, me(), { lines, missions: allMissions(), dayOff: st.dayOff, settings: s });
      if (!job || now > job.at + 2 * 3600000) continue;
      const lead = WK().leadMin(S.person, s, job);
      return { day, job, lead, wakeAt: job.at - lead * 60000, ack: st.acks[day] || null, today };
    }
    return null;
  }
  /** The one-time phone setting: Chrome's notification sound = a ringtone at full volume (a web app cannot pick its own sound). */
  function soundGuide() {
    TP.openModal('صوت تنبيه المشاوير', `<p class="modal-text">خلّي صوت تنبيه المشوار عالي زي المكالمة — بتتعمل مرة واحدة على الموبايل:</p>
      <ol class="modal-text" style="padding-inline-start:20px;line-height:2">
        <li>افتح <b>الإعدادات</b> في الموبايل</li>
        <li>ادخل <b>التطبيقات</b> ← <b>Chrome</b></li>
        <li>اختار <b>الإشعارات</b></li>
        <li>دوس على <b>إشعارات المواقع</b> (أو اسم موقعنا)</li>
        <li><b>الصوت</b> ← اختار <b>رنة مكالمة</b> عالية</li>
        <li>شغّل <b>"تجاوز وضع عدم الإزعاج"</b> لو موجودة</li>
        <li>علّي <b>صوت الرنين</b> في الموبايل للآخر</li>
      </ol>
      <p class="muted small">التنبيه بيتكرر كل دقيقة لحد ما تدوس "استلمت" — ولو مستلمتش في 10 دقايق الإدارة بتتبلّغ.</p>`, () => { TP.store.set('tp-soundset', true); render(); }, { saveLabel: 'عملتها ✓', cancelLabel: 'بعدين' });
  }
  function wakeCard() {
    const w = myWake(), push = TP.push.state();
    const pushHtml = push === 'granted' || true ? '' : push === 'denied'
      ? `<div class="banner danger">${TP.icon('bell')}<span>التنبيهات مقفولة — افتحها من إعدادات المتصفح لموقعنا، علشان المنبه يوصلك والموبايل مقفول.</span></div>`
      : push === 'unsupported' ? `<div class="banner warn">${TP.icon('bell')}<span>المتصفح ده مش بيدعم التنبيهات — افتح التطبيق من Chrome.</span></div>`
        : `<div class="banner warn">${TP.icon('bell')}<span style="flex:1">فعّل التنبيهات علشان منبه الصحيان يوصلك</span><button type="button" class="btn btn-primary btn-sm" id="wPush">فعّل</button></div>`;
    if (!w) return pushHtml ? `<section class="glass card wake-card">${pushHtml}</section>` : '';
    const awake = w.ack && w.ack.awakeAt && w.ack.awakeAt >= w.wakeAt - 30 * 60000 && w.ack.method !== 'opened' && w.ack.awakeAt, ready = w.ack && w.ack.readyAt, tomorrow = w.day !== w.today;
    const evening = TP.now() >= WK().cairoMs(w.today, '16:00');
    return `<section class="glass card wake-card">
      <div class="wake-row">${TP.icon('alarm', 30)}<div style="flex:1"><div class="muted small">${w.job.afternoon ? "تأكيد إنك جاهز" : "ميعاد صحيانك"} ${tomorrow ? 'بكره' : 'النهارده'}</div><div class="wake-time">${esc(WK().hm12(w.wakeAt))}</div></div>
        ${awake ? `<span class="st st-ok">صحيت ${esc(TP.fmtTime(w.ack.awakeAt))}</span>` : ready ? '<span class="st st-ok">جاهز ✓</span>' : ''}</div>
      <div class="small">${esc(w.job.label)} الساعة <b>${esc(WK().hm12(w.job.at))}</b> — المنبه قبلها بـ ${w.lead >= 60 ? Math.round(w.lead / 6) / 10 + ' ساعة' : w.lead + ' دقيقة'}</div>
      ${pushHtml}
      ${tomorrow && evening && !ready ? `<button type="button" class="act" id="wReady">${TP.icon('check', 28)}<span><b>جاهز لبكره</b><small>اتأكد إن الموبايل مشحون والتنبيهات شغالة</small></span></button>` : ''}
      ${!awake && w.wakeAt > TP.now() && /Android/i.test(navigator.userAgent || '') ? `<button type="button" class="btn btn-ghost btn-block" id="wPhone">${TP.icon('alarm', 18)}حطه كمان في منبه الموبايل</button>` : ''}
      ${kind() === 'line' && !awake ? `<button type="button" class="btn btn-ghost btn-block" id="wChange">${TP.icon('clock', 18)}غيّر ميعاد صحياني</button>` : ''}
    </section>`;
  }
  async function battery() { try { if (navigator.getBattery) { const b = await navigator.getBattery(); return Math.round(b.level * 100); } } catch (e) { /* no battery API */ } return null; }
  async function markReady() {
    const w = myWake(); if (!w) return;
    const data = { driverId: me(), day: w.day, readyAt: TP.now(), readySv: TP.fb.ts(), notif: TP.push.state(), geo: st.gps };
    const b = await battery(); if (b !== null) data.battery = b;
    track(TP.fb.set('wakeAcks/' + w.day + '_' + me(), data, true), 'تمام — تصبح على خير 🌙');
    if (b !== null && b < (Number(st.settings.lowBatteryPct) || 20)) TP.toast('البطارية ' + b + '% — حط الموبايل على الشاحن', 'warn');
  }
  function markAwake(w, method) {
    if (st.inflight.has('awake' + w.day)) return;
    st.inflight.add('awake' + w.day);
    stopRing();
    const p = TP.fb.set('wakeAcks/' + w.day + '_' + me(), { driverId: me(), day: w.day, awakeAt: TP.now(), awakeSv: TP.fb.ts(), method }, true);
    track(p, method === 'pressed' ? 'صباح الفل ☀️ يوم موفق' : '');
    if (method === 'pressed') say('vMorning');
    p.catch(() => {}).finally(() => st.inflight.delete('awake' + w.day));
    st.acks[w.day] = Object.assign({}, st.acks[w.day] || {}, { awakeAt: TP.now(), method });
    checkWake();
  }
  /** the phone's own alarm clock as a second alarm (agreed 26 Oct): Android opens its clock with the time filled in;
   *  if nothing opens, the steps to set it by hand */
  function phoneAlarm() {
    const w = myWake(); if (!w) return;
    const [h, m] = WK().hm(w.wakeAt).split(':').map(Number);
    const msg = encodeURIComponent('شغل ' + (w.job.label || 'Three Pyramids'));
    const url = `intent:#Intent;action=android.intent.action.SET_ALARM;i.android.intent.extra.alarm.HOUR=${h};i.android.intent.extra.alarm.MINUTES=${m};S.android.intent.extra.alarm.MESSAGE=${msg};end`;
    let left = false;
    const away = () => { if (document.hidden) left = true; };
    document.addEventListener('visibilitychange', away);
    try { location.href = url; } catch (e) { /* no clock app answered */ }
    setTimeout(() => {
      document.removeEventListener('visibilitychange', away);
      if (left || document.hidden) return;
      TP.openModal('منبه الموبايل', `<ol class="modal-text" style="padding-inline-start:20px;line-height:2"><li>افتح تطبيق <b>الساعة</b> في الموبايل</li><li>دوس <b>+</b> واعمل منبه الساعة <b>${esc(WK().hm12(w.wakeAt))}</b></li><li>دوس <b>حفظ</b></li></ol><p class="muted small">ده منبه زيادة للأمان — منبه البرنامج بيفضل شغال زي ما هو.</p>`, null, { noSave: true });
    }, 1500);
  }
  function changeWake() {
    const w = myWake(); if (!w) return;
    TP.openModal('ميعاد صحياني', `<p class="modal-text" style="margin-bottom:10px">${esc(w.job.label)} الساعة ${esc(WK().hm12(w.job.at))}. اختار الساعة اللي تحب المنبه يرن فيها (من نص ساعة لـ 6 ساعات قبل الشغل). بيتغيّر لكل الأيام الجاية.</p>
      <label class="fld">المنبه يرن الساعة<input class="input" type="time" id="wTime" value="${esc(WK().hm(w.wakeAt))}"></label>`, async () => {
      const v = TP.ui_val('wTime');
      if (!/^\d{2}:\d{2}$/.test(v)) { TP.toast('اختار الساعة'); return false; }
      let ms = WK().cairoMs(w.day, v);
      if (ms > w.job.at) ms -= 86400000;
      const lead = Math.round((w.job.at - ms) / 60000);
      if (lead < 30 || lead > 360) { TP.toast('لازم يكون من نص ساعة لـ 6 ساعات قبل الشغل'); return false; }
      if (!(await S.confirmPin('تأكيد ميعاد الصحيان بالرقم السري'))) return false;
      await TP.fb.update('people/' + me(), { wakeLeadMin: lead });
      TP.fb.set('wake/' + w.day, { rebuildDriver: true, day: w.day }, true).catch(() => {});
      TP.toast('ميعادك الجديد ' + WK().hm12(ms) + ' ✓ — المنبه بيتظبط عليه خلال نص ساعة');
    }, { saveLabel: 'حفظ' });
  }
  /* the full-screen "صباح الخير" — rings while the app is open */
  let ringTimer = null, audioCtx = null;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      for (let i = 0; i < 4; i++) {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + i * 0.25;
        o.type = 'square'; o.frequency.value = i % 2 ? 990 : 740; g.gain.value = 0.12;
        o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 0.18);
      }
    } catch (e) { /* no sound */ }
    try { navigator.vibrate && navigator.vibrate([500, 200, 500]); } catch (e) { /* no vibration */ }
  }
  function startRing() { if (!ringTimer) { beep(); ringTimer = setInterval(beep, 2000); } }
  function stopRing() { clearInterval(ringTimer); ringTimer = null; try { navigator.vibrate && navigator.vibrate(0); } catch (e) { /* ignore */ } }
  function checkWake(forceRing) {
    const ov = TP.$('#wakeOv'); if (!ov || !S.ready) return;
    const w = myWake(), now = TP.now();
    const okAck = w && w.ack && w.ack.awakeAt && w.ack.awakeAt >= w.wakeAt - 30 * 60000 && w.ack.method !== 'opened';
    const show = !!w && !okAck && (now >= w.wakeAt - 30 * 60000 || forceRing || /[?&]wake=1/.test(location.search)) && now <= w.job.at + 2 * 3600000;
    if (!show) { ov.hidden = true; ov.innerHTML = ''; stopRing(); return; }
    // pressed "صحيت" on the phone's own alarm (tracker v7) → recorded here
    if (/[?&]awake=1/.test(location.search) && !st.alarmPressed) { st.alarmPressed = true; markAwake(w, 'alarm'); return; }
    // opened the app inside the wake window → he is awake
    if (ov.hidden || !ov.dataset.key || ov.dataset.key !== w.day) {
      ov.dataset.key = w.day;
      const pm = !!w.job.afternoon;   // (23 Dec) after noon: "أنا جاهز" instead of the wake-up
      ov.innerHTML = `<div class="sun">${pm ? '🚗' : '☀️'}</div><h1>${pm ? 'جاهز للمشوار' : 'صباح الخير'} يا ${esc((S.person.name || '').split(' ')[0])}${pm ? '؟' : ''}</h1>
        <p>${esc(w.job.label)} الساعة ${esc(WK().hm12(w.job.at))}${pm ? '' : `<br>ميعاد صحيانك ${esc(WK().hm12(w.wakeAt))}`}</p>
        <button type="button" class="big" id="gmBtn">${pm ? 'أنا جاهز ✓' : 'صباح الخير'}</button>
        <p class="small">لو مش هتقدر تشتغل النهارده، كلّم المشرف على طول</p>`;
      ov.hidden = false;
      TP.$('#gmBtn', ov).onclick = () => markAwake(myWake() || w, 'pressed');
    }
    if (now >= w.wakeAt || forceRing) startRing();
  }
  /* a new trip: the full screen rings (like the wake-up) until he presses "استلمت" — the Control Tower sees it */
  let newTimer = null;
  const acked = new Set();
  function pendingNew() {
    const today = TP.dayKey(TP.now());
    return allMissions().filter(m => m.status === 'assigned' && !m.ack && !acked.has(m.id) && m.driverId === me() && m.day >= today)
      .sort((a, b) => (a.day + (a.time || '')).localeCompare(b.day + (b.time || '')));
  }
  /* the spoken encouragement (agreed 8 Nov): the chairman's words and voice, the driver's first name */
  const say = key => !!(TP.voice && S.person && TP.voice.say(key, { n: (S.person.name || '').trim().split(/\s+/)[0] || '' }));
  // a phone with no Arabic voice reads the Arabic with a foreign voice (or stays silent) — tell the driver once
  setTimeout(() => { try { if (false) TP.toast('🔊 صوت التنبيهات مش متظبط على الموبايل ده — اطلب من الإدارة تظبطهولك (الصوت العربي)', 'warn'); } catch (e) { /* ignore */ } }, 6000);
  const soonSaid = new Set();
  /** "فاضل ربع ساعة" once per trip, 15 minutes before its time */
  function checkSoon() {
    const now = TP.now(), today = TP.dayKey(now);
    allMissions().forEach(m => {
      if (m.day !== today || !/^\d{2}:\d{2}$/.test(m.time || '') || soonSaid.has(m.id) || m.status === 'done' || m.status === 'cancelled' || (m.events && m.events.start)) return;
      const left = O.cairoMs(m.day, m.time) - now;
      if (left <= 15 * 60000 && left > 13 * 60000) { soonSaid.add(m.id); say('vSoon'); }
    });
  }
  /* ---------- المراقبة الذكية (agreed 9 Nov) ----------
     the fixed notice, the one-time "فهمت", and the "بلّغت الشركة إني هتحرك" screen when the cloud saw
     the car move outside the work order (the managers get the report pressed or not) */
  let watchTimer = null;
  const watchOn = () => !!(TP.appTexts && TP.appTexts.watch && TP.appTexts.watch.on === true);
  function checkWatch() {
    const bar = TP.$('#watchBar'), ov = TP.$('#watchOv'); if (!bar || !ov || !S.ready || !S.person) return;
    const on = watchOn(); bar.hidden = !on;
    const ask = on ? (st.watchAsk || []).sort((a, b) => (b.at || 0) - (a.at || 0))[0] : null;
    const intro = on && st.watchAckLoaded && !st.watchAck && !st.watchAckSent;
    const key = ask ? 'ask:' + ask.id : intro ? 'intro' : '';
    if (!key) { if (!ov.hidden) { ov.hidden = true; ov.innerHTML = ''; ov.dataset.key = ''; } clearInterval(watchTimer); watchTimer = null; return; }
    if (ov.dataset.key === key && !ov.hidden) return;
    ov.dataset.key = key; clearInterval(watchTimer); watchTimer = null;
    if (ask) {
      ov.innerHTML = `<div class="sun">🛰️</div><h1>نظام المراقبة الذكي</h1>
        <p>العربية بتتحرك دلوقتي بره أمر الشغل.<br>بلّغ الشركة حالاً — الإدارة هتعرف في الحالتين.</p>
        <button type="button" class="big" id="watchBtn">بلّغت الشركة إني هتحرك</button>`;
      ov.hidden = false;
      say('vWatch'); watchTimer = setInterval(() => say('vWatch'), 15000);
      TP.$('#watchBtn', ov).onclick = () => {
        clearInterval(watchTimer); watchTimer = null; ov.hidden = true; ov.innerHTML = ''; ov.dataset.key = '';
        st.watchAsk = (st.watchAsk || []).filter(x => x.id !== ask.id);
        track(TP.fb.update('watch/' + ask.id, { state: 'acked', ackAt: TP.now() }), 'اتبلّغت الإدارة ✓');
      };
    } else {
      ov.innerHTML = `<div class="sun">🛰️</div><h1>المراقبة الذكية</h1>
        <p>عربيتك دلوقتي تحت المراقبة الذكية 24 ساعة.<br>أي حركة بره أمر الشغل بتتسجل وبتوصل للإدارة على طول.<br><b>ممنوع قفل التطبيق.</b></p>
        <button type="button" class="big" id="watchOk">فهمت</button>`;
      ov.hidden = false; say('vWatchIntro');
      TP.$('#watchOk', ov).onclick = () => {
        st.watchAckSent = true; ov.hidden = true; ov.innerHTML = ''; ov.dataset.key = '';
        track(TP.fb.set('watchAcks/' + me(), { at: TP.now(), sv: TP.fb.ts() }), 'تمام ✓');
      };
    }
  }
  window.addEventListener('tp-texts', () => checkWatch());
  window.addEventListener('tp-train', () => queue());
  function stopNewRing() { clearInterval(newTimer); newTimer = null; try { navigator.vibrate && navigator.vibrate(0); } catch (e) { /* ignore */ } }
  function checkNew() {
    const ov = TP.$('#newOv'); if (!ov || !S.ready || !S.person) return;
    const list = pendingNew();
    if (!list.length) { if (!ov.hidden) { ov.hidden = true; ov.innerHTML = ''; ov.dataset.key = ''; } stopNewRing(); return; }
    const key = list.map(m => m.id).join(','), today = TP.dayKey(TP.now());
    if (ov.hidden || ov.dataset.key !== key) {
      ov.dataset.key = key;
      ov.innerHTML = `<div class="sun">🔔</div><h1>${list.length > 1 ? list.length + ' مشاوير جديدة' : 'مشوار جديد'}</h1>
        ${list.slice(0, 3).map(m => `<p><b>${m.type === 'airport' ? '✈ ' : ''}${esc(m.title || 'مشوار')}</b><br>${m.day === today ? 'النهارده' : m.day === O.addDays(today, 1) ? 'بكره' : esc(m.day)}${m.time ? ' الساعة ' + esc(O.hm12(m.time)) : ''}${m.from && m.from.name ? '<br>' + esc(m.from.name) + ' ← ' + esc((m.to && m.to.name) || '') : ''}</p>`).join('')}
        <button type="button" class="big" id="ackBtn">استلمت</button>
        <p class="small">الإدارة هتعرف إنك استلمت</p>`;
      ov.hidden = false;
      TP.$('#ackBtn', ov).onclick = () => ackNew(list);
    }
    // the ring + the spoken call by name every 12 seconds until he presses "استلمت" (agreed 8 Nov)
    if (!newTimer) { let i = 0; const spoke = say('vNew'); if (!spoke) beep(); newTimer = setInterval(() => { i++; if (i % 6 === 0 && say('vNew')) return; if (!spoke || i % 6 > 2) beep(); }, 2000); }
  }
  function ackNew(list) {
    const ov = TP.$('#newOv');
    list.forEach(m => acked.add(m.id));
    stopNewRing(); ov.hidden = true; ov.innerHTML = ''; ov.dataset.key = '';
    say('vAccepted');
    track(Promise.all(list.map(m => TP.fb.update('missions/' + m.id, { ack: { at: TP.now(), sv: TP.fb.ts() }, updatedAt: TP.fb.ts() }))), list.length > 1 ? 'استلمت المشاوير ✓' : 'استلمت المشوار ✓');
    st.tab = 'missions'; render();
  }
  // live trip (agreed 2 Dec): keep the screen on while a customer can see the car; if the captain leaves the app, remind him
  const onTrip = () => { const dk = TP.dayKey(TP.now()); return Object.values(st.track || {}).some(t => t && t.day === dk && ['near', 'arrived', 'picked'].includes(t.st) && (!t.driverId || t.driverId === me())) || allMissions().some(m => m.day === dk && m.status === 'active'); };
  let wl = null;
  async function keepAwake() {
    const need = onTrip() && !document.hidden;
    try {
      if (need && !wl && navigator.wakeLock) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); }
      else if (!need && wl) { await wl.release(); wl = null; }
    } catch (e) { wl = null; }
  }
  setInterval(keepAwake, 15000);

  // Android tracker app (agreed 4 Dec): the web page can't send the place from the back, so on Android the captain
  // starts the small "تتبع ثري بيراميدز" app with one tap — it keeps sending every 2 s / 5 m even behind Google Maps
  const APK = 'https://github.com/3pyramidstravel-dev/tp-driver/releases/download/tracker/TP-Tracker.apk';
  function tripSet() {
    const dk = TP.dayKey(TP.now()), out = new Set();
    Object.keys(st.track || {}).forEach(h => { const t = st.track[h]; if (t && t.day === dk && ['near', 'arrived', 'picked'].includes(t.st) && (!t.driverId || t.driverId === me())) out.add(h); });
    allMissions().forEach(m => { if (m.day === dk && m.ack && !['done', 'cancelled'].includes(m.status)) { const at = /^\d{2}:\d{2}$/.test(m.time || '') ? O.cairoMs(m.day, m.time) : 0; if (!at || TP.now() >= at - 2 * 3600000) (m.customers || []).forEach(c => { if (c.h && !(st.track[c.h] && ['dropped', 'done', 'noshow', 'cancelled', 'skip'].includes(st.track[c.h].st))) out.add(c.h); }); } });
    return [...out].sort();
  }
  // Agreed 6 Dec: on Android the captain can't work until the tracker app is set up once; after that it starts with the
  // trip by itself (it also checks every 10 min) and stops at the drop — nothing to press
  const TRK_PKG = 'com.threepyramids.tracker';
  let trk = null, trkSub = null, lastSync = '';
  const isAndroid = /Android/i.test(navigator.userAgent);
  function setupLink() {
    const u = TP.fb.user(), cfg = window.TP_FIREBASE_CONFIG || {};
    const q = `uid=${encodeURIComponent(u.uid)}&rt=${encodeURIComponent(u.refreshToken || '')}&key=${encodeURIComponent(cfg.apiKey || '')}&pid=${encodeURIComponent(me() || '')}`;
    return `intent://setup?${q}#Intent;scheme=tptrack;package=${TRK_PKG};S.browser_fallback_url=${encodeURIComponent(APK)};end`;
  }
  function syncTracker(force) {
    if (!isAndroid || !trk || !trk.ok) return;
    const hs = tripSet(), key = hs.join(',');
    const stale = !trk.live || TP.now() - trk.live > 120000;
    if (!key || (!force && key === lastSync && !stale)) return;
    lastSync = key;
    location.href = `intent://run?h=${hs.join(',')}&day=${TP.dayKey(TP.now())}#Intent;scheme=tpsync;package=${TRK_PKG};end`;
  }
  // a tap on any button counts: Android lets the page open the tracker only right after a tap
  document.addEventListener('click', () => { setTimeout(() => syncTracker(false), 1500); setTimeout(() => syncTracker(false), 4000); }, true);
  /** (20 Dec) over 120 km/h on a trip → a report to the management (at most once every 30 min, with the speed) */
  let speedAt = 0, fastSince = 0, SPD = { max: 120, on: true }, spdSub = false;
  // (25 Dec) the chairman sets the limit and switches the report on/off in the Control Tower (public/speed)
  function speedCfg() { if (spdSub || !TP.fb.onDoc) return; spdSub = true; try { TP.fb.onDoc('public/speed', d => { if (d) SPD = { max: Number(d.max) >= 40 ? Number(d.max) : 120, on: d.on !== false }; }, () => {}); } catch (e) { spdSub = false; } }
  function speedCheck() {
    speedCfg();
    const v = Number(st.speed) || 0, now = TP.now(), MAX = SPD.max;
    if (!SPD.on || v <= MAX || !tripSet().length) { fastSince = 0; return; }
    if (!fastSince) { fastSince = now; return; }                      // must hold for 10 s, not a GPS jump
    if (now - fastSince < 10000 || now - speedAt < 1800000) return;
    speedAt = now;
    TP.fb.add('incidents', { driverId: me(), driverName: (S.person && S.person.name) || '', phone: (S.person && S.person.phone) || '', kind: 'other', note: '🚨 سرعة زايدة: ' + Math.round(v) + ' كم/س أثناء الرحلة (الحد ' + MAX + ')', at: now, status: 'open', createdAt: TP.fb.ts() }).catch(() => {});
  }
  /** a tracking breach goes to the management as a report (once a day per kind) — the captain keeps working */
  function violation(what) {
    const k = 'tpViol:' + TP.dayKey(TP.now()) + ':' + what;
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch (e) { return; }
    const busy = tripSet().length ? ' — وعنده رحلة دلوقتي' : '';
    TP.fb.add('incidents', { driverId: me(), driverName: (S.person && S.person.name) || '', phone: (S.person && S.person.phone) || '', kind: 'other', note: '📍 مخالفة تتبع: ' + what + busy, at: TP.now(), status: 'open', createdAt: TP.fb.ts() }).catch(() => {});
  }
  function trackerGate() {
    if (!isAndroid || !TP.fb.user() || !me()) return;
    if (!trkSub && TP.fb.rtOn) trkSub = TP.fb.rtOn('trk/' + TP.fb.user().uid, v => { trk = v || { ok: false }; window.TP_TRK = trk; if (st.tab === 'today' && S.ready) queue(); try { window.dispatchEvent(new CustomEvent('tp-trk')); } catch (e) { /* old */ } trackerGate(); }, () => { trk = trk || { ok: false, err: true }; });
    let g = document.getElementById('tpGate');
    // locked again if the tracker is gone (not heard from for 36 h) or a permission was taken back
    const alive = trk && (trk.err || (trk.ok && (!trk.seen || TP.now() - trk.seen < 36 * 3600000)));
    if (alive) { if (g) g.remove(); tripNudge(); trkUpdate(); return; }
    if (!trk) return;
    if (tripSet().length) violation('عنده رحلة والتتبع مش متفعّل');
    if (sessionStorage.getItem('tpGateLater')) return;
    if (!g) {
      // steps screen on every opening until the tracker is set — never a lock: "later" appears after a few seconds,
      // and putting it off is reported to the management (once a day)
      g = document.createElement('div'); g.id = 'tpGate';
      g.style.cssText = 'position:fixed;top:10px;left:10px;right:10px;max-height:60vh;z-index:99999;background:#f7f1e8;display:flex;flex-direction:column;align-items:center;padding:14px;border-radius:18px;box-shadow:0 10px 30px rgba(0,0,0,.4);text-align:center;font-family:Cairo,sans-serif;overflow:auto';
      g.innerHTML = '<div style="font-size:56px">📍</div><h2 style="color:#6e1a1e;margin:8px 0">فعّل تتبع العربية — مرة واحدة</h2>'
        + '<ol style="text-align:right;font-size:17px;line-height:2;margin:6px 0 18px;padding-right:22px"><li>اضغط <b>فعّل التتبع</b> — هينزل ملف</li><li>افتح الملف واضغط <b>تثبيت</b> وبعدين <b>فتح</b></li><li>اضغط الزرار الأحمر <b>4 مرات</b> واسمح بكل حاجة</li><li>هيرجعك هنا لوحده — اضغط <b>فعّل التتبع</b> ضغطة أخيرة</li></ol>'
        + '<a id="tpGateGo" style="display:block;width:100%;max-width:420px;padding:18px;border-radius:18px;background:#6e1a1e;color:#fff;font-size:20px;font-weight:700;text-decoration:none">فعّل التتبع</a>'
        + '<button id="tpGateLater" style="margin-top:16px;background:none;border:0;color:#777;font:15px Cairo,sans-serif;text-decoration:underline">أكمل بعدين (هيتبلّغ للإدارة)</button>';
      document.body.appendChild(g);
      setTimeout(() => { const l = g.querySelector('#tpGateLater'); if (l) l.style.visibility = 'visible'; }, 8000);
      g.querySelector('#tpGateLater').onclick = () => { try { sessionStorage.setItem('tpGateLater', '1'); } catch (e) { /* ignore */ } g.remove(); violation('أجّل تفعيل تتبع العربية'); };
    }
    g.querySelector('#tpGateGo').href = setupLink();
  }
  /** (20 Dec) tracker v5 reports speeding itself — an old tracker gets a one-tap update banner until updated */
  const TRK_MIN = 7;   // goes up once — with the tracker that updates itself (v12); until then nobody is asked to install a file
  function trkUpdate() {
    let b = document.getElementById('tpTrkUp');
    if (!trk || !trk.ok || !trk.ver || trk.ver >= TRK_MIN) { if (b) b.remove(); return; }
    if (b || sessionStorage.getItem('tpTrkUpLater')) return;
    b = document.createElement('div'); b.id = 'tpTrkUp';
    b.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:9997;padding:14px;border-radius:16px;background:#0e0e10;color:#fff;font:700 16px Cairo,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);text-align:center';
    b.innerHTML = '🔄 فيه تحديث جديد لبرنامج التتبع<br><a href="' + APK + '" style="display:inline-block;margin-top:10px;padding:10px 18px;border-radius:12px;background:#c9a96e;color:#0e0e10;text-decoration:none">حدّث دلوقتي</a> <button type="button" id="tpTrkUpNo" style="margin-top:10px;background:none;border:0;color:#bbb;font:14px Cairo,sans-serif;text-decoration:underline">بعدين</button>';
    document.body.appendChild(b);
    b.querySelector('#tpTrkUpNo').onclick = () => { try { sessionStorage.setItem('tpTrkUpLater', '1'); } catch (e) { /* ignore */ } b.remove(); };
  }
  setInterval(trackerGate, 4000);

  // (20 Dec) notifications are required on company phones: a steps screen on every opening until they are on — never a lock
  // ("later" shows after 8 s, once per opening); notifications off is reported to the management (once a day) so the supervisor fixes the phone
  function notifGate() {
    if (!('Notification' in window) || !TP.fb.user() || !me()) return;
    let g = document.getElementById('tpNGate');
    if (Notification.permission === 'granted') { if (g) g.remove(); return; }
    if (document.getElementById('tpGate')) return;   // the tracker steps come first
    violation(Notification.permission === 'denied' ? 'الإشعارات مقفولة على موبايل الكابتن' : 'الإشعارات مش متفعّلة على موبايل الكابتن');
    if (sessionStorage.getItem('tpNGateLater') || g) return;
    const denied = Notification.permission === 'denied';
    g = document.createElement('div'); g.id = 'tpNGate';
    g.style.cssText = 'position:fixed;top:10px;left:10px;right:10px;max-height:60vh;z-index:99998;background:#f7f1e8;display:flex;flex-direction:column;align-items:center;padding:14px;border-radius:18px;box-shadow:0 10px 30px rgba(0,0,0,.4);text-align:center;font-family:Cairo,sans-serif;overflow:auto';
    g.innerHTML = '<div style="font-size:56px">🔔</div><h2 style="color:#6e1a1e;margin:8px 0">لازم تفعّل الإشعارات</h2>'
      + '<p style="font-size:17px;line-height:1.8;margin:0 0 14px">علشان يوصلك تنبيه لو التتبع وقف أثناء الرحلة، والإدارة متبلغش عنك.</p>'
      + (denied
        ? '<ol style="text-align:right;font-size:17px;line-height:2;margin:6px 0 18px;padding-right:22px"><li>اضغط على <b>القفل 🔒</b> جنب اللينك فوق</li><li>اختار <b>الإشعارات</b> أو <b>الأذونات</b></li><li>خليها <b>سماح</b></li><li>اضغط <b>خلصت</b> تحت</li></ol><button id="tpNGateGo" style="width:100%;max-width:420px;padding:18px;border-radius:18px;border:0;background:#6e1a1e;color:#fff;font:700 20px Cairo,sans-serif">خلصت ✓</button>'
        : '<button id="tpNGateGo" style="width:100%;max-width:420px;padding:18px;border-radius:18px;border:0;background:#6e1a1e;color:#fff;font:700 20px Cairo,sans-serif">فعّل الإشعارات</button><p style="font-size:15px;color:#555;margin-top:10px">لما يسألك: اضغط <b>سماح</b> (Allow)</p>')
      + '<button id="tpNGateLater" style="margin-top:16px;background:none;border:0;color:#777;font:15px Cairo,sans-serif;text-decoration:underline">بعدين (هيتبلّغ للإدارة)</button>';
    document.body.appendChild(g);
    setTimeout(() => { const l = g.querySelector('#tpNGateLater'); if (l) l.style.visibility = 'visible'; }, 8000);
    g.querySelector('#tpNGateLater').onclick = () => { try { sessionStorage.setItem('tpNGateLater', '1'); } catch (e) { /* ignore */ } g.remove(); };
    g.querySelector('#tpNGateGo').onclick = async () => {
      if (Notification.permission === 'default') { try { await (TP.fb.pushToken ? TP.fb.pushToken(true) : Notification.requestPermission()); } catch (e) { /* asked */ } }
      if (Notification.permission === 'granted') { g.remove(); TP.toast('تمام ✓ الإشعارات اشتغلت'); } else if (Notification.permission === 'denied') { g.remove(); notifGate(); } else TP.toast('اضغط سماح (Allow)', 'warn');
    };
  }
  setInterval(notifGate, 5000);
  // during a trip, if the tracker went quiet for 3 min: one big button brings it back (a tap is what Android needs)
  let tripSince = 0, nudgeSince = 0, nudgeAlertAt = 0;
  function tripNudge() {
    let b = document.getElementById('tpNudge');
    const hs = tripSet(), quiet = trk && trk.ok && hs.length && (!trk.live || TP.now() - trk.live > 180000);
    if (!quiet) { if (b) b.remove(); nudgeSince = 0; return; }
    // count only from when the trip really started (captain pressed start / customer is on) — not an old ping from yesterday
    // (20 Dec) the report goes out only after the captain saw the red button AND a phone alert for 7 full minutes without pressing;
    // until then he gets an alert every 3 min. The report says why: the tracker app closed itself, or it stopped sending.
    if (!onTrip()) { tripSince = 0; nudgeSince = 0; } else {
      if (!tripSince) tripSince = TP.now();
      if (!nudgeSince) nudgeSince = TP.now();
      if (TP.now() - nudgeAlertAt > 180000) { nudgeAlertAt = TP.now(); try { navigator.vibrate && navigator.vibrate([400, 150, 400]); if (navigator.serviceWorker && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker.ready.then(r => r.showNotification('📍 التتبع واقف', { body: 'اضغط هنا وبعدين اضغط الزرار الأحمر علشان العميل يشوف العربية', tag: 'tp-track-stop', renotify: true, requireInteraction: true, data: { url: location.href } })); } catch (e) { /* no alerts */ } }
      if (TP.now() - Math.max(trk.live || 0, tripSince) > 600000 && TP.now() - nudgeSince > 420000) violation(trk.live === 0 ? 'برنامج التتبع اتقفل أثناء الرحلة والكابتن مداسش على زرار التشغيل 7 دقايق' : 'التتبع وقف أكتر من 10 دقايق أثناء الرحلة والكابتن مداسش على زرار التشغيل 7 دقايق'); }
    if (!b) {
      b = document.createElement('a'); b.id = 'tpNudge';
      b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:84px;z-index:9998;display:block;text-align:center;padding:16px;border-radius:16px;background:#b3261e;color:#fff;font:700 18px Cairo,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);text-decoration:none';
      b.textContent = '📍 التتبع واقف — اضغط هنا علشان العميل يشوفك';
      document.body.appendChild(b);
    }
    b.href = `intent://run?h=${hs.join(',')}&day=${TP.dayKey(TP.now())}#Intent;scheme=tpsync;package=${TRK_PKG};S.browser_fallback_url=${encodeURIComponent(APK)};end`;
  }
  // GPS watchdog (2 Dec): phones silently stop the GPS stream after the screen dims or the app was in the back —
  // during a trip, if no fresh fix for 20 s, restart it and ask for one now, so the customer's car keeps moving
  function gpsKick() {
    if (!navigator.geolocation) return;
    if (watchId !== null) { try { navigator.geolocation.clearWatch(watchId); } catch (e) { /* gone */ } watchId = null; }
    startGps();
    navigator.geolocation.getCurrentPosition(p => {
      st.fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy || 9999, t: Date.now() };
      st.gps = 'ok'; liveTick();
    }, () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
  }
  setInterval(() => { if (onTrip() && !document.hidden && (!st.fix || Date.now() - st.fix.t > 20000)) gpsKick(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && onTrip()) gpsKick(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { keepAwake(); return; }
    if (!onTrip()) return;
    const msg = 'رجّع تطبيق ثري بيراميدز وسيبه مفتوح — العميل شايف العربية على الخريطة 🚗';
    try { if (navigator.serviceWorker && Notification.permission === 'granted') navigator.serviceWorker.ready.then(r => r.showNotification('ثري بيراميدز', { body: msg, tag: 'tp-trip-open', renotify: true, requireInteraction: true })); } catch (e) { /* no notifications */ }
    st.leftOnTrip = true;
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st.leftOnTrip) { st.leftOnTrip = false; try { TP.voice && TP.voice.speak('خلّي التطبيق مفتوح طول الرحلة علشان العميل شايفك على الخريطة'); } catch (e) { /* no voice */ } } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { st.openedAt = TP.now(); setTimeout(() => checkWake(), 3200); } });
  document.addEventListener('tp:push', e => {
    const d = (e.detail && e.detail.data) || {};
    if (d.type === 'wake') checkWake(true);
    else if (d.type === 'mission') checkNew();
    else if (d.type === 'watch') checkWatch();
    else if (e.detail && e.detail.notification && e.detail.notification.title) TP.toast(e.detail.notification.title);
  });
  document.addEventListener('tp:push-state', () => render());
  document.addEventListener('tp:install', () => render());
  setInterval(() => { if (S.ready) { checkWake(); checkNew(); checkSoon(); } }, 10000);

  /* ---------- SOS & reports ---------- */
  function openSos() {
    let kindSel = '';
    TP.openModal('استغاثة / بلاغ للإدارة', `<div class="opt-list">${O.INCIDENT_KINDS.map(k => `<button type="button" class="opt ${k.id === 'sos' ? 'sos' : ''}" data-kind="${k.id}">${TP.icon(k.id === 'sos' ? 'bell' : 'warn', 18)}${esc(k.name)}</button>`).join('')}</div>
      <label class="fld" style="margin-top:12px">تفاصيل (اختياري)<textarea class="input" id="sosNote" rows="2" maxlength="400"></textarea></label>
      <p class="muted small" style="margin-top:8px">مكانك هيتبعت مع البلاغ.</p>`, async () => {
      if (!kindSel) { TP.toast('اختار نوع البلاغ'); return false; }
      const fix = await freshFix();
      const today = todayEntries().find(e => !e.replaced);
      const data = { driverId: me(), driverName: S.person.name || '', phone: S.person.phone || '', kind: kindSel, note: TP.ui_val('sosNote').slice(0, 400), at: TP.now(), status: 'open', createdAt: TP.fb.ts() };
      if (fix) { data.lat = Math.round(fix.lat * 1e6) / 1e6; data.lng = Math.round(fix.lng * 1e6) / 1e6; data.acc = Math.round(fix.acc); }
      if (today) data.lineId = today.line.id;
      track(TP.fb.add('incidents', data), 'البلاغ وصل للإدارة ✓');
    }, { saveLabel: 'ابعت للإدارة', danger: true, noFocus: true });
    TP.$$('#tp-modal [data-kind]').forEach(b => b.onclick = () => { kindSel = b.dataset.kind; TP.$$('#tp-modal [data-kind]').forEach(x => x.classList.toggle('on', x === b)); });
  }
  TP.ui_val = id => { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; };
  /** What the other parts of the driver app (fleet.js) may use. */
  TP.dv = { settings: () => st.settings, queue: () => queue(), render: () => render(), track: (p, msg) => track(p, msg) };

  /* ---------- wiring ---------- */
  TP.$$('.dv-nav button').forEach(b => b.onclick = () => { if (b.dataset.tab === 'radar') { if (TP.radar) TP.radar.open(); return; } st.tab = b.dataset.tab; st.armed = null; if (st.tab === 'account' && st.acct.month) loadAccount(st.acct.month); else render(); window.scrollTo(0, 0); });
  TP.$('#sosBtn').onclick = openSos;
  window.addEventListener('online', () => { st.online = true; renderStatus(); });
  document.addEventListener('tp:clock', () => renderStatus());
  window.addEventListener('offline', () => { st.online = false; renderStatus(); });
  setInterval(() => { if (!S.ready) return; subscribe(); if (st.tab === 'today' && !st.armed) render(); }, 30000); // day change · live waiting minutes

  document.addEventListener('tp:session', () => {
    TP.$('#app').hidden = false;
    TP.$('#meName').textContent = S.person.name || '';
    TP.$('#meKind').textContent = (S.person.code ? 'كود ' + S.person.code + ' · ' : '') + TP.driverKindName(kind());
    st.acct = { month: null, data: null, loading: false, error: '' };
    st.subsKey = '';
    subscribe();
    startGps();
    render();
  });
  document.addEventListener('tp:session-end', () => {
    TP.$('#app').hidden = true; stop(); stopTrack(); st.subsKey = ''; if (TP.dvCar) TP.dvCar.stop();
    if (watchId !== null && navigator.geolocation) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  });
  S.start({ kind: 'driver', base: '../shared/' });
})(window.TP = window.TP || {});
