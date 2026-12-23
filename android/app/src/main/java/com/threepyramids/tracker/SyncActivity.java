package com.threepyramids.tracker;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;

/** tpsync://run?h=..&day=.. from the captain's app: invisible, starts (or refreshes) the tracking and closes at once. */
public class SyncActivity extends Activity {
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Uri u = getIntent() == null ? null : getIntent().getData();
    if (u != null) Store.p(this).edit().putString("xh", MainActivity.n(u.getQueryParameter("h"))).putString("xday", MainActivity.n(u.getQueryParameter("day"))).apply();
    Store.schedule(this);
    if (Store.ready(this)) { final android.content.Context c = getApplicationContext(); new Thread(() -> AlarmActivity.arm(c)).start(); }
    if (Store.ready(this) && MainActivity.allSet(this)) Store.startTracking(this);
    else if (Store.ready(this)) new Thread(() -> Store.report(this, "{\"ok\":false}")).start();
    finish();
    overridePendingTransition(0, 0);
  }
}
