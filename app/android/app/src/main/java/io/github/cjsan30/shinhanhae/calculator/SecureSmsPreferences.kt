package io.github.cjsan30.shinhanhae.calculator

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

private const val LEGACY_SMS_PREFS = "sms_approval_queue"
private const val SECURE_SMS_PREFS = "sms_approval_secure"
private const val MIGRATED_KEY = "legacy_migrated"

internal fun secureSmsPreferences(context: Context): SharedPreferences {
    val masterKey = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
    val secure = EncryptedSharedPreferences.create(
        context,
        SECURE_SMS_PREFS,
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )
    if (!secure.getBoolean(MIGRATED_KEY, false)) {
        val legacy = context.getSharedPreferences(LEGACY_SMS_PREFS, Context.MODE_PRIVATE)
        val editor = secure.edit()
        legacy.all.forEach { (key, value) ->
            when (value) {
                is String -> editor.putString(key, value)
                is Int -> editor.putInt(key, value)
                is Long -> editor.putLong(key, value)
                is Float -> editor.putFloat(key, value)
                is Boolean -> editor.putBoolean(key, value)
            }
        }
        val migrated = editor.putBoolean(MIGRATED_KEY, true).commit()
        if (migrated) legacy.edit().clear().apply()
    }
    return secure
}

private const val SECURE_PREFS_LOG_TAG = "ShinhanhaeSecurePrefs"

internal enum class SecurePrefsState { OK, RECREATED, UNAVAILABLE }

/**
 * Opens the encrypted payment-notification settings without letting a key failure close the app (error catalog E05).
 * A failure right after boot or an OS update may pass, so it is tried once more after [pause]. If it still fails the
 * file cannot be read: [reset] deletes only that file and it is made again, so the card digits must be entered again.
 * The master key is shared with the ledger database and is never deleted here; if even a new file cannot be made,
 * [fallback] keeps the app running with settings that are not saved.
 */
internal fun <T> openWithRecovery(
    open: () -> T,
    pause: () -> Unit,
    reset: () -> Unit,
    fallback: () -> T,
    log: (String, Exception) -> Unit = { _, _ -> },
): Pair<T, SecurePrefsState> {
    try { return open() to SecurePrefsState.OK } catch (_: Exception) { }
    pause()
    try { return open() to SecurePrefsState.OK } catch (error: Exception) { log("Settings could not be opened twice", error) }
    return try {
        reset()
        open() to SecurePrefsState.RECREATED
    } catch (error: Exception) {
        log("Settings could not be made again", error)
        fallback() to SecurePrefsState.UNAVAILABLE
    }
}

/** For the app screen: retries, then makes the settings file again (see [openWithRecovery]). */
internal fun recoveringSecureSmsPreferences(context: Context): Pair<SharedPreferences, SecurePrefsState> = openWithRecovery(
    open = { secureSmsPreferences(context) },
    pause = { Thread.sleep(500) },
    reset = { context.deleteSharedPreferences(SECURE_SMS_PREFS) },
    fallback = { MemorySharedPreferences() },
    log = { message, error -> Log.w(SECURE_PREFS_LOG_TAG, message, error) },
)

/** For notifications arriving in the background: no retry or reset there, the notification is skipped instead. */
internal fun secureSmsPreferencesOrNull(context: Context): SharedPreferences? = try {
    secureSmsPreferences(context)
} catch (error: Exception) {
    Log.w(SECURE_PREFS_LOG_TAG, "Settings could not be opened; notification skipped", error)
    null
}

/** Settings kept only while the app runs, used when the encrypted file cannot be made at all. */
internal class MemorySharedPreferences : SharedPreferences {
    private val values = mutableMapOf<String, Any?>()
    @Suppress("UNCHECKED_CAST")
    private fun <V> read(key: String?, defValue: V): V = synchronized(values) { (values[key] as V?) ?: defValue }
    override fun getAll(): MutableMap<String, *> = synchronized(values) { values.toMutableMap() }
    override fun getString(key: String?, defValue: String?): String? = read(key, defValue)
    override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? = read(key, defValues)
    override fun getInt(key: String?, defValue: Int): Int = read(key, defValue)
    override fun getLong(key: String?, defValue: Long): Long = read(key, defValue)
    override fun getFloat(key: String?, defValue: Float): Float = read(key, defValue)
    override fun getBoolean(key: String?, defValue: Boolean): Boolean = read(key, defValue)
    override fun contains(key: String?): Boolean = synchronized(values) { key in values }
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
        private val pending = mutableMapOf<String, Any?>()
        private val removed = mutableSetOf<String>()
        private var cleared = false
        override fun putString(key: String?, value: String?) = apply { pending[key.orEmpty()] = value }
        override fun putStringSet(key: String?, values: MutableSet<String>?) = apply { pending[key.orEmpty()] = values?.toMutableSet() }
        override fun putInt(key: String?, value: Int) = apply { pending[key.orEmpty()] = value }
        override fun putLong(key: String?, value: Long) = apply { pending[key.orEmpty()] = value }
        override fun putFloat(key: String?, value: Float) = apply { pending[key.orEmpty()] = value }
        override fun putBoolean(key: String?, value: Boolean) = apply { pending[key.orEmpty()] = value }
        override fun remove(key: String?) = apply { removed += key.orEmpty() }
        override fun clear() = apply { cleared = true }
        override fun commit(): Boolean {
            synchronized(values) {
                if (cleared) values.clear()
                removed.forEach(values::remove)
                pending.forEach { (key, value) -> if (value == null) values.remove(key) else values[key] = value }
            }
            return true
        }
        override fun apply() { commit() }
    }
}
