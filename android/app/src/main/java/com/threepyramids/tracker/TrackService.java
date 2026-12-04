package com.threepyramids.tracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Scanner;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Sends the car's place every 2 s / 5 m to the Realtime Database (pos/{hash}) while a trip runs — even with the screen
 * off or Google Maps in front. Signs in as the captain's own (anonymous) Firebase user via its refresh token, so the
 * database rules (u == auth.uid) hold. Stops by itself when every customer of the trip is done, or after 8 hours.
 */
public class TrackService extends Service implements LocationListener {
  static final String DB = "https://three-pyramids-d8ce7-default-rtdb.firebaseio.com/pos/";
  static final String FS = "https://firestore.googleapis.com/v1/projects/three-pyramids-d8ce7/databases/(default)/documents/track/";
  final ExecutorService io = Executors.newSingleThreadExecutor();
  final Handler ui = new Handler(Looper.getMainLooper());
  List<String> hs = new ArrayList<>();
  String day = "", uid = "", rt = "", key = "", token = "";
  long tokenExp = 0, startedAt = 0, lastSent = 0;
  Location last;
  PowerManager.WakeLock wl;
  LocationManager lm;

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent i, int f, int id) {
    if (i != null && "stop".equals(i.getAction())) { clearAndStop(); return START_NOT_STICKY; }
    SharedPreferences p = getSharedPreferences("tp", MODE_PRIVATE);
    hs = new ArrayList<>(); for (String h : p.getString("h", "").split(",")) if (h.trim().length() > 8) hs.add(h.trim());
    day = p.getString("day", ""); uid = p.getString("uid", ""); rt = p.getString("rt", ""); key = p.getString("key", "");
    tokenExp = 0; startedAt = System.currentTimeMillis();
    foreground();
    if (hs.isEmpty() || rt.isEmpty() || uid.isEmpty()) { stopSelf(); return START_NOT_STICKY; }
    if (wl == null) { wl = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tp:track"); wl.acquire(8 * 3600000L); }
    try {
      lm = (LocationManager) getSystemService(LOCATION_SERVICE);
      lm.removeUpdates(this);
      lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 5, this, Looper.getMainLooper());
      try { lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5000, 5, this, Looper.getMainLooper()); } catch (Exception ignored) { }
    } catch (SecurityException e) { stopSelf(); }
    ui.removeCallbacksAndMessages(null);
    ui.postDelayed(this::tick, 30000);
    return START_REDELIVER_INTENT;
  }

  void foreground() {
    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    Notification.Builder b;
    if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(new NotificationChannel("trip", "الرحلة", NotificationManager.IMPORTANCE_LOW));
      b = new Notification.Builder(this, "trip");
    } else b = new Notification.Builder(this);
    Notification n = b.setSmallIcon(R.drawable.ic_note).setContentTitle("ثري بيراميدز — الرحلة شغالة")
      .setContentText("العميل شايف العربية على الخريطة").setOngoing(true).build();
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(1, n);
  }

  /** every 30 s: resend if the car stood still, close finished customers, stop after 8 h */
  void tick() {
    if (System.currentTimeMillis() - startedAt > 8 * 3600000L) { clearAndStop(); return; }
    final Location l = last;
    io.execute(() -> {
      checkDone();
      if (l != null && System.currentTimeMillis() - lastSent > 25000) send(l);
    });
    ui.postDelayed(this::tick, 30000);
  }

  @Override public void onLocationChanged(Location l) {
    if (l.hasAccuracy() && l.getAccuracy() > 150) return;
    if (last != null && LocationManager.NETWORK_PROVIDER.equals(l.getProvider()) && LocationManager.GPS_PROVIDER.equals(last.getProvider())
        && l.getTime() - last.getTime() < 15000) return;
    long now = System.currentTimeMillis();
    if (last != null && now - lastSent < 2000) { last = l; return; }
    if (last != null && l.distanceTo(last) < 5 && now - lastSent < 25000) return;
    last = l;
    io.execute(() -> send(l));
  }
  @Override public void onStatusChanged(String p, int s, Bundle e) { }
  @Override public void onProviderEnabled(String p) { }
  @Override public void onProviderDisabled(String p) { }

  void send(Location l) {
    if (!ensureToken()) return;
    lastSent = System.currentTimeMillis();
    try {
      JSONObject o = new JSONObject();
      o.put("lat", Math.round(l.getLatitude() * 1e6) / 1e6); o.put("lng", Math.round(l.getLongitude() * 1e6) / 1e6);
      o.put("at", System.currentTimeMillis()); o.put("day", day); o.put("u", uid);
      if (l.hasBearing()) o.put("hd", Math.round(l.getBearing()));
      if (l.hasSpeed()) o.put("kmh", Math.round(l.getSpeed() * 3.6));
      for (String h : new ArrayList<>(hs)) http("PUT", DB + h + ".json?auth=" + token, o.toString());
    } catch (Exception ignored) { }
  }

  void checkDone() {
    for (String h : new ArrayList<>(hs)) {
      try {
        String r = http("GET", FS + h, null);
        if (r == null) continue;
        JSONObject f = new JSONObject(r).optJSONObject("fields");
        String st = f == null ? "" : f.optJSONObject("st") == null ? "" : f.optJSONObject("st").optString("stringValue", "");
        if (Arrays.asList("dropped", "done", "noshow", "cancelled", "evening", "skip").contains(st)) {
          if (ensureToken()) http("DELETE", DB + h + ".json?auth=" + token, null);
          hs.remove(h);
        }
      } catch (Exception ignored) { }
    }
    if (hs.isEmpty()) ui.post(this::clearAndStop);
  }

  boolean ensureToken() {
    if (!token.isEmpty() && System.currentTimeMillis() < tokenExp) return true;
    try {
      String r = http("POST", "https://securetoken.googleapis.com/v1/token?key=" + key, "grant_type=refresh_token&refresh_token=" + rt);
      if (r == null) return false;
      JSONObject o = new JSONObject(r);
      token = o.getString("id_token"); rt = o.optString("refresh_token", rt);
      tokenExp = System.currentTimeMillis() + (o.optLong("expires_in", 3600) - 300) * 1000L;
      return true;
    } catch (Exception e) { return false; }
  }

  static String http(String method, String url, String body) {
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(url).openConnection();
      c.setRequestMethod(method); c.setConnectTimeout(10000); c.setReadTimeout(10000);
      if (body != null) {
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", url.contains("securetoken") ? "application/x-www-form-urlencoded" : "application/json");
        try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes(StandardCharsets.UTF_8)); }
      }
      int code = c.getResponseCode();
      if (code >= 300) return null;
      try (InputStream in = c.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) { return s.hasNext() ? s.next() : ""; }
    } catch (Exception e) { return null; } finally { if (c != null) c.disconnect(); }
  }

  void clearAndStop() {
    final List<String> left = new ArrayList<>(hs); hs.clear();
    io.execute(() -> { if (ensureToken()) for (String h : left) http("DELETE", DB + h + ".json?auth=" + token, null); });
    try { if (lm != null) lm.removeUpdates(this); } catch (Exception ignored) { }
    ui.removeCallbacksAndMessages(null);
    if (wl != null && wl.isHeld()) wl.release();
    wl = null;
    ui.postDelayed(() -> { stopForeground(true); stopSelf(); }, 1500);
  }

  @Override public void onDestroy() { try { if (lm != null) lm.removeUpdates(this); } catch (Exception ignored) { } super.onDestroy(); }
}
