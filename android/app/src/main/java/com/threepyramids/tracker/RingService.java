package com.threepyramids.tracker;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/** (v11) Receives the urgent alerts of the cloud alarm, even with the app closed. */
public class RingService extends FirebaseMessagingService {
  @Override public void onNewToken(String t) { final android.content.Context c = getApplicationContext(); new Thread(() -> Ring.register(c)).start(); }
  @Override public void onMessageReceived(RemoteMessage m) {
    Map<String, String> d = m.getData();
    if (!"1".equals(d.get("ring"))) return;
    if ("wake".equals(d.get("type"))) {
      // the phone's own wake-up alarm is ringing or about to: not two rings at once
      long now = System.currentTimeMillis(), rang = Store.p(this).getLong("rangAt", 0), at = Store.p(this).getLong("alarmAt", 0);
      if (now - rang < 12 * 60000L || (at > now - 60000L && at < now + 3 * 60000L)) return;
    }
    Ring.show(getApplicationContext(), d);
  }
}
