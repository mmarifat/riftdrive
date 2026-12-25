package dev.mmarifat.riftdrive;

import static org.junit.Assert.assertEquals;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Set;
import java.util.TreeSet;
import org.junit.Test;

public class AnnouncementsTest {

    private final Set<String> others = new TreeSet<>();

    /** Texts as a program file stores them: length, letters, zero. */
    private Set<String> found(String... texts) throws IOException {
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        file.write(new byte[] { 'd', 'e', 'x', '\n', 0, 3 });
        for (String text : texts) {
            file.write(text.length());
            file.write(text.getBytes(StandardCharsets.US_ASCII));
            file.write(0);
        }
        Set<String> names = new TreeSet<>();
        others.clear();
        Announcements.scan(new ByteArrayInputStream(file.toByteArray()), names, others);
        return names;
    }

    @Test
    public void findsNamesWithoutTheLengthInFrontOfThem() throws IOException {
        // 65 and 48 letters long, which are the codes of A and 0.
        String long65 = "com.maker.bluetooth.music.service.action.THE_TRACK_TITLE_HAS_CHAN";
        String long48 = "com.maker.bt.service.action.MEDIA_TITLE_CHANGED1";
        assertEquals(65, long65.length());
        assertEquals(48, long48.length());
        assertEquals(new TreeSet<>(Arrays.asList(long65, long48, "BT_MUSIC_ID3_INFO")), found(long65, long48, "BT_MUSIC_ID3_INFO"));
    }

    @Test
    public void leavesOutEverythingElse() throws IOException {
        assertEquals(new TreeSet<String>(), found("android.intent.action.MEDIA_BUTTON", "android.media.session.MediaSession", "Lcom/maker/bt/MusicActivity;", "musicTitle", "A song title with spaces"));
    }

    @Test
    public void keepsNamesThatDoNotMentionMusicApart() throws IOException {
        assertEquals(new TreeSet<String>(), found("com.maker.bt.report", "BT_CALL_STATE_CHANGED"));
        assertEquals(new TreeSet<>(Arrays.asList("com.maker.bt.report")), others);
    }

    @Test
    public void stopsAtItsLimit() throws IOException {
        String[] many = new String[Announcements.MOST + 50];
        for (int i = 0; i < many.length; i++) many[i] = "com.maker.bt.MUSIC_" + i;
        assertEquals(Announcements.MOST, found(many).size());
    }
}
