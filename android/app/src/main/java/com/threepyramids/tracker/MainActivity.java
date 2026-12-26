package com.threepyramids.tracker;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * One-time setup, opened from the captain's app (tptrack://setup?uid&rt&key&pid): one big button walks him through
 * every permission Android insists he gives himself, then reports "ready" back and returns him to work.
 */
public class MainActivity extends Activity {
  TextView msg, stepTv; Button go, test, upd;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setPadding(56, 56, 56, 56);
    l.setBackgroundColor(Color.parseColor("#F7F1E8"));
    TextView t = new TextView(this); t.setText("تتبع ثري بيراميدز"); t.setTextSize(28); t.setTextColor(Color.parseColor("#6E1A1E")); t.setGravity(Gravity.CENTER);
    stepTv = new TextView(this); stepTv.setTextSize(16); stepTv.setTextColor(Color.parseColor("#9A7B3C")); stepTv.setGravity(Gravity.CENTER); stepTv.setPadding(0, 24, 0, 0);
    msg = new TextView(this); msg.setTextSize(20); msg.setTextColor(Color.parseColor("#222222")); msg.setGravity(Gravity.CENTER); msg.setPadding(0, 24, 0, 40);
    go = new Button(this); go.setTextSize(20); go.setTextColor(Color.WHITE); go.setAllCaps(false); go.setPadding(40, 36, 40, 36);
    GradientDrawable bg = new GradientDrawable(); bg.setColor(Color.parseColor("#6E1A1E")); bg.setCornerRadius(40); go.setBackground(bg);
    go.setOnClickListener(v -> next());
    l.addView(t); l.addView(stepTv); l.addView(msg); l.addView(go);
    test = new Button(this); test.setText("🔔 جرّب الرنة"); test.setAllCaps(false); test.setTextSize(18); test.setVisibility(android.view.View.GONE); test.setOnClickListener(v -> tryRing()); l.addView(test);
    upd = new Button(this); upd.setText("🔄 تحديث البرنامج"); upd.setAllCaps(false); upd.setTextSize(18); upd.setVisibility(android.view.View.GONE); upd.setOnClickListener(v -> update()); l.addView(upd);
    TextView ver = new TextView(this); ver.setText("نسخة " + BuildConfigVer.V + "." + Updater.mine(this)); ver.setTextSize(13); ver.setTextColor(Color.GRAY); ver.setGravity(Gravity.CENTER); ver.setPadding(0, 24, 0, 0); l.addView(ver);
    setContentView(l);
    take(getIntent());
  }

  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); take(i); }
  @Override protected void onResume() { super.onResume(); Updater.screen = this; show(); }
  @Override protected void onPause() { if (Updater.screen == this) Updater.screen = null; super.onPause(); }

  void take(Intent i) {
    Uri u = i == null ? null : i.getData();
    if (u != null && "update".equals(u.getHost())) { setIntent(new Intent(this, MainActivity.class)); show(); update(); return; }   // the "تحديث" button of the work app
    if (u != null && "setup".equals(u.getHost())) {
      // (v11) mode=ring from the Control Tower: a manager's phone needs the ring only. A captain's phone stays a captain's phone.
      boolean ring = "ring".equals(u.getQueryParameter("mode")), was = Store.ready(this) && !ringOnly(this) && n(u.getQueryParameter("uid")).equals(Store.p(this).getString("uid", ""));
      Store.p(this).edit().putString("mode", ring && !was ? "ring" : "").putString("uid", n(u.getQueryParameter("uid"))).putString("rt", n(u.getQueryParameter("rt")))
        .putString("key", n(u.getQueryParameter("key"))).putString("pid", n(u.getQueryParameter("pid"))).apply();
      Store.token = ""; Store.tokenExp = 0;
      if (allSet(this)) { linked(); return; }
    }
    show();
  }

  static String n(String s) { return s == null ? "" : s; }
  static boolean fine(Context c) { return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED; }
  static boolean bgLoc(Context c) { return Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED; }
  static boolean notif(Context c) { return Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED; }
  static boolean batt(Context c) { return Build.VERSION.SDK_INT < 23 || ((PowerManager) c.getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(c.getPackageName()); }
  static boolean ringOnly(Context c) { return "ring".equals(Store.p(c).getString("mode", "")); }
  static boolean needLoc(Context c) { return !ringOnly(c); }
  static boolean allSet(Context c) { return (!needLoc(c) || (fine(c) && bgLoc(c))) && notif(c) && batt(c); }

  void show() {
    if (msg == null) return;
    int step = needLoc(this) && !fine(this) ? 1 : needLoc(this) && !bgLoc(this) ? 2 : !notif(this) ? 3 : !batt(this) ? 4 : 5;
    stepTv.setText(step >= 5 ? "" : needLoc(this) ? "خطوة " + step + " من 4" : "خطوة " + (step - 2) + " من 2");
    upd.setVisibility(step >= 5 ? android.view.View.VISIBLE : android.view.View.GONE);
    test.setVisibility(step >= 5 && Store.ready(this) ? android.view.View.VISIBLE : android.view.View.GONE);
    switch (step) {
      case 1: msg.setText("اضغط الزرار واختار «أثناء استخدام التطبيق»"); go.setText("١ — اسمح بالموقع"); break;
      case 2: msg.setText("هتفتح صفحة الموقع:\nاختار «السماح طوال الوقت»\nوبعدين ارجع بالسهم"); go.setText("٢ — السماح طوال الوقت"); break;
      case 3: msg.setText(needLoc(this) ? "اضغط «سماح» علشان يظهر إشعار الرحلة" : "اضغط «سماح» علشان التنبيهات ترن"); go.setText("اسمح بالإشعارات"); break;
      case 4: msg.setText(needLoc(this) ? "اضغط «سماح» علشان الموبايل مايقفلش التتبع" : "اضغط «سماح» علشان الرنة توصل والموبايل مقفول"); go.setText("شغّل في الخلفية"); break;
      default:
        Store.schedule(this);
        if (Store.ready(this) && ringOnly(this)) { msg.setText("✅ تمام — التنبيهات العاجلة هترن هنا\nدوس «جرّب الرنة» واقفل الشاشة"); go.setText("ارجع للوحة التحكم"); linked(); }
        else if (Store.ready(this)) { msg.setText("✅ تمام — التتبع جاهز\nبيشتغل لوحده مع كل رحلة ويقفل لوحده في آخرها"); go.setText("ارجع لتطبيق الشغل"); linked(); }
        else { msg.setText("✅ الصلاحيات تمام\nفاضل ضغطة واحدة في تطبيق الشغل…"); go.setText("افتح تطبيق الشغل"); msg.postDelayed(this::openWork, 1200); }
    }
  }

  void next() {
    if (needLoc(this) && !fine(this)) {
      String[] p = Build.VERSION.SDK_INT >= 33
        ? new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}
        : new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
      requestPermissions(p, 1);
    } else if (needLoc(this) && !bgLoc(this)) {
      // Android opens its own location page for this one; if it refuses (asked too often), open the app's settings
      if (shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_BACKGROUND_LOCATION) || Build.VERSION.SDK_INT < 30 || !Store.p(this).getBoolean("askedBg", false)) {
        Store.p(this).edit().putBoolean("askedBg", true).apply();
        requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 2);
      } else startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    } else if (!notif(this)) {
      requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 3);
    } else if (!batt(this)) {
      try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
      catch (Exception e) { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
    } else openWork();
  }

  /** report "ready" to the captain's app and go back to it (a manager stays here to try the ring) */
  void linked() {
    final Context c = getApplicationContext();
    new Thread(() -> { Store.report(c, "{\"ok\":true,\"ver\":" + BuildConfigVer.V + ",\"seen\":" + System.currentTimeMillis() + "}"); Ring.register(c); }).start();
    if (needLoc(this) && getIntent().getData() != null) msg.postDelayed(this::openWork, 1200);
  }
  /** (v12) asks once to be allowed to install its own updates, then updates */
  void update() {
    if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls() && !Store.p(this).getBoolean("askedSrc", false)) {
      Store.p(this).edit().putBoolean("askedSrc", true).apply();
      android.widget.Toast.makeText(this, "شغّل «السماح من هذا المصدر» وارجع — مرة واحدة بس", android.widget.Toast.LENGTH_LONG).show();
      try { afterSrc = true; startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())), 9); return; } catch (Exception ignored) { afterSrc = false; }
    }
    updSay("بيحدّث…"); upd.setEnabled(false);
    final Context c = getApplicationContext();
    new Thread(() -> { final String r = Updater.run(c); runOnUiThread(() -> updSay("same".equals(r) ? "✓ معاك آخر نسخة" : "new".equals(r) ? "بيتسطّب…" : "busy".equals(r) ? "بيحدّث…" : "مقدرتش أحدّث — اتأكد من النت")); }).start();
  }
  boolean afterSrc = false;
  @Override protected void onActivityResult(int q, int r, Intent d) { super.onActivityResult(q, r, d); if (q == 9 && afterSrc) { afterSrc = false; update(); } }
  void updSay(String s) { upd.setText(s); upd.postDelayed(() -> { upd.setText("🔄 تحديث البرنامج"); upd.setEnabled(true); }, 9000); }
  /** (v11) the real road: this phone → the cloud alarm → back to this phone */
  void tryRing() {
    test.setEnabled(false); test.setText("بيبعت…");
    final Context c = getApplicationContext();
    new Thread(() -> {
      Ring.register(c); final boolean ok = Ring.registered(c) && Ring.test(c);
      runOnUiThread(() -> { test.setText(ok ? "اتبعتت ✓ — المفروض يرن خلال ثواني" : "مبعتتش — اتأكد من النت وجرّب تاني"); test.postDelayed(() -> { test.setText("🔔 جرّب الرنة"); test.setEnabled(true); }, 8000); });
    }).start();
  }

  /** back to the work app (it links the tracker with one tap if it isn't yet) */
  void openWork() {
    if (isFinishing()) return;
    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://3pyramidstravel-dev.github.io/tp-driver/" + (ringOnly(this) ? "control/" : "driver/") + (Store.ready(this) ? "" : "?trk=link")))); } catch (Exception ignored) { }
    finish();
  }

  @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { show(); }
}
