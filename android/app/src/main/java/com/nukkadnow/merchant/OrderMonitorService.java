package com.nukkadnow.merchant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class OrderMonitorService extends Service {
    public static final String PREFS_NAME = "NukkadMerchantMonitor";
    public static final String CHANNEL_MONITOR_ID = "nukkadnow_order_monitor_status";
    public static final String CHANNEL_ORDERS_ID = "nukkadnow_orders_high_priority";
    private static final int FOREGROUND_NOTIF_ID = 4401;

    private ScheduledExecutorService scheduler;
    private MediaPlayer activePlayer;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String shopName = prefs.getString("shopName", "NukkadNow Merchant");

        Notification persistent = new NotificationCompat.Builder(this, CHANNEL_MONITOR_ID)
                .setSmallIcon(R.drawable.ic_stat_nukkadnow)
                .setColor(0xFFEA580C)
                .setContentTitle(shopName + " • Online")
                .setContentText("Listening for incoming customer orders")
                .setOngoing(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(buildMainIntent())
                .build();

        startForeground(FOREGROUND_NOTIF_ID, persistent);

        if (scheduler == null || scheduler.isShutdown()) {
            scheduler = Executors.newSingleThreadScheduledExecutor();
            scheduler.scheduleWithFixedDelay(this::pollOrdersSafely, 4, 12, TimeUnit.SECONDS);
        }

        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        if (activePlayer != null) {
            try { activePlayer.release(); } catch (Throwable ignored) {}
            activePlayer = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private PendingIntent buildMainIntent() {
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getActivity(this, 100, launch, flags);
    }

    private void ensureNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel monitorCh = new NotificationChannel(
                CHANNEL_MONITOR_ID,
                "Order Listener Service",
                NotificationManager.IMPORTANCE_LOW
        );
        monitorCh.setDescription("Keeps shop open to receive instant customer order alerts");
        monitorCh.setSound(null, null);
        nm.createNotificationChannel(monitorCh);

        Uri soundUri = Uri.parse(
                ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/" + R.raw.order_received
        );
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

        NotificationChannel ordersCh = new NotificationChannel(
                CHANNEL_ORDERS_ID,
                "Incoming Customer Orders",
                NotificationManager.IMPORTANCE_HIGH
        );
        ordersCh.setDescription("High-priority sound alerts for new customer orders");
        ordersCh.enableVibration(true);
        ordersCh.setVibrationPattern(new long[]{0, 350, 150, 450});
        ordersCh.setSound(soundUri, attrs);
        ordersCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ordersCh);
    }

    private void pollOrdersSafely() {
        HttpURLConnection conn = null;
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String apiBaseUrl = prefs.getString("apiBaseUrl", "https://api.nukkadnow.rushi.cloud/api/v1");
            String jwt = prefs.getString("jwt", "");
            String tenantId = prefs.getString("tenantId", "");
            if (jwt.isEmpty() || tenantId.isEmpty()) return;

            String endpoint = apiBaseUrl.replaceAll("/+$", "") + "/merchant/orders?limit=15";
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(7000);
            conn.setReadTimeout(7000);
            conn.setRequestProperty("Authorization", "Bearer " + jwt);
            conn.setRequestProperty("x-tenant-id", tenantId);
            conn.setRequestProperty("Accept", "application/json");

            if (conn.getResponseCode() != 200) return;

            BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) sb.append(line);
            reader.close();

            JSONObject json = new JSONObject(sb.toString());
            JSONArray orders = json.optJSONArray("liveOrders");
            if (orders == null) orders = json.optJSONArray("data");
            if (orders == null) return;

            boolean seeded = prefs.getBoolean("seeded", false);
            Set<String> seen = new HashSet<>(prefs.getStringSet("seenOrderIds", new HashSet<>()));
            JSONObject firstNewOrder = null;

            for (int i = 0; i < orders.length(); i++) {
                JSONObject o = orders.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", o.optString("orderNumber", ""));
                if (id.isEmpty()) continue;

                String st = o.optString("status", "").toUpperCase();
                boolean isIncoming = "CONFIRMED".equals(st) || "NEW".equals(st) || "PLACED".equals(st) || "PENDING".equals(st);
                if (!seen.contains(id)) {
                    seen.add(id);
                    if (seeded && firstNewOrder == null && isIncoming) {
                        firstNewOrder = o;
                    }
                }
            }

            prefs.edit()
                    .putBoolean("seeded", true)
                    .putStringSet("seenOrderIds", seen)
                    .apply();

            if (firstNewOrder != null) {
                triggerOrderAlert(firstNewOrder);
            }
        } catch (Throwable ignored) {
            // Resilient background retry on next cycle
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void triggerOrderAlert(JSONObject order) {
        String orderNum = order.optString("orderNumber", order.optString("id", ""));
        int amount = order.optInt("totalAmount", Math.round(order.optInt("totalAmountPaise", 0) / 100f));
        String title = orderNum.isEmpty() ? "New Order Received!" : "New Order #" + orderNum + " Received!";
        String body = amount > 0
                ? "Order amount ₹" + amount + " — Tap to open Order Inbox and accept."
                : "Open Order Inbox to review items and confirm prep time.";

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            Uri soundUri = Uri.parse(
                    ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/" + R.raw.order_received
            );
            Notification alert = new NotificationCompat.Builder(this, CHANNEL_ORDERS_ID)
                    .setSmallIcon(R.drawable.ic_stat_nukkadnow)
                    .setColor(0xFFEA580C)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setSound(soundUri)
                    .setVibrate(new long[]{0, 350, 150, 450})
                    .setContentIntent(buildMainIntent())
                    .build();
            nm.notify((int) (System.currentTimeMillis() % 100000), alert);
        }

        playRawOrderSound();
    }

    private void playRawOrderSound() {
        try {
            if (activePlayer != null) {
                try { activePlayer.release(); } catch (Throwable ignored) {}
                activePlayer = null;
            }
            activePlayer = MediaPlayer.create(this, R.raw.order_received);
            if (activePlayer != null) {
                activePlayer.setAudioAttributes(
                        new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                );
                activePlayer.setOnCompletionListener(mp -> {
                    try { mp.release(); } catch (Throwable ignored) {}
                });
                activePlayer.start();
            }
        } catch (Throwable ignored) {}
    }
}
