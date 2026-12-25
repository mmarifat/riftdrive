package dev.mmarifat.riftdrive;

import android.app.Activity;
import android.app.role.RoleManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothProfile;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.format.DateFormat;
import android.util.Base64;
import android.view.KeyEvent;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** What a home screen needs from Android: the installed apps, the music, and being chosen as the home app. */
@CapacitorPlugin(name = "HomeScreen")
public class HomeScreenPlugin extends Plugin {

    private static final int ICON_SIZE = 144;
    private static final int COVER_SIZE = 320;
    private static final int LISTEN_MS = 2000;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    static Intent homeIntent() {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    static boolean isDefaultHome(Context context) {
        ResolveInfo chosen = context.getPackageManager().resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
        return chosen != null && chosen.activityInfo != null && context.getPackageName().equals(chosen.activityInfo.packageName);
    }

    void announce(String event) {
        notifyListeners(event, new JSObject());
    }

    boolean isHeard(String event) {
        return hasListeners(event);
    }

    // Being the home app

    /** Switches the home screen off and brings up the one Android had before. */
    static void stepDown(Context context) {
        Context app = context.getApplicationContext();
        app.getPackageManager()
            .setComponentEnabledSetting(
                new ComponentName(app, HomeActivity.class),
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP
            );
        start(app, homeIntent());
    }

    static boolean openHomeSettings(Context context) {
        return start(context, new Intent(Settings.ACTION_HOME_SETTINGS));
    }

    private ComponentName homeScreen() {
        return new ComponentName(getContext(), HomeActivity.class);
    }

    private void allowHome(boolean on) {
        int state = on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
        getContext().getPackageManager().setComponentEnabledSetting(homeScreen(), state, PackageManager.DONT_KILL_APP);
    }

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(currentState());
    }

    private JSObject currentState() {
        int offered = getContext().getPackageManager().getComponentEnabledSetting(homeScreen());
        JSObject state = new JSObject();
        state.put("isHome", isDefaultHome(getContext()));
        state.put("isOffered", offered == PackageManager.COMPONENT_ENABLED_STATE_ENABLED);
        state.put("canSeeMusic", canSeeMusic());
        state.put("is24Hour", DateFormat.is24HourFormat(getContext()));
        return state;
    }

    /** Asks Android to make this the home app. Android shows its own question, so the owner always decides. */
    @PluginMethod
    public void becomeHome(PluginCall call) {
        allowHome(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            RoleManager roles = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
            if (roles != null && roles.isRoleAvailable(RoleManager.ROLE_HOME) && !roles.isRoleHeld(RoleManager.ROLE_HOME)) {
                try {
                    startActivityForResult(call, roles.createRequestRoleIntent(RoleManager.ROLE_HOME), "afterHomeQuestion");
                    return;
                } catch (ActivityNotFoundException ignored) {
                    // Some head units leave this question out. Their settings may still have it.
                }
            }
        }
        chooseHome(call);
    }

    @ActivityCallback
    private void afterHomeQuestion(PluginCall call, ActivityResult result) {
        if (call == null) return;
        call.resolve(currentState());
        if (isDefaultHome(getContext())) goHome();
    }

    /** Android's own list of home apps, or the Home button's question where a head unit hides that list. */
    @PluginMethod
    public void chooseHome(PluginCall call) {
        call.resolve(currentState());
        if (!openHomeSettings(getContext())) goHome();
    }

    @PluginMethod
    public void leaveHome(PluginCall call) {
        boolean wasHome = isDefaultHome(getContext());
        call.resolve();
        // After the reply is out, because switching the home screen off also closes it.
        main.postDelayed(() -> {
            if (wasHome) stepDown(getContext());
            else allowHome(false);
        }, 300);
    }

    private void goHome() {
        start(homeIntent());
    }

    private boolean start(Intent intent) {
        return start(getContext(), intent);
    }

