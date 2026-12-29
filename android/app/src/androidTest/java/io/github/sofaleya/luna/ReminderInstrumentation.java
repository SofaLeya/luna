package io.github.sofaleya.luna;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import android.app.NotificationManager;
import android.service.notification.StatusBarNotification;
import android.webkit.WebResourceResponse;

/** Seeds or reads the APK through its real WebView bridge. The host drives SystemUI
 * between invocations, when this test and the application process have exited. */
public class ReminderInstrumentation extends Instrumentation {
    private String phase;
    private final StringBuffer console = new StringBuffer();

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

    private void waitFor(WebView web, String condition) throws Exception {
        long deadline = SystemClock.elapsedRealtime()+30000;
        while (!"true".equals(evaluate(web,condition))) {
            if (SystemClock.elapsedRealtime()>deadline) throw new AssertionError("Timed out: "+condition+"; "+evaluate(web,"[location.href,location.hash,typeof ydGet==='function'?ydGet().tok:null,typeof ydPending==='function'?ydPending():null,!!document.getElementById('ydok'),navigator.userAgent,typeof loadLunaApp,typeof S,!!window.lunaPillSession,!!window.AndroidApp,location.origin,document.readyState,!!window.AndroidApp?.hasPillActions?.(),!!window.AndroidApp?.validPillSession?.(window.lunaPillSession)]")+"; "+console
                +"; "+evaluate(web,"typeof S==='undefined' ? null : [S.setup,S.taken,window.nativeSchedule===nativeSchedule,S.blister?.slots?.length,packInfo(today()),doseTarget(today())]")
                +"; "+Notifier.prefs(getTargetContext()).getAll());
            SystemClock.sleep(100);
        }
    }

