import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from './ledger';
import type { StatementRow } from './statementRedaction';
import { statementAutoMarks, syncStatementExclusions } from './statementLedgerMatch';

const scope = { periodKey: '2026-11' };
const row = (id: string, date: string, time: string, withdrawal: number, deposit = 0): StatementRow => ({ id, date, time, summary: '체크카드', withdrawal, deposit, merchant: '가맹점' });
const entry = (id: string, occurredAt: string, amount: number, status: LedgerEntry['status'] = 'classified'): LedgerEntry => ({ id, cardLast4: '', occurredAt, amount, merchant: '결제', status });

describe('statement rows against app payments', () => {
  it('pre-checks withdrawals with no payment on the same Korean date and amount', () => {
    const rows = [row('a', '2026-12-03', '02:29:40', 12000), row('b', '2026-12-03', '10:00:00', 5000), row('c', '2026-12-03', '11:00:00', 0, 9000)];
    const entries = [entry('manual', new Date('2026-12-03T02:35:00+09:00').toISOString(), 12000)];
    expect([...statementAutoMarks(rows, entries, scope)]).toEqual([['b', 'unregistered']]);
  });
  it('pairs one payment with one row, the closest time first', () => {
    const rows = [row('morning', '2026-12-03', '09:00:00', 3000), row('evening', '2026-12-03', '20:00:00', 3000)];
    const entries = [entry('pay', '2026-12-03T19:50:00+09:00', 3000)];
    expect([...statementAutoMarks(rows, entries, scope)]).toEqual([['morning', 'unregistered']]);
  });
  it('pairs a payment joined with a statement row by the time of that row', () => {
    const rows = [row('first', '2026-12-03', '01:36:10', 10000), row('joined', '2026-12-03', '01:38:29', 10000)];
    const joined = { ...entry('notice', '2026-12-03T01:36:00+09:00', 10000), importOrigins: [{ id: 'bank-1', kind: 'bank' as const, identifierLast4: '1234', merchant: '카카오페이', occurredAt: '2026-12-03T01:38:29+09:00', amount: 10000 }] };
    expect([...statementAutoMarks(rows, [joined], scope)]).toEqual([['first', 'unregistered']]);
  });
  it('pre-checks rows paired with an excluded payment, never undecided or cancelled ones', () => {
    const rows = [row('x', '2026-12-03', '09:00:00', 1000), row('u', '2026-12-03', '09:00:00', 2000), row('c', '2026-12-03', '09:00:00', 4000)];
    const entries = [entry('ex', '2026-12-03T09:00:00+09:00', 1000, 'excluded'), entry('un', '2026-12-03T09:00:00+09:00', 2000, 'undecided'), entry('ca', '2026-12-03T09:00:00+09:00', 4000, 'cancelled')];
    expect([...statementAutoMarks(rows, entries, scope)]).toEqual([['x', 'excluded']]);
  });
  it('does not pair across Korean dates and leaves rows outside the period alone', () => {
    const rows = [row('late', '2026-12-03', '00:10:00', 7000), row('outside', '2026-12-20', '09:00:00', 7000)];
    const entries = [entry('prev', '2026-12-02T23:59:00+09:00', 7000)];
    expect([...statementAutoMarks(rows, entries, scope)]).toEqual([['late', 'unregistered']]);
  });
});

describe('statement exclusions follow the app except the user\'s own checks', () => {
  const rows = [row('a', '2026-12-03', '09:00:00', 1000), row('b', '2026-12-03', '10:00:00', 2000), row('c', '2026-12-03', '11:00:00', 3000)];
  it('follows the marks for rows the user has not touched', () => {
    const marks = new Map([['a', 'unregistered' as const]]);
    expect(syncStatementExclusions({ statementRows: rows, excludedStatementRowIds: ['b'], statementManualRowIds: [] }, marks)).toEqual({ excludedStatementRowIds: ['a'], statementManualRowIds: [] });
  });
  it('keeps the user\'s checked and unchecked rows', () => {
    const marks = new Map([['a', 'unregistered' as const], ['c', 'excluded' as const]]);
    expect(syncStatementExclusions({ statementRows: rows, excludedStatementRowIds: ['b', 'c'], statementManualRowIds: ['a', 'b'] }, marks).excludedStatementRowIds).toEqual(['b', 'c']);
  });
  it('treats checks saved before this rule as the user\'s', () => {
    const marks = new Map([['c', 'unregistered' as const]]);
    expect(syncStatementExclusions({ statementRows: rows, excludedStatementRowIds: ['a'] }, marks)).toEqual({ excludedStatementRowIds: ['a', 'c'], statementManualRowIds: ['a'] });
  });
});
