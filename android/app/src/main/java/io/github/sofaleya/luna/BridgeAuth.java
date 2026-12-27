package io.github.sofaleya.luna;

import android.net.Uri;

/** Caller checks for the privileged native bridge. JavascriptInterface cannot name the calling frame,
 * so a capability is issued only to the top-level Luna document and required on every call. */
final class BridgeAuth {
    static boolean allowed(boolean trustedMainFrame, String expected, String given) {
        return trustedMainFrame && expected != null && !expected.isEmpty() && expected.equals(given);
    }

    static boolean trustedOrigin(Uri origin) {
        if (origin == null || !"https".equals(origin.getScheme()) || !Pages.HOST.equals(origin.getHost())) return false;
        int port = origin.getPort();
        return port == -1 || port == 443;
    }
}
