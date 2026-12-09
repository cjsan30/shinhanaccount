import { describe, expect, it } from 'vitest';
import { decryptBackup, encryptBackup, validateBackupPassphrase } from './backup';
import { createEmptyLedger } from './ledger';

const payload = { format: 'shinhanhae-backup' as const, version: 1 as const, exportedAt: '2026-08-16T00:00:00.000Z', ledger: createEmptyLedger(), policyBook: { versions: [] }, merchantRules: [] };

describe('encrypted backup', () => {
  it('round-trips only with its passphrase', async () => {
    const file = await encryptBackup(payload, 'backup-passphrase');
    await expect(decryptBackup(file, 'wrong-passphrase')).rejects.toThrow('비밀번호');
    await expect(decryptBackup(file, 'backup-passphrase')).resolves.toEqual(payload);
  });
  it('round-trips a ledger too large to spread into String.fromCharCode at once', async () => {
    const entries = Array.from({ length: 1500 }, (_, index) => ({ id: `test-${index}`, cardLast4: '0000', occurredAt: '2026-08-16T03:00:00.000Z', amount: 1000 + index, merchant: `테스트 가맹점 ${index}`, status: 'classified' as const, bucket: 'resident' as const, category: 'food', source: 'excel' as const, importOrigins: [{ id: `test-${index}`, kind: 'card' as const, identifierLast4: '0000', merchant: `테스트 가맹점 ${index}`, occurredAt: '2026-08-16T03:00:00.000Z', amount: 1000 + index }] }));
    const large = { ...payload, ledger: { ...createEmptyLedger(), entries } };
    const file = await encryptBackup(large, 'backup-passphrase');
    expect(file.size).toBeGreaterThan(300_000);
    await expect(decryptBackup(file, 'backup-passphrase')).resolves.toEqual(large);
  });
  it('requires a meaningful passphrase', () => expect(validateBackupPassphrase('1234567')).toContain('8자'));
});
