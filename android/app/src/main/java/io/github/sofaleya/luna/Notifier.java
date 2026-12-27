package io.github.sofaleya.luna;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

final class Notifier {
    static final String CHANNEL = "luna";
    static final long SNOOZE = 15 * 60_000L;
    static final String TAKE = "luna.take", LATER = "luna.later", DISMISS = "luna.dismiss";
    private static final long MAX_DELAY = 3 * 3600_000L;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("notif", Context.MODE_PRIVATE);
    }

    private static JSONObject object(Context c, String key) throws JSONException {
        return new JSONObject(prefs(c).getString(key, "{}"));
    }

    private static JSONArray items(Context c) throws JSONException {
        return new JSONArray(prefs(c).getString("items", "[]"));
    }

    private static void commit(SharedPreferences.Editor editor) {
        if (!editor.commit()) throw new IllegalStateException("Reminder storage write failed");
    }

    // Compatibility with a cached page or an older WebView client.
    static synchronized void save(Context c, String json) {
        if (prefs(c).contains("state")) return;
        commit(prefs(c).edit().putString("items", json));
        schedule(c);
    }

    static synchronized JSONObject exchange(Context c, String op, JSONObject request) throws JSONException {
        JSONObject reply = new JSONObject();
        SharedPreferences p = prefs(c);
        if ("load".equals(op)) return reply.put("state", p.getString("state", null));
        JSONObject active = object(c, "active");
        if ("outstanding".equals(op)) {
            JSONObject eligible = object(c, "eligible");
            JSONArray dates = new JSONArray();
            active.keys().forEachRemaining(key -> {
                if (eligible.has(key)) dates.put(eligible.optString(key));
            });
            return reply.put("dates", dates);
        }
        List<String> cancel = new ArrayList<>();
        if ("clear".equals(op)) {
            active.keys().forEachRemaining(cancel::add);
            commit(p.edit().clear());
        } else if ("save".equals(op)) {
            JSONObject events = object(c, "events");
            JSONArray ack = request.getJSONArray("acknowledged");
            for (int i = 0; i < ack.length(); i++) events.remove(ack.getString(i));
            if (events.length() > 0) return reply.put("events", events.toJSONArray(events.names()));
            JSONObject eligible = request.getJSONObject("eligible");
            JSONArray plan = request.getJSONArray("items"), next = new JSONArray();
            JSONObject delivered = delivered(c);
            active.keys().forEachRemaining(key -> {
                if (!eligible.has(key)) cancel.add(key);
            });
            for (String key : cancel) {
                active.remove(key);
                dropDelivered(delivered, key);
            }
            // Android may deliver an inexact alarm late. A schedule refresh
            // keeps that alarm, but never resurrects one already delivered.
            JSONArray old = items(c);
            java.util.Set<String> queued = new java.util.HashSet<>();
            for (int i = 0; i < old.length(); i++) queued.add(identity(old.getJSONObject(i)));
            for (int i = 0; i < plan.length(); i++) {
                JSONObject item = plan.getJSONObject(i);
                if (alreadyDelivered(delivered, item)) continue;
                if (item.optBoolean("onlyIfQueued") && !queued.contains(identity(item))) continue;
                String target = item.optString("target");
                JSONObject record = active.optJSONObject(target);
                if (!target.isEmpty() && (!eligible.has(target) || (record != null && record.optBoolean("deferred")))) continue;
                next.put(item);
            }
            commit(p.edit().putString("state", request.getString("state"))
                .putString("eligible", eligible.toString()).putString("items", next.toString())
                .putString("active", active.toString()).putString("events", events.toString())
                .putString("delivered", delivered.toString()));
        } else throw new JSONException("Unknown operation");
        for (String key : cancel) manager(c).cancel(key, 1);
        schedule(c);
        return reply;
    }

    private static String identity(JSONObject item) {
        return item.optString("id") + ":" + item.optLong("at") + ":" + item.optString("target");
    }

    private static JSONObject delivered(Context c) throws JSONException {
        return new JSONObject(prefs(c).getString("delivered", "{}"));
    }

    static String kindOf(String id) {
        if (id == null) return "";
        // Primary ids are p+YYYY-MM-DD (11 chars). Years 2020-2029 also start with p2.
        if (id.startsWith("p2") && id.length() == 12) return "repeat";
        if (id.startsWith("p") && id.length() == 11) return "primary";
        if (id.startsWith("l") && id.length() == 11) return "last";
        if (id.startsWith("b") && id.length() == 11) return "period";
        return id;
    }

    static String deliveryKey(JSONObject item) {
        String target = item.optString("target");
        String kind = kindOf(item.optString("id"));
        return target.isEmpty() ? item.optString("id") : target + "|" + kind;
    }

    private static boolean alreadyDelivered(JSONObject delivered, JSONObject item) {
        return delivered.has(deliveryKey(item));
    }

    private static void markDelivered(JSONObject delivered, String key) throws JSONException {
        if (key != null && !key.isEmpty()) delivered.put(key, System.currentTimeMillis());
    }

    private static void dropDelivered(JSONObject delivered, String target) {
        if (target == null || target.isEmpty()) return;
        java.util.ArrayList<String> drop = new java.util.ArrayList<>();
        delivered.keys().forEachRemaining(key -> {
            if (key.equals(target) || key.startsWith(target + "|")) drop.add(key);
        });
        for (String key : drop) delivered.remove(key);
    }

    private static PendingIntent alarm(Context c) {
        return PendingIntent.getBroadcast(c, 8101, new Intent(c, AlarmReceiver.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static boolean exactAlarmsAllowed(Context c) {
        if (Build.VERSION.SDK_INT < 31) return true;
        return c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    /** Reminders are local wall-clock times. Recalculate stored epochs after zone or clock changes. */
    static synchronized void realignLocalTimes(Context c) throws JSONException {
        JSONArray queue = items(c), next = new JSONArray();
        String pillTime = pillTime(c);
        JSONObject delivered = delivered(c);
        java.util.HashSet<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.getJSONObject(i);
            if (alreadyDelivered(delivered, item)) continue;
            long at = localAt(item.optString("id"), pillTime);
            if (at > 0) item.put("at", at);
            String key = item.optString("id") + ":" + item.optString("target");
            if (!seen.add(key)) continue;
            next.put(item);
        }
        commit(prefs(c).edit().putString("items", next.toString()));
        JSONObject active = object(c, "active");
        boolean dirty = false;
        for (java.util.Iterator<String> it = active.keys(); it.hasNext();) {
            JSONObject record = active.getJSONObject(it.next());
            // Snooze is a 15-minute duration from the tap, not a wall-clock reminder.
            if (record.optBoolean("deferred")) continue;
            if (record.has("wake")) { record.remove("wake"); dirty = true; }
        }
        if (dirty) commit(prefs(c).edit().putString("active", active.toString()));
    }

    private static String pillTime(Context c) {
        try {
            String raw = prefs(c).getString("state", null);
            if (raw == null) return "21:00";
            String time = new JSONObject(raw).optJSONObject("pill") == null ? null
                : new JSONObject(raw).getJSONObject("pill").optString("time", "21:00");
            return time != null && time.matches("([01]\\d|2[0-3]):[0-5]\\d") ? time : "21:00";
        } catch (JSONException e) {
            return "21:00";
        }
    }

    private static long localAt(String id, String pillTime) {
        if (id == null) return 0;
        String date;
        int hour, minute, plusHours = 0;
        if (id.startsWith("p2") && id.length() == 12) {
            date = id.substring(2); hour = hourOf(pillTime); minute = minuteOf(pillTime); plusHours = 2;
        } else if (id.startsWith("p") && id.length() == 11) {
            date = id.substring(1); hour = hourOf(pillTime); minute = minuteOf(pillTime);
        } else if (id.startsWith("l") && id.length() == 11) {
            date = id.substring(1); hour = 12; minute = 0;
        } else if (id.startsWith("b") && id.length() == 11) {
            date = id.substring(1); hour = 10; minute = 0;
        } else return 0;
        if (!date.matches("\\d{4}-\\d{2}-\\d{2}")) return 0;
        String[] parts = date.split("-");
        java.util.Calendar cal = java.util.Calendar.getInstance();
        cal.set(java.util.Calendar.YEAR, Integer.parseInt(parts[0]));
        cal.set(java.util.Calendar.MONTH, Integer.parseInt(parts[1]) - 1);
        cal.set(java.util.Calendar.DAY_OF_MONTH, Integer.parseInt(parts[2]));
        cal.set(java.util.Calendar.HOUR_OF_DAY, hour);
        cal.set(java.util.Calendar.MINUTE, minute);
        cal.set(java.util.Calendar.SECOND, 0);
        cal.set(java.util.Calendar.MILLISECOND, 0);
        if (plusHours != 0) cal.add(java.util.Calendar.HOUR_OF_DAY, plusHours);
        return cal.getTimeInMillis();
    }

    private static int hourOf(String time) { return Integer.parseInt(time.substring(0, 2)); }
    private static int minuteOf(String time) { return Integer.parseInt(time.substring(3, 5)); }

    static synchronized void schedule(Context c) {
        try {
            long next = Long.MAX_VALUE;
            JSONArray items = items(c);
            for (int i = 0; i < items.length(); i++) next = Math.min(next, items.getJSONObject(i).getLong("at"));
            JSONObject active = object(c, "active");
            for (java.util.Iterator<String> it = active.keys(); it.hasNext();) {
                long at = active.getJSONObject(it.next()).optLong("wake");
                if (at > 0) next = Math.min(next, at);
            }
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (next == Long.MAX_VALUE) am.cancel(alarm(c));
            else if (exactAlarmsAllowed(c))
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm(c));
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm(c));
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    static synchronized void fire(Context c) throws JSONException {
        long now = System.currentTimeMillis();
        JSONArray queue = items(c), rest = new JSONArray();
        JSONObject active = object(c, "active"), eligible = object(c, "eligible");
        JSONObject delivered = delivered(c);
        JSONObject display = new JSONObject();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.getJSONObject(i);
            long at = item.getLong("at");
            if (at > now) { rest.put(item); continue; }
            if (now-at >= MAX_DELAY) continue;
            if (alreadyDelivered(delivered, item)) continue;
            String target = item.optString("target");
            if (target.isEmpty()) {
                show(c, item, null, null);
                markDelivered(delivered, deliveryKey(item));
            } else if (eligible.has(target)) {
                if (!active.has(target)) active.put(target, new JSONObject());
                display.put(target, true);
                markDelivered(delivered, deliveryKey(item));
            }
        }
        for (java.util.Iterator<String> it = active.keys(); it.hasNext();) {
            String key = it.next();
            JSONObject record = active.getJSONObject(key);
            long wake = record.optLong("wake");
            if (wake > 0 && wake <= now) {
                record.remove("wake");
                if (now-wake < MAX_DELAY) {
                    display.put(key, true);
                    markDelivered(delivered, key + "|snooze");
                }
            }
            if (display.has(key)) record.put("token", UUID.randomUUID().toString()).put("posted", now);
        }
        commit(prefs(c).edit().putString("items", rest.toString()).putString("active", active.toString())
            .putString("delivered", delivered.toString()));
        for (java.util.Iterator<String> it = display.keys(); it.hasNext();) {
            String key = it.next();
            show(c, null, key, active.getJSONObject(key).getString("token"));
        }
        schedule(c);
    }

    static synchronized void restoreAfterBoot(Context c) throws JSONException {
        JSONObject active = object(c, "active");
        for (java.util.Iterator<String> it = active.keys(); it.hasNext();) {
            String key = it.next();
            JSONObject record = active.getJSONObject(key);
            if (record.has("token") && System.currentTimeMillis()-record.optLong("posted") < MAX_DELAY)
                show(c, null, key, record.getString("token"));
        }
        schedule(c);
    }

    static synchronized void act(Context c, Intent intent) throws JSONException {
        Uri uri = intent.getData();
        if (uri == null || uri.getPathSegments().size() != 2) return;
        String target = uri.getPathSegments().get(0), token = uri.getLastPathSegment();
        JSONObject active = object(c, "active"), eligible = object(c, "eligible");
        JSONObject record = active.optJSONObject(target);
        if (record == null || !eligible.has(target) || !token.equals(record.optString("token"))) return;
        long now = System.currentTimeMillis();
        SharedPreferences.Editor edit = prefs(c).edit();
        if (DISMISS.equals(intent.getAction())) {
            active.remove(target);
            commit(edit.putString("active", active.toString()));
            return;
        }
        if (LATER.equals(intent.getAction())) {
            record.remove("token");
            record.put("deferred", true).put("wake", now + SNOOZE);
        } else if (TAKE.equals(intent.getAction())) {
            String date = eligible.getString(target);
            JSONObject state = object(c, "state"), taken = state.getJSONObject("taken");
            if (!taken.has(date)) {
                java.text.SimpleDateFormat iso = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.ROOT);
                iso.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                taken.put(date, new JSONObject().put("at", iso.format(new java.util.Date(now))));
                JSONObject events = object(c, "events");
                events.put(token, new JSONObject().put("target", target).put("date", date).put("at", now).put("token", token));
                edit.putString("state", state.toString()).putString("events", events.toString());
            }
            active.remove(target);
            eligible.remove(target);
            JSONObject delivered = delivered(c);
            dropDelivered(delivered, target);
            edit.putString("delivered", delivered.toString());
        } else return;
        JSONArray queue = items(c), rest = new JSONArray();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.getJSONObject(i);
            if (!target.equals(item.optString("target"))) rest.put(item);
        }
        commit(edit.putString("active", active.toString()).putString("eligible", eligible.toString()).putString("items", rest.toString()));
        manager(c).cancel(target, 1);
        schedule(c);
    }

    private static NotificationManager manager(Context c) { return c.getSystemService(NotificationManager.class); }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = manager(c);
        if (nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Таблетка и месячные", NotificationManager.IMPORTANCE_HIGH));
    }

    static boolean notificationsPermissionAllowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33
            && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = manager(c);
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return false;
        return true;
    }

    static boolean notificationChannelAllowed(Context c) {
        if (Build.VERSION.SDK_INT < 26) return true;
        ensureChannel(c);
        NotificationChannel channel = manager(c).getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static boolean notificationsAllowed(Context c) {
        return notificationsPermissionAllowed(c) && notificationChannelAllowed(c);
    }

    private static PendingIntent action(Context c, String name, String target, String token) {
        Uri uri = new Uri.Builder().scheme("luna").authority("pill").appendPath(target).appendPath(token).build();
        Intent i = new Intent(c, AlarmReceiver.class).setAction(name).setData(uri);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE);
    }

    private static Notification.Builder builder(Context c) {
        return Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
    }

    private static void show(Context c, JSONObject item, String target, String token) throws JSONException {
        NotificationManager nm = manager(c);
        ensureChannel(c);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = R.mipmap.ic_launcher_foreground;
        Notification.Builder b = builder(c).setSmallIcon(icon).setContentIntent(open).setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(builder(c).setSmallIcon(icon).setContentTitle("Луна").setContentText("Новое напоминание").build());
        if (target == null) {
            b.setContentTitle(item.getString("title")).setContentText(item.getString("text"))
                .setStyle(new Notification.BigTextStyle().bigText(item.getString("text")));
            nm.notify(item.getString("id").hashCode(), b.build());
        } else {
            b.setContentTitle("Луна").setContentText("Пора выпить таблетку")
                .setDeleteIntent(action(c, DISMISS, target, token))
                .addAction(0, "✓ Выпила", action(c, TAKE, target, token))
                .addAction(0, "Через 15 мин", action(c, LATER, target, token));
            nm.notify(target, 1, b.build());
        }
    }
}
