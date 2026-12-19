/* Notifications service worker — shows the wake-up / supervisor alerts even when the app
   is closed, and opens the right page when tapped (Firebase handles both for messages that
   carry a "notification" part). Lives at the site root so it covers /driver/ and /control/. */
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
importScripts('shared/firebase-config.js');
firebase.initializeApp(self.TP_FIREBASE_CONFIG);
firebase.messaging();

// (20 Dec) tapping a local alert (e.g. "التتبع واقف") brings the captain back to the open app page
self.addEventListener('notificationclick', e => {
  const url = e.notification && e.notification.data && e.notification.data.url;
  if (!url) return;
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const hit = list.find(c => c.url && c.url.split('#')[0] === url.split('#')[0]);
    return hit ? hit.focus() : self.clients.openWindow(url);
  }));
});
