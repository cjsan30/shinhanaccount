package io.github.cjsan30.shinhanhae.calculator

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.json.JSONArray
import org.json.JSONObject

class SmsApprovalParserTest {
    @Test
    fun `allows only the configured approval notification apps`() {
        assertTrue("com.samsung.android.messaging" in supportedApprovalNotificationPackages)
        assertTrue("com.shinhan.sbanking" in supportedApprovalNotificationPackages)
        assertTrue("com.shinhancard.smartshinhan" in supportedApprovalNotificationPackages)
        assertTrue("com.shcard.smartpay" in supportedApprovalNotificationPackages)
        assertFalse("com.example.untrusted" in supportedApprovalNotificationPackages)
    }

    @Test
    fun `policy period runs from the 14th through the next month 10th`() {
        assertFalse(isApprovalInPolicyPeriod("2026-08-14T00:00:00+09:00", "2026-08"))
        assertTrue(isApprovalInPolicyPeriod("2026-08-15T00:00:00+09:00", "2026-08"))
        assertTrue(isApprovalInPolicyPeriod("2026-08-01T00:00:00+09:00", "2026-08", "2026-08-01", "2026-08-31"))
        assertFalse(isApprovalInPolicyPeriod("2026-09-01T00:00:00+09:00", "2026-08", "2026-08-01", "2026-08-31"))
        assertTrue(isApprovalInPolicyPeriod("2026-09-10T23:59:59+09:00", "2026-08"))
        assertFalse(isApprovalInPolicyPeriod("2026-09-11T00:00:00+09:00", "2026-08"))
        assertFalse(isApprovalInPolicyPeriod("2026-09-13T23:59:59+09:00", "2026-09"))
    }
    @Test
    fun parsesWebOriginatedApprovalWithLineBreaks() {
        val approval = parseApproval(
            """[Web발신]
                [신한체크승인] 홍*동(4321) 08/18 19:20
                (금액) 8,000원 테스트 가맹점
            """.trimIndent(),
            "4321",
            2026
        )

        requireNotNull(approval)
        assertEquals("4321", approval.cardLast4)
        assertEquals("2026-08-18T19:20:00+09:00", approval.occurredAt)
        assertEquals(8000, approval.amount)
        assertEquals("테스트 가맹점", approval.merchant)
    }

    @Test
    fun rejectsAnApprovalForAnotherCard() {
        assertNull(parseApproval("[신한체크승인] 홍*동(4321) 08/18 19:20 (금액)8,000원 테스트", "1111", 2026))
    }

    @Test
    fun parsesObservedGs25Approval() {
        val approval = parseApproval(
            "[Web발신] [신한체크승인] 홍*동(4321) 08/19 00:30 (금액)1,700원 지에스(GS)25 울산대점",
            "4321",
            2026,
        )

        requireNotNull(approval)
        assertEquals(1700, approval.amount)
        assertEquals("지에스(GS)25 울산대점", approval.merchant)
    }

    @Test
    fun parsesObservedCafeApproval() {
        val approval = parseApproval(
            "[Web발신] [신한체크승인] 홍*동(4321) 08/18 19:18 (금액)4,700원 갈바트카페 울산무거점",
            "4321",
            2026,
        )

        requireNotNull(approval)
        assertEquals(4700, approval.amount)
        assertEquals("갈바트카페 울산무거점", approval.merchant)
    }

    @Test
    fun parsesObservedSolPayApproval() {
        val approval = parseApproval(
            """[신한카드]
                [신한체크승인] 홍*동(4321)
                - 승인일시: 09/18 13:29
                - 승인금액: 1,230원
                - 가맹점명: 씨유 양곡빌리지점
                [신한카드 1544-7000]""".trimIndent(),
            "4321",
            2026,
        )

        requireNotNull(approval)
        assertEquals("2026-09-18T13:29:00+09:00", approval.occurredAt)
        assertEquals(1230, approval.amount)
        assertEquals("씨유 양곡빌리지점", approval.merchant)
    }

