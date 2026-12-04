package com.threepyramids.tracker;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Opened by the captain's app (tptrack://start?... / tptrack://stop) or from its icon to grant permissions. */
public class MainActivity extends Activity {
  static final int REQ = 7;
  TextView msg;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setPadding(48, 48, 48, 48);
    l.setBackgroundColor(Color.parseColor("#F7F1E8"));
    TextView t = new TextView(this); t.setText("تتبع ثري بيراميدز"); t.setTextSize(26); t.setTextColor(Color.parseColor("#6E1A1E")); t.setGravity(Gravity.CENTER);
    msg = new TextView(this); msg.setTextSize(17); msg.setTextColor(Color.parseColor("#333333")); msg.setGravity(Gravity.CENTER); msg.setPadding(0, 32, 0, 32);
    Button go = new Button(this); go.setText("فعّل الموقع"); go.setOnClickListener(v -> askPerms());
    l.addView(t); l.addView(msg); l.addView(go);
    setContentView(l);
    handle(getIntent());
  }

  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); handle(i); }

  @Override protected void onResume() { super.onResume(); refresh(); maybeStartPending(); }

  void handle(Intent i) {
    Uri u = i == null ? null : i.getData();
    if (u == null) { refresh(); return; }
    SharedPreferences p = getSharedPreferences("tp", MODE_PRIVATE);
    if ("stop".equals(u.getHost())) {
      Intent s = new Intent(this, TrackService.class); s.setAction("stop"); startService(s);
      finishSoon(); return;
    }
    if ("start".equals(u.getHost())) {
      p.edit().putString("h", n(u.getQueryParameter("h"))).putString("day", n(u.getQueryParameter("day")))
        .putString("uid", n(u.getQueryParameter("uid"))).putString("rt", n(u.getQueryParameter("rt")))
        .putString("key", n(u.getQueryParameter("key"))).putBoolean("pending", true).apply();
      if (hasFine()) { maybeStartPending(); finishSoon(); } else askPerms();
    }
  }

  static String n(String s) { return s == null ? "" : s; }

  boolean hasFine() { return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED; }
  boolean hasBg() { return Build.VERSION.SDK_INT < 29 || checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED; }

  void askPerms() {
    if (!hasFine()) {
      if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.POST_NOTIFICATIONS}, REQ);
      else requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ);
      return;
    }
    if (!hasBg()) {
      if (Build.VERSION.SDK_INT >= 30) {
        msg.setText("آخر خطوة: من الشاشة الجاية اختار «السماح طوال الوقت» (Allow all the time) وارجع.");
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
      } else requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, REQ);
    }
  }

  @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { refresh(); if (hasFine() && !hasBg()) askPerms(); else maybeStartPending(); }

  void maybeStartPending() {
    SharedPreferences p = getSharedPreferences("tp", MODE_PRIVATE);
    if (!p.getBoolean("pending", false) || !hasFine()) return;
    p.edit().putBoolean("pending", false).apply();
    Intent s = new Intent(this, TrackService.class); s.setAction("start");
    if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
  }

  void refresh() {
    if (msg == null) return;
    if (!hasFine()) msg.setText("اسمح للتطبيق بالموقع علشان العميل يشوف العربية طول الرحلة.");
    else if (!hasBg()) msg.setText("اضغط «فعّل الموقع» واختار «السماح طوال الوقت».");
    else msg.setText("✅ جاهز. التتبع بيشتغل لوحده من تطبيق الكابتن أول ما الرحلة تبدأ.");
  }

  void finishSoon() { msg.postDelayed(this::finish, 400); }
}
