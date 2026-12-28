package io.github.sofaleya.luna;

import java.io.File;

/** Clears exported copies in cache/share. Unreadable directories are not success. */
final class ShareCache {
    private ShareCache() {}

    static boolean clear(File dir) {
        if (dir == null) return false;
        if (!dir.exists()) return true;
        if (!dir.isDirectory()) return false;
        File[] files = dir.listFiles();
        if (files == null) return false;
        for (File file : files) {
            if (!file.delete()) return false;
        }
        File[] left = dir.listFiles();
        return left != null && left.length == 0;
    }
}
