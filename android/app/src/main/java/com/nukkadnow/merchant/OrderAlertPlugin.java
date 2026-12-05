package com.nukkadnow.merchant;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "OrderAlert")
public class OrderAlertPlugin extends Plugin {

    @PluginMethod
    public void configureMonitor(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.resolve(new JSObject().put("started", false));
                return;
            }
            String apiBaseUrl = call.getString("apiBaseUrl", "https://api.nukkadnow.rushi.cloud/api/v1");
            String jwt = call.getString("jwt", "");
            String tenantId = call.getString("tenantId", "");
            String shopName = call.getString("shopName", "NukkadNow Merchant");

            if (jwt == null || jwt.isEmpty() || tenantId == null || tenantId.isEmpty()) {
                call.resolve(new JSObject().put("started", false));
                return;
            }

            SharedPreferences prefs = ctx.getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString("apiBaseUrl", apiBaseUrl)
                    .putString("jwt", jwt)
                    .putString("tenantId", tenantId)
                    .putString("shopName", shopName)
                    .apply();

            Intent serviceIntent = new Intent(ctx, OrderMonitorService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(serviceIntent);
            } else {
                ctx.startService(serviceIntent);
            }
            call.resolve(new JSObject().put("started", true));
        } catch (Throwable err) {
            call.resolve(new JSObject().put("started", false));
        }
    }

    @PluginMethod
    public void markOrdersSeen(PluginCall call) {
        try {
            Context ctx = getContext();
            JSArray ids = call.getArray("ids");
            if (ctx != null && ids != null) {
                SharedPreferences prefs = ctx.getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
                Set<String> seen = new HashSet<>(prefs.getStringSet("seenOrderIds", new HashSet<>()));
                for (int i = 0; i < ids.length(); i++) {
                    String id = ids.optString(i, "");
                    if (!id.isEmpty()) seen.add(id);
                }
                prefs.edit().putBoolean("seeded", true).putStringSet("seenOrderIds", seen).apply();
            }
        } catch (Throwable ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void stopMonitor(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx != null) {
                SharedPreferences prefs = ctx.getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().clear().apply();
                ctx.stopService(new Intent(ctx, OrderMonitorService.class));
            }
        } catch (Throwable ignored) {}
        call.resolve();
    }
}
