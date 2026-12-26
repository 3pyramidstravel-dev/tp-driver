package com.threepyramids.tracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Wakes every 10 minutes (and after a restart): starts the tracking when one of the captain's trips needs it. */
public class Tick extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    if ("ringstop".equals(i == null ? null : i.getAction())) { Ring.stop(c); return; }
    if (i != null && Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) Updater.note(c, "برنامج التتبع اتحدّث ✓", "مش محتاج تعمل حاجة", null);
    Store.schedule(c);
    if (!Store.ready(c)) return;
    final PendingResult pr = goAsync();
    new Thread(() -> {
      try {
        // proof of life + whether the captain took a permission back (his app locks again until he fixes it)
        boolean ok = MainActivity.allSet(c);
        Store.report(c, "{\"ok\":" + ok + ",\"seen\":" + System.currentTimeMillis() + ",\"ver\":" + BuildConfigVer.V + "}");
        if (MainActivity.ringOnly(c)) { Ring.register(c); return; }   // (v11) a manager's phone: the ring only — no place, no trips
        AlarmActivity.arm(c);   // (v7) the phone's own wake-up alarm
        try { Store.report(c, "{\"perms\":" + Perms.json(c) + "}"); } catch (Exception ignored) { }
        Perms.reportLoc(c);   // (v9) where the car is now
        Perms.readSpeed(c);   // (v10) the speeding limit / on-off from the Control Tower   // (v8) the phone's real settings
        if (ok && !TrackService.running && !Store.wanted(c).isEmpty()) Store.startTracking(c);
        Ring.register(c);
      } finally { pr.finish(); try { Updater.auto(c); } catch (Exception ignored) { } }   // (v12) after the work of the tick — managers' phones too
    }).start();
  }
}
