package in.leanobs.routine.alarms;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Date;

/** Full-screen alarm over the lock screen: the block, the time, Snooze and Dismiss. */
public class AlarmActivity extends Activity {

    static Intent intent(Context c, int id, String title, String body) {
        return new Intent(c, AlarmActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION)
            .putExtra("id", id).putExtra("title", title).putExtra("body", body);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setShowWhenLocked(true);
        setTurnScreenOn(true);

        int id = getIntent().getIntExtra("id", 0);
        String title = getIntent().getStringExtra("title");
        String body = getIntent().getStringExtra("body");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(32), dp(32), dp(32), dp(32));
        root.setBackgroundColor(Color.rgb(18, 18, 20));

        root.addView(text(DateFormat.getTimeFormat(this).format(new Date()), 64, true));
        root.addView(text(title, 30, true));
        root.addView(text(body, 18, false));

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setPadding(0, dp(48), 0, 0);
        buttons.addView(button("Snooze 5 min", AlarmReceiver.SNOOZE, id, title, body, Color.rgb(60, 60, 64)));
        buttons.addView(button("Dismiss", AlarmReceiver.DISMISS, id, title, body, Color.rgb(196, 69, 16)));
        root.addView(buttons);

        setContentView(root);
    }

    private TextView text(String value, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(value == null ? "" : value);
        t.setTextColor(Color.WHITE);
        t.setTextSize(sp);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(6), 0, dp(6));
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, String action, int id, String title, String body, int color) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(18);
        b.setTextColor(Color.WHITE);
        b.setBackgroundColor(color);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(64), 1f);
        lp.setMargins(dp(8), 0, dp(8), 0);
        b.setLayoutParams(lp);
        b.setOnClickListener(v -> {
            try {
                AlarmRinger.action(this, action, id, title, body).send();
            } catch (PendingIntent.CanceledException ignored) {
                AlarmRinger.stop(this, id);
            }
            finish();
        });
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
