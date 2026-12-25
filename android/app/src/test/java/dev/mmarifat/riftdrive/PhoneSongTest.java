package dev.mmarifat.riftdrive;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class PhoneSongTest {

    private static final String KEY = "com.autochips.bluetooth.avrcpct.AvrcpCtPlayerUtility.extra.";
    private final List<Boolean> heard = new ArrayList<>();
    private final PhoneSong song = new PhoneSong(null, new PhoneSong.Listener() {
        @Override
        public void onSong() {}

        @Override
        public void onPlaying(boolean isPlaying) {
            heard.add(isPlaying);
        }
    });

    private void send(Object... pairs) {
        Map<String, Object> extras = new HashMap<>();
        for (int i = 0; i < pairs.length; i += 2) extras.put(KEY + pairs[i], pairs[i + 1]);
        song.read(extras);
    }

    @Test
    public void readsTheSongAndForgetsTheLastArtist() {
        send("MEDIA_TITLE", " A song ", "MEDIA_ARTIST", "A band");
        assertEquals("A song", song.title);
        assertEquals("A band", song.artist);
        send("MEDIA_TITLE", "Another", "MEDIA_ARTIST", "Not Provided");
        assertEquals("Another", song.title);
        assertNull(song.artist);
    }

    @Test
    public void reportsPlayingOnlyWhenItChangesAndKeepsTheSong() {
        send("MEDIA_TITLE", "A song");
        send("PLAYBACK_STATUS", (byte) 1);
        send("PLAYBACK_STATUS", 1);
        assertTrue(song.isPlaying);
        send("PLAYBACK_STATUS", 2);
        assertFalse(song.isPlaying);
        assertEquals(Arrays.asList(true, false), heard);
        assertEquals("A song", song.title);
    }

    @Test
    public void understandsOtherMakersLabels() {
        Map<String, Object> extras = new HashMap<>();
        extras.put("music_name", "A song");
        extras.put("singer", "A band");
        extras.put("album_title", "An album");
        extras.put("DISPLAY_SUBTITLE", "Something else");
        extras.put("album_artist", "Many bands");
        extras.put("title", 7);
        song.read(extras);
        assertEquals("A song", song.title);
        assertEquals("A band", song.artist);
    }

    @Test
    public void knowsBluetoothAppsByName() {
        for (String name : new String[] { "com.android.bluetooth", "com.autochips.bluetooth", "com.syu.bt", "com.jancar.btservice" }) {
            assertTrue(name, PhoneSong.BLUETOOTH_APP.matcher(name).find());
        }
        for (String name : new String[] { "com.spotify.music", "com.android.vending", "com.maker.subtitles" }) {
            assertFalse(name, PhoneSong.BLUETOOTH_APP.matcher(name).find());
        }
    }
}
