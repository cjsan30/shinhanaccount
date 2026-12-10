package io.github.cjsan30.shinhanhae.calculator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SecurePrefsRecoveryTest {
    private class Attempts(private val failures: Int, private val failAfterReset: Boolean = false) {
        var opens = 0
        var pauses = 0
        var resets = 0
        fun open(): String {
            opens++
            if (resets > 0 && failAfterReset) error("key unavailable")
            if (resets == 0 && opens <= failures) error("keyset could not be read")
            return "settings"
        }
    }

    private fun run(attempts: Attempts) = openWithRecovery(
        open = attempts::open,
        pause = { attempts.pauses++ },
        reset = { attempts.resets++ },
        fallback = { "memory" },
    )

    @Test
    fun `opens the settings without retry when the key works`() {
        val attempts = Attempts(failures = 0)
        assertEquals("settings" to SecurePrefsState.OK, run(attempts))
        assertEquals(0, attempts.pauses)
        assertEquals(0, attempts.resets)
    }

    @Test
    fun `keeps the settings when a passing key failure clears on the second try (error catalog E05)`() {
        val attempts = Attempts(failures = 1)
        assertEquals("settings" to SecurePrefsState.OK, run(attempts))
        assertEquals(1, attempts.pauses)
        assertEquals(0, attempts.resets)
    }

    @Test
    fun `makes only the settings file again when it still cannot be read`() {
        val attempts = Attempts(failures = 2)
        assertEquals("settings" to SecurePrefsState.RECREATED, run(attempts))
        assertEquals(1, attempts.resets)
        assertEquals(3, attempts.opens)
    }

    @Test
    fun `keeps the app running on settings in memory when even a new file cannot be made`() {
        val attempts = Attempts(failures = 2, failAfterReset = true)
        assertEquals("memory" to SecurePrefsState.UNAVAILABLE, run(attempts))
    }

    @Test
    fun `settings in memory save, remove and clear like real settings`() {
        val prefs = MemorySharedPreferences()
        prefs.edit().putString("card_last_4", "0000").putInt("count", 2).apply()
        assertEquals("0000", prefs.getString("card_last_4", null))
        assertEquals(2, prefs.getInt("count", 0))
        prefs.edit().remove("card_last_4").apply()
        assertNull(prefs.getString("card_last_4", null))
        prefs.edit().clear().apply()
        assertEquals(0, prefs.getInt("count", 0))
    }
}
