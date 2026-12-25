package dev.mmarifat.riftdrive;

/**
 * Tells whether music plays when Android says no more than that there is sound.
 * A phone keeps the connection open for a while after Pause and takes a moment after Play,
 * so for that time a press of the button counts for more than the sound.
 */
final class UnnamedMusic {

    /** A voice message or a warning also makes a sound, but not this many times in a row. */
    static final int LOOKS = 4;
    static final int PAUSE_MS = 30_000;
    static final int START_MS = 6_000;

    private int looks;
    private long pausedUntil;
    private long startsUntil;

    boolean isPlaying() {
        return looks >= LOOKS;
    }

    void look(boolean hasSound, long now) {
        if (!hasSound) {
            pausedUntil = 0; // whatever comes next is new
            if (now >= startsUntil) looks = 0;
        } else if (now >= pausedUntil) {
            looks++;
        }
    }

    /** One look is enough after a button that a player on this device has already answered. */
    void settle(boolean hasSound) {
        looks = hasSound ? LOOKS : 0;
        pausedUntil = 0;
        startsUntil = 0;
    }

    void played(long now) {
        looks = LOOKS;
        pausedUntil = 0;
        startsUntil = now + START_MS;
    }

    void paused(long now) {
        looks = 0;
        pausedUntil = now + PAUSE_MS;
        startsUntil = 0;
    }
}
