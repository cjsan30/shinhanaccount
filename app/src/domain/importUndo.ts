import type { Ledger, LedgerEntry } from './ledger';

/**
 * What one import changed, kept so the import alone can be taken back (error catalog E02).
 * Payments that arrive, or are classified, edited or deleted after the import are not part of it.
 */
export type ImportUndo = {
  /** Payments the import added. */
  addedIds: string[];
  /** Saved payments the import changed (merged a statement row into, flagged as a possible duplicate), as they were before. */
  changedEntries: LedgerEntry[];
  /** Saved payments the import removed: demo payments replaced by real ones. */
  removedEntries: LedgerEntry[];
};

const sameEntry = (left: LedgerEntry, right: LedgerEntry) => left === right || JSON.stringify(left) === JSON.stringify(right);

export function createImportUndo(before: Ledger, after: Ledger): ImportUndo {
  const beforeIds = new Set(before.entries.map((entry) => entry.id));
  const afterById = new Map(after.entries.map((entry) => [entry.id, entry]));
  return {
    addedIds: after.entries.filter((entry) => !beforeIds.has(entry.id)).map((entry) => entry.id),
    changedEntries: before.entries.filter((entry) => { const next = afterById.get(entry.id); return next !== undefined && !sameEntry(entry, next); }),
    removedEntries: before.entries.filter((entry) => !afterById.has(entry.id)),
  };
}

/**
 * Takes the import back from the ledger as it is now: imported payments go even if they were classified
 * or edited since, and payments the import merged into go back to how they were before it (a later edit
 * to one of those is undone too). Everything else stays.
 */
export function undoImport(current: Ledger, undo: ImportUndo): Ledger {
  const added = new Set(undo.addedIds);
  const previous = new Map(undo.changedEntries.map((entry) => [entry.id, entry]));
  const kept = current.entries
    .filter((entry) => !added.has(entry.id))
    .map((entry) => previous.get(entry.id) ?? entry)
    .map((entry) => entry.duplicateCandidateIds?.some((id) => added.has(id)) ? { ...entry, duplicateCandidateIds: entry.duplicateCandidateIds.filter((id) => !added.has(id)) } : entry);
  // Demo payments come back only into an otherwise empty ledger, never mixed with real payments.
  const restored = kept.length ? [] : undo.removedEntries;
  return { ...current, entries: [...kept, ...restored] };
}
