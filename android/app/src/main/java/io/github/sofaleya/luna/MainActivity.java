package io.github.sofaleya.luna;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.ScriptHandler;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Collections;

public class MainActivity extends Activity {

    private static final String START_URL = "https://sofaleya.github.io/luna/";
    private static final int FILE_REQ = 41;

    private WebView web;
    private volatile boolean trustedPage;
    private volatile String bridgeCap = "";
    private volatile boolean pageFailed;
    private ScriptHandler shimScript;
    private static boolean lunaPage(String url) {
        return Pages.luna(url);
    }

    private boolean fromTrustedPage() {
        return trustedPage;
    }

    private boolean allowBridge(String cap) {
        return BridgeAuth.allowed(trustedPage, bridgeCap, cap);
    }

    private boolean bridgeFeaturesOk() {
        return WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
            && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
    }

    private void dropBridge() {
        trustedPage = false;
        bridgeCap = "";
        if (shimScript != null) {
            shimScript.remove();
            shimScript = null;
        }
        if (web != null) {
            web.evaluateJavascript("try{delete window.AndroidApp}catch(e){window.AndroidApp=undefined}", null);
        }
    }

    private String originGuardJs() {
        return "(function(){if(window!==window.top||location.origin!=='https://sofaleya.github.io'){"
            + "try{delete window.AndroidApp}catch(e){}return}"
            + "var p=location.pathname;if(p!=='/luna'&&p!=='/luna/'&&p!=='/luna/index.html'){"
            + "try{delete window.AndroidApp}catch(e){}}})();";
    }

    private String shimJs() {
        String cap = bridgeCap.replace("\\", "").replace("'", "");
        return "(function(){if(window!==window.top)return;"
            + "if(location.origin!=='https://sofaleya.github.io')return;"
            + "var p=location.pathname;if(p!=='/luna'&&p!=='/luna/'&&p!=='/luna/index.html')return;"
            + "var C='" + cap + "';var N=window.LunaNative;if(!N||!C)return;"
            + "window.AndroidApp={hasPillActions:function(){return N.hasPillActions(C)},"
            + "validPillSession:function(v){return N.validPillSession(C,v)},"
            + "pillStorage:function(s,o,d){return N.pillStorage(C,s,o,d)},"
            + "shareFile:function(n,m,b,t){N.shareFile(C,n,m,b,t)},"
            + "clearShareCache:function(){return N.clearShareCache(C)},"
            + "setSchedule:function(j){N.setSchedule(C,j)},"
            + "versionCode:function(){return N.versionCode(C)},"
            + "askNotifications:function(){return N.askNotifications(C)},"
            + "notificationsAllowed:function(){return N.notificationsAllowed(C)},"
            + "notificationsPermissionAllowed:function(){return N.notificationsPermissionAllowed(C)},"
            + "notificationChannelAllowed:function(){return N.notificationChannelAllowed(C)},"
            + "exactAlarmsAllowed:function(){return N.exactAlarmsAllowed(C)},"
            + "openNotificationSettings:function(){N.openNotificationSettings(C)},"
            + "openExactAlarmSettings:function(){N.openExactAlarmSettings(C)},"
            + "setBars:function(h){N.setBars(C,h)},"
            + "shareText:function(t){N.shareText(C,t)}}})();";
    }

    private void installFinishedShim() {
        if (shimScript != null) {
            shimScript.remove();
            shimScript = null;
        }
        if (!trustedPage || web == null || bridgeCap.isEmpty() || !bridgeFeaturesOk()) return;
        // Document-start only guards origin and path. Capability is injected into the finished document.
        shimScript = WebViewCompat.addDocumentStartJavaScript(web, originGuardJs(),
            Collections.singleton(Pages.ORIGIN));
        web.evaluateJavascript(shimJs(), null);
    }