    private WebResourceResponse site(android.webkit.WebResourceRequest request) {
        String path = request.getUrl().getPath();
        try {
            if (!"sofaleya.github.io".equals(request.getUrl().getHost()) || !path.startsWith("/luna/"))
                throw new java.io.FileNotFoundException();
            String file = path.substring(6);
            if (file.isEmpty()) file="index.html";
            String type = file.endsWith(".js") ? "application/javascript" :
                java.net.URLConnection.guessContentTypeFromName(file);
            return new WebResourceResponse(type==null?"application/octet-stream":type, null,getContext().getAssets().open(file));
        } catch (java.io.IOException missing) {
            return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,null);
        }
    }

    private String postPill(WebView web) throws Exception {
        return postPill(web, false);
    }

    private String postPill(WebView web, boolean withRepeat) throws Exception {
        String target = new org.json.JSONArray("["+evaluate(web,"doseTarget(today())")+"]").getString(0);
        String items = withRepeat
            ? "items:[{id:'p'+today(),target:doseTarget(today()),at:Date.now()-1},{id:'p2'+today(),target:doseTarget(today()),at:Date.now()+7200000}]"
            : "items:[{id:'p'+today(),target:doseTarget(today()),at:Date.now()-1}]";
        String reply = evaluate(web,"pillRequest('save',{state:JSON.stringify(S),eligible:{[doseTarget(today())]:today()},"+
            items+",acknowledged:[]})");
        if (reply == null || !new org.json.JSONObject(reply).keySet().isEmpty())
            throw new AssertionError("Reminder fixture was not accepted: "+reply);
        return target;
    }

    private String takenSnapshot() throws Exception {
        String raw = Notifier.prefs(getTargetContext()).getString("state", "{}");
        org.json.JSONObject taken = new org.json.JSONObject(raw).optJSONObject("taken");
        return taken == null ? "{}" : taken.toString();
    }

    private String scheduledDoseDay(WebView web) throws Exception {
        String day = evaluate(web, "(P().packs||[]).slice(-1)[0]||today()").replace("\"","");
        if (day == null || !day.matches("\\d{4}-\\d{2}-\\d{2}"))
            throw new AssertionError("Scheduled dose day missing: " + day);
        return day;
    }

    private boolean sameTaken(String before) throws Exception {
        org.json.JSONObject a = new org.json.JSONObject(before);
        org.json.JSONObject b = new org.json.JSONObject(takenSnapshot());
        if (a.length() != b.length()) return false;
        java.util.Iterator<String> keys = a.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (!b.has(key) || !a.get(key).toString().equals(b.get(key).toString())) return false;
        }
        return true;
    }

    private String snoozeWake() throws Exception {
        org.json.JSONObject active = new org.json.JSONObject(
            Notifier.prefs(getTargetContext()).getString("active", "{}"));
        java.util.Iterator<String> keys = active.keys();
        while (keys.hasNext()) {
            org.json.JSONObject record = active.getJSONObject(keys.next());
            if (record.optBoolean("deferred") && record.optLong("wake") > 0)
                return Long.toString(record.getLong("wake"));
        }
        return "";
    }

    private android.app.Notification posted(String tag) {
        for (StatusBarNotification item : getTargetContext().getSystemService(NotificationManager.class).getActiveNotifications())
            if (tag.equals(item.getTag())) return item.getNotification();
        return null;
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            try (java.io.InputStream html=getContext().getAssets().open("index.html")) {
                if (html.read()<0) throw new AssertionError("Missing WebView fixture");
            }
            String takenBefore = "reopen".equals(phase) || "snooze".equals(phase) || "snooze-keep".equals(phase) ? takenSnapshot() : null;
            String wakeBefore = "snooze-keep".equals(phase) ? snoozeWake() : null;
            Intent open = new Intent(getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity = startActivitySync(open);
            ViewGroup content = activity.findViewById(android.R.id.content);
            WebView web = (WebView)((ViewGroup)content.getChildAt(0)).getChildAt(0);
            CountDownLatch blankFinished = new CountDownLatch(1);
            runOnMainSync(() -> {
                web.stopLoading();
                web.setWebChromeClient(new android.webkit.WebChromeClient() {
                    @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {
                        console.append(m.message()).append(" at ").append(m.sourceId()).append(":").append(m.lineNumber()).append("\n");
                        return true;
                    }
                });
                android.webkit.WebViewClient production = web.getWebViewClient();
                if (production == null || !production.getClass().getName().startsWith("io.github.sofaleya.luna.MainActivity"))
                    throw new AssertionError("Expected production WebViewClient, got " + production);
                web.setWebViewClient(new android.webkit.WebViewClient() {
                    @Override public WebResourceResponse shouldInterceptRequest(WebView v, android.webkit.WebResourceRequest req) {
                        return site(req);
                    }
                    @Override public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest req) {
                        return production.shouldOverrideUrlLoading(v, req);
                    }
                    @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap favicon) {
                        production.onPageStarted(v, url, favicon);
                    }
                    @Override public void onPageFinished(WebView v,String url) {
                        production.onPageFinished(v,url);
                        if ("about:blank".equals(url)) blankFinished.countDown();
                    }
                    @Override public void onReceivedError(WebView v, android.webkit.WebResourceRequest req, android.webkit.WebResourceError error) {
                        production.onReceivedError(v, req, error);
                    }
                    @Override public void onReceivedHttpError(WebView v, android.webkit.WebResourceRequest req, WebResourceResponse errorResponse) {
                        production.onReceivedHttpError(v, req, errorResponse);
                    }
                });
                // MainActivity starts a real Pages navigation before this test can
                // install its fixture client. Drain the abandoned navigation through
                // a completed blank document before booting the local HTTPS fixture.
                // All production bridge callbacks are still forwarded.
                web.loadUrl("about:blank");
            });
            if (!blankFinished.await(30, TimeUnit.SECONDS))
                throw new AssertionError("Previous WebView navigation did not settle");
            runOnMainSync(() -> web.loadUrl("https://sofaleya.github.io/luna/?device-test"));
            waitFor(web,"location.origin==='https://sofaleya.github.io' && location.search==='?device-test' && document.readyState==='complete' && typeof S==='object' && typeof nativeSchedule==='function' && !!window.lunaPillSession && !!window.AndroidApp?.validPillSession?.(window.lunaPillSession)");
            if ("seed".equals(phase) || "deliver".equals(phase)) {
                if (!Notifier.notificationsPermissionAllowed(getTargetContext())
                    || !Notifier.notificationChannelAllowed(getTargetContext())
                    || !Notifier.exactAlarmsAllowed(getTargetContext()))
                    throw new AssertionError("Device delivery test requires granted notifications, enabled channel and exact alarms");
            }
            if ("bridge".equals(phase)) {
                String trusted = evaluate(web, "AndroidApp.hasPillActions() && AndroidApp.validPillSession(window.lunaPillSession) && !JSON.parse(AndroidApp.pillStorage(window.lunaPillSession,'load','{}')).error");
                if (!"true".equals(trusted)) throw new AssertionError("Trusted bridge failed: " + trusted);
                evaluate(web, "window.__iframeProbe='pending';var f=document.createElement('iframe');"
                    + "f.srcdoc='<script>try{var r=parent.LunaNative.pillStorage(\"nope\",parent.lunaPillSession,\"load\",\"{}\");"
                    + "parent.LunaNative.shareText(\"nope\",\"leak\");parent.LunaNative.setSchedule(\"nope\",\"[]\");"
                    + "parent.__iframeProbe=(r&&String(r).indexOf(\"error\")>=0)?\"blocked\":\"leaked\"}catch(e){parent.__iframeProbe=\"blocked\"}<\\/script>';"
                    + "document.body.appendChild(f);");
                waitFor(web, "window.__iframeProbe==='blocked' || window.__iframeProbe==='leaked'");
                String iframe = evaluate(web, "window.__iframeProbe");
                String stolen = evaluate(web, "LunaNative.pillStorage('nope', window.lunaPillSession, 'load', '{}')");
                String share = evaluate(web, "LunaNative.shareText('nope','leak'), LunaNative.shareFile('nope','x','text/plain','YQ==',''), LunaNative.clearShareCache('nope'), 'denied'");
                if (!"\"blocked\"".equals(iframe)) throw new AssertionError("Iframe probe: " + iframe);
                if (stolen == null || !stolen.contains("error"))
                    throw new AssertionError("Untrusted storage read: " + stolen);
                if (!"\"denied\"".equals(share)) throw new AssertionError("Untrusted share/schedule: " + share);
                evaluate(web, "location.href='https://oauth.yandex.ru/authorize?response_type=token'");
                long oauthDeadline = SystemClock.elapsedRealtime()+15000;
                String oauthHost = evaluate(web, "location.host");
                while (SystemClock.elapsedRealtime()<oauthDeadline && oauthHost!=null && oauthHost.contains("sofaleya")) {
                    SystemClock.sleep(200);
                    oauthHost = evaluate(web, "location.host");
                }
                String oauth = evaluate(web, "[location.host, typeof LunaNative!=='undefined' && LunaNative.hasPillActions('nope'), typeof LunaNative!=='undefined' && LunaNative.pillStorage('nope','x','load','{}')]");
                if (oauth == null || oauth.contains("sofaleya") || !oauth.contains("false") || !oauth.contains("error"))
                    throw new AssertionError("OAuth kept privileged bridge: " + oauth);
                runOnMainSync(() -> web.loadUrl("https://sofaleya.github.io/luna/?device-test"));
                waitFor(web, "location.host==='sofaleya.github.io' && typeof S==='object' && typeof ydGet==='function' && !!window.lunaPillSession && AndroidApp.hasPillActions()");
                String restored = evaluate(web, "!JSON.parse(AndroidApp.pillStorage(window.lunaPillSession,'load','{}')).error");
                if (!"true".equals(restored)) throw new AssertionError("Return from OAuth lost storage: " + restored);
                // Keep the seed date stable across the civil midnight boundary.
                String seedDay = evaluate(web, "(function(){const day=today();S.setup=true;S.since=day;P().packs=[day];S.days[day]={note:'keep'};if(!save())return null;"+
                    "ydSet({tok:'old-mock',exp:Date.now()+60000});"+
                    "localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'ab'.repeat(16),at:Date.now()}));return day})()");
                if (seedDay == null || !seedDay.matches("\"\\d{4}-\\d{2}-\\d{2}\""))
                    throw new AssertionError("Could not save OAuth diary fixture: " + seedDay);
                String kept = "S.days["+seedDay+"] && S.days["+seedDay+"].note==='keep'";
                runOnMainSync(() -> web.loadUrl("https://sofaleya.github.io/luna/?device-oauth-stolen"));
                waitFor(web, "typeof S==='object' && !!window.lunaPillSession && ydGet().tok==='old-mock'");
                evaluate(web, "location.hash='access_token=stolen-mock&state=deadbeef';ydConsumeCallback()");
                waitFor(web, "typeof S==='object' && location.hash==='' && ydGet().tok==='old-mock' && "+kept);
                evaluate(web, "sessionStorage.removeItem('test-oauth-confirmed');localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'ab'.repeat(16),at:Date.now()}));"+
                    "location.hash='access_token=mock-token&state='+'ab'.repeat(16)+'&expires_in=3600';"+
                    "ydConsumeCallback();ydMaybeConfirm();");
                // WebView can replace the document between a successful wait and a second JS evaluation.
                // Observe the *expected* pending account, stub networking and click in the same JS task.
                // The test sentinel is set only after the actual consent button changed the active account.
                waitFor(web, "typeof ydPending==='function' && typeof S==='object' && !!window.lunaPillSession && location.hash==='' && "+
                    "(()=>{const active=ydGet().tok,pending=ydPending();"+
                    "if(sessionStorage.getItem('test-oauth-confirmed')==='yes')return active==='mock-token'&&!pending;"+
                    "const button=document.getElementById('ydok');"+
                    "if(!button||active!=='old-mock'||pending?.tok!=='mock-token')return false;"+
                    "window.fetch=async()=>({ok:false,status:503,json:async()=>({}),text:async()=>''});"+
                    "button.click();"+
                    "if(ydGet().tok!=='mock-token'||ydPending())return false;"+
                    "sessionStorage.setItem('test-oauth-confirmed','yes');return true})()");
                waitFor(web, "typeof ydGet==='function' && typeof S==='object' && ydGet().tok==='mock-token' && ydOn()===true && !ydPending() && "+kept);
                evaluate(web, "sessionStorage.removeItem('test-oauth-confirmed')");
            } else if ("oauth-restart".equals(phase)) {
                waitFor(web, "typeof S==='object' && P().packs.length && S.days[P().packs[P().packs.length-1]] && S.days[P().packs[P().packs.length-1]].note==='keep'");
                evaluate(web, "ydSet({tok:'mock-token',exp:Date.now()+60000});"+
                    "localStorage.setItem('luna-yd-pending', JSON.stringify({tok:'pending-mock',exp:Date.now()+60000}))");
                runOnMainSync(() -> web.reload());
                waitFor(web, "typeof ydMaybeConfirm==='function' && !!window.lunaPillSession");
                evaluate(web, "ydMaybeConfirm()");
                waitFor(web, "!!document.getElementById('ydok') && ydGet().tok==='mock-token' && ydPending() && ydPending().tok==='pending-mock'");
            } else if ("deliver".equals(phase)) {
                String seeded = evaluate(web,"S.setup=true;S.since=today();P().packs=[today()];S.nfAsked=1;"+
                    "S.days[today()]={note:'keep'};delete S.taken[today()];blisterSyncToPillScheme('test');(()=>{if(!save())return false;render();return true})()");
                if (!"true".equals(seeded)) throw new AssertionError("Could not save delivery fixture: " + seeded);
                String target=postPill(web, true);
                long deadline=SystemClock.elapsedRealtime()+30000;
                while (posted(target)==null && SystemClock.elapsedRealtime()<deadline) SystemClock.sleep(100);
                if (posted(target)==null) throw new AssertionError("Missing pill notification for " + target + "; " + Notifier.prefs(getTargetContext()).getAll() + "; " + console);
                String delivered = Notifier.prefs(getTargetContext()).getString("delivered", "{}");
                if (!delivered.contains("|primary")) throw new AssertionError("Primary delivery id missing: " + delivered);
                String queued = Notifier.prefs(getTargetContext()).getString("items", "[]");
                String day = evaluate(web,"today()").replace("\"","");
                if (!queued.contains("\"p2"+day+"\"")) throw new AssertionError("Intentional repeat missing after primary: " + queued);
            } else if ("reopen".equals(phase)) {
                waitFor(web, "typeof nativeSchedule==='function' && P().packs && P().packs.length && S.days[P().packs[P().packs.length-1]] && S.days[P().packs[P().packs.length-1]].note==='keep'");
                evaluate(web, "nativeSchedule()");
                String items = Notifier.prefs(getTargetContext()).getString("items", "[]");
                // Timezone/TIME_SET can move civil today(); the delivered pack day stays put.
                String day = scheduledDoseDay(web);
                if (items.contains("\"p"+day+"\""))
                    throw new AssertionError("Primary was requeued after reopen: " + items);
                if (!items.contains("\"p2"+day+"\"")) throw new AssertionError("Intentional repeat missing for " + day + ": " + items);
                if (!sameTaken(takenBefore)) throw new AssertionError("Dose mark changed");
                String delivered = Notifier.prefs(getTargetContext()).getString("delivered", "{}");
                if (!delivered.contains("|primary")) throw new AssertionError("Delivery id lost: " + delivered);
            } else if ("snooze".equals(phase)) {
                String day = scheduledDoseDay(web);
                String target = new org.json.JSONArray("["+evaluate(web,"doseTarget('"+day+"')")+"]").getString(0);
                android.app.Notification note = posted(target);
                if (note == null || note.actions == null || note.actions.length < 2)
                    throw new AssertionError("Missing snooze action");
                note.actions[1].actionIntent.send();
                long snoozeDeadline = SystemClock.elapsedRealtime()+10000;
                while (snoozeWake().isEmpty() && SystemClock.elapsedRealtime()<snoozeDeadline) SystemClock.sleep(100);
                if (snoozeWake().isEmpty()) throw new AssertionError("Snooze wake missing after later action");
                if (!sameTaken(takenBefore)) throw new AssertionError("Dose mark changed by snooze");
            } else if ("snooze-keep".equals(phase)) {
                waitFor(web, "typeof nativeSchedule==='function'");
                evaluate(web, "nativeSchedule()");
                if (wakeBefore.isEmpty() || !wakeBefore.equals(snoozeWake()))
                    throw new AssertionError("Snooze wake changed: " + wakeBefore + " -> " + snoozeWake());
                if (!sameTaken(takenBefore)) throw new AssertionError("Dose mark changed after snooze");
            } else if ("seed".equals(phase)) {
                // A foreground click must update both the live WebView and its durable snapshot.
                String seeded = evaluate(web,"S.setup=true;S.since=today();P().packs=[today()];S.nfAsked=1;"+
                    "S.days[today()]={note:'keep'};blisterSyncToPillScheme('test');(()=>{if(!save())return false;render();return true})()");
                if (!"true".equals(seeded)) throw new AssertionError("Could not save reminder fixture: " + seeded);
                String target=postPill(web);
                long deadline=SystemClock.elapsedRealtime()+30000;
                while (posted(target)==null && SystemClock.elapsedRealtime()<deadline) SystemClock.sleep(100);
                if (posted(target)==null) throw new AssertionError("Missing pill notification for " + target + "; " + Notifier.prefs(getTargetContext()).getAll() + "; " + console);
                posted(target).actions[0].actionIntent.send();
                waitFor(web,"!!S.taken[today()] && blisterStats(packInfo(today())).taken===1");
                String rearmed = evaluate(web,"delete S.taken[today()];(()=>{if(!save())return false;render();return true})()");
                if (!"true".equals(rearmed)) throw new AssertionError("Could not save second reminder fixture: " + rearmed);
                postPill(web);
            } else {
                waitFor(web,"!!S.taken[today()] && S.days[today()].note==='keep' && blisterStats(packInfo(today())).taken===1"+
                    " && !!document.querySelector('.blister-cell.is-taken') && JSON.parse(localStorage.getItem(KEY)).taken[today()]!==undefined");
            }
            result.putString("result","PASS");
            finish(Activity.RESULT_OK,result);
        } catch (Throwable failure) {
            result.putString("error",android.util.Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED,result);
        }
    }
}
