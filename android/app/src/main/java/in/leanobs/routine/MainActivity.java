package in.leanobs.routine;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import in.leanobs.routine.alarms.BlockAlarmsPlugin;
import in.leanobs.routine.calendar.PhoneCalendarPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The app's own plugins, before the bridge starts.
        registerPlugin(BlockAlarmsPlugin.class);
        registerPlugin(PhoneCalendarPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
