package dev.mmarifat.riftdrive;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** A serial link to an OBD adapter over classic Bluetooth. Finds and pairs it too, as many head units only pair phones. */
@CapacitorPlugin(
    name = "ClassicBluetooth",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "search", strings = { Manifest.permission.BLUETOOTH_SCAN }),
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }
        )
    }
)
@SuppressLint("MissingPermission") // every entry point goes through withBluetooth()
public class ClassicBluetoothPlugin extends Plugin {

    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    /** Vgate adapters use the first, some others the second. */
    private static final String[] PINS = { "1234", "0000" };
    /** Android's own search takes about 12 seconds. This ends it on systems that never say it is over. */
    private static final long SEARCH_MS = 25_000;
    private static final long PAIRING_SECONDS = 30;
    /** Some head units never say that an adapter does not answer. */
    private static final long OPENING_SECONDS = 15;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    /** Counts what was asked for. A connection that is no longer the latest wish ends at once. */
    private final AtomicInteger wish = new AtomicInteger();
    private volatile BluetoothSocket socket;
    private volatile BluetoothSocket opening;
    private volatile Search search;
    private volatile boolean isDestroyed;

    private interface Action {
        void run(BluetoothAdapter adapter);
    }

    @PluginMethod
    public void paired(PluginCall call) {
        withBluetooth(call, (adapter) -> {
            JSArray devices = new JSArray();
            for (BluetoothDevice device : adapter.getBondedDevices()) {
                String name = device.getName();
                devices.put(entry(device, name == null || name.isEmpty() ? device.getAddress() : name));
            }
            JSObject result = new JSObject();
            result.put("devices", devices);
            call.resolve(result);
        });
    }

    private static JSObject entry(BluetoothDevice device, String name) {
        JSObject entry = new JSObject();
        entry.put("address", device.getAddress());
        entry.put("name", name);
        return entry;
    }

    /** Announces devices nearby that are not paired yet, and resolves when the search is over. */
    @PluginMethod
    public void search(PluginCall call) {
        String needed = searchPermission();
        if (getPermissionState(needed) != PermissionState.GRANTED) {
            requestPermissionForAlias(needed, call, "afterSearchPermission");
            return;
        }
        withBluetooth(call, (adapter) -> {
            endSearch();
            search = new Search(call, adapter);
            search.begin();
        });
    }

