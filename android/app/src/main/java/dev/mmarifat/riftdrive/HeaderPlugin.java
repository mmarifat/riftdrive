package dev.mmarifat.riftdrive;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Gives Android's own bars the colour of the app, which are black otherwise, and can put the top one away. */
@CapacitorPlugin(name = "Header")
public class HeaderPlugin extends Plugin {

    private Integer color;
    private boolean isLight;
    private boolean isHidden;

    @PluginMethod
    public void paint(PluginCall call) {
        final int wanted;
        try {
            wanted = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException error) {
            call.reject("That is not a colour.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            color = wanted;
            isLight = Boolean.TRUE.equals(call.getBoolean("isLight", false));
            isHidden = Boolean.TRUE.equals(call.getBoolean("isHidden", false));
            apply();
            call.resolve();
        });
    }

    @SuppressWarnings("deprecation") // From Android 15 the page itself reaches behind the bars, and these calls do nothing.
    private void apply() {
        if (color == null) return;
        Window window = getActivity().getWindow();
        View whole = window.getDecorView();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        // Capacitor keeps the sizes of the bars from the window, so the window's own background can be what shows there.
        whole.setBackgroundColor(color);
        window.setStatusBarColor(color);
        // Before Android 8 the buttons at the bottom are always white.
        window.setNavigationBarColor(isLight && Build.VERSION.SDK_INT < Build.VERSION_CODES.O ? Color.BLACK : color);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, whole);
        bars.setAppearanceLightStatusBars(isLight);
        bars.setAppearanceLightNavigationBars(isLight);
        if (isHidden) {
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsetsCompat.Type.statusBars());
        } else {
            bars.show(WindowInsetsCompat.Type.statusBars());
        }
    }

    @Override
    protected void handleOnResume() {
        apply();
    }

    /** Capacitor paints the window again when this happens, so this waits for it. */
    @Override
    protected void handleOnConfigurationChanged(Configuration changed) {
        getActivity().getWindow().getDecorView().post(this::apply);
    }
}