    @Test
    fun parsesSolPayApprovalWhenFieldLabelsVary() {
        val approval = parseApproval(
            """[신한체크승인] 홍*동(4321)
                - 거래시간: 09/18 13:29
                - 결제금액: 1,230원
                - 결제처: 씨유 양곡빌리지점""".trimIndent(),
            "4321",
            2026,
        )

        requireNotNull(approval)
        assertEquals("2026-09-18T13:29:00+09:00", approval.occurredAt)
        assertEquals(1230, approval.amount)
        assertEquals("씨유 양곡빌리지점", approval.merchant)
    }

    @Test
    fun rejectsSolPayApprovalWithConflictingAmounts() {
        assertNull(parseApproval(
            """[신한체크승인] 홍*동(4321)
                - 승인일시: 09/18 13:29
                - 승인금액: 1,230원
                - 결제금액: 9,999원
                - 가맹점명: 씨유 양곡빌리지점""".trimIndent(),
            "4321",
            2026,
        ))
    }

    @Test
    fun `keeps incomplete approval as review instead of auto registering`() {
        val review = parseApprovalReview("""[신한체크승인] 홍*동(4321) - 승인금액: 1,230원""", "4321", 2026)
        requireNotNull(review)
        assertEquals(1230, review.amount)
        assertNull(review.occurredAt)
        assertNull(parseApproval("""[신한체크승인] 홍*동(4321) - 승인금액: 1,230원""", "4321", 2026))
    }

    @Test
    fun `keeps conflicting structured values as review instead of choosing one`() {
        val body = """[신한체크승인] 홍*동(4321) - 승인일시: 09/18 13:29 - 승인금액: 1,230원 - 결제금액: 9,999원 - 가맹점명: 씨유"""
        val review = parseApprovalReview(body, "4321", 2026)
        requireNotNull(review)
        assertNull(review.amount)
        assertNull(parseApproval(body, "4321", 2026))
    }

    @Test
    fun `accepts structured approval proof without the legacy marker`() {
        val approval = parseApproval(
            """신한카드 홍*동(4321) 결제일시: 09/18 13:29 결제금액: 1,230원 결제처: 씨유 양곡빌리지점""",
            "4321",
            2026,
        )
        requireNotNull(approval)
        assertEquals(1230, approval.amount)
    }

    @Test
    fun `rejects structured notice with one field and no marker`() {
        assertNull(parseApprovalReview("""신한카드 홍*동(4321) 결제금액: 1,230원""", "4321", 2026))
    }

    @Test
    fun `rejects invalid approval date instead of guessing`() {
        assertNull(parseApproval("""[신한체크승인] 홍*동(4321) - 승인일시: 02/30 13:29 - 승인금액: 1,230원 - 가맹점명: 씨유""", "4321", 2026))
    }

    @Test
    fun `does not treat account transfer notice as approval`() {
        assertNull(parseApprovalReview("""[신한체크승인] 홍*동(4321) 출금 1,230원""", "4321", 2026))
    }

    @Test
    fun `accepts an approval whose merchant name holds a bank word`() {
        val body = """[신한체크승인] 홍*동(4321) 12/09 19:30 (금액)23,000원 테스트이자카야"""
        assertNotNull(parseApprovalReview(body, "4321", 2026))
        val approval = requireNotNull(parseApproval(body, "4321", 2026))
        assertEquals(23000, approval.amount)
        assertEquals("테스트이자카야", approval.merchant)
    }

    @Test
    fun `accepts a labelled approval whose merchant name holds a bank or refund word`() {
        val body = """[신한체크승인] 홍*동(4321) - 승인일시: 12/09 19:30 - 승인금액: 8,000원 - 가맹점명: 입금환불없는식당"""
        assertNotNull(parseApprovalReview(body, "4321", 2026))
        assertEquals("입금환불없는식당", requireNotNull(parseApproval(body, "4321", 2026)).merchant)
    }

    @Test
    fun `still rejects a bank word outside the merchant name`() {
        assertNull(parseApprovalReview("""[신한체크승인] 홍*동(4321) - 승인일시: 12/09 19:30 - 출금금액: 8,000원 - 가맹점명: 씨유""", "4321", 2026))
    }

