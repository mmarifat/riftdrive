package dev.mmarifat.riftdrive;

import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.media.MediaMetadata;
import android.media.browse.MediaBrowser;
import android.media.session.MediaController;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

/** What a phone plays over Bluetooth. Head units tell it in different ways, and none of these needs a permission. */
final class PhoneSong {

    interface Listener {
        void onSong();

        void onPlaying(boolean isPlaying);
    }

    static final Pattern BLUETOOTH_APP = Pattern.compile("bluetooth|\\bbt|btmusic", Pattern.CASE_INSENSITIVE);

    /** The Bluetooth app on AutoChips head units, such as the 8227L, announces the song and whether it plays. */
    private static final String AUTOCHIPS = "com.autochips.bluetooth.avrcpct.AvrcpCtPlayerUtility.action.";
    private static final Pattern TITLE = Pattern.compile("(?:(?<!sub|album|album_)title|(?:song|track|music)_?name)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern ARTIST = Pattern.compile("(?:(?<!album|album_)artist|singer)(?:_?name)?$", Pattern.CASE_INSENSITIVE);
    private static final String BROWSER = "android.media.browse.MediaBrowserService";

    String title;
    String artist;
    boolean isPlaying;
    /** Android 7 and later, and some makers' apps, offer the phone's music like that of any other player. */
    MediaController session;

    private final Context context;
    private final Listener listener;
    private MediaBrowser browser;
    private boolean isListening;
    private boolean hasLooked;
    private int messages;
    /** What this device's Bluetooth apps may announce, and the announcements that came: names and labels, never contents. */
    private Set<String> names = new TreeSet<>();
    private final Set<String> heard = new LinkedHashSet<>();

    PhoneSong(Context context, Listener listener) {
        this.context = context;
        this.listener = listener;
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context ignored, Intent intent) {
            messages++;
            Map<String, Object> extras = new HashMap<>();
            try {
                Bundle bundle = intent.getExtras();
                if (bundle != null) for (String key : bundle.keySet()) extras.put(key, bundle.get(key));
            } catch (RuntimeException error) {
                note(intent.getAction() + " (not readable)");
                return;
            }
            note(intent.getAction() + " " + new TreeSet<>(extras.keySet()));
            read(extras);
        }
    };

    void read(Map<String, Object> extras) {
        String before = title + "\n" + artist + "\n" + isPlaying;
        for (Map.Entry<String, Object> extra : extras.entrySet()) {
            String key = extra.getKey();
            Object value = extra.getValue();
            if (value instanceof MediaMetadata) {
                MediaMetadata track = (MediaMetadata) value;
                title = words(track.getText(MediaMetadata.METADATA_KEY_TITLE));
                artist = words(track.getText(MediaMetadata.METADATA_KEY_ARTIST));
            } else if (TITLE.matcher(key).find() && isText(value)) title = words(value);
            else if (ARTIST.matcher(key).find() && isText(value)) artist = words(value);
            else if (key.endsWith("PLAYBACK_STATUS") && value instanceof Number) {
                boolean plays = ((Number) value).intValue() == 1;
                if (plays == isPlaying) continue;
                isPlaying = plays;
                listener.onPlaying(plays);
            }
        }
        // Some apps repeat themselves every second.
        if (!before.equals(title + "\n" + artist + "\n" + isPlaying)) listener.onSong();
    }

    private static boolean isText(Object value) {
        return value == null || value instanceof CharSequence;
    }

    private void note(String line) {
        if (heard.size() < 12) heard.add(line);
    }

    private static String words(Object value) {
        String text = value instanceof CharSequence ? value.toString().trim() : "";
        return text.isEmpty() || text.equalsIgnoreCase("Not Provided") || text.equalsIgnoreCase("unknown") ? null : text;
    }

