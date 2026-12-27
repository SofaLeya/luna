package io.github.sofaleya.luna;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 32)
public class NotifierTest {
    private Context context;
    private static final String DATE = "2026-11-20";
    private static final String TARGET = DATE + "/2026-11-01/20//active";

    private JSONObject read(String name) throws Exception {
        return new JSONObject(Notifier.prefs(context).getString(name, "{}"));
    }

    private JSONObject plan() throws Exception {
        JSONObject state = new JSONObject().put("taken", new JSONObject()).put("note", "keep");
        JSONArray queue = new JSONArray();
        queue.put(new JSONObject().put("id", "p"+DATE).put("target", TARGET).put("at", System.currentTimeMillis()-1000));
        queue.put(new JSONObject().put("id", "p2"+DATE).put("target", TARGET).put("at", System.currentTimeMillis()+7200000));
        return new JSONObject().put("items", queue).put("eligible", new JSONObject().put(TARGET, DATE))
            .put("state", state.toString()).put("acknowledged", new JSONArray());
    }

    @Before public void fireReminder() throws Exception {
        context = RuntimeEnvironment.getApplication();
        Notifier.exchange(context, "save", plan());
        new AlarmReceiver().onReceive(context, new Intent());
    }

    private Notification notification() {
        return shadowOf(context.getSystemService(NotificationManager.class)).getNotification(TARGET, 1);
    }

    private Intent button(int i) {
        return shadowOf(notification().actions[i].actionIntent).getSavedIntent();
    }

    @Test public void takeWithNoActivityAndConcurrentSave() throws Exception {
        assertEquals("Пора выпить таблетку", notification().extras.getString(Notification.EXTRA_TEXT));
        assertEquals("✓ Выпила", notification().actions[0].title);
        assertEquals("Через 15 мин", notification().actions[1].title);
        Intent take = button(0);
        new AlarmReceiver().onReceive(context, take);
        JSONObject state = read("state");
        String timestamp = state.getJSONObject("taken").getJSONObject(DATE).getString("at");
        assertEquals("keep", state.getString("note"));
        assertTrue(Math.abs(java.time.Instant.parse(timestamp).toEpochMilli()-System.currentTimeMillis()) < 5000);
        new AlarmReceiver().onReceive(context, take);
        assertEquals(timestamp, read("state").getJSONObject("taken").getJSONObject(DATE).getString("at"));
        assertNull(notification());
        assertEquals("[]", Notifier.prefs(context).getString("items", null));
        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_BOOT_COMPLETED));
        JSONObject stale = plan();
        JSONArray events = Notifier.exchange(context, "save", stale).getJSONArray("events");
        assertEquals(1, events.length());
        assertEquals(state.toString(), read("state").toString());
    }

    @Test public void oldActionCannotMarkReplacementPackOnSameDate() throws Exception {
        Intent oldTake = button(0);
        String replacement = TARGET + "/replacement";
        JSONObject next = plan().put("eligible", new JSONObject().put(replacement, DATE));
        next.getJSONArray("items").getJSONObject(0).put("target", replacement);
        Notifier.exchange(context, "save", next);
        Notifier.fire(context);
        new AlarmReceiver().onReceive(context, oldTake);
        assertFalse(read("state").getJSONObject("taken").has(DATE));
        assertNull(notification());
        assertNotNull(shadowOf(context.getSystemService(NotificationManager.class)).getNotification(replacement, 1));
    }

    @Test public void snoozeTwiceThenManuallyMark() throws Exception {
        Intent first = button(1);
        for (int i=0; i<2; i++) {
            long now = System.currentTimeMillis();
            new AlarmReceiver().onReceive(context, button(1));
            JSONObject active = read("active");
            long wake = active.getJSONObject(TARGET).getLong("wake");
            assertTrue(Math.abs(wake-now-900000) < 5000);
            new AlarmReceiver().onReceive(context, first);
            Notifier.exchange(context, "save", plan());
            assertEquals(wake, read("active").getJSONObject(TARGET).getLong("wake"));
            assertNull(notification());
            assertFalse(read("state").getJSONObject("taken").has(DATE));
            assertEquals("[]", Notifier.prefs(context).getString("items", null));
            new BootReceiver().onReceive(context, new Intent(Intent.ACTION_BOOT_COMPLETED));
            active.getJSONObject(TARGET).put("wake", now-1);
            Notifier.prefs(context).edit().putString("active", active.toString()).commit();
            Notifier.fire(context);
        }
        Intent stale = button(0);
        new AlarmReceiver().onReceive(context, button(1));
        JSONObject manual = plan().put("eligible", new JSONObject());
        JSONObject state = new JSONObject(manual.getString("state"));
        state.getJSONObject("taken").put(DATE, new JSONObject().put("at","manual"));
        Notifier.exchange(context,"save",manual.put("state",state.toString()));
        new AlarmReceiver().onReceive(context, stale);
        Notifier.fire(context);
        assertNull(notification());
        assertEquals(0,read("active").length());
        assertEquals(state.toString(),read("state").toString());
    }
}
