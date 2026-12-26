/* ==========================================================================
   The loud ring (ntfy) — agreed for every device.
   Each person gets a secret topic (ntfy/{personId}). The cloud alarm sends the urgent alerts
   (wake-up, the wake ladder, a new trip) to it at the highest priority; the free ntfy app rings
   like an alarm, even on silent. The normal notifications keep working as before.
   ========================================================================== */
(function (TP) {
  'use strict';
  const { esc } = TP;
  const S = () => TP.session;
  const APK = 'https://github.com/3pyramidstravel-dev/tp-driver/releases/download/tracker-test/TP-Tracker.apk';
  const okKey = () => 'tp-ring-ok-' + (S().person ? S().person.id : '');
  const laterKey = () => 'tp-ring-later-' + (S().person ? S().person.id : '');
  TP.loud = {
    done: () => !!TP.store.get(okKey(), false),
    later: () => { TP.store.set(laterKey(), Date.now() + 864e5); document.dispatchEvent(new CustomEvent('tp:install')); },
    snoozed: () => (TP.store.get(laterKey(), 0) || 0) > Date.now(),
    /** the short bar that leads to the steps (hidden once done) */
    bar(opts) {
      const o = opts || {};
      if (!S().ready || TP.loud.done() || (o.dismiss !== false && TP.loud.snoozed())) return '';
      return `<div class="banner warn tp-loud"><span class="grow" style="flex:1">🔔 ${esc(o.text || 'خلّي التنبيهات المهمة ترن بصوت عالي زي المنبه — مرة واحدة')}</span><button type="button" class="btn btn-primary btn-sm" data-loud="go">إزاي؟</button>${o.dismiss !== false ? '<button type="button" class="btn btn-ghost btn-sm" data-loud="later">بعدين</button>' : ''}</div>`;
    },
    bind(root) { (root || document).querySelectorAll('[data-loud]').forEach(b => b.onclick = () => b.dataset.loud === 'later' ? TP.loud.later() : TP.loud.guide()); },
    /** (26 Dec, beta) the ring comes from our own app (tracker v11) — no ntfy */
    guide() {
      const u = TP.fb.user(), cfg = window.TP_FIREBASE_CONFIG || {}, driver = /\/driver\//.test(location.pathname);
      if (!/Android/i.test(navigator.userAgent)) return TP.toast('افتح الصفحة دي من الموبايل نفسه', 'warn');
      if (!u || !S().person) return TP.toast('ادخل بحسابك الأول', 'warn');
      const q = `uid=${encodeURIComponent(u.uid)}&rt=${encodeURIComponent(u.refreshToken || '')}&key=${encodeURIComponent(cfg.apiKey || '')}&pid=${encodeURIComponent(S().person.id)}${driver ? '' : '&mode=ring'}`;
      const link = `intent://setup?${q}#Intent;scheme=tptrack;package=com.threepyramids.tracker;S.browser_fallback_url=${encodeURIComponent(APK)};end`;
      TP.openModal('الرنة العالية من تطبيقنا', `
        <ol class="modal-text" style="padding-inline-start:20px;line-height:2.1">
          <li><a class="btn btn-primary btn-sm" href="${esc(APK)}">نزّل البرنامج</a> وافتح الملف ودوس <b>تثبيت</b> أو <b>تحديث</b></li>
          <li>ارجع هنا ودوس <a class="btn btn-primary btn-sm" href="${esc(link)}">اربط الموبايل</a></li>
          <li>وافق على اللي هيطلبه</li>
          <li>في البرنامج دوس <b>🔔 جرّب الرنة</b> واقفل الشاشة — لازم يرن وينوّر، ويقف لوحده بعد دقيقتين</li>
        </ol>`, () => { TP.store.set(okKey(), true); TP.toast('تمام ✓'); document.dispatchEvent(new CustomEvent('tp:install')); }, { saveLabel: 'رنّت ✓', cancelLabel: 'بعدين' });
    }
  };
})(window.TP = window.TP || {});
