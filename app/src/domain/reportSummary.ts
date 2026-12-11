import type { BudgetKey } from './budget';
import type { ItemUsage } from './periodSelectors';

export type ReportSummaryInput = {
  periodKey: string;
  /** False until this period's plan is confirmed; the app then still holds the last plan's amounts. */
  planConfirmed: boolean;
  budgetLimits: Record<BudgetKey, number>;
  categoryLimits: Record<string, number>;
  totalUsed: number;
  spentByBucket: Record<BudgetKey, number>;
  itemUsage: ItemUsage[];
};

export type ReportSummaryData = {
  periodLabel: string;
  totalBudget: number;
  totalUsed: number;
  buckets: Array<{ key: BudgetKey; label: string; budget: number; used: number; items: Array<{ category: string; label: string; budget: number; used: number }> }>;
};

/**
 * First page of the usage report. Without a confirmed plan for the period every
 * budget is 0, so the page reads "확정된 계획 없음" (docs/00) instead of showing
 * the last period's plan as this period's support.
 */
export function buildReportSummary(input: ReportSummaryInput): ReportSummaryData {
  const budget = (amount: number) => (input.planConfirmed ? amount : 0);
  const buckets = (['resident', 'studySpace'] as BudgetKey[]).map((bucket) => ({
    key: bucket,
    label: bucket === 'resident' ? '정주비' : '학습공간비',
    budget: budget(input.budgetLimits[bucket]),
    used: input.spentByBucket[bucket],
    items: input.itemUsage.filter(({ item }) => item.bucket === bucket).map(({ item, spent }) => ({
      category: item.ledgerCategories[0],
      label: item.label,
      budget: budget(input.categoryLimits[item.ledgerCategories[0]] ?? 0),
      used: spent,
    })),
  }));
  return {
    periodLabel: input.periodKey,
    totalBudget: buckets.reduce((sum, bucket) => sum + bucket.budget, 0),
    totalUsed: input.totalUsed,
    buckets,
  };
}
