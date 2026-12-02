/* ==========================================================================
   Firebase loader + a small, path-based wrapper.
   Loaded with dynamic import() so pages also work when opened from a file
   or inside the Android WebView.
   ========================================================================== */
(function (TP) {
  'use strict';

  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
  let A, F, auth, db;

  const fb = TP.fb = { loaded: false };

  fb.configured = function () {
    const c = window.TP_FIREBASE_CONFIG || {};
    return !!(c.apiKey && c.projectId && !/PASTE/.test(c.apiKey + c.projectId));
  };

  let loading = null;
  fb.load = function () {
    if (loading) return loading;
    loading = (async () => {
      // the customer page reads its one trip by its secret link — it does not sign in
      const [appMod, authMod, fsMod] = await Promise.all([
        import(SDK + 'firebase-app.js'),
        fb.noAuth ? null : import(SDK + 'firebase-auth.js'),
        import(SDK + 'firebase-firestore.js')
      ]);
      A = authMod; F = fsMod; fb._appMod = appMod;
      const app = fb.app = appMod.initializeApp(window.TP_FIREBASE_CONFIG);
      if (A) {
        auth = A.getAuth(app);
        try { await A.setPersistence(auth, A.browserLocalPersistence); } catch (e) { /* default persistence */ }
      }
      // Driver phones keep a local copy and queue presses made without internet (sent when it returns).
      db = null;
      if (fb.offline && F.initializeFirestore && F.persistentLocalCache) {
        try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
        catch (e) { console.warn('offline cache unavailable', e); db = null; }
      }
      if (!db) db = F.getFirestore(app);
      fb.loaded = true;
      // the chairman's wording from "تعديل التطبيق" — every page follows it live; on any problem the original texts stay
      setTimeout(() => { try { fb.onDoc('apptexts/main', d => { TP.appTexts = d || {}; if (TP.i18n && TP.i18n.setOver(d && d.over)) window.dispatchEvent(new Event('tp-texts')); }, () => {}); } catch (e) { /* originals stay */ } }, 0);
      return fb;
    })();
    loading.catch(() => { loading = null; });
    return loading;
  };

  /* ---------- push notifications (wake-up alarm, supervisor bells) ---------- */
  let M = null, messaging = null, swReg;
  /** Is web push possible on this phone/browser? */
  fb.pushSupported = async function () {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) return false;
    try { M = M || await import(SDK + 'firebase-messaging.js'); return await M.isSupported(); } catch (e) { return false; }
  };
  /** Returns this device's push token (asks for permission only when `ask`). Foreground messages → 'tp:push'. */
  fb.pushToken = async function (ask) {
    if (!(await fb.pushSupported())) return null;
    if (Notification.permission !== 'granted') {
      if (!ask) return null;
      if ((await Notification.requestPermission()) !== 'granted') return null;
    }
    if (swReg === undefined) { try { swReg = await navigator.serviceWorker.register(TP.siteUrl('firebase-messaging-sw.js')); } catch (e) { console.warn('service worker', e); swReg = null; } }
    if (!messaging) {
      messaging = M.getMessaging(fb.app);
      M.onMessage(messaging, p => document.dispatchEvent(new CustomEvent('tp:push', { detail: p })));
    }
    const opts = { vapidKey: self.TP_VAPID_KEY };
    if (swReg) opts.serviceWorkerRegistration = swReg;
    return M.getToken(messaging, opts);
  };

  /* ---------- "دخول بجوجل": the Google account lives in a second, separate app — the device keeps its own sign-in ---------- */
  let g = null;
  fb.google = async function () {
    await fb.load();
    if (!g) {
      const app2 = fb._appMod.initializeApp(window.TP_FIREBASE_CONFIG, 'google');
      const a2 = A.getAuth(app2);
      try { await A.setPersistence(a2, A.inMemoryPersistence); } catch (e) { /* default */ }
      g = { a2, d2: F.getFirestore(app2) };
    }
    const prov = new A.GoogleAuthProvider();
    try { prov.setCustomParameters({ prompt: 'select_account' }); } catch (e) { /* */ }
    const res = await A.signInWithPopup(g.a2, prov);
    const u = res.user;
    const ref = p => F.doc(g.d2, p);
    return {
      uid: u.uid, email: String(u.email || '').slice(0, 120),
      get: async p => { const s = await F.getDoc(ref(p)); return s.exists() ? Object.assign({ id: s.id }, s.data()) : null; },
      set: (p, data) => F.setDoc(ref(p), data),
      end: () => A.signOut(g.a2).catch(() => {})
    };
  };
  /** a Google error in plain words */
  fb.googleError = e => {
    const c = (e && e.code) || '';
    if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return 'اتقفلت نافذة جوجل قبل ما تختار حسابك';
    if (/popup-blocked/.test(c)) return 'المتصفح منع نافذة جوجل — افتح البرنامج من Chrome (مش من جوه الواتساب) وحاول تاني';
    if (/operation-not-allowed|unauthorized-domain|configuration-not-found/.test(c)) return 'الدخول بجوجل لسه مش متفعل — كلّم الإدارة';
    if (/network/.test(c)) return 'مفيش نت — حاول تاني';
    return '';
  };

  /* ---------- auth ---------- */
  // Live car stream (agreed 2 Dec): Realtime Database — no per-write cost, so the car can move every 2 s.
  // Only pos/{hash}; readable by whoever has the link, writable by a signed-in phone that owns that slot.
  const RTDB_URL = 'https://three-pyramids-d8ce7-default-rtdb.firebaseio.com';
  let RT = null, rdb = null;
  async function rtLoad() {
    if (rdb) return rdb;
    await fb.load();
    RT = RT || await import(SDK + 'firebase-database.js');
    rdb = RT.getDatabase(fb.app, RTDB_URL);
    return rdb;
  }
  fb.rtSet = async (path, val) => { const d = await rtLoad(); return RT.set(RT.ref(d, path), val); };
  fb.rtOn = (path, cb, err) => {
    let off = null, dead = false;
    rtLoad().then(d => { if (dead) return; off = RT.onValue(RT.ref(d, path), s => cb(s.val()), e => err && err(e)); }).catch(e => err && err(e));
    return () => { dead = true; if (off) off(); };
  };
  fb.onAuth = cb => A.onAuthStateChanged(auth, cb);
  fb.user = () => auth && auth.currentUser;
  fb.signInAnon = () => A.signInAnonymously(auth);
  fb.signOut = () => A.signOut(auth);

  /* ---------- firestore ---------- */
  const ref = path => F.doc(db, path);
  const col = path => F.collection(db, path);
  fb.ts = () => F.serverTimestamp();
  fb.del = () => F.deleteField();
  /** Adds to a number on the server (safe when two phones write at once, or a write waited offline). */
  fb.inc = n => F.increment(n);
  /** This sign-in's ID token (for the cloud alarm's own services, e.g. translation). */
  fb.idToken = () => auth && auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null);
  fb.newDocId = colPath => F.doc(col(colPath)).id;

  fb.get = async path => { const s = await F.getDoc(ref(path)); return s.exists() ? Object.assign({ id: s.id }, s.data()) : null; };
  fb.set = (path, data, merge) => F.setDoc(ref(path), data, merge ? { merge: true } : undefined);
  fb.update = (path, data) => F.updateDoc(ref(path), data);
  fb.remove = path => F.deleteDoc(ref(path));
  fb.add = async (colPath, data) => { const r = F.doc(col(colPath)); await F.setDoc(r, data); return r.id; };

  function buildQuery(colPath, opts) {
    opts = opts || {};
    const parts = [];
    (opts.where || []).forEach(([f, op, v]) => parts.push(F.where(f, op, v)));
    if (opts.orderBy) parts.push(F.orderBy(opts.orderBy[0], opts.orderBy[1] || 'asc'));
    if (opts.limit) parts.push(F.limit(opts.limit));
    return parts.length ? F.query(col(colPath), ...parts) : col(colPath);
  }
  fb.list = async (colPath, opts) => {
    const s = await F.getDocs(buildQuery(colPath, opts));
    return s.docs.map(d => Object.assign({ id: d.id }, d.data()));
  };
  fb.onDoc = (path, cb, err) => F.onSnapshot(ref(path), s => cb(s.exists() ? Object.assign({ id: s.id }, s.data()) : null), err || (e => console.error(path, e)));
  fb.onCol = (colPath, opts, cb, err) => F.onSnapshot(buildQuery(colPath, opts),
    s => cb(s.docs.map(d => Object.assign({ id: d.id }, d.data()))), err || (e => console.error(colPath, e)));

  /** Atomic multi-document write: [{op:'set'|'update'|'delete', path, data, merge}] */
  fb.batch = function (ops) {
    const b = F.writeBatch(db);
    ops.forEach(o => {
      if (o.op === 'delete') b.delete(ref(o.path));
      else if (o.op === 'update') b.update(ref(o.path), o.data);
      else b.set(ref(o.path), o.data, o.merge ? { merge: true } : undefined);
    });
    return b.commit();
  };
})(window.TP = window.TP || {});
