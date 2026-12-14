package in.leanobs.routine.alarms;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import androidx.core.app.NotificationCompat;

/**
 * The ringing alarm: a high-priority notification on its own channel, with the
 * alarm sound repeating until Dismiss or Snooze (or 10 minutes), and a
 * full-screen screen over the lock screen where Android allows it.
 */
final class AlarmRinger {
    static final String CHANNEL = "block_alarms";
    private static final String TAG = "block-alarm";
    private static final long RING_MS = 10 * 60_000L;

    private AlarmRinger() {}

    static void ring(Context c, int id, String title, String body) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        ensureChannel(nm);
        PendingIntent screen = PendingIntent.getActivity(c, id, AlarmActivity.intent(c, id, title, body),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(screen, true)
            .setContentIntent(screen)
            .setOngoing(true)
            .setTimeoutAfter(RING_MS)
            .addAction(0, "Snooze 5 min", action(c, AlarmReceiver.SNOOZE, id, title, body))
            .addAction(0, "Dismiss", action(c, AlarmReceiver.DISMISS, id, title, body))
            .build();
        n.flags |= Notification.FLAG_INSISTENT; // the sound repeats until it is dismissed
        nm.notify(TAG, id, n);
    }

    static void stop(Context c, int id) {
        c.getSystemService(NotificationManager.class).cancel(TAG, id);
    }

    static PendingIntent action(Context c, String action, int id, String title, String body) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(action)
            .putExtra("id", id).putExtra("title", title).putExtra("body", body);
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void ensureChannel(NotificationManager nm) {
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Block alarms", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Blocks set to ring as an alarm");
        ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] {0, 800, 600, 800});
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }
}
