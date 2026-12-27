package io.github.sofaleya.luna;

import android.app.AlarmManager;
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
public class ReminderTimeTest {
    private Context context;
    private TimeZone previous;

    @Before public void setup() {
        context = RuntimeEnvironment.getApplication();
        previous = TimeZone.getDefault();
        Notifier.prefs(context).edit().clear().commit();
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Moscow"));
    }

    @After public void restore() {
        TimeZone.setDefault(previous);
    }

    private JSONObject state() throws Exception {
        return new JSONObject().put("pill", new JSONObject().put("time", "21:00"));
    }

    private long local(String tz, int year, int month, int day, int hour, int minute) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone(tz));
        cal.set(year, month - 1, day, hour, minute, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    private void saveQueue(JSONArray items) throws Exception {
        Notifier.prefs(context).edit()
            .putString("state", state().toString())
            .putString("items", items.toString())
            .commit();
    }

    @Test public void timezoneChangeKeepsTwentyOneHundredLocalWhenAppClosed() throws Exception {
        JSONArray items = new JSONArray().put(new JSONObject()
            .put("id", "p2026-12-28").put("at", local("Europe/Moscow", 2026, 12, 28, 21, 0))
            .put("title", "Луна").put("text", "Пора"));
        saveQueue(items);
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/London"));
        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
        JSONArray stored = new JSONArray(Notifier.prefs(context).getString("items", "[]"));
        assertEquals(1, stored.length());
        assertEquals(local("Europe/London", 2026, 12, 28, 21, 0), stored.getJSONObject(0).getLong("at"));
        assertNotEquals(local("Europe/Moscow", 2026, 12, 28, 21, 0), stored.getJSONObject(0).getLong("at"));
        assertNotNull(shadowOf(context.getSystemService(AlarmManager.class)).getNextScheduledAlarm());
    }

    @Test public void timezoneShiftAcrossDateAndDstKeepsLocalClock() throws Exception {
        JSONArray items = new JSONArray()
            .put(new JSONObject().put("id", "p2026-03-29").put("at", local("Europe/Moscow", 2026, 3, 29, 21, 0)).put("title", "Луна").put("text", "Пора"))
            .put(new JSONObject().put("id", "p22026-03-29").put("at", local("Europe/Moscow", 2026, 3, 29, 23, 0)).put("title", "Луна").put("text", "Пора"))
            .put(new JSONObject().put("id", "l2026-03-29").put("at", local("Europe/Moscow", 2026, 3, 29, 12, 0)).put("title", "Луна").put("text", "Пора"))
            .put(new JSONObject().put("id", "b2026-03-29").put("at", local("Europe/Moscow", 2026, 3, 29, 10, 0)).put("title", "Луна").put("text", "Пора"));
        saveQueue(items);
        TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"));
        Notifier.realignLocalTimes(context);
        JSONArray stored = new JSONArray(Notifier.prefs(context).getString("items", "[]"));
        assertEquals(4, stored.length());
        assertEquals(local("America/New_York", 2026, 3, 29, 21, 0), stored.getJSONObject(0).getLong("at"));
        assertEquals(local("America/New_York", 2026, 3, 29, 23, 0), stored.getJSONObject(1).getLong("at"));
        assertEquals(local("America/New_York", 2026, 3, 29, 12, 0), stored.getJSONObject(2).getLong("at"));
        assertEquals(local("America/New_York", 2026, 3, 29, 10, 0), stored.getJSONObject(3).getLong("at"));
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/London"));
        Notifier.realignLocalTimes(context);
        stored = new JSONArray(Notifier.prefs(context).getString("items", "[]"));
        assertEquals(local("Europe/London", 2026, 3, 29, 21, 0), stored.getJSONObject(0).getLong("at"));
    }

    @Test public void timeSetForwardAndBackRealignsWithoutDuplicates() throws Exception {
        JSONArray items = new JSONArray()
            .put(new JSONObject().put("id", "p2026-12-28").put("target", "t").put("at", 1).put("title", "Луна").put("text", "Пора"))
            .put(new JSONObject().put("id", "p2026-12-28").put("target", "t").put("at", 2).put("title", "Луна").put("text", "Пора"));
        saveQueue(items);
        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIME_CHANGED));
        JSONArray stored = new JSONArray(Notifier.prefs(context).getString("items", "[]"));
        assertEquals(1, stored.length());
        assertEquals(local("Europe/Moscow", 2026, 12, 28, 21, 0), stored.getJSONObject(0).getLong("at"));
        Notifier.realignLocalTimes(context);
        stored = new JSONArray(Notifier.prefs(context).getString("items", "[]"));
        assertEquals(1, stored.length());
        assertEquals(local("Europe/Moscow", 2026, 12, 28, 21, 0), stored.getJSONObject(0).getLong("at"));
    }

    @Test public void emptyQueueAfterHorizonCancelsAlarm() throws Exception {
        saveQueue(new JSONArray());
        Notifier.schedule(context);
        assertTrue(shadowOf(context.getSystemService(AlarmManager.class)).getScheduledAlarms().isEmpty());
    }

    @Test public void missingExactAlarmFallsBackWithoutDroppingQueue() throws Exception {
        JSONArray items = new JSONArray().put(new JSONObject()
            .put("id", "p2026-12-28").put("at", System.currentTimeMillis() + 60_000)
            .put("title", "Луна").put("text", "Пора"));
        saveQueue(items);
        shadowOf(context.getSystemService(AlarmManager.class)).setCanScheduleExactAlarms(false);
        assertFalse(Notifier.exactAlarmsAllowed(context));
        Notifier.schedule(context);
        assertFalse(shadowOf(context.getSystemService(AlarmManager.class)).getScheduledAlarms().isEmpty());
        shadowOf(context.getSystemService(AlarmManager.class)).setCanScheduleExactAlarms(true);
        new BootReceiver().onReceive(context, new Intent(AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED));
        assertEquals(1, new JSONArray(Notifier.prefs(context).getString("items", "[]")).length());
    }
}
