package io.github.sofaleya.luna;

import android.net.Uri;

/** Trusted in-app origins. Yandex stays in the WebView for OAuth, but it is not the app origin. */
final class Pages {
    static final String HOST = "sofaleya.github.io";
    static final String ORIGIN = "https://sofaleya.github.io";

    static boolean luna(String url) {
        return url != null && luna(Uri.parse(url));
    }

    static boolean luna(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost())) return false;
        int port = uri.getPort();
        if (port != -1 && port != 443) return false;
        String path = uri.getPath();
        return "/luna".equals(path) || "/luna/".equals(path) || "/luna/index.html".equals(path);
    }

    static boolean yandex(String host) {
        return host != null && host.matches("(.+\\.)?(yandex\\.(ru|com|by|kz|uz|net)|ya\\.ru)");
    }

    static boolean stayInApp(Uri uri) {
        if (luna(uri)) return true;
        return uri != null && "https".equals(uri.getScheme()) && yandex(uri.getHost());
    }

    static boolean subframeAllowed(Uri uri) {
        return luna(uri);
    }
}
