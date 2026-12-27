package io.github.sofaleya.luna;

import android.net.Uri;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 32)
public class BridgeAuthTest {
    @Test public void capabilityAndMainFrameAreBothRequired() {
        assertTrue(BridgeAuth.allowed(true, "cap", "cap"));
        assertFalse(BridgeAuth.allowed(false, "cap", "cap"));
        assertFalse(BridgeAuth.allowed(true, "cap", "other"));
        assertFalse(BridgeAuth.allowed(true, "cap", null));
        assertFalse(BridgeAuth.allowed(true, "", "cap"));
        assertFalse(BridgeAuth.allowed(true, null, "cap"));
    }

    @Test public void onlyLunaHttpsOriginIsAccepted() {
        assertTrue(BridgeAuth.trustedOrigin(Uri.parse("https://sofaleya.github.io")));
        assertFalse(BridgeAuth.trustedOrigin(Uri.parse("https://oauth.yandex.ru")));
        assertFalse(BridgeAuth.trustedOrigin(Uri.parse("https://evil.example")));
        assertFalse(BridgeAuth.trustedOrigin(Uri.parse("http://sofaleya.github.io")));
        assertFalse(Pages.subframeAllowed(Uri.parse("https://oauth.yandex.ru/authorize")));
        assertFalse(Pages.subframeAllowed(Uri.parse("https://example.com/")));
        assertTrue(Pages.subframeAllowed(Uri.parse("https://sofaleya.github.io/luna/")));
    }
}
