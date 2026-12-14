package in.leanobs.routine.alarms;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Block alarms (RT-73): the alarms the app asked for, kept in shared preferences
 * so they can be armed again after a restart, and armed with AlarmManager.
 * Each alarm is { id, at (epoch ms), title, body, snoozed? }.
 */
final class AlarmStore {
    static final long SNOOZE_MS = 5 * 60_000L;
    private static final String PREFS = "block_alarms";
    private static final String KEY = "alarms";

    private AlarmStore() {}

    /** Replaces the planned alarms. A snooze still to come is kept: the app's plan never includes one. */
    static synchronized void replaceAll(Context c, JSONArray planned) throws JSONException {
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        for (JSONObject a : list(load(c))) {
            cancel(c, a.getInt("id"));
            if (a.optBoolean("snoozed") && a.getLong("at") > now) kept.put(a);
        }
        for (JSONObject a : list(planned)) {
            if (a.getLong("at") > now) kept.put(a);
        }
        for (JSONObject a : list(kept)) arm(c, a);
        save(c, kept);
    }

    /** After a restart, an update or a change to the exact-alarm permission: arm what is still to come. */
    static synchronized void restore(Context c) {
        try {
            JSONArray kept = new JSONArray();
            long now = System.currentTimeMillis();
            for (JSONObject a : list(load(c))) {
                if (a.getLong("at") > now) {
                    arm(c, a);
                    kept.put(a);
                }
            }
            save(c, kept);
        } catch (JSONException e) {
            save(c, new JSONArray());
        }
    }

    /** An alarm that has fired no longer needs restoring. */
    static synchronized void forget(Context c, int id) {
        try {
            JSONArray kept = new JSONArray();
            for (JSONObject a : list(load(c))) if (a.getInt("id") != id) kept.put(a);
            save(c, kept);
        } catch (JSONException e) {
            save(c, new JSONArray());
        }
    }

    /** Ring again in 5 minutes. */
    static synchronized void snooze(Context c, int id, String title, String body) throws JSONException {
        JSONObject a = new JSONObject()
            .put("id", id).put("at", System.currentTimeMillis() + SNOOZE_MS)
            .put("title", title).put("body", body).put("snoozed", true);
        forget(c, id);
        JSONArray all = load(c);
        all.put(a);
        save(c, all);
        arm(c, a);
    }

    private static void arm(Context c, JSONObject a) throws JSONException {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        long at = a.getLong("at");
        PendingIntent fire = fireIntent(c, a.getInt("id"), a.optString("title"), a.optString("body"));
        if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
            // Without "Alarms & reminders" Android may delay it; the Today card asks for it.
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
            return;
        }
        // An alarm clock: exact even in Doze, and shown as the next alarm in the status bar.
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent show = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE);
        am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
    }

    private static void cancel(Context c, int id) {
        c.getSystemService(AlarmManager.class).cancel(fireIntent(c, id, "", ""));
    }

    /** Matched by request code and action, so cancel finds it without the extras. */
    private static PendingIntent fireIntent(Context c, int id, String title, String body) {
        Intent i = new Intent(c, AlarmReceiver.class)
            .setAction(AlarmReceiver.FIRE)
            .putExtra("id", id).putExtra("title", title).putExtra("body", body);
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static JSONArray load(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static void save(Context c, JSONArray all) {
        prefs(c).edit().putString(KEY, all.toString()).apply();
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static java.util.List<JSONObject> list(JSONArray a) throws JSONException {
        java.util.List<JSONObject> out = new java.util.ArrayList<>();
        for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i));
        return out;
    }
}
