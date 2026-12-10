package io.github.cjsan30.shinhanhae.calculator

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ListenerConnectionTest {
    @Test
    fun `repairs only a connection that is allowed but not handing notices over (error catalog E20)`() {
        assertTrue(listenerNeedsReconnect(accessGranted = true, connected = false))
        assertFalse(listenerNeedsReconnect(accessGranted = true, connected = true))
        // Access turned off by the person is not a broken connection; the settings card covers it.
        assertFalse(listenerNeedsReconnect(accessGranted = false, connected = false))
    }

    @Test
    fun `asks Android to connect again after an app update`() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        val receiver = Regex("""<receiver android:name="\.ListenerRebindReceiver"[^>]*>(.*?)</receiver>""", RegexOption.DOT_MATCHES_ALL).find(manifest)
        assertTrue(receiver != null && receiver.value.contains("""android:exported="false"""") &&
            receiver.groupValues[1].contains("""<action android:name="android.intent.action.MY_PACKAGE_REPLACED" />"""))
    }
}
