package com.threepyramids.tracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Wakes every 10 minutes (and after a restart): starts the tracking when one of the captain's trips needs it. */
public class Tick extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    Store.schedule(c);
    if (!Store.ready(c) || TrackService.running) return;
    final PendingResult pr = goAsync();
    new Thread(() -> {
      try { if (!Store.wanted(c).isEmpty()) Store.startTracking(c); } finally { pr.finish(); }
    }).start();
  }
}
