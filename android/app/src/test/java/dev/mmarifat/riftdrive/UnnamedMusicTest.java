package dev.mmarifat.riftdrive;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class UnnamedMusicTest {

    private final UnnamedMusic music = new UnnamedMusic();
    private long now = 100_000;

    /** Looks every 2 seconds, as the app does. */
    private void listen(int seconds, boolean hasSound) {
        for (int passed = 0; passed < seconds; passed += 2) {
            now += 2000;
            music.look(hasSound, now);
        }
    }

    @Test
    public void aShortSoundIsNotMusic() {
        listen(6, true);
        assertFalse(music.isPlaying());
        listen(2, true);
        assertTrue(music.isPlaying());
        listen(2, false);
        assertFalse(music.isPlaying());
    }

    @Test
    public void pauseHoldsWhileThePhoneKeepsTheSoundOpen() {
        listen(10, true);
        music.paused(now);
        assertFalse(music.isPlaying());
        listen(20, true);
        assertFalse(music.isPlaying());
    }

    @Test
    public void playAfterPauseShowsAtOnceAndLasts() {
        listen(10, true);
        music.paused(now);
        listen(4, true);
        music.played(now);
        assertTrue(music.isPlaying());
        listen(4, false); // the phone has not started yet
        assertTrue(music.isPlaying());
        listen(10, true);
        assertTrue(music.isPlaying());
    }

    @Test
    public void playWithoutAnySoundGivesUp() {
        music.played(now);
        listen(6, false);
        assertFalse(music.isPlaying());
    }

    @Test
    public void musicStartedOnThePhoneIsNoticedAfterAPause() {
        listen(10, true);
        music.paused(now);
        listen(4, false);
        listen(8, true);
        assertTrue(music.isPlaying());
    }

    @Test
    public void aPauseThatNeverWorkedDoesNotHideTheMusicForever() {
        listen(10, true);
        music.paused(now);
        listen(40, true);
        assertTrue(music.isPlaying());
    }
}
