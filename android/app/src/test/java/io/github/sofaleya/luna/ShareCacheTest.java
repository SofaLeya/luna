package io.github.sofaleya.luna;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import java.io.File;
import java.io.FileOutputStream;
import static org.junit.Assert.*;

public class ShareCacheTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    @Test public void missingDirectoryIsAlreadyClear() {
        assertTrue(ShareCache.clear(new File(tmp.getRoot(), "share")));
    }

    @Test public void filesAreRemovedAndVerified() throws Exception {
        File dir = tmp.newFolder("share");
        File exported = new File(dir, "luna-export.json");
        try (FileOutputStream out = new FileOutputStream(exported)) { out.write(new byte[] { 1, 2, 3 }); }
        assertTrue(exported.isFile());
        assertTrue(ShareCache.clear(dir));
        assertFalse(exported.exists());
        File[] left = dir.listFiles();
        assertNotNull(left);
        assertEquals(0, left.length);
    }

    @Test public void fileInsteadOfDirectoryIsNotSuccess() throws Exception {
        File file = tmp.newFile("share");
        assertFalse(ShareCache.clear(file));
        assertTrue(file.exists());
    }

    @Test public void unreadableDirectoryIsNotSuccess() throws Exception {
        File dir = tmp.newFolder("share");
        File exported = new File(dir, "keep.json");
        try (FileOutputStream out = new FileOutputStream(exported)) { out.write(1); }
        assertTrue(dir.setReadable(false, false));
        assertTrue(dir.setExecutable(false, false));
        try {
            if (dir.listFiles() == null) assertFalse(ShareCache.clear(dir));
        } finally {
            dir.setExecutable(true, false);
            dir.setReadable(true, false);
        }
        assertTrue(exported.exists());
    }
}
