package dev.mmarifat.riftdrive;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class TonesTest {

    private static int peak(short[] samples, double from, double to) {
        int peak = 0;
        for (int i = (int) (from * Tones.RATE); i < Math.min(to * Tones.RATE, samples.length); i++) peak = Math.max(peak, Math.abs(samples[i]));
        return peak;
    }

    @Test
    public void leavesAGapBetweenTwoNotesAndKeepsTheVolume() {
        short[] samples = Tones.mix(new Tones.Note(0, 880, 0.14, 0.3, false), new Tones.Note(0.22, 660, 0.14, 0.3, false));
        assertEquals(0.36, (double) samples.length / Tones.RATE, 0.001);
        assertEquals(0.3, peak(samples, 0.02, 0.12) / (double) Short.MAX_VALUE, 0.01);
        assertEquals(0, peak(samples, 0.145, 0.215));
        assertTrue(peak(samples, 0.24, 0.34) > 9000);
    }

    @Test
    public void startsAndEndsQuietlySoThereIsNoClick() {
        short[] samples = Tones.mix(new Tones.Note(0, 880, 0.14, 0.3, false));
        assertTrue(peak(samples, 0, 0.0003) < 400);
        assertTrue(peak(samples, 0.1397, 0.14) < 400);
    }

    @Test
    public void aSoftNoteFadesAndLoudOnesTogetherDoNotOverflow() {
        short[] soft = Tones.mix(new Tones.Note(0, 587, 0.6, 0.16, true));
        assertTrue(peak(soft, 0.01, 0.1) > 5 * peak(soft, 0.4, 0.6));
        short[] loud = Tones.mix(new Tones.Note(0, 500, 0.1, 0.9, false), new Tones.Note(0, 500, 0.1, 0.9, false));
        assertEquals(Short.MAX_VALUE, peak(loud, 0, 0.1));
    }
}
