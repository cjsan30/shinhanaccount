package io.github.cjsan30.shinhanhae.calculator;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.Test;

public class EvidenceVaultRemoveTest {
    @Test
    public void leavesNoPartialFileWhenStorageRunsOutWhileSaving() throws Exception {
        File directory = Files.createTempDirectory("vault").toFile();
        File target = new File(directory, "evidence04");
        try {
            EvidenceVaultPlugin.writeWhole(target, output -> { output.write(new byte[] { 1, 2 }); throw new IOException("No space left on device"); });
        } catch (IOException expected) { /* the save is reported as failed */ }
        assertFalse(target.exists());
        assertFalse(new File(directory, "evidence04.part").exists());
    }

    @Test
    public void savesAWholeFileAndReplacesAnOlderOne() throws Exception {
        File directory = Files.createTempDirectory("vault").toFile();
        File target = new File(directory, "evidence05");
        EvidenceVaultPlugin.writeWhole(target, output -> output.write(new byte[] { 9 }));
        EvidenceVaultPlugin.writeWhole(target, output -> output.write(new byte[] { 1, 2, 3 }));
        assertArrayEquals(new byte[] { 1, 2, 3 }, Files.readAllBytes(target.toPath()));
        assertFalse(new File(directory, "evidence05.part").exists());
    }

    @Test
    public void removesAFileAndTreatsAMissingOneAsRemoved() throws Exception {
        File directory = Files.createTempDirectory("vault").toFile();
        File stored = new File(directory, "evidence01");
        try (FileOutputStream output = new FileOutputStream(stored)) { output.write(new byte[] { 1, 2, 3 }); }
        assertTrue(EvidenceVaultPlugin.removeFile(stored));
        assertFalse(stored.exists());
        assertTrue(EvidenceVaultPlugin.removeFile(new File(directory, "evidence02")));
    }

    @Test
    public void reportsAFileThatCouldNotBeDeleted() throws Exception {
        // A non-empty directory under the same name cannot be deleted with File.delete().
        File directory = Files.createTempDirectory("vault").toFile();
        File stuck = new File(directory, "evidence03");
        assertTrue(stuck.mkdir());
        try (FileOutputStream output = new FileOutputStream(new File(stuck, "inner"))) { output.write(1); }
        assertFalse(EvidenceVaultPlugin.removeFile(stuck));
    }
}
