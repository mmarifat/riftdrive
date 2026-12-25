package dev.mmarifat.riftdrive;

/** Turns notes into sound samples. */
final class Tones {

    static final int RATE = 22_050;
    /** Without a short rise and fall, a tone begins and ends with a click. */
    private static final double RISE = 0.01;

    static final class Note {

        final double at;
        final double pitch;
        final double length;
        final double volume;
        final boolean isSoft;

        /** Times in seconds. A soft note fades out over its whole length. */
        Note(double at, double pitch, double length, double volume, boolean isSoft) {
            this.at = at;
            this.pitch = pitch;
            this.length = length;
            this.volume = volume;
            this.isSoft = isSoft;
        }
    }

    static short[] mix(Note... notes) {
        double end = 0;
        for (Note note : notes) end = Math.max(end, note.at + note.length);
        double[] sum = new double[(int) Math.ceil(end * RATE)];
        for (Note note : notes) {
            int first = (int) (note.at * RATE);
            for (int i = 0; i < note.length * RATE && first + i < sum.length; i++) {
                double time = (double) i / RATE;
                double left = note.length - time;
                double shape = Math.min(1, Math.min(time, left) / RISE);
                if (note.isSoft) shape *= Math.pow(0.001, time / note.length);
                sum[first + i] += Math.sin(2 * Math.PI * note.pitch * time) * note.volume * shape;
            }
        }
        short[] samples = new short[sum.length];
        for (int i = 0; i < sum.length; i++) samples[i] = (short) (Math.max(-1, Math.min(1, sum[i])) * Short.MAX_VALUE);
        return samples;
    }

    private Tones() {}
}