    private void finishBridge(String url) {
        if (pageFailed || !lunaPage(url) || !bridgeFeaturesOk()) {
            dropBridge();
            return;
        }
        trustedPage = true;
        bridgeCap = java.util.UUID.randomUUID().toString();
        installFinishedShim();
    }

    private final android.content.SharedPreferences.OnSharedPreferenceChangeListener pillChanges = (prefs, key) -> {
        if ("events".equals(key) && !"{}".equals(prefs.getString(key, "{}")) && lunaPage(web.getUrl())) {
            web.evaluateJavascript("window.nativeSchedule && window.nativeSchedule()", null);
        }
    };
    private final String pillSession = java.util.UUID.randomUUID().toString();
    private boolean backgrounded = false;
    private ValueCallback<Uri[]> fileCallback;

    // Подменяет navigator.share и скачивание blob-файлов: в WebView их нет,
    // поэтому копии и выгрузки уходят в обычное меню «Поделиться» Android.
    private static final String BRIDGE_JS =
        "(function(){if(window.__lunaApk)return;window.__lunaApk=1;" +
        "function send(blob,name,title){return new Promise(function(ok,no){var r=new FileReader();" +
        "r.onload=function(){var s=String(r.result);AndroidApp.shareFile(name||'file',blob.type||'application/octet-stream'," +
        "s.substring(s.indexOf(',')+1),title||'');ok()};r.onerror=no;r.readAsDataURL(blob)})}" +
        "var can=function(d){return !!(d&&d.files&&d.files.length)};" +
        "var sh=function(d){if(can(d)){var p=Promise.resolve();d.files.forEach(function(f){p=p.then(function(){return send(f,f.name,d.title)})});return p}" +
        "AndroidApp.shareText(((d&&d.title)?d.title+'\\n':'')+((d&&d.text)||'')+((d&&d.url)?'\\n'+d.url:''));return Promise.resolve()};" +
        "try{Object.defineProperty(navigator,'canShare',{value:can,configurable:true})}catch(e){navigator.canShare=can}" +
        "try{Object.defineProperty(navigator,'share',{value:sh,configurable:true})}catch(e){navigator.share=sh}" +
        "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');" +
        "if(!a)return;var h=a.getAttribute('href')||'';if(h.indexOf('blob:')!==0&&h.indexOf('data:')!==0)return;e.preventDefault();" +
        "fetch(h).then(function(r){return r.blob()}).then(function(b){send(b,a.getAttribute('download'),'')})},true)})();";

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0D080D"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        // Android 15 рисует под статус-баром и клавиатурой — отодвигаем содержимое
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return insets;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        // Always revalidate the web UI; localStorage/IndexedDB remain untouched.
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);

        web.addJavascriptInterface(new Bridge(), "LunaNative");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "LunaHost", Collections.singleton(Pages.ORIGIN),
                (view, message, sourceOrigin, isMainFrame, replyProxy) ->
                    onHostMessage(message, sourceOrigin, isMainFrame, replyProxy));
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!req.isForMainFrame()) return !Pages.subframeAllowed(u);
                // вход через Яндекс проходим внутри приложения: иначе ответ Яндекса вернётся
                // в другое приложение/Chrome, и токен сохранится не здесь
                if (Pages.stayInApp(u)) {
                    if (!Pages.luna(u)) dropBridge();
                    return false;
                }
                openExternal(u);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageFailed = false;
                dropBridge();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, android.webkit.WebResourceError error) {
                if (req != null && req.isForMainFrame()) {
                    pageFailed = true;
                    dropBridge();
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse errorResponse) {
                if (req != null && req.isForMainFrame()) {
                    pageFailed = true;
                    dropBridge();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                finishBridge(url);
                if (!trustedPage || bridgeCap.isEmpty()) return;
                view.evaluateJavascript(BRIDGE_JS, null);
                view.postWebMessage(new android.webkit.WebMessage("luna-pill/" + pillSession),
                    Uri.parse(Pages.ORIGIN));
            }
        });

        Notifier.ensureChannel(this);
        Notifier.prefs(this).registerOnSharedPreferenceChangeListener(pillChanges);
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                String[] types = params.getAcceptTypes();
                if (types != null) {
                    java.util.ArrayList<String> mimes = new java.util.ArrayList<>();
                    for (String t : types) {
                        for (String p : t.split(",")) {
                            p = p.trim();
                            if (p.contains("/") && !p.equals("*/*")) mimes.add(p);
                        }
                    }
                    if (!mimes.isEmpty() && mimes.size() == countAccept(types)) {
                        i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
                    }
                }
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(i, "Выбери файл"), FILE_REQ);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        String start = startFrom(getIntent());
        if (savedInstanceState != null && start == null) {
            web.restoreState(savedInstanceState);
        } else {
            String target = start != null ? start : START_URL;
            // A versioned navigation bypasses an old cached HTML document and SW shell.
            String separator = target.contains("?") ? "&" : "?";
            web.loadUrl(target + separator + "luna_build=" + BuildConfig.VERSION_CODE);
        }
    }

    // ярлык с главного экрана приходит как ссылка на сайт с ?a=pill / ?a=start
    private static String startFrom(Intent i) {
        if (i == null || i.getData() == null) return null;
        Uri u = i.getData();
        if (!Pages.luna(u)) return null;
        String q = u.getEncodedQuery();
        return q == null ? null : START_URL + "?" + q;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String u = startFrom(intent);
        if (u != null && web != null) web.loadUrl(u);
    }

    // если в accept есть расширения (.json), не ограничиваем по MIME — иначе файл может не выбраться
    private static int countAccept(String[] types) {
        int n = 0;
        for (String t : types) for (String p : t.split(",")) if (!p.trim().isEmpty()) n++;
        return n;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != FILE_REQ || fileCallback == null) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                result = new Uri[clip.getItemCount()];
                for (int k = 0; k < clip.getItemCount(); k++) result[k] = clip.getItemAt(k).getUri();
            } else if (data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    private void onHostMessage(WebMessageCompat message, Uri sourceOrigin, boolean isMainFrame,
            JavaScriptReplyProxy replyProxy) {
        if (!isMainFrame || !trustedPage) return;
        if (sourceOrigin != null && !BridgeAuth.trustedOrigin(sourceOrigin)) return;
        if (sourceOrigin == null && (web == null || !lunaPage(web.getUrl()))) return;
        if (message == null || !"session".equals(message.getData())) return;
        replyProxy.postMessage(pillSession);
    }

    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (backgrounded && web != null) {
            backgrounded = false;
            String url = web.getUrl();
            // Never interrupt the Yandex OAuth login flow.
            if (url != null && lunaPage(url)) {
                web.reload();
            }
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        backgrounded = true;
        android.webkit.CookieManager.getInstance().flush();
    }

    @Override protected void onDestroy() {
        Notifier.prefs(this).unregisterOnSharedPreferenceChangeListener(pillChanges);
        super.onDestroy();
    }

    private class Bridge {
        @JavascriptInterface
        public boolean hasPillActions(String cap) { return allowBridge(cap); }

        @JavascriptInterface
        public boolean validPillSession(String cap, String value) { return allowBridge(cap) && pillSession.equals(value); }

        @JavascriptInterface
        public String pillStorage(String cap, String session, String operation, String data) {
            if (allowBridge(cap) && pillSession.equals(session)) {
                try {
                    return Notifier.exchange(MainActivity.this, operation, new org.json.JSONObject(data)).toString();
                } catch (org.json.JSONException | IllegalStateException e) {
                    android.util.Log.e("Luna", "Could not synchronize reminders", e);
                }
            }
            return "{\"error\":true}";
        }

        @JavascriptInterface
        public boolean clearShareCache(String cap) {
            if (!allowBridge(cap)) return false;
            File dir = new File(getCacheDir(), "share");
            if (!dir.exists()) return true;
            File[] files = dir.listFiles();
            if (files != null) {
                for (File file : files) {
                    if (file.isFile() && !file.delete()) return false;
                }
            }
            File[] left = dir.listFiles();
            return left == null || left.length == 0;
        }

        @JavascriptInterface
        public void shareFile(String cap, String name, String mime, String base64, String title) {
            if (!allowBridge(cap)) return;
            try {
                File dir = new File(getCacheDir(), "share");
                dir.mkdirs();
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                File f = new File(dir, safe);
                try (FileOutputStream os = new FileOutputStream(f)) {
                    os.write(Base64.decode(base64, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
                send.setClipData(ClipData.newRawUri(safe, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(Intent.createChooser(send, safe)));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                    "Не получилось сохранить файл", Toast.LENGTH_SHORT).show());
            }
        }

        // расписание уведомлений: JSON-массив [{id, at (мс), title, text}] на ближайшие дни, считает страница
        @JavascriptInterface
        public void setSchedule(String cap, String json) {
            if (!allowBridge(cap)) return;
            Notifier.save(MainActivity.this, json);
        }

        // номер сборки: по нему приложение понимает, что вышла новая версия apk
        @JavascriptInterface
        public int versionCode(String cap) {
            if (!allowBridge(cap)) return 0;
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return (int) (Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            } catch (Exception e) {
                return 0;
            }
        }

        // Android 13+ спрашивает разрешение на уведомления; true, если оно уже есть
        @JavascriptInterface
        public boolean askNotifications(String cap) {
            if (!allowBridge(cap)) return false;
            if (Notifier.notificationsAllowed(MainActivity.this)) return true;
            if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 42));
                return false;
            }
            runOnUiThread(() -> {
                Intent i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                try { startActivity(i); } catch (ActivityNotFoundException ignored) {}
            });
            return false;
        }

        @JavascriptInterface
        public boolean notificationsAllowed(String cap) {
            return allowBridge(cap) && Notifier.notificationsAllowed(MainActivity.this);
        }

        @JavascriptInterface
        public boolean exactAlarmsAllowed(String cap) {
            return allowBridge(cap) && Notifier.exactAlarmsAllowed(MainActivity.this);
        }

        @JavascriptInterface
        public boolean notificationsPermissionAllowed(String cap) {
            return allowBridge(cap) && Notifier.notificationsPermissionAllowed(MainActivity.this);
        }

        @JavascriptInterface
        public boolean notificationChannelAllowed(String cap) {
            return allowBridge(cap) && Notifier.notificationChannelAllowed(MainActivity.this);
        }

        @JavascriptInterface
        public void openNotificationSettings(String cap) {
            if (!allowBridge(cap)) return;
            runOnUiThread(() -> {
                Intent i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                try { startActivity(i); } catch (ActivityNotFoundException ignored) {}
            });
        }

        @JavascriptInterface
        public void openExactAlarmSettings(String cap) {
            if (!allowBridge(cap)) return;
            runOnUiThread(() -> {
                Intent i = Build.VERSION.SDK_INT >= 31
                    ? new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
                    : new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                if (Build.VERSION.SDK_INT >= 31) i.setData(android.net.Uri.parse("package:" + getPackageName()));
                else i.setData(android.net.Uri.parse("package:" + getPackageName()));
                try { startActivity(i); } catch (ActivityNotFoundException ignored) {}
            });
        }

        // цвет статус-бара и навигации под тему приложения (приходит со страницы, например #140a2c)
        @JavascriptInterface
        public void setBars(String cap, String hex) {
            if (!allowBridge(cap)) return;
            try {
                final int c = Color.parseColor(hex.trim());
                runOnUiThread(() -> {
                    getWindow().setStatusBarColor(c);
                    getWindow().setNavigationBarColor(c);
                    ((View) web.getParent()).setBackgroundColor(c);
                });
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void shareText(String cap, String text) {
            if (!allowBridge(cap)) return;
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(send, "Поделиться")));
        }
    }
}
