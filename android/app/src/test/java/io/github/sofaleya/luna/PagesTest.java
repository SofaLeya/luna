package io.github.sofaleya.luna;

import android.net.Uri;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 32)
public class PagesTest {
    @Test public void onlyLunaOriginIsTrusted() {
        assertTrue(Pages.luna("https://sofaleya.github.io/luna/"));
        assertTrue(Pages.luna("https://sofaleya.github.io/luna/?luna_build=3"));
        assertTrue(Pages.luna("https://sofaleya.github.io/luna/index.html"));
        assertTrue(Pages.luna("https://sofaleya.github.io/luna/#access_token=tok"));
        assertFalse(Pages.luna("https://sofaleya.github.io/"));
        assertFalse(Pages.luna("https://sofaleya.github.io/other/"));
        assertFalse(Pages.luna("http://sofaleya.github.io/luna/"));
        assertFalse(Pages.luna("https://oauth.yandex.ru/authorize"));
        assertFalse(Pages.luna("https://evil.example/luna/"));
        assertFalse(Pages.luna((String) null));
    }

    @Test public void yandexStaysInAppWithoutBecomingTrusted() {
        assertTrue(Pages.stayInApp(Uri.parse("https://oauth.yandex.ru/authorize?response_type=token")));
        assertTrue(Pages.stayInApp(Uri.parse("https://passport.yandex.ru/auth")));
        assertTrue(Pages.stayInApp(Uri.parse("https://ya.ru/")));
        assertTrue(Pages.stayInApp(Uri.parse("https://sofaleya.github.io/luna/")));
        assertFalse(Pages.luna("https://oauth.yandex.ru/authorize"));
        assertFalse(Pages.stayInApp(Uri.parse("http://oauth.yandex.ru/authorize")));
        assertFalse(Pages.stayInApp(Uri.parse("https://example.com/")));
        assertFalse(Pages.stayInApp(Uri.parse("https://sofaleya.github.io/blog/")));
    }
}
