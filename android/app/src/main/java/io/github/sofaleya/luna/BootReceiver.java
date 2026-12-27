package io.github.sofaleya.luna;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String action = intent.getAction();
        try {
            if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
                Notifier.realignLocalTimes(c);
                Notifier.restoreAfterBoot(c);
            } else if (Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
                Notifier.realignLocalTimes(c);
                Notifier.schedule(c);
            } else {
                Notifier.schedule(c);
            }
        } catch (org.json.JSONException e) {
            android.util.Log.e("Luna", "Invalid reminder state", e);
        }
    }
}
