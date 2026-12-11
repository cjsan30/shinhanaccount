import type { Ledger, LedgerEntry } from './ledger';
import { isSameOccurredAt } from './budget';
import { isSameTopUp, isTopUpEntry } from './payTopUp';

export type TransactionOrigin = { id: string; kind: 'card' | 'bank'; identifierLast4: string; merchant: string; occurredAt: string; amount: number; summary?: string };
const originKind = (entry: LedgerEntry) => entry.source === 'bankCsv' || entry.id.startsWith('bank-') ? 'bank' : ['excel', 'cardPdf', 'sms', 'notification'].includes(entry.source ?? '') || entry.id.startsWith('approval-') ? 'card' : undefined;
export function transactionOrigins(entry: LedgerEntry): TransactionOrigin[] {
  if (Array.isArray(entry.importOrigins) && entry.importOrigins.length) return entry.importOrigins.filter((origin) => origin && typeof origin.id === 'string' && (origin.kind === 'card' || origin.kind === 'bank') && typeof origin.identifierLast4 === 'string' && typeof origin.merchant === 'string' && typeof origin.occurredAt === 'string' && Number.isFinite(origin.amount));
  const kind = originKind(entry);
  return kind ? [{ id: entry.id, kind, identifierLast4: entry.cardLast4, merchant: entry.merchant, occurredAt: entry.occurredAt, amount: entry.amount, summary: entry.bankSummary }] : [];
}
function crossSource(left: LedgerEntry, right: LedgerEntry) {
  const kind = transactionOrigins(right)[0]?.kind;
  return kind && transactionOrigins(left).some((origin) => origin.kind !== kind) && !transactionOrigins(left).some((origin) => origin.kind === kind);
}
function nearby(left: LedgerEntry, right: LedgerEntry) {
  const leftTime = Date.parse(left.occurredAt), rightTime = Date.parse(right.occurredAt);
  const delta = Math.abs(leftTime - rightTime);
  return left.status !== 'cancelled' && right.status !== 'cancelled' && left.amount === right.amount && Number.isFinite(delta) && delta <= 60_000 && Math.floor((leftTime + 9 * 3600_000) / 86400_000) === Math.floor((rightTime + 9 * 3600_000) / 86400_000);
}
export function mergeTransactionOrigins(existing: LedgerEntry, incoming: LedgerEntry): LedgerEntry {
  const origins = [...transactionOrigins(existing), ...transactionOrigins(incoming)].filter((origin, index, list) => list.findIndex((other) => other.id === origin.id && other.kind === origin.kind) === index);
  const card = origins.find((origin) => origin.kind === 'card');
  return { ...existing, merchant: card?.merchant ?? existing.merchant, importOrigins: origins, evidence: [...(existing.evidence ?? []), ...(incoming.evidence ?? [])].filter((evidence, index, list) => list.findIndex((other) => other.id === evidence.id) === index) };
}
// One notice joins one statement row: an entry that already holds both is never joined again.
const hasStatementRow = (entry: LedgerEntry) => transactionOrigins(entry).some((origin) => origin.kind === 'bank' && !origin.id.startsWith('topup-'));
const hasTopUpNotice = (entry: LedgerEntry) => transactionOrigins(entry).some((origin) => origin.id.startsWith('topup-'));
const joined = (entry: LedgerEntry) => hasStatementRow(entry) && hasTopUpNotice(entry);
function pairsTopUp(left: LedgerEntry, right: LedgerEntry) {
  const bankSide = (entry: LedgerEntry) => hasStatementRow(entry) || hasTopUpNotice(entry);
  if (!bankSide(left) || !bankSide(right) || joined(left) || joined(right)) return false;
  return isSameTopUp(left, right) || isSameTopUp(right, left);
}
// A card statement row carries the card company's approval number, which tells two payments of the same
// minute, shop and amount apart. A statement PDF has none, so the app makes one up (pdf-…) and only the
// payment details can match those rows to what is already saved.
const hasIssuedApprovalNumber = (origin: TransactionOrigin) => origin.kind === 'card' && /^approval-\d*-\d+$/.test(origin.id);
export function reconcileImportedEntries(baseline: LedgerEntry[], incoming: LedgerEntry[]) {
  const entries = [...baseline];
  const savedIds = new Set(baseline.map((entry) => entry.id));
  // A saved payment stands for one row of an import at most: twin payments arrive as two rows.
  const matchedByDetails = new Set<string>();
  let imported = 0, duplicates = 0, mergedUndecided = 0, mergedConfirmed = 0, reviewNeeded = 0;
  for (const raw of incoming) {
    const next = { ...raw, importOrigins: transactionOrigins(raw) };
    const normalize = (name: string) => name.toLowerCase().replace(/[\s().,]/g, '');
    const sameDetails = (left: Pick<LedgerEntry, 'occurredAt' | 'amount' | 'merchant'>, right: Pick<LedgerEntry, 'occurredAt' | 'amount' | 'merchant'>) => isSameOccurredAt(left.occurredAt, right.occurredAt) && left.amount === right.amount && normalize(left.merchant) === normalize(right.merchant);
    const nextOrigins = transactionOrigins(next);
    const sameRecord = entries.find((entry) => entry.id === next.id || (next.approvalNumber && entry.approvalNumber === next.approvalNumber && entry.cardLast4 === next.cardLast4) || transactionOrigins(entry).some((origin) => nextOrigins.some((other) => other.kind === origin.kind && other.identifierLast4 === origin.identifierLast4 && other.id === origin.id)));
    // Rows of this same import are told apart by their numbers alone, so details are compared only with saved payments.
    const sameDetailsRecord = sameRecord ? undefined : entries.find((entry) => savedIds.has(entry.id) && !matchedByDetails.has(entry.id) && (
      (!transactionOrigins(entry).length && entry.cardLast4 === next.cardLast4 && sameDetails(entry, next))
      || transactionOrigins(entry).some((origin) => nextOrigins.some((other) => other.kind === origin.kind && other.identifierLast4 === origin.identifierLast4 && !(hasIssuedApprovalNumber(origin) && hasIssuedApprovalNumber(other)) && sameDetails(other, origin)))));
    if (sameDetailsRecord) matchedByDetails.add(sameDetailsRecord.id);
    if (sameRecord || sameDetailsRecord) { duplicates++; continue; }
    // A pay top-up notice and its statement row are one withdrawal (decision 2026-11-26).
    const topUpMatches = entries.filter((entry) => pairsTopUp(entry, next));
    if (topUpMatches.length === 1 && incoming.filter((other) => pairsTopUp(topUpMatches[0], other)).length === 1) {
      const existing = topUpMatches[0];
      const topUp = isTopUpEntry(existing) ? existing : next;
      entries[entries.indexOf(existing)] = { ...mergeTransactionOrigins(existing, next), merchant: topUp.merchant };
      if (existing.status === 'undecided') mergedUndecided++; else mergedConfirmed++;
      continue;
    }
    // Compare against the full batch, not only earlier rows: a one-to-many match is never auto-merged.
    const candidates = entries.filter((entry) => !entry.duplicateCandidateIds?.length && crossSource(entry, next) && nearby(entry, next));
    const candidate = candidates[0];
    const unique = candidate && incoming.filter((entry) => crossSource(candidate, entry) && nearby(candidate, entry)).length === 1;
    const bank = transactionOrigins(next).find((origin) => origin.kind === 'bank') ?? (candidate && transactionOrigins(candidate).find((origin) => origin.kind === 'bank'));
    if (candidates.length === 1 && unique && /체크카드|카드결제|카드승인/.test(bank?.summary ?? '')) {
      entries[entries.indexOf(candidate)] = mergeTransactionOrigins(candidate, next);
      if (candidate.status === 'undecided') mergedUndecided++; else mergedConfirmed++;
      continue;
    }
    if (candidates.length) {
      entries.push({ ...next, status: 'undecided', bucket: undefined, category: undefined, duplicateCandidateIds: candidates.map((entry) => entry.id) });
      reviewNeeded++;
    } else entries.push(next);
    imported++;
  }
  return { entries, imported, duplicates, mergedUndecided, mergedConfirmed, reviewNeeded };
}
export function resolveImportDuplicate(ledger: Ledger, incomingId: string, existingId: string, same: boolean): Ledger {
  const incoming = ledger.entries.find((entry) => entry.id === incomingId);
  const existing = ledger.entries.find((entry) => entry.id === existingId);
  if (!incoming || incoming.status !== 'undecided' || !existing || !incoming.duplicateCandidateIds?.includes(existingId)) return ledger;
  if (!same) return { ...ledger, entries: ledger.entries.map((entry) => entry.id === incomingId ? { ...entry, duplicateCandidateIds: entry.duplicateCandidateIds?.filter((id) => id !== existingId) } : entry) };
  return mergeIntoExisting(ledger, incoming, existing);
}
function mergeIntoExisting(ledger: Ledger, incoming: LedgerEntry, existing: LedgerEntry): Ledger {
  const incomingId = incoming.id, existingId = existing.id;
  const merged = mergeTransactionOrigins(existing, incoming);
  return { ...ledger, entries: ledger.entries.filter((entry) => entry.id !== incomingId).map((entry) => {
    const updated = entry.id === existingId ? merged : entry;
    return { ...updated, duplicateCandidateIds: updated.duplicateCandidateIds?.map((id) => id === incomingId ? existingId : id).filter((id, index, ids) => id !== updated.id && ids.indexOf(id) === index && (id !== existingId || crossSource(merged, updated))) };
  }) };
}

