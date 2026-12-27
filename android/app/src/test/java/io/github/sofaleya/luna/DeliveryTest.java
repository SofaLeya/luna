package io.github.sofaleya.luna;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import java.util.Calendar;
import java.util.TimeZone;
import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 32)
public class DeliveryTest {
    private Context context;
    private TimeZone previous;
    private static final String DATE = "2026-12-28";
    private static final String TARGET = DATE + "/2026-12-01/28//active";

    @Before public void setup() {
        context = RuntimeEnvironment.getApplication();
        previous = TimeZone.getDefault();
        Notifier.prefs(context).edit().clear().commit();
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Moscow"));
    }

    @After public void restore() {
        TimeZone.setDefault(previous);
    }

    private long local(int hour, int minute) {
        Calendar cal = Calendar.getInstance();
        cal.set(2026, Calendar.DECEMBER, 28, hour, minute, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    private JSONObject item(String id, long at) throws Exception {
        return new JSONObject().put("id", id).put("target", TARGET).put("at", at)
            .put("title", "Луна").put("text", "Пора выпить таблетку");
    }

    private JSONObject plan(JSONArray items) throws Exception {
        JSONObject state = new JSONObject().put("taken", new JSONObject())
            .put("pill", new JSONObject().put("time", "21:00")).put("note", "keep");
        return new JSONObject().put("items", items)
            .put("eligible", new JSONObject().put(TARGET, DATE))
            .put("state", state.toString()).put("acknowledged", new JSONArray());
    }

    private JSONArray queue() throws Exception {
        return new JSONArray(Notifier.prefs(context).getString("items", "[]"));
    }

    private boolean queued(String id) throws Exception {
        JSONArray items = queue();
        for (int i = 0; i < items.length(); i++) if (id.equals(items.getJSONObject(i).optString("id"))) return true;
        return false;
    }

    @Test public void deliveredPrimaryIsNotRequeuedAfterTimezoneOrClockBack() throws Exception {
        JSONArray start = new JSONArray()
            .put(item("p"+DATE, System.currentTimeMillis()-1000))
            .put(item("p2"+DATE, System.currentTimeMillis()+2*3600_000L));
        Notifier.exchange(context, "save", plan(start));
        Notifier.fire(context);
        assertNotNull(shadowOf(context.getSystemService(NotificationManager.class)).getNotification(TARGET, 1));
        assertFalse(queued("p"+DATE));
        assertTrue(queued("p2"+DATE));
        JSONObject delivered = new JSONObject(Notifier.prefs(context).getString("delivered", "{}"));
        assertTrue(delivered.has(TARGET + "|primary"));
        assertFalse(delivered.has(TARGET + "|repeat"));
        assertEquals("keep", new JSONObject(Notifier.prefs(context).getString("state", "{}")).getString("note"));

        TimeZone.setDefault(TimeZone.getTimeZone("Europe/London"));
        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Moscow"));
        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIME_CHANGED));

        JSONArray rebuilt = new JSONArray()
            .put(item("p"+DATE, local(21, 0) + 3600_000L))
            .put(item("p2"+DATE, local(23, 0)));
        Notifier.exchange(context, "save", plan(rebuilt));
        assertFalse(queued("p"+DATE));
        assertTrue(queued("p2"+DATE));
        assertEquals("keep", new JSONObject(Notifier.prefs(context).getString("state", "{}")).getString("note"));
        assertFalse(new JSONObject(Notifier.prefs(context).getString("state", "{}")).getJSONObject("taken").has(DATE));
    }

    @Test public void intentionalRepeatAndSnoozeStayDistinctFromPrimary() throws Exception {
        JSONArray start = new JSONArray()
            .put(item("p"+DATE, System.currentTimeMillis()-1000))
            .put(item("p2"+DATE, System.currentTimeMillis()-500));
        Notifier.exchange(context, "save", plan(start));
        Notifier.fire(context);
        JSONObject delivered = new JSONObject(Notifier.prefs(context).getString("delivered", "{}"));
        assertTrue(delivered.has(TARGET + "|primary"));
        assertTrue(delivered.has(TARGET + "|repeat"));

        Notifier.prefs(context).edit().clear().commit();
        JSONArray onlyPrimary = new JSONArray().put(item("p"+DATE, System.currentTimeMillis()-1000));
        Notifier.exchange(context, "save", plan(onlyPrimary));
        Notifier.fire(context);
        android.app.Notification posted = shadowOf(context.getSystemService(NotificationManager.class)).getNotification(TARGET, 1);
        Intent later = shadowOf(posted.actions[1].actionIntent).getSavedIntent();
        long before = System.currentTimeMillis();
        new AlarmReceiver().onReceive(context, later);
        long wake = new JSONObject(Notifier.prefs(context).getString("active", "{}")).getJSONObject(TARGET).getLong("wake");
        assertTrue(Math.abs(wake - before - Notifier.SNOOZE) < 5000);
        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIME_CHANGED));
        assertEquals(wake, new JSONObject(Notifier.prefs(context).getString("active", "{}")).getJSONObject(TARGET).getLong("wake"));
        JSONObject active = new JSONObject(Notifier.prefs(context).getString("active", "{}"));
        active.getJSONObject(TARGET).put("wake", System.currentTimeMillis()-1);
        Notifier.prefs(context).edit().putString("active", active.toString()).commit();
        Notifier.fire(context);
        delivered = new JSONObject(Notifier.prefs(context).getString("delivered", "{}"));
        assertTrue(delivered.has(TARGET + "|primary"));
        assertTrue(delivered.has(TARGET + "|snooze"));
        JSONArray again = new JSONArray()
            .put(item("p"+DATE, System.currentTimeMillis()+3600_000L))
            .put(item("p2"+DATE, System.currentTimeMillis()+7200_000L));
        Notifier.exchange(context, "save", plan(again));
        assertFalse(queued("p"+DATE));
        // Пока snooze/deferred активен, повтор не подменяет уже показанный primary.
        assertTrue(new JSONObject(Notifier.prefs(context).getString("active", "{}"))
            .getJSONObject(TARGET).optBoolean("deferred"));
        assertFalse(new JSONObject(Notifier.prefs(context).getString("state", "{}")).getJSONObject("taken").has(DATE));
    }
}