    private static boolean start(Context context, Intent intent) {
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException error) {
            return false;
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent != null && intent.hasCategory(Intent.CATEGORY_HOME)) announce("home");
    }

    // Apps

    @PluginMethod
    public void apps(PluginCall call) {
        worker.execute(() -> {
            PackageManager packages = getContext().getPackageManager();
            JSArray apps = new JSArray();
            Intent launchable = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            for (ResolveInfo found : packages.queryIntentActivities(launchable, 0)) {
                if (getContext().getPackageName().equals(found.activityInfo.packageName)) continue;
                JSObject app = new JSObject();
                app.put("id", new ComponentName(found.activityInfo.packageName, found.activityInfo.name).flattenToShortString());
                app.put("name", found.loadLabel(packages).toString());
                app.put("isBuiltIn", (found.activityInfo.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0);
                apps.put(app);
            }
            JSObject result = new JSObject();
            result.put("apps", apps);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void icon(PluginCall call) {
        ComponentName app = ComponentName.unflattenFromString(call.getString("id", ""));
        if (app == null) {
            call.reject("That app is not installed.");
            return;
        }
        worker.execute(() -> {
            try {
                Drawable icon = getContext().getPackageManager().getActivityIcon(app);
                Bitmap picture = Bitmap.createBitmap(ICON_SIZE, ICON_SIZE, Bitmap.Config.ARGB_8888);
                icon.setBounds(0, 0, ICON_SIZE, ICON_SIZE);
                icon.draw(new Canvas(picture));
                JSObject result = new JSObject();
                result.put("image", encode(picture, Bitmap.CompressFormat.PNG));
                call.resolve(result);
            } catch (PackageManager.NameNotFoundException | RuntimeException error) {
                call.reject("That app has no icon.");
            }
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        ComponentName app = ComponentName.unflattenFromString(call.getString("id", ""));
        Intent intent = new Intent(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .setComponent(app)
            .addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        if (app != null && start(intent)) call.resolve();
        else call.reject("That app could not be opened. It may have been removed.");
    }

    private static String encode(Bitmap picture, Bitmap.CompressFormat format) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        picture.compress(format, 85, bytes);
        String type = format == Bitmap.CompressFormat.PNG ? "png" : "jpeg";
        return "data:image/" + type + ";base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
    }

    // Music

    private final List<MediaController> players = new ArrayList<>();
    private List<MediaController> found = Collections.emptyList();
    private PhoneSong song;
    private MediaSessionManager sessions;
    private MediaController player;
    private String lastTrack = "";
    private String lastCover;
    private final UnnamedMusic unnamed = new UnnamedMusic();
    /** What the button on screen shows, and so what a press on it means. */
    private boolean isShownPlaying;
    /** The last thing heard had no name, so Play must not wake a player that was silent all along. */
    private boolean isUnnamed;

    /** Some players, and Android without notification access, never report that music started or stopped. */
    private final Runnable listen = new Runnable() {
        @Override
        public void run() {
            unnamed.look(hasUnnamedSound(), SystemClock.elapsedRealtime());
            song.retry();
            tellMusic(false);
            main.postDelayed(this, LISTEN_MS);
        }
    };

    private final MediaSessionManager.OnActiveSessionsChangedListener onPlayers = this::follow;
    private final MediaController.Callback onPlayer = new MediaController.Callback() {
        @Override
        public void onPlaybackStateChanged(PlaybackState state) {
            tellMusic(false);
        }

        @Override
        public void onMetadataChanged(MediaMetadata metadata) {
            tellMusic(false);
        }

        @Override
        public void onSessionDestroyed() {
            tellMusic(false);
        }
    };

    private boolean canSeeMusic() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    private void watchMusic() {
        if (sessions != null || !canSeeMusic()) return;
        MediaSessionManager manager = (MediaSessionManager) getContext().getSystemService(Context.MEDIA_SESSION_SERVICE);
        ComponentName access = new ComponentName(getContext(), MusicAccess.class);
        try {
            manager.addOnActiveSessionsChangedListener(onPlayers, access, main);
            sessions = manager;
            follow(manager.getActiveSessions(access));
        } catch (SecurityException error) {
            // Access was taken back a moment ago.
            stopMusic();
        }
    }

    private void stopMusic() {
        if (sessions != null) sessions.removeOnActiveSessionsChangedListener(onPlayers);
        sessions = null;
        found = Collections.emptyList();
        forget();
    }

    private void forget() {
        for (MediaController old : players) old.unregisterCallback(onPlayer);
        players.clear();
        player = null;
    }

    private void follow(List<MediaController> found) {
        this.found = found == null ? Collections.emptyList() : found;
        gather();
    }

    private void gather() {
        forget();
        players.addAll(found);
        if (song.session != null) players.add(song.session);
        for (MediaController each : players) each.registerCallback(onPlayer, main);
        tellMusic(false);
    }

    private static boolean isPlaying(MediaController each) {
        PlaybackState state = each.getPlaybackState();
        return state != null && (state.getState() == PlaybackState.STATE_PLAYING || state.getState() == PlaybackState.STATE_BUFFERING);
    }

    private boolean isAnyPlaying() {
        for (MediaController each : players) if (isPlaying(each)) return true;
        return false;
    }

    /** Android lists the most recent player first, but what is playing matters more, even if it has no name. */
    private MediaController pickPlayer() {
        for (MediaController each : players) {
            if (!isPlaying(each)) continue;
            isUnnamed = false;
            return each;
        }
        if (unnamed.isPlaying()) isUnnamed = true;
        if (isUnnamed) return null;
        for (MediaController each : players) if (each.getMetadata() != null) return each;
        return null;
    }

    private void tellMusic(boolean always) {
        player = pickPlayer();
        MediaMetadata track = player == null ? null : player.getMetadata();
        boolean playing = player == null ? unnamed.isPlaying() : isPlaying(player);
        isShownPlaying = playing;
        boolean fromPhone = player == null && (hasPhone() || song.isPlaying);
        boolean isPhoneMusic = fromPhone || isPhones(player) || (song.isPlaying && title(track) == null);
        if (isPhoneMusic && song.title == null && title(track) == null) track = phoneTrack(track);
        String title = title(track);
        String artist = text(track, MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_ALBUM_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE);
        String owner = player == null ? null : player.getPackageName();
        Bitmap cover = track == null ? null : cover(track);
        // Players repeat themselves every second, so only pass on what changed.
        // Android hands out a new copy of the cover each time, so the picture itself cannot be compared.
        String album = text(track, MediaMetadata.METADATA_KEY_ALBUM);
        String size = cover == null ? "" : cover.getWidth() + "x" + cover.getHeight();
        if (title == null && isPhoneMusic) {
            title = song.title;
            artist = song.artist;
        }
        String now = playing + "\n" + isPhoneMusic + "\n" + title + "\n" + artist + "\n" + album + "\n" + owner + "\n" + size;
        if (!always && now.equals(lastTrack)) return;
        if (!now.equals(lastTrack)) lastCover = cover == null ? null : encode(shrink(cover), Bitmap.CompressFormat.JPEG);
        lastTrack = now;
        JSObject music = new JSObject();
        music.put("playing", playing);
        music.put("title", title);
        music.put("artist", artist);
        music.put("owner", owner);
        music.put("fromPhone", isPhoneMusic);
        music.put("image", lastCover);
        notifyListeners("music", music);
    }

    /** Some Bluetooth apps give the song but never say that it plays, so they are not picked as the player. */
    private MediaMetadata phoneTrack(MediaMetadata otherwise) {
        for (MediaController each : players) if (isPhones(each) && title(each.getMetadata()) != null) return each.getMetadata();
        return otherwise;
    }

    private static String title(MediaMetadata track) {
        return text(track, MediaMetadata.METADATA_KEY_DISPLAY_TITLE, MediaMetadata.METADATA_KEY_TITLE);
    }

    private static String text(MediaMetadata track, String... keys) {
        if (track == null) return null;
        for (String key : keys) {
            String value = PhoneSong.words(track.getText(key));
            if (value != null) return value;
        }
        return null;
    }

    private static Bitmap cover(MediaMetadata track) {
        for (String key : new String[] { MediaMetadata.METADATA_KEY_ALBUM_ART, MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON }) {
            Bitmap picture = track.getBitmap(key);
            if (picture != null && !picture.isRecycled()) return picture;
        }
        return null;
    }

    private static Bitmap shrink(Bitmap picture) {
        int longest = Math.max(picture.getWidth(), picture.getHeight());
        if (longest <= COVER_SIZE) return picture;
        float scale = (float) COVER_SIZE / longest;
        return Bitmap.createScaledBitmap(picture, Math.max(1, Math.round(picture.getWidth() * scale)), Math.max(1, Math.round(picture.getHeight() * scale)), true);
    }

    private AudioManager audio() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    private boolean hasUnnamedSound() {
        return !isAnyPlaying() && audio().isMusicActive();
    }

    @PluginMethod
    public void music(PluginCall call) {
        call.resolve();
        main.post(() -> {
            watchMusic();
            watchPhone();
            song.start();
            main.removeCallbacks(listen);
            listen.run();
            tellMusic(true);
        });
    }

    // Music from a phone. Android 5 to 8 can press the buttons of a phone that plays through them, as a car stereo does,
    // but keep that out of the public documentation. The numbers are from the source of Android 6.

    private static final int A2DP_SINK = 11;
    private static final int AVRCP_CONTROLLER = 12;
    private static final int PRESS = 0;
    private static final int RELEASE = 1;

    private BluetoothProfile remote;

    private final BluetoothProfile.ServiceListener onRemote = new BluetoothProfile.ServiceListener() {
        @Override
        public void onServiceConnected(int profile, BluetoothProfile proxy) {
            remote = proxy;
        }

        @Override
        public void onServiceDisconnected(int profile) {
            remote = null;
        }
    };

    private void watchPhone() {
        BluetoothAdapter bluetooth = BluetoothAdapter.getDefaultAdapter();
        if (remote != null || bluetooth == null || Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return;
        try {
            bluetooth.getProfileProxy(getContext(), onRemote, AVRCP_CONTROLLER);
        } catch (RuntimeException error) {
            // This head unit has its own way of playing from a phone.
        }
    }

    /** The head unit is back from standby, perhaps with a map in front of this app. */
    private final BroadcastReceiver wakes = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            announce("resumed");
        }
    };

    @Override
    public void load() {
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_POWER_CONNECTED);
        getContext().registerReceiver(wakes, filter); // only Android itself can send these two
        song = new PhoneSong(getContext(), new PhoneSong.Listener() {
            @Override
            public void onSong() {
                gather();
            }

            @Override
            public void onPlaying(boolean isPlaying) {
                if (isPlaying) unnamed.played(SystemClock.elapsedRealtime());
                else unnamed.paused(SystemClock.elapsedRealtime());
            }
        });
    }

    /** The Bluetooth app itself, which only passes on what the phone plays. */
    private boolean isPhones(MediaController each) {
        return each != null && song.isBluetooth(each.getPackageName());
    }

    @PluginMethod
    public void musicDetails(PluginCall call) {
        main.post(() -> {
            StringBuilder names = new StringBuilder();
            for (MediaController each : players) {
                names.append("\n  ").append(each.getPackageName()).append(isPlaying(each) ? ", playing" : ", not playing").append(title(each.getMetadata()) == null ? ", no name" : ", has a name");
            }
            JSObject result = new JSObject();
            result.put("text", song.details() + "\nRemote control: " + (phone() != null ? "yes" : hasPhone() ? "phone only" : "no") + "\nPlayers:" + (names.length() == 0 ? " none" : names));
            call.resolve(result);
        });
    }

    private BluetoothDevice phone() {
        try {
            List<BluetoothDevice> phones = remote == null ? null : remote.getConnectedDevices();
            return phones == null || phones.isEmpty() ? null : phones.get(0);
        } catch (RuntimeException error) {
            return null;
        }
    }

    /** A phone is connected that can play through this device. */
    private boolean hasPhone() {
        if (phone() != null) return true;
        BluetoothAdapter bluetooth = BluetoothAdapter.getDefaultAdapter();
        try {
            return bluetooth != null && bluetooth.getProfileConnectionState(A2DP_SINK) == BluetoothProfile.STATE_CONNECTED;
        } catch (RuntimeException error) {
            return false; // newer versions of Android ask for a permission first
        }
    }

    /** Presses a button on the phone. False if this device cannot. */
    private boolean tellPhone(String action) {
        boolean isPlaying = isShownPlaying;
        BluetoothDevice phone = phone();
        if (phone != null) {
            int button = action.equals("next") ? 0x4B : action.equals("previous") ? 0x4C : isPlaying ? 0x46 : 0x44;
            try {
                Method send = remote.getClass().getMethod("sendPassThroughCmd", BluetoothDevice.class, int.class, int.class);
                send.invoke(remote, phone, button, PRESS);
                send.invoke(remote, phone, button, RELEASE);
                return true;
            } catch (ReflectiveOperationException | RuntimeException error) {
                // Try the head unit's own Bluetooth app.
            }
        }
        if (!hasPhone()) return false;
        int key = action.equals("toggle") ? (isPlaying ? KeyEvent.KEYCODE_MEDIA_PAUSE : KeyEvent.KEYCODE_MEDIA_PLAY) : keyFor(action);
        boolean isSent = false;
        for (ResolveInfo found : getContext().getPackageManager().queryBroadcastReceivers(new Intent(Intent.ACTION_MEDIA_BUTTON), 0)) {
            String owner = found.activityInfo.packageName;
            if (!song.isBluetooth(owner)) continue;
            for (int way : new int[] { KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP }) {
                Intent press = new Intent(Intent.ACTION_MEDIA_BUTTON)
                    .setComponent(new ComponentName(owner, found.activityInfo.name))
                    .putExtra(Intent.EXTRA_KEY_EVENT, new KeyEvent(way, key));
                try {
                    getContext().sendBroadcast(press);
                    isSent = true;
                } catch (SecurityException error) {
                    break; // not open to other apps
                }
            }
        }
        return isSent;
    }

    private static int keyFor(String action) {
        if (action.equals("next")) return KeyEvent.KEYCODE_MEDIA_NEXT;
        return action.equals("previous") ? KeyEvent.KEYCODE_MEDIA_PREVIOUS : KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
    }

    /** Works like the buttons on a headset, so it needs no permission. Android decides which app gets it. */
    private void pressKey(String action) {
        audio().dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyFor(action)));
        audio().dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyFor(action)));
    }

    /** Without access nothing reports back, so this looks for itself. */
    private void lookAgain() {
        unnamed.settle(hasUnnamedSound());
        tellMusic(true);
    }

    @PluginMethod
    public void control(PluginCall call) {
        String action = call.getString("action", "");
        main.post(() -> {
            // Pressing the phone's own buttons is surer than asking the maker's Bluetooth app to do it.
            boolean usesPlayer = player != null && !(isPhones(player) && phone() != null);
            if (usesPlayer && Objects.equals(action, "toggle")) {
                if (isPlaying(player)) player.getTransportControls().pause();
                else player.getTransportControls().play();
            } else if (usesPlayer && Objects.equals(action, "next")) {
                player.getTransportControls().skipToNext();
            } else if (usesPlayer && Objects.equals(action, "previous")) {
                player.getTransportControls().skipToPrevious();
            } else {
                // The phone first: a key can wake a player on this device, which then takes the sound away from the phone.
                // Android does not tell whose sound it is, so a phone that is connected keeps the buttons.
                if (!tellPhone(action)) {
                    pressKey(action);
                    main.postDelayed(this::lookAgain, 700);
                } else if (Objects.equals(action, "toggle")) {
                    if (isShownPlaying) unnamed.paused(SystemClock.elapsedRealtime());
                    else unnamed.played(SystemClock.elapsedRealtime());
                    tellMusic(true);
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void askMusicAccess(PluginCall call) {
        if (start(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))) call.resolve();
        else call.reject("This head unit has no settings page for this. The buttons still work.");
    }

    @Override
    protected void handleOnResume() {
        if (sessions != null && !canSeeMusic()) {
            stopMusic();
            gather();
        }
        announce("resumed");
    }

    @Override
    protected void handleOnPause() {
        main.removeCallbacks(listen);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(wakes);
        stopMusic();
        song.stop();
        if (remote != null) BluetoothAdapter.getDefaultAdapter().closeProfileProxy(AVRCP_CONTROLLER, remote);
        remote = null;
        main.removeCallbacksAndMessages(null);
        worker.shutdown();
    }
}
