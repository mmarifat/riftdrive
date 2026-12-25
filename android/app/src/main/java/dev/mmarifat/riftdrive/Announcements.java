package dev.mmarifat.riftdrive;

import android.content.pm.ApplicationInfo;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Enumeration;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Every maker's Bluetooth app announces the song from a phone under a name of its own. This finds the names in the app's
 * program file, which any app may read, so RiftDrive can listen for them. It changes nothing.
 */
final class Announcements {

    /** Of each kind: names about music, and any other name a Bluetooth app may use to tell the song. */
    static final int MOST = 200;
    private static final int LONGEST = 120;
    static final Pattern ABOUT_MUSIC = Pattern.compile("music|media|track|song|title|id3|avrcp|playback|play_?sta|metadata", Pattern.CASE_INSENSITIVE);
    /** Dotted like com.maker.bt.MUSIC_INFO, or in capitals like BT_MUSIC_INFO. */
    private static final Pattern NAME = Pattern.compile("[A-Za-z]\\w*(?:\\.\\w+){2,}|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){2,}");
    private static final Pattern ANDROIDS_OWN = Pattern.compile("^(?:androidx?\\.(?!bluetooth)|javax?\\.|com\\.google\\.|com\\.android\\.internal\\.)");

    private Announcements() {}

    static void find(ApplicationInfo app, Set<String> names, Set<String> others) {
        try (ZipFile apk = new ZipFile(app.sourceDir)) {
            Enumeration<? extends ZipEntry> entries = apk.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (!entry.getName().matches("classes\\d*\\.dex")) continue;
                try (InputStream in = apk.getInputStream(entry)) {
                    scan(in, names, others);
                }
            }
        } catch (IOException | RuntimeException error) {
            // Then perhaps the file below can be read.
        }
        // Apps that came with the device often keep their program beside the APK.
        File folder = new File(new File(app.sourceDir).getParentFile(), "oat");
        File[] processors = folder.listFiles();
        if (processors == null) return;
        for (File processor : processors) {
            File[] files = processor.listFiles();
            if (files == null) continue;
            for (File file : files) {
                try (InputStream in = new FileInputStream(file)) {
                    scan(in, names, others);
                } catch (IOException | RuntimeException error) {
                    // Not readable on this device.
                }
            }
        }
    }

    static void scan(InputStream source, Set<String> names, Set<String> others) throws IOException {
        InputStream in = new BufferedInputStream(source, 1 << 16);
        StringBuilder word = new StringBuilder();
        boolean isTooLong = false;
        for (int b = in.read(); b != -1 && names.size() < MOST; b = in.read()) {
            boolean isPart = (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '_' || b == '.';
            if (isPart) {
                if (word.length() <= LONGEST) word.append((char) b);
                else isTooLong = true;
                continue;
            }
            // In a program file every text ends with a zero.
            if (b == 0 && !isTooLong) add(word, names, others);
            word.setLength(0);
            isTooLong = false;
        }
    }

    private static void add(StringBuilder word, Set<String> names, Set<String> others) {
        if (word.length() < 8) return;
        // The byte before a text is its length, which can look like a letter.
        String text = word.charAt(0) == word.length() - 1 ? word.substring(1) : word.toString();
        if (!NAME.matcher(text).matches() || ANDROIDS_OWN.matcher(text).find()) return;
        if (ABOUT_MUSIC.matcher(text).find()) names.add(text);
        else if (text.indexOf('.') > 0 && !text.startsWith("android.") && others.size() < MOST) others.add(text);
    }
}
