package io.github.sofaleya.luna;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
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
public class PrivacyTest {
    private Context context;

    @Before public void setup() {
        context = RuntimeEnvironment.getApplication();
        Notifier.prefs(context).edit().clear().commit();
        Notifier.ensureChannel(context);
    }

    @Test public void automaticBackupIsDisabled() {
        ApplicationInfo info = context.getApplicationInfo();
        assertEquals(0, info.flags & ApplicationInfo.FLAG_ALLOW_BACKUP);
        assertEquals("io.github.sofaleya.luna", context.getPackageName());
    }

    @Test public void disabledAppNotificationsAreReported() {
        shadowOf(context.getSystemService(NotificationManager.class)).setNotificationsEnabled(false);
        assertFalse(Notifier.notificationsAllowed(context));
        shadowOf(context.getSystemService(NotificationManager.class)).setNotificationsEnabled(true);
        assertTrue(Notifier.notificationsAllowed(context));
    }

    @Test public void disabledChannelIsReported() {
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        nm.deleteNotificationChannel(Notifier.CHANNEL);
        nm.createNotificationChannel(new NotificationChannel(Notifier.CHANNEL, "Таблетка и месячные", NotificationManager.IMPORTANCE_NONE));
        assertFalse(Notifier.notificationsAllowed(context));
        assertTrue(Notifier.notificationsPermissionAllowed(context));
        assertFalse(Notifier.notificationChannelAllowed(context));
    }

    @Test public void disabledAppNotificationsKeepChannelSeparate() {
        shadowOf(context.getSystemService(NotificationManager.class)).setNotificationsEnabled(false);
        assertFalse(Notifier.notificationsPermissionAllowed(context));
        assertTrue(Notifier.notificationChannelAllowed(context));
        assertFalse(Notifier.notificationsAllowed(context));
    }

    @Test public void bootTimezoneAndTimeChangeRescheduleStoredAlarms() throws Exception {
        long at = System.currentTimeMillis() + 60_000;
        JSONArray items = new JSONArray().put(new JSONObject().put("id", "p").put("at", at).put("title", "Луна").put("text", "Пора"));
        Notifier.prefs(context).edit().putString("items", items.toString()).commit();
        AlarmManager alarms = context.getSystemService(AlarmManager.class);

        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertNotNull(shadowOf(alarms).getNextScheduledAlarm());

        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
        assertNotNull(shadowOf(alarms).getNextScheduledAlarm());

        new BootReceiver().onReceive(context, new Intent(Intent.ACTION_TIME_CHANGED));
        assertNotNull(shadowOf(alarms).getNextScheduledAlarm());
        assertEquals(1, new org.json.JSONArray(Notifier.prefs(context).getString("items", "[]")).length());
    }

    @Test public void futureReminderSurvivesIdleSchedule() throws Exception {
        long at = System.currentTimeMillis() + 120_000;
        JSONArray items = new JSONArray().put(new JSONObject().put("id", "idle").put("at", at).put("title", "Луна").put("text", "Пора"));
        Notifier.prefs(context).edit().putString("items", items.toString()).putString("state", "{}").commit();
        Notifier.schedule(context);
        assertFalse(shadowOf(context.getSystemService(AlarmManager.class)).getScheduledAlarms().isEmpty());
        assertEquals(items.toString(), Notifier.prefs(context).getString("items", null));
    }
}
