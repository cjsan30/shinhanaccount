package io.github.cjsan30.shinhanhae.calculator

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

class ManifestQueriesTest {
    @Test
    fun `declares the SOL Pay package so the card app button can open it on Android 11 and later (error catalog E19)`() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        val queries = Regex("""<queries>(.*?)</queries>""", RegexOption.DOT_MATCHES_ALL).find(manifest)?.groupValues?.get(1).orEmpty()
        assertTrue(queries.contains("""<package android:name="com.shcard.smartpay" />"""))
    }
}
