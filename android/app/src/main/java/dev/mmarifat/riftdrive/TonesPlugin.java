package dev.mmarifat.riftdrive;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Plays the warning tones over whatever is playing, like a spoken direction, and never asks other players to stop.
 * The web engine would have to keep a sound output open for them, which can stop the music of a phone on a head unit.
 */
@CapacitorPlugin(name = "Tones")
public class TonesPlugin extends Plugin {

    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void play(PluginCall call) {
        JSONArray list = call.getArray("notes");
        worker.execute(() -> {
            try {
                Tones.Note[] notes = new Tones.Note[list.length()];
                for (int i = 0; i < notes.length; i++) {
                    JSONObject note = list.getJSONObject(i);
                    notes[i] = new Tones.Note(note.getDouble("at"), note.getDouble("pitch"), note.getDouble("length"), note.getDouble("volume"), note.optBoolean("isSoft"));
                }
                play(Tones.mix(notes));
                call.resolve();
            } catch (JSONException | RuntimeException error) {
                call.reject("The tone could not be played.");
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
        });
    }

    private static void play(short[] samples) throws InterruptedException {
        AudioTrack track = new AudioTrack.Builder()
            .setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
            .setAudioFormat(
                new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(Tones.RATE)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(samples.length * 2)
            .build();
        try {
            track.write(samples, 0, samples.length);
            track.play();
            Thread.sleep(samples.length * 1000L / Tones.RATE + 150);
        } finally {
            track.release();
        }
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
    }
}
