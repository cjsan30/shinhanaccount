package io.github.cjsan30.shinhanhae.calculator;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class SupportWidgetProviderTest {
    @Test
    public void stopsShowingAmountsOnceTheSnapshotPeriodHasEnded() {
        long endsAt = 1_796_914_800_000L; // 2026-12-11 00:00 Korea time
        assertFalse(SupportWidgetProvider.isPeriodOver(endsAt, endsAt - 1));
        assertTrue(SupportWidgetProvider.isPeriodOver(endsAt, endsAt));
        // A snapshot from an older app version has no end time and keeps showing its amounts.
        assertFalse(SupportWidgetProvider.isPeriodOver(0L, endsAt));
    }

    @Test
    public void showsThePolicyMessageInItsOwnLayoutSoNoOldAmountIsLeftOnScreen() {
        int[][] sizes = { {80, 40}, {140, 40}, {250, 40}, {250, 135}, {250, 208}, {250, 281}, {250, 354} };
        for (int[] size : sizes) {
            int sizeLayout = SupportWidgetProvider.layoutForSize(size[0], size[1]);
            assertEquals(sizeLayout, SupportWidgetProvider.layoutToShow(true, sizeLayout));
            assertEquals(R.layout.widget_policy_required, SupportWidgetProvider.layoutToShow(false, sizeLayout));
            assertNotEquals(sizeLayout, R.layout.widget_policy_required);
        }
    }

    @Test
    public void roundsUsageToOneDecimalPlaceLikeTheApp() {
        int progress = SupportWidgetProvider.progress(23_700, 200_000);

        assertEquals(119, progress);
        assertEquals("11.9%", SupportWidgetProvider.percent(progress));
    }

    @Test
    public void clampsInvalidAndOverLimitProgress() {
        assertEquals(0, SupportWidgetProvider.progress(1_000, 0));
        assertEquals(0, SupportWidgetProvider.progress(-1, 100));
        assertEquals(1_000, SupportWidgetProvider.progress(120, 100));
    }

    @Test
    public void selectsResponsiveLayoutFromWidgetSize() {
        assertEquals(R.layout.widget_1x1, SupportWidgetProvider.layoutForSize(80, 40));
        assertEquals(R.layout.widget_2x1, SupportWidgetProvider.layoutForSize(140, 40));
        assertEquals(R.layout.widget_2x1, SupportWidgetProvider.layoutForSize(200, 40));
        assertEquals(R.layout.widget_wide_1row, SupportWidgetProvider.layoutForSize(250, 62));
        assertEquals(R.layout.widget_wide_1row, SupportWidgetProvider.layoutForSize(250, 40));
        assertEquals(R.layout.widget_wide_1row, SupportWidgetProvider.layoutForSize(310, 40));
        assertEquals(R.layout.widget_4x2, SupportWidgetProvider.layoutForSize(250, 135));
        assertEquals(R.layout.widget_tall_3, SupportWidgetProvider.layoutForSize(250, 208));
        assertEquals(R.layout.widget_tall_4, SupportWidgetProvider.layoutForSize(250, 281));
        assertEquals(R.layout.widget_tall_7, SupportWidgetProvider.layoutForSize(250, 354));
        assertEquals(5, SupportWidgetProvider.detailRowCount(R.layout.widget_tall_7, 354));
        assertEquals(6, SupportWidgetProvider.detailRowCount(R.layout.widget_tall_7, 427));
        assertEquals(7, SupportWidgetProvider.detailRowCount(R.layout.widget_tall_7, 500));
    }
}
