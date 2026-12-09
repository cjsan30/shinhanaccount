import { koreaDate } from './budget';
import { transactionOrigins } from './importReconciliation';
import type { LedgerEntry } from './ledger';
import { isInPeriodScope, type PeriodScope } from './periodSelectors';
import { statementRowOccurredAt } from './statementMasking';
import type { StatementRow } from './statementRedaction';

/** Why a withdrawal row is pre-checked for the mosaic. */
export type StatementAutoMark = 'unregistered' | 'excluded';

/**
 * Decision 2026-12-09: a withdrawal in the policy period is paired with a payment in the app when
 * the Korean date and the original amount are equal. One payment pairs with one row, closest time
 * first; a payment joined with a statement row compares that row's time. Rows left without a payment, and rows paired with a payment excluded as 사업 무관, are
 * pre-checked. Undecided, classified and cancelled payments leave their rows unchecked.
 */
export function statementAutoMarks(rows: StatementRow[], entries: LedgerEntry[], scope: PeriodScope): Map<string, StatementAutoMark> {
  const withdrawals = rows.filter((row) => row.withdrawal > 0 && isInPeriodScope({ occurredAt: statementRowOccurredAt(row) }, scope));
  const pairs: { row: StatementRow; entry: LedgerEntry; gap: number }[] = [];
  for (const row of withdrawals) {
    const rowTime = Date.parse(statementRowOccurredAt(row));
    for (const entry of entries) {
      const entryTime = Date.parse(entry.occurredAt);
      if (!Number.isFinite(entryTime) || entry.amount !== row.withdrawal || koreaDate(new Date(entryTime)) !== row.date) continue;
      const bankTimes = transactionOrigins(entry).filter((origin) => origin.kind === 'bank').map((origin) => Date.parse(origin.occurredAt)).filter(Number.isFinite);
      pairs.push({ row, entry, gap: Math.min(...[entryTime, ...bankTimes].map((time) => Math.abs(time - rowTime))) });
    }
  }
  pairs.sort((left, right) => left.gap - right.gap);
  const pairedRows = new Map<string, LedgerEntry>();
  const usedEntries = new Set<string>();
  for (const { row, entry } of pairs) {
    if (pairedRows.has(row.id) || usedEntries.has(entry.id)) continue;
    pairedRows.set(row.id, entry);
    usedEntries.add(entry.id);
  }
  const marks = new Map<string, StatementAutoMark>();
  for (const row of withdrawals) {
    const entry = pairedRows.get(row.id);
    if (!entry) marks.set(row.id, 'unregistered');
    else if (entry.status === 'excluded') marks.set(row.id, 'excluded');
  }
  return marks;
}

/**
 * The rows to mosaic: the user's own checks stay as they are, every other row follows the app.
 * Records saved before this rule treat their existing checks as the user's.
 */
export function syncStatementExclusions(record: { statementRows?: StatementRow[]; excludedStatementRowIds?: string[]; statementManualRowIds?: string[] }, marks: ReadonlyMap<string, StatementAutoMark>) {
  const manual = record.statementManualRowIds ?? record.excludedStatementRowIds ?? [];
  const stored = new Set(record.excludedStatementRowIds ?? []);
  const excluded = (record.statementRows ?? []).filter((row) => manual.includes(row.id) ? stored.has(row.id) : marks.has(row.id)).map((row) => row.id);
  return { excludedStatementRowIds: excluded, statementManualRowIds: manual };
}