    @Test
    fun `parses observed Shinhan check cancellation`() {
        val cancellation = parseCancellation("""[Web발신] [신한체크취소] 홍*동(8765) 07/09 11:30 (금액)47,800원 SR""", "8765", 2026)
        requireNotNull(cancellation)
        assertEquals("2026-07-09T11:30:00+09:00", cancellation.occurredAt)
        assertEquals(47800, cancellation.amount)
        assertEquals("SR", cancellation.merchant)
    }

    @Test
    fun `does not parse full credit cancellation as check cancellation`() {
        assertNull(parseCancellation("""[신한체크전액신용취소] 홍*동(8765) 07/09 11:30 (금액)47,800원 SR""", "8765", 2026))
    }

    @Test
    fun `parses structured SOL Pay cancellation only with every field`() {
        val cancellation = parseCancellation(
            """[신한체크취소] 홍*동(8765) - 취소일시: 07/09 11:30 - 취소금액: 47,800원 - 가맹점명: SR""",
            "8765",
            2026,
        )
        requireNotNull(cancellation)
        assertEquals("SR", cancellation.merchant)
        assertNull(parseCancellation("""[신한체크취소] 홍*동(8765) - 취소금액: 47,800원 - 가맹점명: SR""", "8765", 2026))
    }

    @Test
    fun `rejects cancellation for another card`() {
        assertNull(parseCancellation("""[신한체크취소] 홍*동(8765) 07/09 11:30 (금액)47,800원 SR""", "4321", 2026))
    }

    @Test
    fun notificationIdentityKeepsIdenticalSameMinutePaymentsWhenPostedMillisecondsDiffer() {
        val approval = Approval("4321", "2026-08-19T12:30:00+09:00", 1700, "지에스(GS)25 울산대점")
        val first = notificationSourceId(approval, 1000L, "conversation-1")
        val repeated = notificationSourceId(approval, 1000L, "conversation-1")
        val second = notificationSourceId(approval, 2000L, "conversation-1")

        assertEquals(first, repeated)
        org.junit.Assert.assertNotEquals(first, second)
    }

    @Test
    fun `collapses matching Samsung Messages and Shinhan SOL approvals`() {
        val approval = Approval("4321", "2026-08-19T12:30:00+09:00", 1700, "지에스(GS)25 울산대점")
        val matchId = approvalMatchId(approval)

        assertTrue(isCrossSourceApprovalDuplicate(
            matchId,
            "com.samsung.android.messaging",
            1_000L,
            false,
            matchId,
            "com.shinhan.sbanking",
            30_000L,
        ))
    }

    @Test
    fun `keeps identical repeat approvals from the same app`() {
        val approval = Approval("4321", "2026-08-19T12:30:00+09:00", 1700, "지에스(GS)25 울산대점")
        val matchId = approvalMatchId(approval)

        assertFalse(isCrossSourceApprovalDuplicate(
            matchId,
            "com.samsung.android.messaging",
            1_000L,
            false,
            matchId,
            "com.samsung.android.messaging",
            30_000L,
        ))
    }

    @Test
    fun `does not reuse an already paired approval for a later payment`() {
        val approval = Approval("4321", "2026-08-19T12:30:00+09:00", 1700, "지에스(GS)25 울산대점")
        val matchId = approvalMatchId(approval)

        assertFalse(isCrossSourceApprovalDuplicate(
            matchId,
            "com.samsung.android.messaging",
            1_000L,
            true,
            matchId,
            "com.shinhan.sbanking",
            30_000L,
        ))
    }

    @Test
    fun `reads a withdrawal notice of the registered top-up account`() {
        val withdrawal = parseAccountWithdrawal("출금", "10,000원 테스트페이 입출금(1234)\n11.05 09:07", "1234", 2026)
        assertEquals(AccountWithdrawal("1234", "2026-11-05T09:07:00+09:00", 10000, "테스트페이 입출금"), withdrawal)
    }

    @Test
    fun `reads a withdrawal notice whose title is folded into the text`() {
        val withdrawal = parseAccountWithdrawal(null, "출금 3,500원 테스트페이 입출금(1234) 11.25 19:46", "1234", 2026)
        assertEquals(3500, withdrawal?.amount)
        assertEquals("2026-11-25T19:46:00+09:00", withdrawal?.occurredAt)
    }

