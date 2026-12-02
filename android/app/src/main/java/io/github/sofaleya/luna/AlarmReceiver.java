package io.github.sofaleya.luna;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONException;

public class AlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent intent) {
        try {
            if (intent.getAction() == null) Notifier.fire(c);
            else Notifier.act(c, intent);
        } catch (JSONException e) {
            android.util.Log.e("Luna", "Invalid reminder state", e);
        }
    }
}
