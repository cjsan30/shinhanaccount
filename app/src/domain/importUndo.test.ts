import { describe, expect, it } from 'vitest';
import { createEmptyLedger, importCardTransactions, removeLedgerEntry, reclassifyUndecided, updateLedgerEntry, type Ledger, type LedgerEntry } from './ledger';
import { POLICY_MAX_LIMITS } from './budget';
import { createImportUndo, undoImport } from './importUndo';

const entry = (id: string, patch: Partial<LedgerEntry> = {}): LedgerEntry => ({ id, cardLast4: '0000', occurredAt: '2026-11-20T12:00:00+09:00', merchant: `가맹점 ${id}`, amount: 10000, status: 'undecided', source: 'manual', ...patch });
const withEntries = (entries: LedgerEntry[]): Ledger => ({ ...createEmptyLedger(), entries });
const row = (approvalNumber: string, merchant: string, amount = 12000) => ({ occurredAt: '2026-11-21T12:00:00+09:00', cardMasked: '000*', merchant, approvalNumber, amount, paymentStatus: '승인', cancellationStatus: '' });

describe('undo only what an import changed (error catalog E02)', () => {
  it('removes the imported payments and keeps a notification payment that arrived afterwards', () => {
    const before = withEntries([entry('saved')]);
    const after = importCardTransactions(before, [row('11111111', '테스트 가져온 식당')], '0000').ledger;
    const undo = createImportUndo(before, after);
    const later = withEntries([...after.entries, entry('notice-later', { source: 'notification' })]);
    expect(undoImport(later, undo).entries.map((item) => item.id)).toEqual(['saved', 'notice-later']);
  });

  it('keeps work done on other payments after the import', () => {
    const before = withEntries([entry('saved'), entry('other')]);
    const after = importCardTransactions(before, [row('11111111', '테스트 가져온 식당')], '0000').ledger;
    const undo = createImportUndo(before, after);
    const classified = reclassifyUndecided(after, 'other', { bucket: 'resident', category: 'food' }, POLICY_MAX_LIMITS).ledger;
    const deleted = removeLedgerEntry(classified, 'saved');
    const result = undoImport(deleted, undo);
    expect(result.entries.map((item) => item.id)).toEqual(['other']);
    expect(result.entries[0]).toMatchObject({ status: 'classified', bucket: 'resident', category: 'food' });
  });

  it('puts a payment the import merged into back as it was before the import', () => {
    const notice = entry('notice', { source: 'notification', merchant: '테스트 식당', amount: 12000, occurredAt: '2026-11-21T12:00:00+09:00' });
    const before = withEntries([notice]);
    const imported = importCardTransactions(before, [row('11111111', '테스트 식당')], '0000');
    expect(imported.duplicates).toBe(1);
    // A statement row merged into a saved payment leaves its origin on it.
    const after = { ...imported.ledger, entries: imported.ledger.entries.map((item) => item.id === 'notice' ? { ...item, importOrigins: [{ kind: 'card' as const, id: 'approval-0000-11111111', identifierLast4: '0000', merchant: '테스트 식당', occurredAt: '2026-11-21T12:00:00+09:00', amount: 12000 }] } : item) };
    const undo = createImportUndo(before, after);
    expect(undoImport(after, undo).entries).toEqual([notice]);
  });

  it('drops links to removed imported payments from duplicate reviews', () => {
    const before = withEntries([entry('saved')]);
    const after = importCardTransactions(before, [row('11111111', '테스트 가져온 식당')], '0000').ledger;
    const importedId = after.entries[1].id;
    const undo = createImportUndo(before, after);
    const later = withEntries([...after.entries, entry('notice-later', { duplicateCandidateIds: [importedId, 'saved'] })]);
    expect(undoImport(later, undo).entries.find((item) => item.id === 'notice-later')?.duplicateCandidateIds).toEqual(['saved']);
  });

  it('brings demo payments back only when no real payment is left', () => {
    const before = withEntries([entry('demo-1', { source: 'demo' })]);
    const after = importCardTransactions(before, [row('11111111', '테스트 가져온 식당')], '0000').ledger;
    expect(after.entries.some((item) => item.source === 'demo')).toBe(false);
    const undo = createImportUndo(before, after);
    expect(undoImport(after, undo).entries.map((item) => item.id)).toEqual(['demo-1']);
    const later = withEntries([...after.entries, entry('notice-later', { source: 'notification' })]);
    expect(undoImport(later, undo).entries.map((item) => item.id)).toEqual(['notice-later']);
  });

  it('removes an imported payment even after it was classified or edited', () => {
    const before = withEntries([]);
    const after = importCardTransactions(before, [row('11111111', '테스트 가져온 식당')], '0000').ledger;
    const id = after.entries[0].id;
    const edited = updateLedgerEntry(after, id, { merchant: '고친 이름', amount: 13000, occurredAt: '2026-11-21T12:00', bucket: 'resident', category: 'food' });
    expect(undoImport(edited, createImportUndo(before, after)).entries).toEqual([]);
  });
});
