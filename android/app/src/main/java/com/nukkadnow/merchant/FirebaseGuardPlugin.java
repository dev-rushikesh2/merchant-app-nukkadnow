package com.nukkadnow.merchant;

import android.content.Context;
import android.content.res.Resources;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Method;
import java.util.List;

@CapacitorPlugin(name = "FirebaseGuard")
public class FirebaseGuardPlugin extends Plugin {

    @PluginMethod
    public void isFirebaseConfigured(PluginCall call) {
        JSObject result = new JSObject();
        boolean configured = false;
        try {
            Context ctx = getContext();
            if (ctx != null) {
                Resources res = ctx.getResources();
                int appIdRes = res.getIdentifier("google_app_id", "string", ctx.getPackageName());
                if (appIdRes != 0) {
                    String appId = res.getString(appIdRes);
                    if (appId != null && !appId.trim().isEmpty()) {
                        Class<?> firebaseAppCls = Class.forName("com.google.firebase.FirebaseApp");
                        Method getAppsMethod = firebaseAppCls.getMethod("getApps", Context.class);
                        Object appsObj = getAppsMethod.invoke(null, ctx);
                        configured = appsObj instanceof List<?> && !((List<?>) appsObj).isEmpty();
                    }
                }
            }
        } catch (Throwable ignored) {
            configured = false;
        }
        result.put("configured", configured);
        call.resolve(result);
    }
}
