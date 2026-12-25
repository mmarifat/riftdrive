package dev.mmarifat.riftdrive;

import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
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
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Pattern;

/** What a phone plays over Bluetooth. Head units tell it in different ways, and none of these needs a permission. */
final class PhoneSong {

    interface Listener {
        void onSong();

        void onPlaying(boolean isPlaying);
    }

    static final Pattern BLUETOOTH_APP = Pattern.compile("bluetooth|\\bbt|btmusic|gocsdk", Pattern.CASE_INSENSITIVE);
    /** What the app is called on screen, in English or Chinese, when its package has a name of another kind. */
    static final Pattern BLUETOOTH_LABEL = Pattern.compile("\\b(?:bluetooth|bt)\\b|\u84dd\u7259", Pattern.CASE_INSENSITIVE);
    private static final Pattern PLACEHOLDER = Pattern.compile("<?(?:not provided|unknown(?: (?:title|artist|song|track))?|null|n/?a)>?", Pattern.CASE_INSENSITIVE);
    private static final int RETRY_MS = 30_000;

    /** The Bluetooth app on AutoChips head units, such as the 8227L, announces the song and whether it plays. */
    private static final String AUTOCHIPS = "com.autochips.bluetooth.avrcpct.AvrcpCtPlayerUtility.action.";
    private static final Pattern TITLE = Pattern.compile("(?:(?<!sub|album|album_)title|(?:song|track|music)_?name|^song)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern ARTIST = Pattern.compile("(?:(?<!album|album_)artist|singer|performer)(?:_?name)?$", Pattern.CASE_INSENSITIVE);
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
    private boolean hasFailed;
    private long failedAt;
    private int messages;
    /** The Bluetooth apps that came with this device, with their versions. */
    private Map<String, String> apps = Collections.emptyMap();
    /** What this device's Bluetooth apps may announce, and the announcements that came: names and labels, never contents. */
    private Set<String> names = Collections.emptySet();
    private Set<String> others = Collections.emptySet();
    private final Set<String> heard = new LinkedHashSet<>();
    private final Set<String> ignored = new LinkedHashSet<>();

    PhoneSong(Context context, Listener listener) {
        this.context = context;
        this.listener = listener;
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context from, Intent intent) {
            Map<String, Object> extras = new HashMap<>();
            try {
                unpack(intent.getExtras(), extras);
            } catch (RuntimeException error) {
                note(heard, intent.getAction() + " (not readable)");
                return;
            }
            String line = intent.getAction() + " " + new TreeSet<>(extras.keySet());
            if (isAboutMusic(intent.getAction(), extras.keySet())) {
                messages++;
                note(heard, line);
                read(extras);
            } else {
                note(ignored, line);
            }
        }
    };

    /** Some apps pack the song into a bundle of its own. */
    private static void unpack(Bundle bundle, Map<String, Object> extras) {
        if (bundle == null) return;
        for (String key : bundle.keySet()) {
            Object value = bundle.get(key);
            if (value instanceof Bundle && value != bundle && extras.size() < 100) unpack((Bundle) value, extras);
            else extras.put(key, value);
        }
    }

    /** A Bluetooth app also announces calls and contacts, which can have a title too. */
    static boolean isAboutMusic(String action, Set<String> labels) {
        if (action != null && Announcements.ABOUT_MUSIC.matcher(action).find()) return true;
        for (String label : labels) if (ARTIST.matcher(label).find() || label.toLowerCase(Locale.ROOT).matches(".*(?:song|music|track|playback).*")) return true;
        return false;
    }

