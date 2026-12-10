package io.github.cjsan30.shinhanhae.calculator;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PolicyOcrDecodeSizeTest {
    @Test
    public void enlargesNarrowScreenshotsAsBefore() {
        assertArrayEquals(new int[] { 1440, 3200 }, PolicyOcrPlugin.decodeSize(1080, 2400));
        assertNull(PolicyOcrPlugin.decodeSize(1440, 3120));
    }

    @Test
    public void reducesVeryLargePhotosToTheMemoryLimit() {
        // A 50 MP photo (error catalog E07).
        int[] size = PolicyOcrPlugin.decodeSize(8160, 6120);
        long pixels = (long) size[0] * size[1];
        assertTrue(pixels <= PolicyOcrPlugin.MAX_OCR_PIXELS);
        assertTrue(pixels > PolicyOcrPlugin.MAX_OCR_PIXELS * 0.99);
        assertTrue(Math.abs((double) size[0] / size[1] - 8160.0 / 6120) < 0.001);
    }

    @Test
    public void keepsAnEnlargedLongScreenshotWithinTheLimit() {
        int[] size = PolicyOcrPlugin.decodeSize(720, 12_000);
        assertTrue((long) size[0] * size[1] <= PolicyOcrPlugin.MAX_OCR_PIXELS);
        assertNull(PolicyOcrPlugin.decodeSize(0, 100));
    }
}