    /** Before Android 12, looking for Bluetooth devices counted as finding out where you are. */
    private static String searchPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "search" : "location";
    }

    @PermissionCallback
    private void afterSearchPermission(PluginCall call) {
        if (getPermissionState(searchPermission()) == PermissionState.GRANTED) {
            search(call);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            call.reject("Allow \"Nearby devices\" for RiftDrive in the Android app settings.");
        } else {
            call.reject("Allow \"Location\" for RiftDrive in the Android app settings. Android needs it to find Bluetooth devices.");
        }
    }

    @PluginMethod
    public void stopSearch(PluginCall call) {
        endSearch();
        call.resolve();
    }

    private void endSearch() {
        Search old = search;
        search = null;
        if (old != null) old.end();
    }

    private final class Search extends BroadcastReceiver {

        private final PluginCall call;
        private final BluetoothAdapter adapter;
        private boolean isOwn;
        private boolean isOver;

        Search(PluginCall call, BluetoothAdapter adapter) {
            this.call = call;
            this.adapter = adapter;
        }

        void begin() {
            IntentFilter filter = new IntentFilter(BluetoothDevice.ACTION_FOUND);
            filter.addAction(BluetoothDevice.ACTION_NAME_CHANGED);
            filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
            getContext().registerReceiver(this, filter);
            // Another app, such as the head unit's own Bluetooth screen, may be searching already. Ours follows then.
            isOwn = !adapter.isDiscovering();
            if (isOwn && !adapter.startDiscovery()) end();
            else new Handler(Looper.getMainLooper()).postDelayed(this::end, SEARCH_MS);
        }

        @Override
        public void onReceive(Context context, Intent intent) {
            if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(intent.getAction())) {
                if (adapter.isDiscovering()) return; // that was an earlier search
                if (!isOwn && adapter.startDiscovery()) isOwn = true;
                else end();
                return;
            }
            BluetoothDevice device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
            if (device == null || device.getBondState() == BluetoothDevice.BOND_BONDED) return;
            if (device.getType() == BluetoothDevice.DEVICE_TYPE_LE) return; // the other search lists these
            String announced = intent.getStringExtra(BluetoothDevice.EXTRA_NAME);
            String name = announced == null ? device.getName() : announced;
            if (name != null && !name.isEmpty()) notifyListeners("found", entry(device, name));
        }

        synchronized void end() {
            if (isOver) return;
            isOver = true;
            getContext().unregisterReceiver(this);
            if (isOwn) adapter.cancelDiscovery();
            call.resolve();
        }
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("address");
        if (address == null || !BluetoothAdapter.checkBluetoothAddress(address)) {
            call.reject("That adapter address is not valid.");
            return;
        }
        withBluetooth(call, (adapter) -> {
            int id = wish.incrementAndGet();
            close(opening); // otherwise this one would wait for the last one to give up
            worker.execute(() -> {
                closeSocket();
                endSearch(); // a search slows a new connection down, or makes it fail
                BluetoothDevice device = adapter.getRemoteDevice(address);
                // Only a tap by the owner may pair. Reconnecting by itself never does, whatever answers to that address.
                boolean mayPair = Boolean.TRUE.equals(call.getBoolean("mayPair", false));
                if (device.getBondState() != BluetoothDevice.BOND_BONDED && !(mayPair && pair(device, id))) {
                    call.reject(
                        "it is not paired. Unplug it for 10 seconds, plug it back in, then pick it again under Setup, Change adapter. If the head unit has its own Bluetooth PIN setting, change that to 1234."
                    );
                    return;
                }
                try {
                    BluetoothSocket opened = open(device, id);
                    socket = opened;
                    if (isDestroyed || id != wish.get()) {
                        // Nobody is waiting for it any more, and nobody else would let go of the adapter.
                        closeSocket();
                        call.reject("it was cancelled.");
                        return;
                    }
                    new Thread(() -> listen(opened), "obd-listener").start();
                    call.resolve();
                } catch (IOException | SecurityException error) {
                    call.reject(
                        "it does not answer. Turn the ignition on, because the adapter sleeps when the engine has been off for a while, and close RiftDrive on other phones. If that does not help, unplug the adapter for 10 seconds."
                    );
                }
            });
        });
    }

    /**
     * Pairs with the adapter the owner tapped and answers its question for a PIN, so no Bluetooth screen is needed.
     * Requests from any other device, and any at another time, are left to Android. True once paired.
     */
    private boolean pair(BluetoothDevice device, int id) {
        for (String pin : PINS) {
            if (device.getBondState() == BluetoothDevice.BOND_BONDED) return true;
            // Without a question the adapter was not there, or it took no PIN. Another one would not help.
            if (isDestroyed || id != wish.get() || !pair(device, pin, id)) break;
        }
        return device.getBondState() == BluetoothDevice.BOND_BONDED;
    }

    /** Waits until pairing has worked or failed. True if the adapter asked for a PIN. */
    private boolean pair(BluetoothDevice device, String pin, int id) {
        CountDownLatch done = new CountDownLatch(1);
        AtomicBoolean wasAsked = new AtomicBoolean();
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!device.equals(intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE))) return;
                if (BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(intent.getAction())) {
                    int state = intent.getIntExtra(BluetoothDevice.EXTRA_BOND_STATE, BluetoothDevice.BOND_BONDING);
                    if (state != BluetoothDevice.BOND_BONDING) done.countDown();
                    return;
                }
                int kind = intent.getIntExtra(BluetoothDevice.EXTRA_PAIRING_VARIANT, -1);
                if (kind != BluetoothDevice.PAIRING_VARIANT_PIN) return; // Android asks the owner
                wasAsked.set(true);
                // Answered here, so Android need not ask as well.
                if (device.setPin(pin.getBytes(StandardCharsets.UTF_8)) && isOrderedBroadcast()) abortBroadcast();
            }
        };
        IntentFilter filter = new IntentFilter(BluetoothDevice.ACTION_PAIRING_REQUEST);
        filter.addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
        filter.setPriority(IntentFilter.SYSTEM_HIGH_PRIORITY);
        getContext().registerReceiver(receiver, filter);
        try {
            if (device.createBond() || device.getBondState() == BluetoothDevice.BOND_BONDING) {
                for (int second = 0; second < PAIRING_SECONDS && id == wish.get(); second++) {
                    if (done.await(1, TimeUnit.SECONDS)) break;
                }
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        } finally {
            getContext().unregisterReceiver(receiver);
        }
        return wasAsked.get();
    }

    /** Head unit Bluetooth stacks differ, so try the proper way first and then the two common fallbacks. */
    private BluetoothSocket open(BluetoothDevice device, int id) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            BluetoothSocket candidate = null;
            Future<?> limit = null;
            try {
                if (attempt == 0) {
                    candidate = device.createRfcommSocketToServiceRecord(SERIAL_PORT);
                } else if (attempt == 1) {
                    candidate = device.createInsecureRfcommSocketToServiceRecord(SERIAL_PORT);
                } else {
                    // For stacks that cannot look up the adapter's channel: these adapters use channel 1.
                    candidate = (BluetoothSocket) device
                        .getClass()
                        .getMethod("createRfcommSocket", int.class)
                        .invoke(device, 1);
                }
                BluetoothSocket tried = candidate;
                opening = tried;
                if (id != wish.get()) throw new IOException("cancelled");
                limit = timer.schedule(() -> close(tried), OPENING_SECONDS, TimeUnit.SECONDS);
                candidate.connect();
                return candidate;
            } catch (IOException error) {
                last = error;
            } catch (ReflectiveOperationException | RuntimeException error) {
                last = new IOException(error);
            } finally {
                opening = null;
                if (limit != null) limit.cancel(false);
            }
            close(candidate);
            if (id != wish.get()) break;
        }
        throw last;
    }

    private void listen(BluetoothSocket source) {
        byte[] buffer = new byte[1024];
        try {
            InputStream input = source.getInputStream();
            int count;
            while ((count = input.read(buffer)) >= 0) {
                if (source != socket) return;
                JSObject event = new JSObject();
                event.put("text", new String(buffer, 0, count, StandardCharsets.ISO_8859_1));
                notifyListeners("data", event);
            }
        } catch (IOException ignored) {
            // falls through to the closed event
        }
        // Closing on purpose clears `socket` first, so only a lost connection is announced.
        if (source == socket) {
            closeSocket();
            notifyListeners("closed", new JSObject());
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        String text = call.getString("text", "");
        worker.execute(() -> {
            BluetoothSocket target = socket;
            if (target == null) {
                call.reject("The adapter is disconnected.");
                return;
            }
            try {
                target.getOutputStream().write(text.getBytes(StandardCharsets.ISO_8859_1));
                call.resolve();
            } catch (IOException error) {
                call.reject("The adapter disconnected.");
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        wish.incrementAndGet();
        close(opening);
        closeSocket();
        call.resolve();
    }

    private void closeSocket() {
        BluetoothSocket old = socket;
        socket = null;
        close(old);
    }

    /** Also ends an attempt to connect that is still waiting. */
    private static void close(BluetoothSocket old) {
        if (old == null) return;
        try {
            old.close();
        } catch (IOException ignored) {
            // nothing left to release
        }
    }

    @Override
    protected void handleOnDestroy() {
        isDestroyed = true;
        wish.incrementAndGet();
        endSearch();
        close(opening);
        closeSocket();
        worker.shutdown();
        timer.shutdown();
    }

    private void withBluetooth(PluginCall call, Action action) {
        // Android 12 and later ask the person; earlier versions grant Bluetooth at install.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("bluetooth") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetooth", call, "afterPermission");
            return;
        }
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null) {
            call.reject("This screen does not let apps use its Bluetooth.");
        } else if (!adapter.isEnabled()) {
            call.reject("Bluetooth is switched off. Turn it on and try again.");
        } else {
            action.run(adapter);
        }
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("bluetooth") != PermissionState.GRANTED) {
            call.reject("Allow \"Nearby devices\" for RiftDrive in the Android app settings.");
        } else if ("connect".equals(call.getMethodName())) {
            connect(call);
        } else {
            paired(call);
        }
    }
}
