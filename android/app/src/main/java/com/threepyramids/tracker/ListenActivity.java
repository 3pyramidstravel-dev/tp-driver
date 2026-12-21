package com.threepyramids.tracker;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import java.util.ArrayList;
import org.json.JSONObject;

/** (21 Dec) tplisten://say?k=3 from the captain's app: Android's own speech box (it has the mic), the words go back to the app through trk/{uid}/say. */
public class ListenActivity extends Activity {
  String k = "";
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Uri u = getIntent() == null ? null : getIntent().getData();
    k = u == null ? "" : MainActivity.n(u.getQueryParameter("k"));
    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US");
    i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
    i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Say it to Karim");
    try { startActivityForResult(i, 7); } catch (Exception e) { send("", "nospeech"); }
  }
  @Override protected void onActivityResult(int req, int res, Intent data) {
    super.onActivityResult(req, res, data);
    String t = "";
    if (res == RESULT_OK && data != null) {
      ArrayList<String> r = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
      if (r != null && !r.isEmpty()) t = String.join(" | ", r);
    }
    send(t, res == RESULT_OK ? "" : "cancel");
  }
  void send(String t, String err) {
    final String body;
    try { body = new JSONObject().put("say", new JSONObject().put("k", k).put("t", t).put("err", err).put("at", System.currentTimeMillis())).toString(); }
    catch (Exception e) { finish(); return; }
    new Thread(() -> Store.report(this, body)).start();
    finish();
    overridePendingTransition(0, 0);
  }
}
