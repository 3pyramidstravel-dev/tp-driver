package com.threepyramids.tracker;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import java.util.Locale;

/** (v8) Reads the phone's real settings from Android itself — like WhatsApp does — and reports them to trk/{uid}/perms,
 *  so the captain's app no longer has to trust Chrome's guesses. Read-only: it changes nothing on the phone. */
final class Perms {
  private Perms() { }
  static final String[] BROWSERS = { "com.android.chrome", "com.chrome.beta", "com.sec.android.app.sbrowser" };

  /** the browser the captain's app runs in (the first one installed) */
  static String browser(Context c) {
    PackageManager pm = c.getPackageManager();
    for (String b : BROWSERS) { try { pm.getPackageInfo(b, 0); return b; } catch (Exception ignored) { } }
    return "";
  }
  private static Boolean granted(Context c, String pkg, String perm) {
    if (pkg.isEmpty()) return null;
    try { return c.getPackageManager().checkPermission(perm, pkg) == PackageManager.PERMISSION_GRANTED; } catch (Exception e) { return null; }
  }
  private static String b(Boolean v) { return v == null ? "null" : v.toString(); }

  static String json(Context c) {
    String br = browser(c);
    Boolean mic = granted(c, br, "android.permission.RECORD_AUDIO");
    Boolean loc = granted(c, br, "android.permission.ACCESS_FINE_LOCATION");
    Boolean notif = Build.VERSION.SDK_INT >= 33 ? granted(c, br, "android.permission.POST_NOTIFICATIONS") : Boolean.TRUE;
    Boolean exact = Boolean.TRUE;
    try { AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); if (Build.VERSION.SDK_INT >= 31) exact = am.canScheduleExactAlarms(); } catch (Exception ignored) { }
    Boolean appNotif = null;
    try { appNotif = ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled(); } catch (Exception ignored) { }
    Boolean battery = null;
    try { battery = ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).isIgnoringBatteryOptimizations(c.getPackageName()); } catch (Exception ignored) { }
    int vol = -1;
    try { AudioManager a = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); vol = Math.round(100f * a.getStreamVolume(AudioManager.STREAM_ALARM) / Math.max(1, a.getStreamMaxVolume(AudioManager.STREAM_ALARM))); } catch (Exception ignored) { }
    int ar = Store.p(c).getInt("ttsAr", -1);   // filled by checkTts (needs the TTS engine to start)
    return "{\"browser\":\"" + br + "\",\"mic\":" + b(mic) + ",\"loc\":" + b(loc) + ",\"notif\":" + b(notif) + ",\"exact\":" + b(exact)
      + ",\"appNotif\":" + b(appNotif) + ",\"battery\":" + b(battery) + ",\"alarmVol\":" + vol
      + ",\"ttsAr\":" + (ar < 0 ? "null" : ar == 1 ? "true" : "false") + ",\"at\":" + System.currentTimeMillis() + "}";
  }

  /** (v9) the car's place now (the phone's last fix) → devices/{uid}.loc, for "العربيات دلوقتي" in the Control Tower */
  @SuppressWarnings("MissingPermission")
  static void reportLoc(Context c) {
    try {
      android.location.LocationManager lm = (android.location.LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
      android.location.Location best = null;
      for (String pr : new String[] { "gps", "network", "fused" }) {
        try { android.location.Location l = lm.getLastKnownLocation(pr); if (l != null && (best == null || l.getTime() > best.getTime())) best = l; } catch (Exception ignored) { }
      }
      if (best == null || System.currentTimeMillis() - best.getTime() > 30 * 60000L) return;
      String tk = Store.token(c), uid = Store.p(c).getString("uid", "");
      if (tk == null || uid.isEmpty()) return;
      org.json.JSONObject m = new org.json.JSONObject()
        .put("lat", new org.json.JSONObject().put("doubleValue", Math.round(best.getLatitude() * 1e5) / 1e5))
        .put("lng", new org.json.JSONObject().put("doubleValue", Math.round(best.getLongitude() * 1e5) / 1e5))
        .put("sp", new org.json.JSONObject().put("integerValue", String.valueOf(best.hasSpeed() ? Math.round(best.getSpeed() * 3.6) : 0)))
        .put("hd", new org.json.JSONObject().put("integerValue", String.valueOf(best.hasBearing() ? Math.round(best.getBearing()) : -1)))
        .put("at", new org.json.JSONObject().put("integerValue", String.valueOf(best.getTime())))
        .put("src", new org.json.JSONObject().put("stringValue", "tracker"));
      String body = new org.json.JSONObject().put("fields", new org.json.JSONObject().put("loc", new org.json.JSONObject().put("mapValue", new org.json.JSONObject().put("fields", m)))).toString();
      Store.http("PATCH", Store.FS + "/devices/" + uid + "?updateMask.fieldPaths=loc", body, tk);
    } catch (Exception ignored) { }
  }

  /** (v10) the speeding limit and on/off set by the management (public/speed) → kept in prefs for TrackService */
  static void readSpeed(Context c) {
    try {
      String r = Store.http("GET", Store.FS + "/public/speed", null, Store.token(c));
      if (r == null) return;
      org.json.JSONObject f = new org.json.JSONObject(r).optJSONObject("fields"); if (f == null) return;
      org.json.JSONObject mx = f.optJSONObject("max"), on = f.optJSONObject("on");
      long max = mx == null ? 120 : (mx.has("integerValue") ? Long.parseLong(mx.optString("integerValue", "120")) : Math.round(mx.optDouble("doubleValue", 120)));
      Store.p(c).edit().putLong("spMax", max >= 40 ? max : 120).putBoolean("spOn", on == null || on.optBoolean("booleanValue", true)).apply();
    } catch (Exception ignored) { }
  }

  /** whether the phone can speak Arabic (Google TTS voice data installed) — kept in prefs, checked at most every 6 h */
  static void checkTts(Context c) {
    if (System.currentTimeMillis() - Store.p(c).getLong("ttsAt", 0) < 6 * 3600000L) return;
    final Context a = c.getApplicationContext();
    try {
      final TextToSpeech[] t = new TextToSpeech[1];
      t[0] = new TextToSpeech(a, st -> {
        int r = -1;
        try { if (st == TextToSpeech.SUCCESS) r = t[0].isLanguageAvailable(new Locale("ar")); } catch (Exception ignored) { }
        Store.p(a).edit().putInt("ttsAr", r >= TextToSpeech.LANG_AVAILABLE ? 1 : 0).putLong("ttsAt", System.currentTimeMillis()).apply();
        try { t[0].shutdown(); } catch (Exception ignored) { }
      });
    } catch (Exception ignored) { }
  }
}
