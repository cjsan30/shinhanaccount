import { describe, expect, it } from 'vitest';
import { POLICY_ITEMS } from './policy';
import { buildReportSummary, type ReportSummaryInput } from './reportSummary';

const food = POLICY_ITEMS.find((item) => item.key === 'food')!;
const cafe = POLICY_ITEMS.find((item) => item.bucket === 'studySpace')!;

const input = (planConfirmed: boolean): ReportSummaryInput => ({
  periodKey: '2026-12',
  planConfirmed,
  budgetLimits: { resident: 500000, studySpace: 200000 },
  categoryLimits: { [food.ledgerCategories[0]]: 100000, [cafe.ledgerCategories[0]]: 100000 },
  totalUsed: 7000,
  spentByBucket: { resident: 5000, studySpace: 2000 },
  itemUsage: [{ item: food, spent: 5000, count: 1 }, { item: cafe, spent: 2000, count: 1 }],
});

describe('buildReportSummary', () => {
  it('shows the confirmed plan of the period', () => {
    const summary = buildReportSummary(input(true));
    expect(summary.totalBudget).toBe(700000);
    expect(summary.totalUsed).toBe(7000);
    expect(summary.buckets.map((bucket) => [bucket.label, bucket.budget, bucket.used])).toEqual([['정주비', 500000, 5000], ['학습공간비', 200000, 2000]]);
    expect(summary.buckets[0].items).toEqual([{ category: food.ledgerCategories[0], label: food.label, budget: 100000, used: 5000 }]);
  });

  it('shows no budget while the period has no confirmed plan, not the last plan carried over (E28)', () => {
    const summary = buildReportSummary(input(false));
    expect(summary.periodLabel).toBe('2026-12');
    expect(summary.totalBudget).toBe(0);
    expect(summary.totalUsed).toBe(7000);
    expect(summary.buckets.map((bucket) => [bucket.budget, bucket.used])).toEqual([[0, 5000], [0, 2000]]);
    expect(summary.buckets.flatMap((bucket) => bucket.items.map((item) => item.budget))).toEqual([0, 0]);
  });
});
