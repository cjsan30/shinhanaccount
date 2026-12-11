import type { BudgetKey } from './budget';
import { applyCancellation, applyPayment, getAutoCancellationMatch, type Ledger } from './ledger';
import { isBeforePeriodBounds, isInPeriodBounds, selectInPeriodScope, type PeriodScope } from './periodSelectors';
import type { PaymentClassification } from './sms';
import type { NativeApproval, NativeApprovalReview, NativeCancellation } from '../native/smsBridge';

export type CrossedBudgetAlert = { alerts: number[]; bucket: BudgetKey; category?: string };

export type ApprovalBatchInput = {
  ledger: Ledger;
  approvals: NativeApproval[];
  reviews: NativeApprovalReview[];
  cancellations: NativeCancellation[];
  scope: PeriodScope;
  limits: Record<BudgetKey, number>;
  categoryLimits: Record<string, number>;
  classify: (merchant: string, amount: number) => PaymentClassification;
};

export type ApprovalBatchResult = {
  /** The ledger to persist before anything is acknowledged on the native side. */
  ledger: Ledger;
  /** Approvals that were applied. Every consumed approval is still acknowledged. */
  appliedApprovals: NativeApproval[];
  /** Approvals of a period that has ended, recorded in that period without budget alerts. */
  pastPeriodApprovals: NativeApproval[];
  /** Incomplete approvals the user still has to confirm. */
  reviews: NativeApprovalReview[];
  /** Incomplete approvals outside the period, acknowledged without a form. */
  skippedReviewIds: string[];
  autoCancelled: NativeCancellation[];
  reviewCancellations: NativeCancellation[];
  crossedAlerts: CrossedBudgetAlert[];
};

/**
 * Applies one batch read from the native queues. Like imports, approvals between
 * the period's 11th and 10th are stored even before the deposit (they become
 * 사업 무관 until the deposit). A delayed approval of a period that has ended is
 * recorded in that period without alerts (decision 2026-12-10, error catalog E16);
 * one dated after this period cannot be a real payment yet and is dropped.
 * Incomplete approvals open a form when they would count or belong to an ended period.
 */
export function applyApprovalBatch(input: ApprovalBatchInput): ApprovalBatchResult {
  const appliedApprovals = input.approvals.filter((approval) => isInPeriodBounds(approval, input.scope));
  const pastPeriodApprovals = input.approvals.filter((approval) => isBeforePeriodBounds(approval, input.scope));
  const pastReviewIds = new Set(input.reviews.filter((review) => review.occurredAt && isBeforePeriodBounds({ occurredAt: review.occurredAt }, input.scope)).map((review) => review.id));
  const reviews = [...selectInPeriodScope(input.reviews, input.scope), ...input.reviews.filter((review) => pastReviewIds.has(review.id))];
  const skippedReviewIds = input.reviews.filter((review) => !reviews.includes(review)).map((review) => review.id);
  let ledger = input.ledger;
  const crossedAlerts: CrossedBudgetAlert[] = [];
  for (const approval of appliedApprovals) {
    const applied = applyPayment(ledger, approval, input.limits, input.categoryLimits, input.classify, input.scope.period);
    ledger = applied.ledger;
    if (applied.alerts.length) crossedAlerts.push({ alerts: applied.alerts, bucket: applied.entry.bucket ?? 'resident', category: applied.entry.category });
  }
  for (const approval of pastPeriodApprovals) {
    ledger = applyPayment(ledger, approval, input.limits, input.categoryLimits, input.classify, input.scope.period).ledger;
  }
  const autoCancelled: NativeCancellation[] = [];
  const reviewCancellations: NativeCancellation[] = [];
  for (const cancellation of input.cancellations) {
    const match = getAutoCancellationMatch(ledger, cancellation);
    if (match) {
      ledger = applyCancellation(ledger, match.id, cancellation.amount, cancellation.occurredAt);
      autoCancelled.push(cancellation);
    } else reviewCancellations.push(cancellation);
  }
  return { ledger, appliedApprovals, pastPeriodApprovals, reviews, skippedReviewIds, autoCancelled, reviewCancellations, crossedAlerts };
}
