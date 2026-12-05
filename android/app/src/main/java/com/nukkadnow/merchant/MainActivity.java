package com.nukkadnow.merchant;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FirebaseGuardPlugin.class);
        registerPlugin(OrderAlertPlugin.class);
        super.onCreate(savedInstanceState);
        applyLightSystemBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        applyLightSystemBars();
    }

    private void applyLightSystemBars() {
        try {
            Window window = getWindow();
            if (window == null) return;

            window.clearFlags(
                    WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                            | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
            );
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

            window.setStatusBarColor(Color.parseColor("#F8F7FC"));
            window.setNavigationBarColor(Color.parseColor("#FFFFFF"));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                window.setNavigationBarDividerColor(Color.parseColor("#EDE9FE"));
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.setStatusBarContrastEnforced(false);
                window.setNavigationBarContrastEnforced(false);
            }

            View decor = window.getDecorView();
            if (decor != null) {
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(true);
                    controller.setAppearanceLightNavigationBars(true);
                }
            }
        } catch (Throwable ignored) {
            // Keep UI boot resilient across custom OEM Android ROMs
        }
    }
}
