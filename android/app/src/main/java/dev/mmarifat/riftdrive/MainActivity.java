package dev.mmarifat.riftdrive;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
import java.lang.ref.WeakReference;

public class MainActivity extends BridgeActivity {

    private static final int LARGEST_TEXT = 115;

    /** The open copy of the app. Two at once would fight over the adapter and overwrite each other's records. */
    private static WeakReference<MainActivity> open = new WeakReference<>(null);

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClassicBluetoothPlugin.class);
        registerPlugin(HomeScreenPlugin.class);
        registerPlugin(TonesPlugin.class);
        registerPlugin(HeaderPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void load() {
        if (!isHomeScreen() && HomeScreenPlugin.isDefaultHome(this)) {
            // The app already runs as the home screen, or is about to: go there instead of starting a second one.
            startActivity(HomeScreenPlugin.homeIntent());
            finish();
            return;
        }
        MainActivity other = open.get();
        if (other != null && other != this && !other.isDestroyed()) other.closeSoon();
        open = new WeakReference<>(this);
        super.load();
        // Android enlarges the text inside apps too. Beyond this the figures on the dashboard would run into each other.
        WebSettings text = bridge.getWebView().getSettings();
        text.setTextZoom(Math.min(text.getTextZoom(), LARGEST_TEXT));
    }

    /** Gives the web part a moment to save and to let go of the adapter, which Android does not do for it. */
    private void closeSoon() {
        HomeScreenPlugin plugin = homeScreenPlugin();
        if (plugin != null) plugin.announce("closing");
        new Handler(Looper.getMainLooper()).postDelayed(this::finishAndRemoveTask, plugin == null ? 0 : 1500);
    }

    protected final HomeScreenPlugin homeScreenPlugin() {
        PluginHandle handle = bridge == null ? null : bridge.getPlugin("HomeScreen");
        return handle == null ? null : (HomeScreenPlugin) handle.getInstance();
    }

    protected boolean isHomeScreen() {
        return false;
    }
}
