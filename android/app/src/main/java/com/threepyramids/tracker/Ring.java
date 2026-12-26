package com.threepyramids.tracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** (v11) The loud ring, in place of ntfy: a full-screen alert that rings at most 2 minutes and always stops by itself. */
final class Ring {
  private Ring() { }
  static final String CH = "ring1";
  static final int ID = 77;
  static final long MAX_MS = 2 * 60000L;

  static NotificationManager nm(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }
  static void stop(Context c) { try { nm(c).cancel(ID); } catch (Exception ignored) { } }

  static void show(Context c, Map<String, String> d) {
    AudioAttributes aa = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    Uri snd = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM); if (snd == null) snd = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
    long[] vib = {0, 800, 400, 800, 400};
    try {
      AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
      int want = Math.round(am.getStreamMaxVolume(AudioManager.STREAM_ALARM) * 0.85f);
      if (am.getStreamVolume(AudioManager.STREAM_ALARM) < want) am.setStreamVolume(AudioManager.STREAM_ALARM, want, 0);
    } catch (Exception ignored) { }
    Intent i = new Intent(c, RingActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra("title", v(d, "title")).putExtra("body", v(d, "body")).putExtra("link", v(d, "link")).putExtra("type", v(d, "type")).putExtra("at", System.currentTimeMillis());
    int fl = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    PendingIntent full = PendingIntent.getActivity(c, 21, i, fl);
    PendingIntent off = PendingIntent.getBroadcast(c, 22, new Intent(c, Tick.class).setAction("ringstop"), fl);
    Notification.Builder b;
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel ch = new NotificationChannel(CH, "التنبيهات العاجلة", NotificationManager.IMPORTANCE_HIGH);
      ch.setSound(snd, aa); ch.enableVibration(true); ch.setVibrationPattern(vib); ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
      nm(c).createNotificationChannel(ch);
      b = new Notification.Builder(c, CH).setTimeoutAfter(MAX_MS);
    } else {
      b = new Notification.Builder(c).setPriority(Notification.PRIORITY_MAX).setSound(snd, aa).setVibrate(vib);
      new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> stop(c), MAX_MS);
    }
    Notification n = b.setSmallIcon(R.drawable.ic_note).setContentTitle(v(d, "title")).setContentText(v(d, "body"))
      .setStyle(new Notification.BigTextStyle().bigText(v(d, "body"))).setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC)
      .setAutoCancel(true).setContentIntent(full).setFullScreenIntent(full, true)
      .addAction(new Notification.Action.Builder(null, "وقّف الرنة", off).build()).build();
    n.flags |= Notification.FLAG_INSISTENT;   // repeats until pressed, opened, or the 2 minutes are over
    nm(c).notify(ID, n);
  }
  private static String v(Map<String, String> d, String k) { String s = d.get(k); return s == null ? "" : s; }

  /** this phone's ring address → ring/{uid}, written only when something changed. Call off the main thread. */
  static void register(Context c) {
    try {
      if (!Store.ready(c)) return;
      String t = Tasks.await(FirebaseMessaging.getInstance().getToken(), 8, TimeUnit.SECONDS);
      String uid = Store.p(c).getString("uid", ""), pid = Store.p(c).getString("pid", "");
      String key = uid + "|" + pid + "|" + BuildConfigVer.V + "|" + t;
      if (t == null || key.equals(Store.p(c).getString("ringKey", ""))) return;
      String tk = Store.token(c); if (tk == null) return;
      String body = "{\"fields\":{\"pid\":{\"stringValue\":" + JSONObject.quote(pid) + "},\"fcm\":{\"stringValue\":" + JSONObject.quote(t)
        + "},\"ver\":{\"integerValue\":\"" + BuildConfigVer.V + "\"},\"at\":{\"integerValue\":\"" + System.currentTimeMillis() + "\"}}}";
      if (Store.http("PATCH", Store.FS + "/ring/" + uid, body, tk) != null) Store.p(c).edit().putString("ringKey", key).apply();
    } catch (Exception ignored) { }
  }
  static boolean registered(Context c) { return !Store.p(c).getString("ringKey", "").isEmpty(); }

  /** "جرّب الرنة": asks the cloud alarm to ring this phone — the same road the real alerts take. Off the main thread. */
  static boolean test(Context c) {
    String tk = Store.token(c);
    return tk != null && Store.http("POST", "https://tp-alarm.3pyramidstravel.workers.dev/ringtest", "{}", tk) != null;
  }
}
