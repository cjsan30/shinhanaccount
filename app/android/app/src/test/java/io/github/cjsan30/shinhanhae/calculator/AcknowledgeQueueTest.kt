package io.github.cjsan30.shinhanhae.calculator

import android.content.SharedPreferences
import com.getcapacitor.JSArray
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

/** In-memory preferences; `beforeWrite` runs before each write so a test can act between a read and its write. */
private class MemoryPrefs(var beforeWrite: () -> Unit = {}) : SharedPreferences {
    private val values = mutableMapOf<String, Any?>()
    override fun getString(key: String?, defValue: String?): String? = synchronized(values) { values[key] as String? ?: defValue }
    override fun getAll(): MutableMap<String, *> = synchronized(values) { values.toMutableMap() }
    override fun getStringSet(key: String?, defValues: MutableSet<String>?) = defValues
    override fun getInt(key: String?, defValue: Int) = synchronized(values) { values[key] as Int? ?: defValue }
    override fun getLong(key: String?, defValue: Long) = synchronized(values) { values[key] as Long? ?: defValue }
    override fun getFloat(key: String?, defValue: Float) = defValue
    override fun getBoolean(key: String?, defValue: Boolean) = synchronized(values) { values[key] as Boolean? ?: defValue }
    override fun contains(key: String?) = synchronized(values) { key in values }
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
        val pending = mutableMapOf<String, Any?>()
        override fun putString(key: String?, value: String?) = apply { pending[key.orEmpty()] = value }
        override fun putStringSet(key: String?, values: MutableSet<String>?) = this
        override fun putInt(key: String?, value: Int) = apply { pending[key.orEmpty()] = value }
        override fun putLong(key: String?, value: Long) = apply { pending[key.orEmpty()] = value }
        override fun putFloat(key: String?, value: Float) = this
        override fun putBoolean(key: String?, value: Boolean) = apply { pending[key.orEmpty()] = value }
        override fun remove(key: String?) = apply { pending[key.orEmpty()] = null }
        override fun clear() = this
        override fun commit(): Boolean { beforeWrite(); synchronized(values) { values.putAll(pending) }; return true }
        override fun apply() { commit() }
    }
}

class AcknowledgeQueueTest {
    @Test
    fun `keeps an approval queued while the queue is being acknowledged (error catalog E10)`() {
        val prefs = MemoryPrefs()
        enqueueApproval(prefs, Approval("4321", "2026-12-10T10:00:00+09:00", 1000, "첫 결제"), "first")
        val enqueued = CountDownLatch(1)
        var started = false
        prefs.beforeWrite = {
            // After acknowledging has read the queue and before it writes it back, a new notice arrives on another thread.
            if (Thread.currentThread().name == "acknowledge" && !started) {
                started = true
                Thread { enqueueApproval(prefs, Approval("4321", "2026-12-10T10:01:00+09:00", 2000, "새 결제"), "second"); enqueued.countDown() }.start()
                enqueued.await(300, TimeUnit.MILLISECONDS)
            }
        }
        val acknowledge = Thread({ acknowledgeQueue(prefs, "pending_approvals", JSArray().apply { put("first") }) }, "acknowledge")
        acknowledge.start(); acknowledge.join()
        enqueued.await(2, TimeUnit.SECONDS)
        prefs.beforeWrite = {}
        val queue = JSONArray(prefs.getString("pending_approvals", "[]"))
        assertEquals(listOf("second"), (0 until queue.length()).map { queue.getJSONObject(it).getString("id") })
    }
}
