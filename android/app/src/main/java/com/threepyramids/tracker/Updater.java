package com.threepyramids.tracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/** (v12) The app updates itself: it looks at its own download place, brings the new version and installs it.
 *  Android 12+: with no press at all; older: Android's own "تحديث" box. Nobody opens a file.
 *  Never during a trip and never close to the wake-up alarm. Android itself refuses anything not signed with our key. */
public class Updater extends BroadcastReceiver {
  static final String BASE = "https://github.com/3pyramidstravel-dev/tp-driver/releases/download/";
  static final int ID = 78;
  static volatile boolean busy = false;
  static volatile android.app.Activity screen = null;   // the open setup screen, if any

  static long mine(Context c) { try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; } catch (Exception e) { return Long.MAX_VALUE; } }
  static boolean calm(Context c) {
    if (TrackService.running) return false;
    long now = System.currentTimeMillis(), at = Store.p(c).getLong("alarmAt", 0), rang = Store.p(c).getLong("rangAt", 0);
    return !(at > now - 3600000L && at < now + 3 * 3600000L) && now - rang > 3600000L;
  }
  /** from the 10-minute tick: every 6 hours (a test build: every tick) */
  static void auto(Context c) {
    String tag = c.getString(R.string.upd_tag);
    long now = System.currentTimeMillis(), every = "tracker".equals(tag) ? 6 * 3600000L : 0;
    if (!calm(c) || now - Store.p(c).getLong("updAt", 0) < every) return;
    Store.p(c).edit().putLong("updAt", now).apply();
    run(c);
  }
  /** "new" = being installed · "same" = already the latest · "busy" / "fail". Call off the main thread. */
  static String run(Context c) {
    if (busy) return "busy";
    busy = true;
    try {
      String tag = c.getString(R.string.upd_tag), best = null, sha = null; long top = mine(c);
      boolean seen = false;
      for (String t : "tracker".equals(tag) ? new String[] { tag } : new String[] { tag, "tracker" }) {
        byte[] b = get(BASE + t + "/version.txt?u=" + System.currentTimeMillis(), 200); if (b == null) continue;
        String[] v = new String(b, "UTF-8").trim().split("\\s+");
        if (v.length < 2 || !v[0].matches("\\d+") || !v[1].matches("[0-9a-f]{64}")) continue;
        seen = true;
        if (Long.parseLong(v[0]) > top) { top = Long.parseLong(v[0]); best = t; sha = v[1]; }
      }
      if (best == null) return seen ? "same" : "fail";
      byte[] apk = get(BASE + best + "/TP-Tracker.apk?u=" + top, 40 * 1024 * 1024); if (apk == null) return "fail";
      StringBuilder h = new StringBuilder(); for (byte x : MessageDigest.getInstance("SHA-256").digest(apk)) h.append(String.format("%02x", x));
      if (!h.toString().equals(sha)) return "fail";
      install(c, apk);
      return "new";
    } catch (Exception e) { return "fail"; } finally { busy = false; }
  }
  private static byte[] get(String url, int max) {
    HttpURLConnection h = null;
    try {
      h = (HttpURLConnection) new URL(url).openConnection();
      h.setConnectTimeout(15000); h.setReadTimeout(30000); h.setUseCaches(false);
      if (h.getResponseCode() != 200) return null;
      try (InputStream in = h.getInputStream()) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > max) return null; }
        return o.toByteArray();
      }
    } catch (Exception e) { return null; } finally { if (h != null) h.disconnect(); }
  }
  private static void install(Context c, byte[] apk) throws Exception {
    PackageInstaller pi = c.getPackageManager().getPackageInstaller();
    for (PackageInstaller.SessionInfo old : pi.getMySessions()) try { pi.abandonSession(old.getSessionId()); } catch (Exception ignored) { }
    PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    p.setAppPackageName(c.getPackageName()); p.setSize(apk.length);
    if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
    int id = pi.createSession(p);
    try (PackageInstaller.Session s = pi.openSession(id)) {
      try (OutputStream o = s.openWrite("app", 0, apk.length)) { o.write(apk); s.fsync(o); }
      int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      s.commit(PendingIntent.getBroadcast(c, 31, new Intent(c, Updater.class).setAction("installed"), fl).getIntentSender());
    }
  }

  /** Android's answer to the install */
  @Override public void onReceive(Context c, Intent i) {
    int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT); if (ask == null) return;
      android.app.Activity a = screen;
      if (a != null) { try { a.startActivity(ask); return; } catch (Exception ignored) { } }
      ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      note(c, "فيه تحديث لبرنامج التتبع", "دوس هنا وبعدين «تحديث»", PendingIntent.getActivity(c, 32, ask, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)));
    } else if (st != PackageInstaller.STATUS_SUCCESS) {
      android.app.Activity a = screen; if (a instanceof MainActivity) ((MainActivity) a).updSay("التحديث متسطبش — جرّب تاني (" + st + ")");
    }
  }
  static void note(Context c, String title, String text, PendingIntent open) {
    NotificationManager nm = Ring.nm(c); Notification.Builder b;
    if (Build.VERSION.SDK_INT >= 26) { nm.createNotificationChannel(new NotificationChannel("upd", "التحديثات", NotificationManager.IMPORTANCE_DEFAULT)); b = new Notification.Builder(c, "upd"); } else b = new Notification.Builder(c);
    b.setSmallIcon(R.drawable.ic_note).setContentTitle(title).setContentText(text).setAutoCancel(true); if (open != null) b.setContentIntent(open);
    try { nm.notify(ID, b.build()); } catch (Exception ignored) { }
  }
}
