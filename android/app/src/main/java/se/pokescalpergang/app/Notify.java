package se.pokescalpergang.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

/** Lokala Android-notiser. Ingen FCM/Blaze: bakgrundsjobbet (PollJobService)
 *  hämtar samma datafiler som sidan och visar notiser direkt på enheten,
 *  så de kommer även när appen är stängd. */
final class Notify {
    static final String CHANNEL_ID = "pokescalpergang";
    private Notify() {}

    static boolean permitted(Context ctx) {
        return Build.VERSION.SDK_INT < 33
            || ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    static void ensureChannel(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID, "PokéScalperGang", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Följer som slutar snart, favoritträffar, prislarm och nya fynd");
        nm.createNotificationChannel(ch);
    }

    static void show(Context ctx, String key, String title, String body, String url) {
        if (!permitted(ctx)) return;
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (url != null && !url.isEmpty()) open.putExtra("url", url);
        PendingIntent pi = PendingIntent.getActivity(ctx, key.hashCode(), open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build();
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(key.hashCode(), n);
    }
}