/**
 * Decision 2026-12-09: before a payment in 분류 필요 is classified, registered payments with the same
 * amount within one minute are offered as the same payment. The merchant is not compared (card,
 * bank and hand-entered names differ). Undecided and cancelled payments are not offered.
 */
export const CLASSIFY_DUPLICATE_WINDOW_MS = 60_000;
export function findClassifyDuplicates(entries: LedgerEntry[], targetId: string): LedgerEntry[] {
  const target = entries.find((entry) => entry.id === targetId);
  const time = target ? Date.parse(target.occurredAt) : Number.NaN;
  if (!target || !Number.isFinite(time)) return [];
  return entries.filter((entry) => entry.id !== target.id && entry.status !== 'undecided' && entry.status !== 'cancelled' && entry.amount === target.amount && Math.abs(Date.parse(entry.occurredAt) - time) <= CLASSIFY_DUPLICATE_WINDOW_MS);
}
/** "같은 결제": the undecided payment joins the registered one, which keeps its classification. */
export function mergeClassifyDuplicate(ledger: Ledger, incomingId: string, existingId: string): Ledger {
  const incoming = ledger.entries.find((entry) => entry.id === incomingId);
  const existing = ledger.entries.find((entry) => entry.id === existingId);
  if (!incoming || incoming.status !== 'undecided' || !existing || !findClassifyDuplicates(ledger.entries, incomingId).includes(existing)) return ledger;
  return mergeIntoExisting(ledger, incoming, existing);
}
