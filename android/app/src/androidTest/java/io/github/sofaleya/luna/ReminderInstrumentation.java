package io.github.sofaleya.luna;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Seeds or reads the APK through its real WebView bridge. The host drives SystemUI
 * between invocations, when this test and the application process have exited. */
public class ReminderInstrumentation extends Instrumentation {
    private static final String DATE = "2026-11-20";
    private static final String TARGET = DATE + "/2026-11-01/20//active";
    private String phase;

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        phase = args.getString("phase");
        start();
    }

    private String evaluate(WebView web, String script) throws Exception {
        ArrayBlockingQueue<String> answer = new ArrayBlockingQueue<>(1);
        runOnMainSync(() -> web.evaluateJavascript(script, answer::offer));
        return answer.poll(10, TimeUnit.SECONDS);
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            Intent open = new Intent(getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity = startActivitySync(open);
            ViewGroup content = activity.findViewById(android.R.id.content);
            WebView web = (WebView)((ViewGroup)content.getChildAt(0)).getChildAt(0);
            runOnMainSync(() -> {
                web.stopLoading();
                web.loadDataWithBaseURL("https://sofaleya.github.io/luna/",
                    "<script>window.session=prompt('luna-pill/session','');window.ready=true;</script>",
                    "text/html", "UTF-8", null);
            });
            long deadline = SystemClock.elapsedRealtime()+20000;
            while (!"true".equals(evaluate(web,"window.ready===true && !!window.session"))) {
                if (SystemClock.elapsedRealtime()>deadline) throw new AssertionError("Trusted WebView bridge unavailable");
                SystemClock.sleep(100);
            }
            if ("seed".equals(phase)) {
                JSONObject dose = new JSONObject().put("target", TARGET).put("at", System.currentTimeMillis()-1);
                JSONObject request = new JSONObject().put("state", "{\"taken\":{},\"note\":\"keep\"}")
                    .put("eligible", new JSONObject().put(TARGET,DATE)).put("items",new JSONArray().put(dose))
                    .put("acknowledged",new JSONArray());
                String reply = evaluate(web,"JSON.parse(AndroidApp.pillStorage(session,'save',"+
                    JSONObject.quote(request.toString())+")).error || 'saved'");
                if (!"\"saved\"".equals(reply)) throw new AssertionError("Save failed: "+reply);
            } else {
                String saved = evaluate(web,"JSON.parse(JSON.parse(AndroidApp.pillStorage(session,'load','{}')).state)");
                JSONObject snapshot = new JSONObject(saved);
                if (!"keep".equals(snapshot.getString("note")) ||
                    !snapshot.getJSONObject("taken").getJSONObject(DATE).getString("at").endsWith("Z"))
                    throw new AssertionError("Missing background edit");
            }
            result.putString("result","PASS");
            finish(Activity.RESULT_OK,result);
        } catch (Throwable failure) {
            result.putString("error",android.util.Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED,result);
        }
    }
}
