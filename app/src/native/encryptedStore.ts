import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import type { Ledger } from '../domain/ledger';
import type { PolicyBook } from '../domain/policy';
import type { MerchantRule } from '../domain/merchantRules';
import type { ReportEvidenceRecord } from '../domain/reportEvidence';
import type { VerificationState } from '../domain/verification';
import { changedRows, denormalizeAppState, normalizeAppState, type NormalizedStateRows, type StoredRow } from './normalizedState';
import { CURRENT_SCHEMA_VERSION, planMigrations, readSchemaVersion, type SchemaMigration } from './schemaVersion';

export type PersistedAppState = { ledger: Ledger; policyBook: PolicyBook; merchantRules: MerchantRule[]; reportEvidence?: ReportEvidenceRecord[]; verification?: VerificationState };
const DATABASE = 'shinhanhae';
const LEGACY_STATE_KEY = 'app-state-v1';
let connection: Awaited<ReturnType<SQLiteConnection['createConnection']>> | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();
let cachedRows: NormalizedStateRows | null = null;

async function database() {
  if (!Capacitor.isNativePlatform()) return null;
  if (connection) return connection;
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  // [다시 시도] on the storage error screen reloads the WebView: this module starts empty while the native
  // plugin still holds the connection, and creating it again failed with "Connection … already exists"
  // (error catalog E11). The consistency check closes native connections this page does not know.
  await sqlite.checkConnectionsConsistency().catch(() => undefined);
  const secret = await CapacitorSQLite.isSecretStored();
  if (!secret.result) await CapacitorSQLite.setEncryptionSecret({ passphrase: `${crypto.randomUUID()}-${crypto.randomUUID()}` });
  // Keep the plugin connection version at 1 so existing encrypted databases
  // open without requiring Capacitor SQLite upgrade statements. The app-level
  // schema version is tracked independently in app_settings.
  const created = await sqlite.createConnection(DATABASE, true, 'secret', 1, false);
  await created.open();
  await created.execute(`
    CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger_entries (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, position INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS policy_versions (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, position INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS merchant_rules (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, position INTEGER NOT NULL);
  `);
  // Kept only once ready: a connection that failed to open is not handed to later reads and writes.
  connection = created;
  return connection;
}

type DatabaseConnection = NonNullable<Awaited<ReturnType<typeof database>>>;

async function queryRows(db: DatabaseConnection, table: string): Promise<StoredRow[]> {
  const result = await db.query(`SELECT id, value, position FROM ${table} ORDER BY position ASC;`);
  return (result.values ?? []).map((row) => ({ id: String(row.id), value: String(row.value), position: Number(row.position) }));
}

async function readNormalizedRows(db: DatabaseConnection): Promise<NormalizedStateRows | null> {
  const settingsResult = await db.query('SELECT key, value FROM app_settings;');
  const settings = new Map<string, string>((settingsResult.values ?? []).map((row): [string, string] => [String(row.key), String(row.value)]));
  if (settings.get('state-present') !== '1') return null;
  return {
    settings,
    ledgerEntries: await queryRows(db, 'ledger_entries'),
    policyVersions: await queryRows(db, 'policy_versions'),
    merchantRules: await queryRows(db, 'merchant_rules'),
  };
}

async function replaceRows(db: DatabaseConnection, table: string, rows: StoredRow[]) {
  await db.run(`DELETE FROM ${table};`, [], false);
  for (const row of rows) await db.run(`INSERT INTO ${table} (id, value, position) VALUES (?, ?, ?);`, [row.id, row.value, row.position], false);
}

async function updateRows(db: DatabaseConnection, table: string, previous: StoredRow[], next: StoredRow[]) {
  const changes = changedRows(previous, next);
  for (const id of changes.remove) await db.run(`DELETE FROM ${table} WHERE id = ?;`, [id], false);
  for (const row of changes.upsert) await db.run(`INSERT OR REPLACE INTO ${table} (id, value, position) VALUES (?, ?, ?);`, [row.id, row.value, row.position], false);
}

async function writeRows(db: DatabaseConnection, next: NormalizedStateRows, previous: NormalizedStateRows | null) {
  await db.beginTransaction();
  try {
    // `run` starts its own transaction by default. All statements here must
    // opt out because writeRows already owns the atomic transaction.
    // Settings are a complete snapshot. In particular, a user can move from
    // non-applicant mode back to a confirmed plan; leaving the old
    // `policy-mode` key behind makes the plan look empty after a restart.
    if (previous) for (const key of previous.settings.keys()) if (!next.settings.has(key)) await db.run('DELETE FROM app_settings WHERE key = ?;', [key], false);
    for (const [key, value] of next.settings) await db.run('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?);', [key, value], false);
    if (previous) {
      await updateRows(db, 'ledger_entries', previous.ledgerEntries, next.ledgerEntries);
      await updateRows(db, 'policy_versions', previous.policyVersions, next.policyVersions);
      await updateRows(db, 'merchant_rules', previous.merchantRules, next.merchantRules);
    } else {
      await replaceRows(db, 'ledger_entries', next.ledgerEntries);
      await replaceRows(db, 'policy_versions', next.policyVersions);
      await replaceRows(db, 'merchant_rules', next.merchantRules);
    }
    await db.commitTransaction();
  } catch (error) {
    await db.rollbackTransaction().catch(() => undefined);
    throw error;
  }
}

async function readLegacySnapshot(db: DatabaseConnection) {
  const result = await db.query('SELECT value FROM app_state WHERE key = ?;', [LEGACY_STATE_KEY]);
  const value = result.values?.[0]?.value;
  return typeof value === 'string' ? value : null;
}

/** Schema migrations of the encrypted database, oldest first. */
const migrations: SchemaMigration<DatabaseConnection>[] = [
  // 1 → 2: one JSON snapshot row in app_state becomes normalized rows per table.
  {
    from: 1,
    run: async (db) => {
      const value = await readLegacySnapshot(db);
      if (value === null) return;
      await writeRows(db, normalizeAppState(JSON.parse(value) as PersistedAppState), null);
      await db.run('DELETE FROM app_state WHERE key = ?;', [LEGACY_STATE_KEY]);
    },
  },
];

export async function loadEncryptedAppState(): Promise<PersistedAppState | null> {
  await writeQueue.catch(() => undefined);
  const db = await database(); if (!db) return null;
  let stored = await readNormalizedRows(db);
  const version = stored ? readSchemaVersion(stored.settings) : await readLegacySnapshot(db) !== null ? 1 : null;
  if (version !== null && version !== CURRENT_SCHEMA_VERSION) {
    // Throws before anything is written or cached when a newer app wrote the database.
    for (const step of planMigrations(version, migrations)) await step.run(db);
    stored = await readNormalizedRows(db);
  }
  cachedRows = stored;
  return cachedRows ? denormalizeAppState(cachedRows) : null;
}

export async function saveEncryptedAppState(state: PersistedAppState) {
  const rows = normalizeAppState(state);
  const write = writeQueue.catch(() => undefined).then(async () => {
    const db = await database(); if (!db) return false;
    const previous = cachedRows ?? await readNormalizedRows(db);
    await writeRows(db, rows, previous);
    cachedRows = rows;
    return true;
  });
  writeQueue = write;
  return write;
}
