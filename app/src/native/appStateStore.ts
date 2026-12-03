import { Capacitor } from '@capacitor/core';
import { createEmptyLedger, LEDGER_STORAGE_KEY, loadLedger, saveLedger, type Ledger } from '../domain/ledger';
import { loadMerchantRules, MERCHANT_RULES_STORAGE_KEY, saveMerchantRules, type MerchantRule } from '../domain/merchantRules';
import { loadPolicyBook, POLICY_BOOK_STORAGE_KEY, POLICY_STORAGE_KEY, savePolicyBook, type PolicyBook } from '../domain/policy';
import type { ReportEvidenceRecord } from '../domain/reportEvidence';
import { createVerificationState } from '../domain/verification';
import { loadEncryptedAppState, saveEncryptedAppState, type PersistedAppState } from './encryptedStore';
import { LOCAL_STORAGE_KEYS } from '../domain/storageKeys';

export type StateStoreDependencies = {
  native: boolean;
  loadEncrypted: () => Promise<PersistedAppState | null>;
  saveEncrypted: (state: PersistedAppState) => Promise<boolean>;
};

export const REPORT_EVIDENCE_STORAGE_KEY = LOCAL_STORAGE_KEYS.legacyReportEvidence.key;
const sensitiveLegacyKeys = [LEDGER_STORAGE_KEY, POLICY_BOOK_STORAGE_KEY, POLICY_STORAGE_KEY, MERCHANT_RULES_STORAGE_KEY, REPORT_EVIDENCE_STORAGE_KEY] as const;

export function loadLegacyAppState(storage: Storage, now = new Date()): PersistedAppState {
  return {
    ledger: loadLedger(storage, createEmptyLedger),
    policyBook: loadPolicyBook(storage, now),
    merchantRules: loadMerchantRules(storage),
    reportEvidence: loadReportEvidence(storage),
  };
}

export function saveLegacyAppState(storage: Storage, state: PersistedAppState) {
  saveLedger(storage, state.ledger);
  savePolicyBook(storage, state.policyBook);
  saveMerchantRules(storage, state.merchantRules);
  storage.setItem(REPORT_EVIDENCE_STORAGE_KEY, JSON.stringify(state.reportEvidence ?? []));
}

export function clearSensitiveLegacyState(storage: Storage) {
  sensitiveLegacyKeys.forEach((key) => storage.removeItem(key));
}

export async function initializeAppState(
  storage: Storage,
  now = new Date(),
  dependencies: StateStoreDependencies = {
    native: Capacitor.isNativePlatform(),
    loadEncrypted: loadEncryptedAppState,
    saveEncrypted: saveEncryptedAppState,
  },
): Promise<{ state: PersistedAppState; migrated: boolean }> {
  const legacy = loadLegacyAppState(storage, now);
  if (!dependencies.native) return { state: legacy, migrated: false };

  const hadLegacyState = sensitiveLegacyKeys.some((key) => storage.getItem(key) !== null);
  // Opening the database first also runs its schema migrations (encryptedStore.ts).
  const encrypted = await dependencies.loadEncrypted();
  // The previous release wrote localStorage synchronously and encrypted storage asynchronously.
  // On a crash the local snapshot can therefore be newer, so migrate it before removing plaintext.
  if (hadLegacyState) return { state: await moveLocalStateToEncrypted(storage, legacy, dependencies), migrated: true };
  if (encrypted) return { state: encrypted, migrated: false };
  // First start: the empty (or web) state becomes the first encrypted copy.
  return { state: await moveLocalStateToEncrypted(storage, legacy, dependencies), migrated: false };
}

/**
 * Before the encrypted database (schema 1), state lived in plaintext localStorage.
 * It is copied, read back to prove the copy, and only then removed.
 */
async function moveLocalStateToEncrypted(storage: Storage, legacy: PersistedAppState, dependencies: StateStoreDependencies) {
  const saved = await dependencies.saveEncrypted(legacy);
  if (!saved) throw new Error('암호화 저장소를 준비하지 못했습니다.');
  const verified = await dependencies.loadEncrypted();
  if (!verified) throw new Error('암호화 저장소 이전 결과를 확인하지 못했습니다.');
  clearSensitiveLegacyState(storage);
  return verified;
}

export async function persistAppState(
  storage: Storage,
  state: PersistedAppState,
  dependencies: Pick<StateStoreDependencies, 'native' | 'saveEncrypted'> = {
    native: Capacitor.isNativePlatform(),
    saveEncrypted: saveEncryptedAppState,
  },
) {
  if (dependencies.native) {
    const saved = await dependencies.saveEncrypted(state);
    if (!saved) throw new Error('암호화 저장소에 저장하지 못했습니다.');
    return;
  }
  saveLegacyAppState(storage, state);
}

function loadReportEvidence(storage: Pick<Storage, 'getItem'>): ReportEvidenceRecord[] {
  try {
    const raw = storage.getItem(REPORT_EVIDENCE_STORAGE_KEY);
    return raw ? JSON.parse(raw) as ReportEvidenceRecord[] : [];
  } catch { return []; }
}

export function createEmptyAppState(): PersistedAppState {
  return { ledger: createEmptyLedger(), policyBook: { versions: [] }, merchantRules: [], reportEvidence: [], verification: createVerificationState() };
}

export type { Ledger, PolicyBook, MerchantRule };