    @Test
    fun `ignores deposits, other accounts and broken dates`() {
        assertNull(parseAccountWithdrawal("입금", "10,000원 테스트페이 입출금(1234) 11.25 19:46", "1234", 2026))
        assertNull(parseAccountWithdrawal("출금", "10,000원 테스트페이 입출금(9999) 11.25 19:46", "1234", 2026))
        assertNull(parseAccountWithdrawal("출금", "10,000원 테스트페이 입출금(1234) 13.25 19:46", "1234", 2026))
        assertNull(parseAccountWithdrawal("출금", "0원 테스트페이 입출금(1234) 11.25 19:46", "1234", 2026))
        assertNull(parseAccountWithdrawal(null, "10,000원 테스트페이 입출금(1234) 11.25 19:46", "1234", 2026))
    }

    @Test
    fun `names a pay top-up only from the synced pay list`() {
        val services = JSONArray().put(JSONObject().put("name", "카카오페이").put("patterns", JSONArray().put("카카오페이").put("kakaopay")))
        assertEquals("카카오페이 충전", payTopUpLabel("카카오페이 입출금", services))
        assertEquals("카카오페이 충전", payTopUpLabel("KakaoPay", services))
        assertNull(payTopUpLabel("테스트 부동산 월세", services))
        assertNull(payTopUpLabel("카카오페이 입출금", JSONArray()))
    }

    @Test
    fun `gives each payment its own notice id and title`() {
        val first = paymentNotificationId("notification-a")
        assertEquals(first, paymentNotificationId("notification-a"))
        assertTrue(first != paymentNotificationId("notification-b"))
        assertTrue(listOf("notification-a", "notification-b", "x").all { paymentNotificationId(it) in 100_000 until 900_000 })
        assertEquals("GS25 5,000원 승인", approvalNotificationTitle(Approval("1234", "2026-12-03T10:00:00+09:00", 5000, "GS25")))
    }

    private fun koreaMillis(text: String) = java.time.OffsetDateTime.parse(text).toInstant().toEpochMilli()

    @Test
    fun `gives a notice the year nearest its posting, not the year it is processed (error catalog E03)`() {
        val newYear = koreaMillis("2027-01-01T00:00:30+09:00")
        assertEquals(2026, noticeYear(12, 31, newYear))
        assertEquals(2027, noticeYear(1, 1, newYear))
        assertEquals(2027, noticeYear(1, 1, koreaMillis("2026-12-31T23:59:50+09:00")))
        // Korea time decides the posting date, whatever time zone the phone uses.
        assertEquals(2026, noticeYear(12, 31, koreaMillis("2026-12-31T16:00:00+00:00")))
        val approval = parseApproval("[신한체크승인] 홍*동(4321) 12/31 23:58 (금액) 8,000원 테스트 가맹점", "4321", postedAt = newYear)
        assertEquals("2026-12-31T23:58:00+09:00", approval?.occurredAt)
        assertEquals("2026-12-31T23:58:00+09:00", parseCancellation("[신한체크취소] 홍*동(4321) 12/31 23:58 (금액) 8,000원 테스트 가맹점", "4321", postedAt = newYear)?.occurredAt)
        assertEquals("2026-12-31T23:58:00+09:00", parseAccountWithdrawal("출금", "10,000원 받는곳(1234) 12.31 23:58", "1234", postedAt = newYear)?.occurredAt)
    }

    @Test
    fun `keeps listening when an approval amount is too large or only commas (error catalog E04)`() {
        val tooLarge = "[신한체크승인] 홍*동(4321) 08/18 19:20 (금액) 99,999,999,999원 테스트 가맹점"
        assertNull(parseApproval(tooLarge, "4321", 2026))
        val review = parseApprovalReview(tooLarge, "4321", 2026)
        requireNotNull(review)
        assertNull(review.amount)
        assertNull(parseApproval("[신한체크승인] 홍*동(4321) 08/18 19:20 (금액) ,원 테스트 가맹점", "4321", 2026))
    }
}
