package io.github.cjsan30.shinhanhae.calculator

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ApplicationInfo
import android.Manifest
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.math.abs

private const val CARD_KEY = "card_last_4"
private const val QUEUE_KEY = "pending_approvals"
private const val REVIEW_QUEUE_KEY = "pending_approval_reviews"
private const val CANCELLATION_QUEUE_KEY = "pending_cancellations"
internal const val TOPUP_ACCOUNT_KEY = "topup_account_last_4"
private const val WITHDRAWAL_QUEUE_KEY = "pending_withdrawals"
private const val BUDGET_STATE_KEY = "budget_state"
private const val PROCESSED_SMS_KEY = "processed_sms_ids"
private const val RECENT_APPROVAL_MATCHES_KEY = "recent_approval_matches_v1"
private const val SMS_LOG_TAG = "ShinhanhaeSms"
private const val MAX_QUEUE_SIZE = 500
private const val MAX_PROCESSED_SMS_IDS = 1000
private const val MAX_RECENT_APPROVAL_MATCHES = 1000
private const val CROSS_SOURCE_DEDUPLICATION_WINDOW_MS = 90 * 1000L
private val SMS_QUEUE_LOCK = Any()

private fun isDebugBuild(context: Context): Boolean =
    context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0

internal enum class EnqueueResult { ADDED, DUPLICATE, WRITE_FAILED }

internal fun isApprovalInPolicyPeriod(occurredAt: String, periodKey: String, periodStart: String = "", periodEnd: String = ""): Boolean = try {
    val date = OffsetDateTime.parse(occurredAt).atZoneSameInstant(java.time.ZoneId.of("Asia/Seoul")).toLocalDate()
    val month = YearMonth.parse(periodKey)
    val start = if (periodStart.isNotEmpty()) java.time.LocalDate.parse(periodStart) else month.atDay(15)
    val end = if (periodEnd.isNotEmpty()) java.time.LocalDate.parse(periodEnd) else month.plusMonths(1).atDay(10)
    !end.isBefore(start) && !date.isBefore(start) && !date.isAfter(end)
} catch (_: Exception) { false }

internal data class NativeClassification(val category: String, val label: String)
internal data class NativeMerchantRule(val merchant: String, val exact: Boolean, val category: String, val label: String)

// JavaScript's \s also covers Unicode spaces. Android's regex engine rejects the (?U) flag and the
// desktop JVM used by unit tests reads \s as ASCII only, so the Unicode spaces are listed explicitly.
private val merchantNoiseRegex = Regex("""[\s\p{Z}\u000B﻿().,]""")
// Same as normalizeMerchant in domain/merchantRules.ts; nativeBudgetVectors.json checks both.
internal fun normalizeRuleMerchant(merchant: String): String = merchant.lowercase(java.util.Locale.ROOT).replace(merchantNoiseRegex, "")

internal fun parseNativeRules(rules: org.json.JSONArray?): List<NativeMerchantRule> =
    if (rules == null) emptyList() else (0 until rules.length()).mapNotNull { index ->
        rules.optJSONObject(index)?.let { NativeMerchantRule(it.optString("merchant"), it.optBoolean("exact"), it.optString("category"), it.optString("label")) }
    }

// The web app sends the user's rules already in priority order (buildNativeRuleSnapshot), so the
// first match decides. A matched rule with an empty category counts toward no budget item.
internal fun classifyForBudget(rules: List<NativeMerchantRule>, merchant: String): NativeClassification? {
    val normalized = normalizeRuleMerchant(merchant)
    val rule = rules.firstOrNull { it.merchant.isNotEmpty() && if (it.exact) normalized == it.merchant else normalized.contains(it.merchant) } ?: return null
    return if (rule.category.isEmpty()) null else NativeClassification(rule.category, rule.label)
}

// Same as getCrossedAlertThresholds in domain/budget.ts.
internal fun crossedAlertThresholds(previous: Int, current: Int, limit: Int, thresholds: List<Int>): List<Int> {
    if (limit <= 0 || current <= previous) return emptyList()
    return thresholds.filter { threshold ->
        val boundary = limit * threshold / 100.0
        previous < boundary && current >= boundary
    }
}

