package in.leanobs.routine;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import in.leanobs.routine.alarms.BlockAlarmsPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BlockAlarmsPlugin.class); // the app's own plugin, before the bridge starts
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
