package com.threepyramids.tracker;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.KeyguardManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** (v7) The wake-up alarm rung by the phone itself, like the clock app: full screen over the lock screen, loud, until "صحيت". */
public class AlarmActivity extends Activity {
  static final String SITE = "https://3pyramidstravel-dev.github.io/tp-driver/driver/";
  private MediaPlayer mp; private Vibrator vib; private final Handler h = new Handler(Looper.getMainLooper());

  /** set (or move) the phone alarm from trk/{uid}/alarm = {at, day, label} that the captain's app writes */
  static void arm(Context c) {
    try {
      String uid = Store.p(c).getString("uid", ""), tk = Store.token(c);
      if (tk == null || uid.isEmpty()) return;
      String r = Store.http("GET", Store.RT + "trk/" + uid + "/alarm.json?auth=" + tk, null);
      AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
      Intent i = new Intent(c, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      PendingIntent pi = PendingIntent.getActivity(c, 7, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
      JSONObject a = (r == null || r.equals("null")) ? null : new JSONObject(r);
      long at = a == null ? 0 : a.optLong("at", 0);
      if (a == null || a.optBoolean("done", false) || at < System.currentTimeMillis() - 60000) { am.cancel(pi); Store.p(c).edit().remove("alarmAt").apply(); return; }
      Store.p(c).edit().putLong("alarmAt", at).putString("alarmLabel", a.optString("label", "")).apply();
      if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); return; }
      am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, pi), pi);
    } catch (Exception ignored) { }
  }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Store.p(this).edit().putLong("rangAt", System.currentTimeMillis()).apply();   // (v11) so the cloud ring does not ring on top
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true);
      KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE); if (km != null) km.requestDismissKeyguard(this, null); }
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
    LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setBackgroundColor(Color.rgb(74, 14, 20)); l.setPadding(48, 48, 48, 48);
    TextView sun = new TextView(this); sun.setText("☀️"); sun.setTextSize(72); sun.setGravity(Gravity.CENTER);
    TextView t = new TextView(this); t.setText("صباح الخير يا كابتن"); t.setTextSize(30); t.setTextColor(Color.WHITE); t.setGravity(Gravity.CENTER);
    TextView s = new TextView(this); s.setText(Store.p(this).getString("alarmLabel", "")); s.setTextSize(18); s.setTextColor(Color.rgb(230, 200, 140)); s.setGravity(Gravity.CENTER); s.setPadding(0, 16, 0, 48);
    Button go = new Button(this); go.setText("صحيت ☀️"); go.setTextSize(26); go.setBackgroundColor(Color.rgb(212, 175, 55)); go.setTextColor(Color.rgb(40, 10, 10)); go.setPadding(40, 40, 40, 40);
    go.setOnClickListener(v -> awake());
    l.addView(sun); l.addView(t); l.addView(s); l.addView(go); setContentView(l);
    ring();
    h.postDelayed(this::stop, 10 * 60000L);   // rings 10 min at most; the management ladder goes on anyway
  }
  @Override public void onBackPressed() { /* only "صحيت" stops it */ }

  private void ring() {
    try {
      AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
      am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
      Uri u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM); if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
      mp = new MediaPlayer(); mp.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
      mp.setDataSource(this, u); mp.setLooping(true); mp.prepare(); mp.start();
    } catch (Exception ignored) { }
    try { vib = (Vibrator) getSystemService(VIBRATOR_SERVICE); long[] p = {0, 800, 400};
      if (Build.VERSION.SDK_INT >= 26) vib.vibrate(VibrationEffect.createWaveform(p, 0)); else vib.vibrate(p, 0); } catch (Exception ignored) { }
  }
  private void stop() {
    try { if (mp != null) { mp.stop(); mp.release(); mp = null; } } catch (Exception ignored) { }
    try { if (vib != null) vib.cancel(); } catch (Exception ignored) { }
  }
  private void awake() {
    stop(); h.removeCallbacksAndMessages(null);
    final Context c = getApplicationContext();
    new Thread(() -> Store.report(c, "{\"alarm\":{\"done\":true,\"at\":" + Store.p(c).getLong("alarmAt", 0) + ",\"pressedAt\":" + System.currentTimeMillis() + "}}")).start();
    // the captain's app records "صحيت" with the same rule the server uses
    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + "?wake=1&awake=1")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
    finish();
  }
  @Override protected void onDestroy() { stop(); super.onDestroy(); }
}