    void start() {
        if (!isListening) {
            IntentFilter filter = new IntentFilter(AUTOCHIPS + "ACTION_MEDIA_DATA_UPDATE");
            filter.addAction(AUTOCHIPS + "ACTION_PLAYBACK_DATA_UPDATE");
            ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED);
            isListening = true;
        }
        look();
        ComponentName service = browser == null ? service() : null;
        if (service == null) return;
        browser = new MediaBrowser(context, service, new MediaBrowser.ConnectionCallback() {
            @Override
            public void onConnected() {
                if (browser == null) return;
                session = new MediaController(context, browser.getSessionToken());
                listener.onSong();
            }

            @Override
            public void onConnectionSuspended() {
                session = null;
                listener.onSong();
            }
        }, null);
        try {
            browser.connect();
        } catch (RuntimeException error) {
            browser = null;
        }
    }

    /** Reading the Bluetooth apps takes a few seconds on a slow head unit, so it happens once and beside everything else. */
    private void look() {
        if (hasLooked || Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return;
        hasLooked = true;
        Handler main = new Handler(Looper.getMainLooper());
        Thread reader = new Thread(() -> {
            Set<String> found = new TreeSet<>();
            for (PackageInfo each : context.getPackageManager().getInstalledPackages(0)) {
                boolean isBuiltIn = (each.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                if (isBuiltIn && BLUETOOTH_APP.matcher(each.packageName).find()) Announcements.find(each.applicationInfo, found);
            }
            main.post(() -> listenFor(found));
        }, "bluetooth-apps");
        reader.setPriority(Thread.MIN_PRIORITY);
        reader.start();
    }

    private void listenFor(Set<String> found) {
        names = found;
        if (!isListening || found.isEmpty()) return;
        IntentFilter filter = new IntentFilter();
        for (String name : found) if (!name.startsWith(AUTOCHIPS + "ACTION_")) filter.addAction(name);
        if (filter.countActions() > 0) ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED);
    }

    /** Only what came with the device counts. Any other app could call itself Bluetooth. */
    private ComponentName service() {
        for (ResolveInfo found : context.getPackageManager().queryIntentServices(new Intent(BROWSER), 0)) {
            ApplicationInfo app = found.serviceInfo.applicationInfo;
            if ((app.flags & ApplicationInfo.FLAG_SYSTEM) == 0 || !BLUETOOTH_APP.matcher(app.packageName).find()) continue;
            return new ComponentName(app.packageName, found.serviceInfo.name);
        }
        return null;
    }

    void stop() {
        if (isListening) context.unregisterReceiver(receiver);
        isListening = false;
        if (browser != null) browser.disconnect();
        browser = null;
        session = null;
    }

    /** For finding out why a head unit shows no names. Says nothing about the phone or its music. */
    String details() {
        StringBuilder apps = new StringBuilder();
        for (PackageInfo each : context.getPackageManager().getInstalledPackages(0)) {
            if (BLUETOOTH_APP.matcher(each.packageName).find()) apps.append("\n").append(each.packageName).append(" ").append(each.versionName);
        }
        ComponentName service = service();
        return "Android " + Build.VERSION.RELEASE + " (" + Build.VERSION.SDK_INT + "), " + Build.MODEL + ", " + Build.ID +
            "\nBluetooth apps:" + (apps.length() == 0 ? " none" : apps) +
            "\nMusic service: " + (service == null ? "none" : service.flattenToShortString() + (session == null ? ", no answer" : ", connected")) +
            "\nSong messages: " + messages + lines(heard, 6) +
            "\nCould announce: " + (names.isEmpty() ? "nothing found" : names.size() + lines(names, 14));
    }

    private static String lines(Set<String> all, int most) {
        StringBuilder text = new StringBuilder();
        int count = 0;
        // Dotted names first: most announcements have one, while names in capitals are often something else.
        for (boolean isDotted : new boolean[] { true, false }) {
            for (String each : all) if (each.contains(".") == isDotted && count++ < most) text.append("\n  ").append(each);
        }
        return text.toString();
    }
}
