package in.leanobs.routine.alarms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONException;

/** Rings a block alarm, handles Dismiss and Snooze, and re-arms alarms after a restart. */
public class AlarmReceiver extends BroadcastReceiver {
    static final String FIRE = "in.leanobs.routine.alarms.FIRE";
    static final String DISMISS = "in.leanobs.routine.alarms.DISMISS";
    static final String SNOOZE = "in.leanobs.routine.alarms.SNOOZE";

    @Override
    public void onReceive(Context c, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        int id = intent.getIntExtra("id", 0);
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        switch (action) {
            case FIRE:
                AlarmStore.forget(c, id);
                AlarmRinger.ring(c, id, title, body);
                break;
            case DISMISS:
                AlarmRinger.stop(c, id);
                break;
            case SNOOZE:
                AlarmRinger.stop(c, id);
                try {
                    AlarmStore.snooze(c, id, title, body);
                } catch (JSONException ignored) {
                    // Nothing to snooze without its details.
                }
                break;
            default:
                // BOOT_COMPLETED, MY_PACKAGE_REPLACED, exact-alarm permission changed.
                AlarmStore.restore(c);
        }
    }
}
