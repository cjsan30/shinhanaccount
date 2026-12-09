import { render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fromKoreaDateTimeInput, koreaDateTimeInput } from './domain/budget';
import { createEmptyLedger, updateLedgerEntry, type LedgerEntry } from './domain/ledger';
import { toStatementRows } from './domain/statementImport';
import { PaymentDetail } from './features/payments/PaymentPanels';

// The app is used in Korea, but a phone set to another time zone must still read and show Korea time.
const deviceTimeZone = process.env.TZ;
beforeAll(() => { process.env.TZ = 'America/New_York'; });
afterAll(() => { if (deviceTimeZone === undefined) delete process.env.TZ; else process.env.TZ = deviceTimeZone; });

const paid: LedgerEntry = { id: 'p1', cardLast4: '0000', occurredAt: '2026-12-10T02:30:00+09:00', amount: 5000, merchant: '테스트 카페', status: 'classified', bucket: 'studySpace', category: 'cafe' };

describe('a phone set to a time zone outside Korea (error catalog E09)', () => {
  it('reads a date and time input as Korea time', () => {
    expect(new Date('2026-12-10T02:30').toISOString()).toBe('2026-12-10T07:30:00.000Z');
    expect(fromKoreaDateTimeInput('2026-12-10T02:30').toISOString()).toBe('2026-12-09T17:30:00.000Z');
    expect(fromKoreaDateTimeInput('2026-12-10T02:30:00+09:00').toISOString()).toBe('2026-12-09T17:30:00.000Z');
    expect(Number.isNaN(fromKoreaDateTimeInput('').getTime())).toBe(true);
  });

  it('keeps the payment time when the edit screen is saved again and again', () => {
    let ledger = { ...createEmptyLedger(), entries: [paid] };
    for (let save = 0; save < 3; save++) {
      const current = ledger.entries[0];
      ledger = updateLedgerEntry(ledger, 'p1', { merchant: current.merchant, amount: current.amount, occurredAt: koreaDateTimeInput(current.occurredAt), bucket: current.bucket, category: current.category });
    }
    expect(new Date(ledger.entries[0].occurredAt).toISOString()).toBe('2026-12-09T17:30:00.000Z');
  });

  it('lists a statement row at its Korea date and time', () => {
    const [row] = toStatementRows([{ source: 'bankCsv', occurredAt: '2026-12-10T02:30:15+09:00', merchant: '테스트 출금', amount: 3000, transactionId: 't-1', direction: 'withdrawal' }]);
    expect(row).toMatchObject({ date: '2026-12-10', time: '02:30:15' });
  });

  it('shows the payment detail at its Korea date and time', () => {
    render(<PaymentDetail entry={paid} merchantAlias={undefined} categoryNames={{ cafe: '카페' }} inActivePeriod hasSuspectedDuplicate={false} onEdit={vi.fn()} onMarkUndecided={vi.fn()} onIncludeBeforeDeposit={vi.fn()} onCancel={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText(/2026년 12월 10일 오전 2:30/)).toBeInTheDocument();
  });
});
