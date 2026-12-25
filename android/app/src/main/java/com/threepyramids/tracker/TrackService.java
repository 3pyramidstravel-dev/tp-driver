package com.threepyramids.tracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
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

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Sends the car's place every 2 s / 5 m to pos/{hash} while one of the captain's trips runs — screen off or Google Maps in
 * front. It finds the trips by itself (accepted trips of today, from 2 h before their time) and stops by itself when the
 * last customer is dropped; nothing the captain does in between stops it.
 */
public class TrackService extends Service implements LocationListener {
  static volatile boolean running = false;
  final ExecutorService io = Executors.newSingleThreadExecutor();
  final Handler ui = new Handler(Looper.getMainLooper());
  volatile List<String> hs = new ArrayList<>();
  String day = "", uid = "";
  long startedAt = 0, lastSent = 0, lastBeat = 0;
  Location last;
  PowerManager.WakeLock wl;
  LocationManager lm;

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent i, int f, int id) {
    foreground();
    uid = Store.p(this).getString("uid", ""); day = Store.today();
    if (!running) {
      running = true; startedAt = System.currentTimeMillis();
      if (wl == null) { wl = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tp:track"); wl.acquire(10 * 3600000L); }
      try {
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 5, this, Looper.getMainLooper());
        try { lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5000, 5, this, Looper.getMainLooper()); } catch (Exception ignored) { }
      } catch (SecurityException e) { finishUp(); return START_NOT_STICKY; }
      ui.post(this::refresh);
    } else io.execute(this::reload);
    return START_STICKY;
  }

  void foreground() {
    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    Notification.Builder b;
    if (Build.VERSION.SDK_INT >= 26) { nm.createNotificationChannel(new NotificationChannel("trip", "الرحلة", NotificationManager.IMPORTANCE_LOW)); b = new Notification.Builder(this, "trip"); }
    else b = new Notification.Builder(this);
    Notification n = b.setSmallIcon(R.drawable.ic_note).setContentTitle("ثري بيراميدز — الرحلة شغالة")
      .setContentText("العميل شايف العربية على الخريطة").setOngoing(true).build();
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(1, n);
  }

  /** every 45 s: which customers are still on (new ones join, finished ones leave), heartbeat, stop when none */
  void refresh() {
    if (!running) return;
    if (System.currentTimeMillis() - startedAt > 10 * 3600000L) { finishUp(); return; }
    io.execute(() -> {
      reload();
      Location l = last;
      if (l != null && System.currentTimeMillis() - lastSent > 25000) send(l);
    });
    ui.postDelayed(this::refresh, 45000);
  }

  void reload() {
    Set<String> w = Store.wanted(this);
    List<String> old = hs;
    for (String h : old) if (!w.contains(h)) { String tk = Store.token(this); if (tk != null) Store.http("DELETE", Store.RT + "pos/" + h + ".json?auth=" + tk, null); }
    hs = new ArrayList<>(w);
    Store.report(this, "{\"live\":" + System.currentTimeMillis() + ",\"n\":" + hs.size() + "}");
    if (hs.isEmpty() && System.currentTimeMillis() - startedAt > 90000) ui.post(this::finishUp);
  }

  @Override public void onLocationChanged(Location l) {
    if (l.hasAccuracy() && l.getAccuracy() > 150) return;
    if (last != null && LocationManager.NETWORK_PROVIDER.equals(l.getProvider()) && LocationManager.GPS_PROVIDER.equals(last.getProvider()) && l.getTime() - last.getTime() < 15000) return;
    long now = System.currentTimeMillis();
    if (last != null && now - lastSent < 2000) { last = l; return; }
    if (last != null && l.distanceTo(last) < 5 && now - lastSent < 25000) return;
    last = l;
    speedCheck(l, now);
    io.execute(() -> send(l));
  }

  /** (20 Dec) over 120 km/h for 10 s on a trip → a report to the management (at most once every 30 min). Runs even behind Google Maps. */
  long fastSince = 0, speedAt = 0;
  void speedCheck(Location l, long now) {
    double kmh = l.hasSpeed() ? l.getSpeed() * 3.6 : 0;
    final long MAX = Store.p(this).getLong("spMax", 120);
    if (!Store.p(this).getBoolean("spOn", true) || kmh <= MAX || hs.isEmpty()) { fastSince = 0; return; }
    if (fastSince == 0) { fastSince = now; return; }
    if (now - fastSince < 10000 || now - speedAt < 1800000) return;
    speedAt = now;
    final long v = Math.round(kmh);
    io.execute(() -> {
      try {
        String tk = Store.token(this); if (tk == null) return;
        String pid = Store.p(this).getString("pid", "");
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US); f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        JSONObject fields = new JSONObject()
          .put("driverId", new JSONObject().put("stringValue", pid))
          .put("kind", new JSONObject().put("stringValue", "other"))
          .put("status", new JSONObject().put("stringValue", "open"))
          .put("note", new JSONObject().put("stringValue", "🚨 سرعة زايدة: " + v + " كم/س أثناء الرحلة (الحد " + MAX + ") — من برنامج التتبع"))
          .put("lat", new JSONObject().put("doubleValue", Math.round(l.getLatitude() * 1e6) / 1e6))
          .put("lng", new JSONObject().put("doubleValue", Math.round(l.getLongitude() * 1e6) / 1e6))
          .put("at", new JSONObject().put("integerValue", String.valueOf(System.currentTimeMillis())))
          .put("createdAt", new JSONObject().put("timestampValue", f.format(new java.util.Date())));
        Store.http("POST", Store.FS + "/incidents", new JSONObject().put("fields", fields).toString(), tk);
      } catch (Exception ignored) { }
    });
  }
  @Override public void onStatusChanged(String p, int s, Bundle e) { }
  @Override public void onProviderEnabled(String p) { }
  @Override public void onProviderDisabled(String p) { }

  void send(Location l) {
    String tk = Store.token(this);
    if (tk == null || hs.isEmpty()) return;
    lastSent = System.currentTimeMillis();
    try {
      JSONObject o = new JSONObject();
      o.put("lat", Math.round(l.getLatitude() * 1e6) / 1e6); o.put("lng", Math.round(l.getLongitude() * 1e6) / 1e6);
      o.put("at", System.currentTimeMillis()); o.put("day", day); o.put("u", uid);
      if (l.hasBearing()) o.put("hd", Math.round(l.getBearing()));
      if (l.hasSpeed()) o.put("kmh", Math.round(l.getSpeed() * 3.6));
      for (String h : hs) Store.http("PUT", Store.RT + "pos/" + h + ".json?auth=" + tk, o.toString());
    } catch (Exception ignored) { }
  }

  void finishUp() {
    running = false;
    final List<String> left = hs; hs = new ArrayList<>();
    io.execute(() -> { String tk = Store.token(this); if (tk != null) for (String h : left) Store.http("DELETE", Store.RT + "pos/" + h + ".json?auth=" + tk, null); Store.report(this, "{\"live\":0}"); });
    try { if (lm != null) lm.removeUpdates(this); } catch (Exception ignored) { }
    ui.removeCallbacksAndMessages(null);
    if (wl != null && wl.isHeld()) wl.release();
    wl = null;
    ui.postDelayed(() -> { stopForeground(true); stopSelf(); }, 1500);
  }

  @Override public void onDestroy() { running = false; try { if (lm != null) lm.removeUpdates(this); } catch (Exception ignored) { } super.onDestroy(); }
}
