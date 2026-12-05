package com.threepyramids.tracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Scanner;
import java.util.Set;
import java.util.TimeZone;

/** Shared state: who the captain is (from the captain's app), his Firebase sign-in, and which customers to track now. */
final class Store {
  static final String RT = "https://three-pyramids-d8ce7-default-rtdb.firebaseio.com/";
  static final String FS = "https://firestore.googleapis.com/v1/projects/three-pyramids-d8ce7/databases/(default)/documents";
  static final List<String> END = Arrays.asList("dropped", "done", "noshow", "cancelled", "evening", "skip");
  static final TimeZone CAIRO = TimeZone.getTimeZone("Africa/Cairo");
  static String token = ""; static long tokenExp = 0;

  static SharedPreferences p(Context c) { return c.getSharedPreferences("tp", Context.MODE_PRIVATE); }
  static String today() { SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US); f.setTimeZone(CAIRO); return f.format(new Date()); }
  static boolean ready(Context c) { SharedPreferences s = p(c); return !s.getString("uid", "").isEmpty() && !s.getString("rt", "").isEmpty() && !s.getString("pid", "").isEmpty(); }

  static synchronized String token(Context c) {
    if (!token.isEmpty() && System.currentTimeMillis() < tokenExp) return token;
    SharedPreferences s = p(c);
    try {
      String r = http("POST", "https://securetoken.googleapis.com/v1/token?key=" + s.getString("key", ""), "grant_type=refresh_token&refresh_token=" + s.getString("rt", ""));
      if (r == null) return null;
      JSONObject o = new JSONObject(r);
      token = o.getString("id_token");
      s.edit().putString("rt", o.optString("refresh_token", s.getString("rt", ""))).apply();
      tokenExp = System.currentTimeMillis() + (o.optLong("expires_in", 3600) - 300) * 1000L;
      return token;
    } catch (Exception e) { return null; }
  }

  /** the customers to follow now: his accepted trips of today from 2 h before their time + what the captain's app sent */
  static Set<String> wanted(Context c) {
    Set<String> out = new LinkedHashSet<>();
    SharedPreferences s = p(c);
    String day = today();
    if (day.equals(s.getString("xday", ""))) for (String h : s.getString("xh", "").split(",")) if (h.trim().length() > 8) out.add(h.trim());
    String tk = token(c);
    if (tk == null) return out;
    try {
      JSONObject q = new JSONObject("{\"structuredQuery\":{\"from\":[{\"collectionId\":\"missions\"}],\"where\":{\"compositeFilter\":{\"op\":\"AND\",\"filters\":["
        + "{\"fieldFilter\":{\"field\":{\"fieldPath\":\"driverId\"},\"op\":\"EQUAL\",\"value\":{\"stringValue\":" + JSONObject.quote(s.getString("pid", "")) + "}}},"
        + "{\"fieldFilter\":{\"field\":{\"fieldPath\":\"day\"},\"op\":\"EQUAL\",\"value\":{\"stringValue\":\"" + day + "\"}}}]}}}}");
      String r = http("POST", FS + ":runQuery", q.toString(), tk);
      if (r != null) {
        JSONArray a = new JSONArray(r);
        long now = System.currentTimeMillis();
        for (int i = 0; i < a.length(); i++) {
          JSONObject d = a.getJSONObject(i).optJSONObject("document"); if (d == null) continue;
          JSONObject f = d.optJSONObject("fields"); if (f == null) continue;
          String stt = str(f, "status");
          if (!f.has("ack") || f.optJSONObject("ack").has("nullValue") || stt.equals("done") || stt.equals("cancelled")) continue;
          String tm = str(f, "time");
          if (tm.matches("\\d{2}:\\d{2}")) {
            Calendar cal = Calendar.getInstance(CAIRO);
            String[] dd = day.split("-");
            cal.set(Integer.parseInt(dd[0]), Integer.parseInt(dd[1]) - 1, Integer.parseInt(dd[2]), Integer.parseInt(tm.substring(0, 2)), Integer.parseInt(tm.substring(3)), 0);
            if (now < cal.getTimeInMillis() - 2 * 3600000L) continue;
          }
          JSONObject cs = f.optJSONObject("customers");
          JSONArray v = cs == null || cs.optJSONObject("arrayValue") == null ? null : cs.optJSONObject("arrayValue").optJSONArray("values");
          if (v != null) for (int k = 0; k < v.length(); k++) {
            JSONObject mf = v.getJSONObject(k).optJSONObject("mapValue");
            JSONObject cf = mf == null ? null : mf.optJSONObject("fields");
            String h = cf == null ? "" : str(cf, "h");
            if (h.length() > 8) out.add(h);
          }
        }
      }
    } catch (Exception ignored) { }
    // a customer whose trip is over is not followed
    for (String h : out.toArray(new String[0])) { String st = trackStatus(h); if (st != null && END.contains(st)) out.remove(h); }
    return out;
  }

  static String trackStatus(String h) {
    try { String r = http("GET", FS + "/track/" + h, null); if (r == null) return null; JSONObject f = new JSONObject(r).optJSONObject("fields"); return f == null ? "" : str(f, "st"); }
    catch (Exception e) { return null; }
  }

  static String str(JSONObject f, String k) { JSONObject o = f.optJSONObject(k); return o == null ? "" : o.optString("stringValue", ""); }

  /** tell the captain's app how the tracker stands (trk/{uid}) */
  static void report(Context c, String json) {
    String uid = p(c).getString("uid", ""), tk = token(c);
    if (tk != null && !uid.isEmpty()) http("PATCH", RT + "trk/" + uid + ".json?auth=" + tk, json);
  }

  /** every 10 minutes (even asleep) check whether a trip needs following */
  static void schedule(Context c) {
    AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
    PendingIntent pi = PendingIntent.getBroadcast(c, 1, new Intent(c, Tick.class).setAction("tick"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    long at = SystemClock.elapsedRealtime() + 10 * 60000L;
    if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi); else am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
  }

  static void startTracking(Context c) {
    Intent s = new Intent(c, TrackService.class).setAction("start");
    try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(s); else c.startService(s); } catch (Exception ignored) { }
  }

  static String http(String method, String url, String body) { return http(method, url, body, null); }
  static String http(String method, String url, String body, String bearer) {
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(url).openConnection();
      if ("PATCH".equals(method)) { c.setRequestMethod("POST"); c.setRequestProperty("X-HTTP-Method-Override", "PATCH"); } else c.setRequestMethod(method);
      c.setConnectTimeout(10000); c.setReadTimeout(15000);
      if (bearer != null) c.setRequestProperty("Authorization", "Bearer " + bearer);
      if (body != null) {
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", url.contains("securetoken") ? "application/x-www-form-urlencoded" : "application/json");
        try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes(StandardCharsets.UTF_8)); }
      }
      int code = c.getResponseCode();
      if (code >= 300) return null;
      try (InputStream in = c.getInputStream(); Scanner sc = new Scanner(in, "UTF-8").useDelimiter("\\A")) { return sc.hasNext() ? sc.next() : ""; }
    } catch (Exception e) { return null; } finally { if (c != null) c.disconnect(); }
  }
}
