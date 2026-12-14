package in.leanobs.routine.alarms;

import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/**
 * BlockAlarms for data/reminders: schedule replaces every planned alarm, and
 * the full-screen calls report or open "Full screen notifications" (Android 14+).
 */
@CapacitorPlugin(name = "BlockAlarms")
public class BlockAlarmsPlugin extends Plugin {

    @PluginMethod
    public void schedule(PluginCall call) {
        try {
            JSArray alarms = call.getArray("alarms", new JSArray());
            AlarmStore.replaceAll(getContext(), alarms);
            call.resolve();
        } catch (JSONException e) {
            call.reject("Bad alarm list", e);
        }
    }

    @PluginMethod
    public void checkFullScreen(PluginCall call) {
        boolean ok = Build.VERSION.SDK_INT < 34
            || getContext().getSystemService(NotificationManager.class).canUseFullScreenIntent();
        JSObject result = new JSObject();
        result.put("fullScreen", ok ? "granted" : "denied");
        call.resolve(result);
    }

    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 34) {
            Intent i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }
}
