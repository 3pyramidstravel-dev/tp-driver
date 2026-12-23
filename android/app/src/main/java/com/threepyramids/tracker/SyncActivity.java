package com.threepyramids.tracker;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;

/** tpsync://run?h=..&day=.. from the captain's app: invisible, starts (or refreshes) the tracking and closes at once. */
public class SyncActivity extends Activity {
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Uri u = getIntent() == null ? null : getIntent().getData();
    if (u != null && !"browser".equals(u.getHost())) Store.p(this).edit().putString("xh", MainActivity.n(u.getQueryParameter("h"))).putString("xday", MainActivity.n(u.getQueryParameter("day"))).apply();
    Store.schedule(this);
    Perms.checkTts(this);
    if (Store.ready(this)) { final android.content.Context c = getApplicationContext(); new Thread(() -> { AlarmActivity.arm(c); try { Store.report(c, "{\"perms\":" + Perms.json(c) + "}"); } catch (Exception ignored) { } }).start(); }
    // tpsync://browser → the browser's own Android settings page (mic / location / notifications for the captain's app)
    if (u != null && "browser".equals(u.getHost())) {
      try { startActivity(new android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + Perms.browser(this))).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
    }
    if (Store.ready(this) && MainActivity.allSet(this)) Store.startTracking(this);
    else if (Store.ready(this)) new Thread(() -> Store.report(this, "{\"ok\":false}")).start();
    finish();
    overridePendingTransition(0, 0);
  }
}
