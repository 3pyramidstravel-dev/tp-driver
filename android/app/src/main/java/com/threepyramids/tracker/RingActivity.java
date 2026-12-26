package com.threepyramids.tracker;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** (v11) The full screen of an urgent alert: any button stops the ring. The sound itself belongs to the notification (Ring). */
public class RingActivity extends Activity {
  private final Handler h = new Handler(Looper.getMainLooper());
  private TextView t, s; private Button go;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setBackgroundColor(Color.rgb(74, 14, 20)); l.setPadding(48, 48, 48, 48);
    TextView bell = new TextView(this); bell.setText("🔔"); bell.setTextSize(64); bell.setGravity(Gravity.CENTER);
    t = new TextView(this); t.setTextSize(26); t.setTextColor(Color.WHITE); t.setGravity(Gravity.CENTER); t.setPadding(0, 24, 0, 0);
    s = new TextView(this); s.setTextSize(18); s.setTextColor(Color.rgb(230, 200, 140)); s.setGravity(Gravity.CENTER); s.setPadding(0, 16, 0, 56);
    go = btn(Color.rgb(212, 175, 55), Color.rgb(40, 10, 10)); go.setTextSize(24); go.setOnClickListener(v -> open());
    Button off = btn(Color.rgb(110, 40, 46), Color.WHITE); off.setTextSize(18); off.setText("وقّف الرنة"); off.setOnClickListener(v -> close());
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT); lp.setMargins(0, 0, 0, 28);
    l.addView(bell); l.addView(t); l.addView(s); l.addView(go, lp); l.addView(off, new LinearLayout.LayoutParams(lp));
    setContentView(l);
    fill(getIntent());
  }
  private Button btn(int bg, int fg) {
    Button b = new Button(this); b.setAllCaps(false); b.setTextColor(fg); b.setPadding(32, 36, 32, 36);
    GradientDrawable g = new GradientDrawable(); g.setColor(bg); g.setCornerRadius(40); b.setBackground(g); return b;
  }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); fill(i); }
  private void fill(Intent i) {
    t.setText(x(i, "title")); s.setText(x(i, "body"));
    go.setText("mission".equals(x(i, "type")) ? "افتح واستلم المشوار" : "شفته — افتح");
    h.removeCallbacksAndMessages(null);
    long left = Ring.MAX_MS - (System.currentTimeMillis() - i.getLongExtra("at", System.currentTimeMillis()));
    h.postDelayed(this::close, Math.max(1500, left));   // the screen closes with the ring
  }
  private static String x(Intent i, String k) { String v = i == null ? null : i.getStringExtra(k); return v == null ? "" : v; }
  private void open() {
    Ring.stop(this);
    String link = x(getIntent(), "link");
    if (Build.VERSION.SDK_INT >= 26) { KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE); if (km != null) km.requestDismissKeyguard(this, null); }
    if (link.startsWith("https://3pyramidstravel-dev.github.io/")) try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
    finish();
  }
  private void close() { Ring.stop(this); finish(); }
  @Override protected void onDestroy() { h.removeCallbacksAndMessages(null); super.onDestroy(); }
}