internal fun consumeBudgetAlert(prefs: android.content.SharedPreferences, approval: Approval): String? {
    val state = try { JSONObject(prefs.getString(BUDGET_STATE_KEY, "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
    if (!isApprovalInPolicyPeriod(approval.occurredAt, state.optString("periodKey"), state.optString("periodStart"), state.optString("periodEnd"))) return null
    val classification = classifyForBudget(parseNativeRules(state.optJSONArray("rules")), approval.merchant) ?: return null
    val limits = state.optJSONObject("categoryLimits") ?: return null
    val alertCategories = state.optJSONArray("alertCategories") ?: return null
    if ((0 until alertCategories.length()).none { alertCategories.optString(it) == classification.category }) return null
    val spent = state.optJSONObject("categorySpent") ?: JSONObject()
    val thresholds = state.optJSONArray("thresholds") ?: return null
    val limit = limits.optInt(classification.category, 0)
    if (limit <= 0) return null
    val previous = spent.optInt(classification.category, 0)
    val current = previous + approval.amount
    spent.put(classification.category, current)
    state.put("categorySpent", spent)
    prefs.edit().putString(BUDGET_STATE_KEY, state.toString()).apply()
    val crossed = crossedAlertThresholds(previous, current, limit, (0 until thresholds.length()).map { thresholds.optInt(it, 0) })
    return if (crossed.isEmpty()) null else classification.label + " 잔액이 " + crossed.joinToString(", ") { (100 - it).toString() + "%" } + " 남았습니다."
}
private val approvalRegex = Regex("""\[?신한(?:체크)?승인\]?\s+.*?\((\d{4})\)\s+(\d{2})/(\d{2})\s+(\d{2}):(\d{2})\s+(?:\(금액\)|금액)\s*([\d,]+)\s*원\s+(.+)$""")
private val approvalCardRegex = Regex("""\[신한(?:체크)?승인\]\s+.*?\((\d{4})\)""")
private val genericCardLast4Regex = Regex("""\((\d{4})\)""")
private val approvalOccurredAtRegex = Regex("""(?:승인|결제|거래)\s*(?:일시|시간|시각)\s*[:：]?\s*(\d{2})/(\d{2})\s+(\d{2}):(\d{2})""")
private val approvalAmountRegex = Regex("""(?:승인|결제|거래)\s*금액\s*[:：]?\s*([\d,]+)\s*원""")
private val approvalMerchantRegex = Regex("""(?:가맹점(?:명)?|결제처|상호명)\s*[:：]?\s*(.+?)(?=\s*(?:\[[^]]+]|(?:승인|결제|거래)\s*(?:일시|시간|시각|금액)|$))""")
private val cancellationRegex = Regex("""\[신한(?:체크)?취소\]\s+.*?\((\d{4})\)\s+(\d{2})/(\d{2})\s+(\d{2}):(\d{2})\s+(?:\(금액\)|금액)\s*([\d,]+)\s*원\s+(.+)$""")
private val cancellationCardRegex = Regex("""\[신한(?:체크)?취소\]\s+.*?\((\d{4})\)""")
private val cancellationOccurredAtRegex = Regex("""취소\s*(?:일시|시간|시각)\s*[:：]?\s*(\d{2})/(\d{2})\s+(\d{2}):(\d{2})""")
private val cancellationAmountRegex = Regex("""취소\s*금액\s*[:：]?\s*([\d,]+)\s*원""")
private val bankNoticeRegex = Regex("""(?:입금|출금|입출금|이체|잔액|이자)""")
// Bank withdrawal notice body, e.g. "10,000원 받는곳(1234) 11.25 19:46" under the title "출금".
private val withdrawalRegex = Regex("""^([\d,]+)\s*원\s+(.+?)\s*\((\d{4})\)\s+(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})(?!\d)""")

internal data class Approval(
    val cardLast4: String,
    val occurredAt: String,
    val amount: Int,
    val merchant: String,
    val notificationPostedAt: Long? = null,
    val source: String = "notification",
) {
    fun queueId() = "$cardLast4|$occurredAt|$amount|$merchant"
    fun toJson(id: String = queueId()) = JSONObject()
        .put("id", id)
        .put("cardLast4", cardLast4)
        .put("occurredAt", occurredAt)
        .put("amount", amount)
        .put("merchant", merchant)
        .put("source", source)
        .also { notificationPostedAt?.let { postedAt -> it.put("notificationPostedAt", postedAt) } }
}

internal fun parseApproval(body: String, cardLast4: String, year: Int? = null, postedAt: Long = System.currentTimeMillis()): Approval? {
    val normalized = body.replace(Regex("""\s+"""), " ").trim()
    approvalRegex.find(normalized)?.let { match ->
        if (match.groupValues[1] != cardLast4) return null
        // An amount too large for Int or only commas used to throw and stop the listener (error catalog E04);
        // such a notice now goes on as a review for the user to complete.
        val occurredAt = validOccurredAt(listOf(match.groupValues[2], match.groupValues[3], match.groupValues[4], match.groupValues[5]), year, postedAt)
        val amount = match.groupValues[6].replace(",", "").toIntOrNull()
        if (occurredAt != null && amount != null) return Approval(match.groupValues[1], occurredAt, amount, match.groupValues[7].trim())
    }

    val review = parseApprovalReview(normalized, cardLast4, year, postedAt) ?: return null
    return if (review.occurredAt != null && review.amount != null && review.merchant != null) Approval(cardLast4, review.occurredAt, review.amount, review.merchant) else null
}

internal fun parseCancellation(body: String, cardLast4: String, year: Int? = null, postedAt: Long = System.currentTimeMillis()): Approval? {
    val normalized = body.replace(Regex("""\s+"""), " ").trim()
    cancellationRegex.find(normalized)?.let { match ->
        if (match.groupValues[1] != cardLast4) return null
        val occurredAt = validOccurredAt(listOf(match.groupValues[2], match.groupValues[3], match.groupValues[4], match.groupValues[5]), year, postedAt) ?: return null
        return Approval(cardLast4, occurredAt, match.groupValues[6].replace(",", "").toIntOrNull() ?: return null, match.groupValues[7].trim())
    }
    val matchedCard = cancellationCardRegex.findAll(normalized).map { it.groupValues[1] }.distinct().singleOrNull() ?: return null
    if (matchedCard != cardLast4) return null
    val occurredParts = cancellationOccurredAtRegex.findAll(normalized).map { listOf(it.groupValues[1], it.groupValues[2], it.groupValues[3], it.groupValues[4]) }.distinct().singleOrNull() ?: return null
    val occurredAt = validOccurredAt(occurredParts, year, postedAt) ?: return null
    val amount = singleField(cancellationAmountRegex, normalized) { it.groupValues[1].replace(",", "") }?.toIntOrNull() ?: return null
    val merchant = singleField(approvalMerchantRegex, normalized) { it.groupValues[1].trim() } ?: return null
    return Approval(matchedCard, occurredAt, amount, merchant)
}

internal data class ApprovalReview(
    val cardLast4: String,
    val occurredAt: String? = null,
    val amount: Int? = null,
    val merchant: String? = null,
    val notificationPostedAt: Long? = null,
    val source: String = "notification",
) {
    fun queueId() = listOf(cardLast4, occurredAt.orEmpty(), amount?.toString().orEmpty(), merchant.orEmpty(), notificationPostedAt?.toString().orEmpty()).joinToString("|")
    fun toJson(id: String = queueId()) = JSONObject().put("id", id).put("cardLast4", cardLast4).put("source", source).also {
        occurredAt?.let { value -> it.put("occurredAt", value) }
        amount?.let { value -> it.put("amount", value) }
        merchant?.let { value -> it.put("merchant", value) }
        notificationPostedAt?.let { value -> it.put("notificationPostedAt", value) }
    }
}

private val koreaZone = ZoneId.of("Asia/Seoul")

/**
 * The year of a notice that shows only month and day: the one of the posting year (Korea time), the year
 * before or the year after that puts the date nearest the posting. A 12/31 payment posted or read on 1/1 is
 * last year's; using the device year when the notice was processed put it a year ahead (error catalog E03).
 */
internal fun noticeYear(month: Int, day: Int, postedAt: Long): Int? {
    val posted = Instant.ofEpochMilli(postedAt).atZone(koreaZone).toLocalDate()
    return listOf(posted.year - 1, posted.year, posted.year + 1)
        .filter { month in 1..12 && YearMonth.of(it, month).isValidDay(day) }
        .minByOrNull { abs(ChronoUnit.DAYS.between(posted, LocalDate.of(it, month, day))) }
}

private fun validOccurredAt(parts: List<String>, explicitYear: Int?, postedAt: Long): String? {
    val month = parts[0].toIntOrNull() ?: return null
    val day = parts[1].toIntOrNull() ?: return null
    val hour = parts[2].toIntOrNull() ?: return null
    val minute = parts[3].toIntOrNull() ?: return null
    if (month !in 1..12 || hour !in 0..23 || minute !in 0..59) return null
    val year = explicitYear ?: noticeYear(month, day, postedAt) ?: return null
    if (!YearMonth.of(year, month).isValidDay(day)) return null
    return "$year-${parts[0]}-${parts[1]}T${parts[2]}:${parts[3]}:00+09:00"
}

private fun singleField(regex: Regex, normalized: String, transform: (MatchResult) -> String): String? =
    regex.findAll(normalized).map(transform).filter(String::isNotBlank).distinct().singleOrNull()

internal fun parseApprovalReview(body: String, cardLast4: String, year: Int? = null, postedAt: Long = System.currentTimeMillis()): ApprovalReview? {
    val normalized = body.replace(Regex("""\s+"""), " ").trim()
    // Screen for bank or cancellation words outside the merchant name: a shop called "OO이자카야" is still a payment.
    val merchantText = approvalRegex.find(normalized)?.groupValues?.get(7)?.trim()
        ?: singleField(approvalMerchantRegex, normalized) { it.groupValues[1].trim() }
    val screened = merchantText?.let { normalized.replace(it, " ") } ?: normalized
    if (normalized.isBlank() || bankNoticeRegex.containsMatchIn(screened) || screened.contains("취소") || screened.contains("환불")) return null
    val directMarker = normalized.contains("[신한체크승인]") || normalized.contains("[신한승인]")
    val matchedCard = (if (directMarker) approvalCardRegex else genericCardLast4Regex)
        .findAll(normalized).map { it.groupValues[1] }.distinct().singleOrNull() ?: return null
    if (matchedCard != cardLast4) return null
    val occurredParts = approvalOccurredAtRegex.findAll(normalized).map { listOf(it.groupValues[1], it.groupValues[2], it.groupValues[3], it.groupValues[4]) }.distinct().singleOrNull()
    val occurredAt = occurredParts?.let { validOccurredAt(it, year, postedAt) }
    val amount = singleField(approvalAmountRegex, normalized) { it.groupValues[1].replace(",", "") }?.toIntOrNull()
    val merchant = singleField(approvalMerchantRegex, normalized) { it.groupValues[1].trim() }
    val structuredFieldCount = listOf(occurredAt, amount?.toString(), merchant).count { !it.isNullOrBlank() }
    val contextProof = Regex("""(?:승인|결제|거래)""").containsMatchIn(normalized) && structuredFieldCount >= 2
    if (!directMarker && !contextProof) return null
    return ApprovalReview(matchedCard, occurredAt, amount, merchant)
}

/** A withdrawal from the registered top-up account. TypeScript decides whether it is a pay top-up. */
internal data class AccountWithdrawal(
    val accountLast4: String,
    val occurredAt: String,
    val amount: Int,
    val counterparty: String,
    val notificationPostedAt: Long? = null,
) {
    fun toJson(id: String) = JSONObject()
        .put("id", id)
        .put("accountLast4", accountLast4)
        .put("occurredAt", occurredAt)
        .put("amount", amount)
        .put("counterparty", counterparty)
        .also { notificationPostedAt?.let { postedAt -> it.put("notificationPostedAt", postedAt) } }
}

/**
 * The display name the web app gave a pay top-up counterparty ("카카오페이 충전"), or null.
 * The pay list comes from the web app through syncBudgetState; Android only looks it up.
 */
internal fun payTopUpLabel(counterparty: String, payServices: JSONArray): String? {
    val compact = counterparty.lowercase().filterNot { it.isWhitespace() }
    for (index in 0 until payServices.length()) {
        val service = payServices.optJSONObject(index) ?: continue
        val patterns = service.optJSONArray("patterns") ?: continue
        val matched = (0 until patterns.length()).any { patterns.optString(it).takeIf(String::isNotEmpty)?.let(compact::contains) == true }
        if (matched) return service.optString("name").takeIf(String::isNotEmpty)?.let { "$it 충전" }
    }
    return null
}

internal fun storedPayServices(prefs: android.content.SharedPreferences): JSONArray =
    try { JSONObject(prefs.getString(BUDGET_STATE_KEY, "{}") ?: "{}").optJSONArray("payServices") ?: JSONArray() } catch (_: Exception) { JSONArray() }

/**
 * Reads a bank "출금" notice for the registered account only. The title carries "출금"; some
 * apps put it at the start of the text instead. Deposits and other accounts return null.
 */
internal fun parseAccountWithdrawal(title: String?, body: String, accountLast4: String, year: Int? = null, postedAt: Long = System.currentTimeMillis()): AccountWithdrawal? {
    var text = body.replace(Regex("""\s+"""), " ").trim()
    val titled = title?.trim() == "출금"
    if (!titled) {
        if (!text.startsWith("출금 ")) return null
        text = text.removePrefix("출금 ").trim()
    }
    val match = withdrawalRegex.find(text) ?: return null
    if (match.groupValues[3] != accountLast4) return null
    val amount = match.groupValues[1].replace(",", "").toIntOrNull()?.takeIf { it > 0 } ?: return null
    val counterparty = match.groupValues[2].trim().takeIf(String::isNotBlank) ?: return null
    val parts = listOf(4, 5, 6, 7).map { match.groupValues[it].padStart(2, '0') }
    val occurredAt = validOccurredAt(parts, year, postedAt) ?: return null
    return AccountWithdrawal(accountLast4, occurredAt, amount, counterparty)
}

internal fun approvalMatchId(approval: Approval): String {
    val merchant = approval.merchant.lowercase()
        .replace(Regex("""[\s().,_-]"""), "")
    return listOf(approval.cardLast4, approval.occurredAt, approval.amount.toString(), merchant).joinToString("|")
}

internal fun isCrossSourceApprovalDuplicate(
    previousMatchId: String,
    previousSourcePackage: String,
    previousPostedAt: Long,
    previousAlreadyPaired: Boolean,
    matchId: String,
    sourcePackage: String,
    postedAt: Long,
): Boolean = previousMatchId == matchId &&
    previousSourcePackage != sourcePackage &&
    !previousAlreadyPaired &&
    kotlin.math.abs(previousPostedAt - postedAt) <= CROSS_SOURCE_DEDUPLICATION_WINDOW_MS

internal fun enqueueApproval(
    prefs: android.content.SharedPreferences,
    approval: Approval,
    sourceId: String,
    sourcePackage: String = approval.source,
    postedAt: Long = approval.notificationPostedAt ?: System.currentTimeMillis(),
): EnqueueResult = synchronized(SMS_QUEUE_LOCK) {
    val processed = JSArray(prefs.getString(PROCESSED_SMS_KEY, "[]"))
    val processedIds = (0 until processed.length()).mapNotNull { processed.optString(it, null) }.toMutableList()
    if (sourceId in processedIds) return@synchronized EnqueueResult.DUPLICATE

    val queue = JSArray(prefs.getString(QUEUE_KEY, "[]"))
    for (index in 0 until queue.length()) {
        if (queue.optJSONObject(index)?.optString("id") == sourceId) return@synchronized EnqueueResult.DUPLICATE
    }

    // The same approval can be announced by Samsung Messages and Shinhan SOL a few
    // seconds apart. Collapse only cross-app duplicates; identical repeat payments
    // from the same app remain independent records.
    val matches = JSArray(prefs.getString(RECENT_APPROVAL_MATCHES_KEY, "[]"))
    val matchId = approvalMatchId(approval)
    for (index in 0 until matches.length()) {
        val previous = matches.optJSONObject(index) ?: continue
        val previousPostedAt = previous.optLong("postedAt", 0L)
        if (isCrossSourceApprovalDuplicate(
                previous.optString("matchId"),
                previous.optString("sourcePackage"),
                previousPostedAt,
                previous.optBoolean("paired", false),
                matchId,
                sourcePackage,
                postedAt,
            )) {
            // Consume this pairing once. A later, genuinely separate payment with
            // the same minute/merchant/amount must not be absorbed into this pair.
            previous.put("paired", true)
            processedIds.add(sourceId)
            while (processedIds.size > MAX_PROCESSED_SMS_IDS) processedIds.removeAt(0)
            val pairedProcessedJson = JSArray().also { array -> processedIds.forEach(array::put) }
            val paired = prefs.edit()
                .putString(PROCESSED_SMS_KEY, pairedProcessedJson.toString())
                .putString(RECENT_APPROVAL_MATCHES_KEY, matches.toString())
                .commit()
            return@synchronized if (paired) EnqueueResult.DUPLICATE else EnqueueResult.WRITE_FAILED
        }
    }

    queue.put(approval.toJson(sourceId))
    while (queue.length() > MAX_QUEUE_SIZE) queue.remove(0)
    matches.put(JSONObject()
        .put("matchId", matchId)
        .put("sourcePackage", sourcePackage)
        .put("postedAt", postedAt)
        .put("paired", false))
    while (matches.length() > MAX_RECENT_APPROVAL_MATCHES) matches.remove(0)
    processedIds.add(sourceId)
    while (processedIds.size > MAX_PROCESSED_SMS_IDS) processedIds.removeAt(0)
    val processedJson = JSArray().also { array -> processedIds.forEach(array::put) }
    val committed = prefs.edit()
        .putString(QUEUE_KEY, queue.toString())
        .putString(PROCESSED_SMS_KEY, processedJson.toString())
        .putString(RECENT_APPROVAL_MATCHES_KEY, matches.toString())
        .commit()
    if (committed) EnqueueResult.ADDED else EnqueueResult.WRITE_FAILED
}

internal fun enqueueReview(
    prefs: android.content.SharedPreferences,
    review: ApprovalReview,
    sourceId: String,
): EnqueueResult = synchronized(SMS_QUEUE_LOCK) {
    val processed = JSArray(prefs.getString(PROCESSED_SMS_KEY, "[]"))
    val processedIds = (0 until processed.length()).mapNotNull { processed.optString(it, null) }.toMutableList()
    if (sourceId in processedIds) return@synchronized EnqueueResult.DUPLICATE
    val queue = JSArray(prefs.getString(REVIEW_QUEUE_KEY, "[]"))
    if ((0 until queue.length()).any { queue.optJSONObject(it)?.optString("id") == sourceId }) return@synchronized EnqueueResult.DUPLICATE
    queue.put(review.toJson(sourceId))
    while (queue.length() > MAX_QUEUE_SIZE) queue.remove(0)
    processedIds.add(sourceId)
    while (processedIds.size > MAX_PROCESSED_SMS_IDS) processedIds.removeAt(0)
    val committed = prefs.edit().putString(REVIEW_QUEUE_KEY, queue.toString())
        .putString(PROCESSED_SMS_KEY, JSArray().also { array -> processedIds.forEach(array::put) }.toString()).commit()
    if (committed) EnqueueResult.ADDED else EnqueueResult.WRITE_FAILED
}

internal fun enqueueCancellation(
    prefs: android.content.SharedPreferences,
    cancellation: Approval,
    sourceId: String,
): EnqueueResult = synchronized(SMS_QUEUE_LOCK) {
    val processed = JSArray(prefs.getString(PROCESSED_SMS_KEY, "[]"))
    val processedIds = (0 until processed.length()).mapNotNull { processed.optString(it, null) }.toMutableList()
    if (sourceId in processedIds) return@synchronized EnqueueResult.DUPLICATE
    val queue = JSArray(prefs.getString(CANCELLATION_QUEUE_KEY, "[]"))
    if ((0 until queue.length()).any { queue.optJSONObject(it)?.optString("id") == sourceId }) return@synchronized EnqueueResult.DUPLICATE
    queue.put(cancellation.toJson(sourceId))
    while (queue.length() > MAX_QUEUE_SIZE) queue.remove(0)
    processedIds.add(sourceId)
    while (processedIds.size > MAX_PROCESSED_SMS_IDS) processedIds.removeAt(0)
    val committed = prefs.edit().putString(CANCELLATION_QUEUE_KEY, queue.toString())
        .putString(PROCESSED_SMS_KEY, JSArray().also { array -> processedIds.forEach(array::put) }.toString()).commit()
    if (committed) EnqueueResult.ADDED else EnqueueResult.WRITE_FAILED
}

internal fun enqueueWithdrawal(
    prefs: android.content.SharedPreferences,
    withdrawal: AccountWithdrawal,
    sourceId: String,
): EnqueueResult = synchronized(SMS_QUEUE_LOCK) {
    val processed = JSArray(prefs.getString(PROCESSED_SMS_KEY, "[]"))
    val processedIds = (0 until processed.length()).mapNotNull { processed.optString(it, null) }.toMutableList()
    if (sourceId in processedIds) return@synchronized EnqueueResult.DUPLICATE
    val queue = JSArray(prefs.getString(WITHDRAWAL_QUEUE_KEY, "[]"))
    if ((0 until queue.length()).any { queue.optJSONObject(it)?.optString("id") == sourceId }) return@synchronized EnqueueResult.DUPLICATE
    queue.put(withdrawal.toJson(sourceId))
    while (queue.length() > MAX_QUEUE_SIZE) queue.remove(0)
    processedIds.add(sourceId)
    while (processedIds.size > MAX_PROCESSED_SMS_IDS) processedIds.removeAt(0)
    val committed = prefs.edit().putString(WITHDRAWAL_QUEUE_KEY, queue.toString())
        .putString(PROCESSED_SMS_KEY, JSArray().also { array -> processedIds.forEach(array::put) }.toString()).commit()
    if (committed) EnqueueResult.ADDED else EnqueueResult.WRITE_FAILED
}

// Under the queue lock: a notice queued while this reads and writes the queue would otherwise be dropped,
// and processed_sms_ids would keep it from being queued again (error catalog E10).
internal fun acknowledgeQueue(prefs: android.content.SharedPreferences, key: String, ids: JSArray) = synchronized(SMS_QUEUE_LOCK) {
    val acknowledged = (0 until ids.length()).mapNotNull { ids.optString(it, null) }.toSet()
    val queue = JSArray(prefs.getString(key, "[]"))
    val remaining = JSArray()
    for (index in 0 until queue.length()) {
        val item = queue.optJSONObject(index) ?: continue
        if (item.optString("id") !in acknowledged) remaining.put(item)
    }
    prefs.edit().putString(key, remaining.toString()).apply()
}

// Decision 2026-12-03: every payment and pay top-up gets its own notice so a
// later one never overwrites an earlier one; the shade bundles them under the app.
internal const val PAYMENT_NOTIFICATION_GROUP = "payments"
private const val PAYMENT_SUMMARY_NOTIFICATION_ID = 2000

/** A stable notice id per queued item, clear of the fixed ids 2000-2999 and the verify tool. */
internal fun paymentNotificationId(sourceId: String) = 100_000 + (sourceId.hashCode() and 0x7fffffff) % 800_000

internal fun approvalNotificationTitle(approval: Approval) = "${approval.merchant} ${"%,d".format(approval.amount)}원 승인"

private fun ensurePaymentChannel(context: Context): String {
    val channelId = "sms_approvals"
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        NotificationManagerCompat.from(context).createNotificationChannel(NotificationChannel(channelId, "승인 결제", NotificationManager.IMPORTANCE_HIGH))
    }
    return channelId
}

internal fun canPostNotifications(context: Context) =
    android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.TIRAMISU ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

internal fun openAppIntent(context: Context, requestCode: Int): PendingIntent? {
    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    } ?: return null
    return PendingIntent.getActivity(context, requestCode, launchIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}

/** Keeps the group summary in step with the payment notices still showing. */
internal fun refreshPaymentGroupSummary(context: Context, justCancelled: Set<Int> = emptySet()) {
    try {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        // A notice cancelled a moment ago can still be listed as active.
        val count = manager.activeNotifications.count { it.notification.group == PAYMENT_NOTIFICATION_GROUP && it.id != PAYMENT_SUMMARY_NOTIFICATION_ID && it.id !in justCancelled }
        if (count == 0 || !canPostNotifications(context)) { manager.cancel(PAYMENT_SUMMARY_NOTIFICATION_ID); return }
        val summary = NotificationCompat.Builder(context, ensurePaymentChannel(context))
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("새 결제 ${count}건")
            .setGroup(PAYMENT_NOTIFICATION_GROUP)
            .setGroupSummary(true)
            .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
            .setAutoCancel(true)
            .also { builder -> openAppIntent(context, PAYMENT_SUMMARY_NOTIFICATION_ID)?.let(builder::setContentIntent) }
        NotificationManagerCompat.from(context).notify(PAYMENT_SUMMARY_NOTIFICATION_ID, summary.build())
    } catch (error: Exception) {
        Log.e(SMS_LOG_TAG, "Failed to refresh payment notification summary", error)
    }
}

/** Removes every payment notice once the person is looking at the app. */
internal fun clearPaymentNotifications(context: Context) {
    try {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.activeNotifications.filter { it.notification.group == PAYMENT_NOTIFICATION_GROUP || it.id == PAYMENT_SUMMARY_NOTIFICATION_ID }.forEach { manager.cancel(it.tag, it.id) }
    } catch (error: Exception) {
        Log.e(SMS_LOG_TAG, "Failed to clear payment notifications", error)
    }
}

internal fun postApprovalQueuedNotification(
    context: Context,
    prefs: android.content.SharedPreferences,
    eventId: String,
    approval: Approval,
    sourceId: String,
    budgetAlert: String?,
) {
    try {
        if (!canPostNotifications(context)) {
            recordSmsDiagnostic(prefs, eventId, SmsDiagnosticStage.NOTIFICATION_FAILED, status = "skipped", errorType = "NotificationPermissionDenied")
            return
        }
        val notificationId = paymentNotificationId(sourceId)
        val notification = NotificationCompat.Builder(context, ensurePaymentChannel(context))
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(if (budgetAlert == null) approvalNotificationTitle(approval) else "지원금 사용 경고")
            .setContentText(budgetAlert ?: "앱을 열면 자동 반영됩니다.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setGroup(PAYMENT_NOTIFICATION_GROUP)
            .also { builder -> openAppIntent(context, notificationId)?.let(builder::setContentIntent) }
        // No classify buttons: the person classifies in the app (decision 2026-12-03).
        NotificationManagerCompat.from(context).notify(notificationId, notification.build())
        refreshPaymentGroupSummary(context)
        recordSmsDiagnostic(prefs, eventId, SmsDiagnosticStage.NOTIFICATION_POSTED, status = "success")
    } catch (error: Exception) {
        recordSmsDiagnostic(prefs, eventId, SmsDiagnosticStage.NOTIFICATION_FAILED, status = "error", errorType = error.javaClass.simpleName)
        Log.e(SMS_LOG_TAG, "Failed to post approval notification", error)
    }
}

internal fun postReviewNotification(context: Context, prefs: android.content.SharedPreferences, eventId: String, title: String, text: String, notificationId: Int = 2004) {
    try {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val channelId = "sms_approvals"
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            NotificationManagerCompat.from(context).createNotificationChannel(NotificationChannel(channelId, "승인 결제", NotificationManager.IMPORTANCE_HIGH))
        }
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply { addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP) }
        val contentIntent = launchIntent?.let { PendingIntent.getActivity(context, notificationId, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
        val notification = NotificationCompat.Builder(context, channelId).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title).setContentText(text).setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setGroup(PAYMENT_NOTIFICATION_GROUP)
            .also { builder -> contentIntent?.let(builder::setContentIntent) }
        NotificationManagerCompat.from(context).notify(notificationId, notification.build())
        refreshPaymentGroupSummary(context)
        recordSmsDiagnostic(prefs, eventId, SmsDiagnosticStage.NOTIFICATION_POSTED, status = "success")
    } catch (error: Exception) {
        recordSmsDiagnostic(prefs, eventId, SmsDiagnosticStage.NOTIFICATION_FAILED, status = "error", errorType = error.javaClass.simpleName)
    }
}

@CapacitorPlugin(name = "SmsBridge")
class SmsBridgePlugin : Plugin() {
    companion object {
        @Volatile private var activeInstance: WeakReference<SmsBridgePlugin>? = null

        internal fun notifyApprovalQueued() {
            activeInstance?.get()?.emitApprovalQueued()
        }
    }

    private val opened by lazy { recoveringSecureSmsPreferences(context) }
    private val prefs get() = opened.first
    /** Told to the screen once, when the settings file had to be made again (error catalog E05). */
    @Volatile private var settingsResetReported = false

    override fun load() {
        super.load()
        activeInstance = WeakReference(this)
    }

    override fun handleOnDestroy() {
        if (activeInstance?.get() === this) activeInstance = null
        super.handleOnDestroy()
    }

    private fun emitApprovalQueued() {
        notifyListeners("approvalReceived", JSObject())
    }

    @com.getcapacitor.PluginMethod
    fun configure(call: PluginCall) {
        val card = call.getString("cardLast4")?.filter { it.isDigit() }
        if (card?.length != 4) { call.reject("cardLast4 must be four digits"); return }
        prefs.edit().putString(CARD_KEY, card).apply()
        call.resolve()
    }

    /** Four digits register the top-up account; an empty value removes it. */
    @com.getcapacitor.PluginMethod
    fun configureTopUpAccount(call: PluginCall) {
        val account = call.getString("accountLast4")?.filter { it.isDigit() }.orEmpty()
        when (account.length) {
            0 -> prefs.edit().remove(TOPUP_ACCOUNT_KEY).apply()
            4 -> prefs.edit().putString(TOPUP_ACCOUNT_KEY, account).apply()
            else -> { call.reject("accountLast4 must be four digits or empty"); return }
        }
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun clearConfiguration(call: PluginCall) {
        prefs.edit().remove(CARD_KEY).apply()
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun getNotificationAccessStatus(call: PluginCall) {
        call.resolve(JSObject().put("granted", NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)))
    }

    /** `connected`: Android is handing notices to the app now, not only showing access as allowed (error catalog E20). */
    @com.getcapacitor.PluginMethod
    fun getNotificationListenerStatus(call: PluginCall) {
        call.resolve(JSObject().put("granted", notificationAccessGranted(context)).put("connected", ShinhanMessageNotificationListener.connected))
    }

    @com.getcapacitor.PluginMethod
    fun reconnectNotificationListener(call: PluginCall) {
        requestListenerRebind(context)
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun openNotificationListenerSettings(call: PluginCall) {
        try {
            call.resolve(JSObject().put("singleSwitch", openListenerSettings(context)))
        } catch (error: Exception) {
            call.reject("Notification access settings could not be opened", error)
        }
    }

    @com.getcapacitor.PluginMethod
    fun openNotificationAccessSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve()
        } catch (error: Exception) {
            call.reject("Notification access settings could not be opened", error)
        }
    }


    @com.getcapacitor.PluginMethod
    fun getConfiguration(call: PluginCall) {
        val settings = JSObject().put("cardLast4", prefs.getString(CARD_KEY, "") ?: "").put("topUpAccountLast4", prefs.getString(TOPUP_ACCOUNT_KEY, "") ?: "")
        if (opened.second == SecurePrefsState.RECREATED && !settingsResetReported) {
            settingsResetReported = true
            settings.put("settingsReset", true)
        }
        call.resolve(settings)
    }    @com.getcapacitor.PluginMethod
    fun syncBudgetState(call: PluginCall) {
        val categoryLimits = call.getObject("categoryLimits") ?: JSObject()
        val categorySpent = call.getObject("categorySpent") ?: JSObject()
        val alertCategories = call.getArray("alertCategories") ?: JSArray()
        val thresholds = call.getArray("thresholds") ?: JSArray()
        val periodKey = call.getString("periodKey") ?: ""
        val state = JSONObject()
            .put("categoryLimits", JSONObject(categoryLimits.toString()))
            .put("categorySpent", JSONObject(categorySpent.toString()))
            .put("alertCategories", alertCategories)
            .put("thresholds", thresholds)
            .put("periodKey", periodKey)
            .put("periodStart", call.getString("periodStart") ?: "")
            .put("periodEnd", call.getString("periodEnd") ?: "")
            .put("rules", call.getArray("rules") ?: JSArray())
            .put("payServices", call.getArray("payServices") ?: JSArray())
        prefs.edit().putString(BUDGET_STATE_KEY, state.toString()).apply()
        call.resolve()
    }
    @com.getcapacitor.PluginMethod
    fun injectTestApproval(call: PluginCall) {
        if (!isDebugBuild(context)) { call.reject("Test approval injection is available in debug builds only"); return }
        val card = call.getString("cardLast4")?.filter { it.isDigit() } ?: prefs.getString(CARD_KEY, "4321") ?: "4321"
        val approval = Approval(
            card,
            call.getString("occurredAt") ?: java.time.OffsetDateTime.now().toString(),
            call.getInt("amount") ?: 30000,
            call.getString("merchant") ?: "테스트 가맹점"
        )
        val queue = JSArray(prefs.getString(QUEUE_KEY, "[]"))
        queue.put(approval.toJson())
        while (queue.length() > 20) queue.remove(0)
        prefs.edit().putString(QUEUE_KEY, queue.toString()).apply()
        showInjectedNotification(consumeBudgetAlert(prefs, approval))
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun injectTestNotificationApproval(call: PluginCall) {
        if (!isDebugBuild(context)) { call.reject("Test approval injection is available in debug builds only"); return }
        val card = call.getString("cardLast4")?.filter { it.isDigit() } ?: prefs.getString(CARD_KEY, "4321") ?: "4321"
        val postedAt = System.currentTimeMillis()
        val approval = Approval(
            card,
            call.getString("occurredAt") ?: java.time.OffsetDateTime.now().withSecond(0).withNano(0).toString(),
            call.getInt("amount") ?: 5000,
            call.getString("merchant") ?: "테스트 가맹점",
            notificationPostedAt = postedAt,
            source = "notification",
        )
        val eventId = newSmsDiagnosticEventId()
        val sourceId = notificationSourceId(approval, postedAt, "developer-replay")
        when (enqueueApproval(prefs, approval, sourceId)) {
            EnqueueResult.ADDED -> {
                recordSmsDiagnostic(prefs, eventId, SmsDiagnosticStage.QUEUE_COMMITTED, status = "success", queueSize = JSArray(prefs.getString(QUEUE_KEY, "[]")).length())
                showInjectedNotification(consumeBudgetAlert(prefs, approval))
                notifyApprovalQueued()
                call.resolve(JSObject().put("id", sourceId))
            }
            EnqueueResult.DUPLICATE -> call.resolve(JSObject().put("id", sourceId))
            EnqueueResult.WRITE_FAILED -> call.reject("Test notification approval could not be queued")
        }
    }

    private fun showInjectedNotification(budgetAlert: String?) {
        if (!isDebugBuild(context)) return
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val channelId = "sms_approvals"
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            val channel = NotificationChannel(channelId, "승인 결제", NotificationManager.IMPORTANCE_HIGH)
            NotificationManagerCompat.from(context).createNotificationChannel(channel)
        }
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(context, 2002, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val notification = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(if (budgetAlert == null) "테스트 승인 결제" else "지원금 사용 경고")
            .setContentText(budgetAlert ?: "테스트 승인 결제가 수신되었습니다.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .also { builder -> contentIntent?.let(builder::setContentIntent) }
            .build()
        try {
            NotificationManagerCompat.from(context).notify(2002, notification)
        } catch (error: SecurityException) {
            Log.w(SMS_LOG_TAG, "Test notification was blocked", error)
        }
    }
    @com.getcapacitor.PluginMethod
    fun scheduleTestApproval(call: PluginCall) {
        if (!isDebugBuild(context)) { call.reject("Test approval injection is available in debug builds only"); return }
        val approvalObject = call.getObject("approval") ?: JSObject()
        val card = approvalObject.getString("cardLast4")?.filter { it.isDigit() } ?: prefs.getString(CARD_KEY, "4321") ?: "4321"
        val approval = Approval(
            card,
            approvalObject.getString("occurredAt") ?: java.time.OffsetDateTime.now().toString(),
            approvalObject.getInteger("amount") ?: 30000,
            approvalObject.getString("merchant") ?: "테스트 가맹점"
        )
        val delayMs = call.getInt("delayMs")?.coerceIn(1_000, 60_000) ?: 10_000
        Handler(Looper.getMainLooper()).postDelayed({
            val queue = JSArray(prefs.getString(QUEUE_KEY, "[]"))
            queue.put(approval.toJson())
            while (queue.length() > 20) queue.remove(0)
            prefs.edit().putString(QUEUE_KEY, queue.toString()).apply()
            showInjectedNotification(consumeBudgetAlert(prefs, approval))
        }, delayMs.toLong())
        call.resolve()
    }
    @com.getcapacitor.PluginMethod
    fun consumePendingApprovals(call: PluginCall) {
        // Reading is deliberately non-destructive. JavaScript acknowledges only after its local ledger is saved.
        val queue = JSArray(prefs.getString(QUEUE_KEY, "[]"))
        call.resolve(JSObject().put("items", queue))
    }

    @com.getcapacitor.PluginMethod
    fun consumePendingApprovalReviews(call: PluginCall) {
        call.resolve(JSObject().put("items", JSArray(prefs.getString(REVIEW_QUEUE_KEY, "[]"))))
    }

    @com.getcapacitor.PluginMethod
    fun acknowledgePendingApprovalReviews(call: PluginCall) {
        acknowledgeQueue(prefs, REVIEW_QUEUE_KEY, call.getArray("ids") ?: JSArray())
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun consumePendingCancellations(call: PluginCall) {
        call.resolve(JSObject().put("items", JSArray(prefs.getString(CANCELLATION_QUEUE_KEY, "[]"))))
    }

    @com.getcapacitor.PluginMethod
    fun acknowledgePendingCancellations(call: PluginCall) {
        acknowledgeQueue(prefs, CANCELLATION_QUEUE_KEY, call.getArray("ids") ?: JSArray())
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun consumePendingWithdrawals(call: PluginCall) {
        call.resolve(JSObject().put("items", JSArray(prefs.getString(WITHDRAWAL_QUEUE_KEY, "[]"))))
    }

    @com.getcapacitor.PluginMethod
    fun acknowledgePendingWithdrawals(call: PluginCall) {
        acknowledgeQueue(prefs, WITHDRAWAL_QUEUE_KEY, call.getArray("ids") ?: JSArray())
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun acknowledgePendingApprovals(call: PluginCall) {
        acknowledgeQueue(prefs, QUEUE_KEY, call.getArray("ids") ?: JSArray())
        call.resolve()
    }

    // Called only while the app is in front: a payment the app saved in the background
    // keeps its notice until the person opens the app.
    @com.getcapacitor.PluginMethod
    fun clearPaymentNotifications(call: PluginCall) {
        clearPaymentNotifications(context)
        call.resolve()
    }

    @com.getcapacitor.PluginMethod
    fun getSmsDiagnostics(call: PluginCall) {
        val history = try {
            JSArray(prefs.getString(SMS_DIAGNOSTICS_KEY, "[]"))
        } catch (_: Exception) {
            JSArray()
        }
        call.resolve(JSObject().put("items", history))
    }

    @com.getcapacitor.PluginMethod
    fun clearSmsDiagnostics(call: PluginCall) {
        if (prefs.edit().remove(SMS_DIAGNOSTICS_KEY).commit()) call.resolve()
        else call.reject("SMS diagnostics could not be cleared")
    }
}