    boolean isBluetooth(String app) {
        return BLUETOOTH_APP.matcher(app).find() || apps.containsKey(app);
    }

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
        return value == null || value instanceof CharSequence || value instanceof byte[];
    }

    private static void note(Set<String> list, String line) {
        if (list.size() < 12) list.add(line);
    }

    /** The text, unless it only says that there is none. */
    static String words(Object value) {
        String text = value instanceof CharSequence ? value.toString() : value instanceof byte[] ? new String((byte[]) value, StandardCharsets.UTF_8) : "";
        text = text.trim();
        return text.isEmpty() || PLACEHOLDER.matcher(text).matches() ? null : text;
    }

    void start() {
        if (!isListening) {
            IntentFilter filter = new IntentFilter(AUTOCHIPS + "ACTION_MEDIA_DATA_UPDATE");
            filter.addAction(AUTOCHIPS + "ACTION_PLAYBACK_DATA_UPDATE");
            ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED);
            isListening = true;
        }
        look();
        connect();
    }

    /** The Bluetooth app may not be ready while the head unit is still starting. */
    void retry() {
        if (hasFailed && SystemClock.elapsedRealtime() - failedAt >= RETRY_MS) connect();
    }

    private void failed() {
        browser = null;
        session = null;
        hasFailed = true;
        failedAt = SystemClock.elapsedRealtime();
    }

    private void connect() {
        ComponentName service = browser == null ? service() : null;
        if (service == null) return;
        hasFailed = false;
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

            @Override
            public void onConnectionFailed() {
                if (browser != null) failed();
            }
        }, null);
        try {
            browser.connect();
        } catch (RuntimeException error) {
            failed();
        }
    }

    /**
     * Reading the Bluetooth apps takes a while on a slow head unit, so it happens beside everything else and only once
     * for each version of this app. A phone may already play by then, and some head units announce a song only once.
     */
    private void look() {
        if (hasLooked) return;
        hasLooked = true;
        SharedPreferences saved = context.getSharedPreferences("song-names", Context.MODE_PRIVATE);
        String now = Build.FINGERPRINT + " " + updatedAt();
        boolean isKnown = now.equals(saved.getString("for", null));
        if (isKnown) listenFor(saved.getStringSet("names", names), saved.getStringSet("others", others));
        Handler main = new Handler(Looper.getMainLooper());
        Thread reader = new Thread(() -> {
            Map<String, String> found = new HashMap<>();
            Set<String> music = new HashSet<>();
            Set<String> rest = new HashSet<>();
            PackageManager all = context.getPackageManager();
            for (PackageInfo each : installed(all)) {
                if ((each.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) == 0) continue;
                if (!BLUETOOTH_APP.matcher(each.packageName).find() && !BLUETOOTH_LABEL.matcher(all.getApplicationLabel(each.applicationInfo)).find()) continue;
                found.put(each.packageName, each.versionName);
                // Later versions of Android offer the song like any other player's, so there is nothing to listen for.
                if (!isKnown && Build.VERSION.SDK_INT < Build.VERSION_CODES.P) Announcements.find(each.applicationInfo, music, rest);
            }
            if (!music.isEmpty() || !rest.isEmpty()) saved.edit().putString("for", now).putStringSet("names", music).putStringSet("others", rest).apply();
            main.post(() -> {
                apps = found;
                if (!isKnown) listenFor(music, rest);
                if (isListening) connect();
                listener.onSong();
            });
        }, "bluetooth-apps");
        reader.setPriority(Thread.MIN_PRIORITY);
        reader.start();
    }

    private static List<PackageInfo> installed(PackageManager all) {
        try {
            return all.getInstalledPackages(0);
        } catch (RuntimeException error) {
            return Collections.emptyList(); // Android was too busy to answer
        }
    }

    private long updatedAt() {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).lastUpdateTime;
        } catch (PackageManager.NameNotFoundException error) {
            return 0;
        }
    }

    private void listenFor(Set<String> music, Set<String> rest) {
        names = music;
        others = rest;
        if (!isListening) return;
        IntentFilter filter = new IntentFilter();
        for (Set<String> each : Arrays.asList(music, rest)) {
            for (String name : each) if (!name.startsWith(AUTOCHIPS + "ACTION_")) filter.addAction(name);
        }
        if (filter.countActions() > 0) ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED);
    }

    /** Only what came with the device counts. Any other app could call itself Bluetooth. */
    private ComponentName service() {
        for (ResolveInfo found : context.getPackageManager().queryIntentServices(new Intent(BROWSER), 0)) {
            ApplicationInfo app = found.serviceInfo.applicationInfo;
            if ((app.flags & ApplicationInfo.FLAG_SYSTEM) == 0 || !isBluetooth(app.packageName)) continue;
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
        hasFailed = false;
    }

    /** For finding out why a head unit shows no names. Says nothing about the phone or its music. */
    String details() {
        StringBuilder known = new StringBuilder();
        for (Map.Entry<String, String> app : new TreeMap<>(apps).entrySet()) known.append("\n  ").append(app.getKey()).append(" ").append(app.getValue());
        ComponentName service = service();
        return "Android " + Build.VERSION.RELEASE + " (" + Build.VERSION.SDK_INT + "), " + Build.MODEL + ", " + Build.ID +
            "\nBluetooth apps:" + (apps.isEmpty() ? " none found yet" : known) +
            "\nMusic service: " + (service == null ? "none" : service.flattenToShortString() + (session == null ? ", no answer" : ", connected")) +
            "\nSong messages: " + messages + lines(heard, 6) +
            "\nOther messages: " + ignored.size() + lines(ignored, 6) +
            "\nCould announce: " + names.size() + " about music, " + others.size() + " others" + lines(new TreeSet<>(names), 10) + lines(new TreeSet<>(others), 10);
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
