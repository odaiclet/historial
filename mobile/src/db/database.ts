import * as SQLite from 'expo-sqlite';
import { getRandomBytesAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { OutboxRecord, PatientRecord } from '../types';

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
const DATABASE_KEY_NAME = 'historial.database-key.v1';

async function getDatabaseKey() {
  const existing = await SecureStore.getItemAsync(DATABASE_KEY_NAME);
  if (existing) return existing;
  const bytes = await getRandomBytesAsync(32);
  const generated = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(DATABASE_KEY_NAME, generated, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return generated;
}

export function getDatabase() {
  databasePromise ??= (async () => {
    const key = await getDatabaseKey();
    const db = await SQLite.openDatabaseAsync('historial.db');
    await db.execAsync(`PRAGMA key = '${key}'`);
    return db;
  })();
  return databasePromise;
}

export async function migrateDatabase() {
  const db = await getDatabase();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY NOT NULL,
      ward_id TEXT NOT NULL,
      bed TEXT,
      fields_json TEXT NOT NULL,
      brief TEXT,
      urgency TEXT NOT NULL,
      urgency_overridden INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      last_visited_at TEXT,
      discharged_at TEXT,
      deleted_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE INDEX IF NOT EXISTS patients_ward_updated ON patients(ward_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      expected_version INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS outbox_created ON outbox(created_at);
    CREATE TABLE IF NOT EXISTS sync_state (
      ward_id TEXT PRIMARY KEY NOT NULL,
      last_pulled_at TEXT
    );
  `);
  const patientColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(patients)');
  const columnNames = new Set(patientColumns.map((column) => column.name));
  if (!columnNames.has('last_visited_at')) await db.execAsync('ALTER TABLE patients ADD COLUMN last_visited_at TEXT');
  if (!columnNames.has('discharged_at')) await db.execAsync('ALTER TABLE patients ADD COLUMN discharged_at TEXT');
}

function rowToPatient(row: any): PatientRecord {
  return {
    id: row.id, wardId: row.ward_id, bed: row.bed,
    fields: JSON.parse(row.fields_json), brief: row.brief,
    urgency: row.urgency, urgencyOverridden: Boolean(row.urgency_overridden),
    version: row.version, updatedAt: row.updated_at, lastVisitedAt: row.last_visited_at,
    dischargedAt: row.discharged_at, deletedAt: row.deleted_at,
    syncStatus: row.sync_status,
  };
}

export async function listPatients(wardId: string) {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM patients WHERE ward_id = ? AND deleted_at IS NULL AND discharged_at IS NULL ORDER BY updated_at DESC', wardId);
  return rows.map(rowToPatient);
}

export async function savePatientLocally(input: Omit<PatientRecord, 'syncStatus' | 'updatedAt'>) {
  const db = await getDatabase();
  const patient: PatientRecord = { ...input, updatedAt: new Date().toISOString(), syncStatus: 'pending' };
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      `INSERT INTO patients (id, ward_id, bed, fields_json, brief, urgency, urgency_overridden, version, updated_at, last_visited_at, discharged_at, deleted_at, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
       ON CONFLICT(id) DO UPDATE SET bed=excluded.bed, fields_json=excluded.fields_json, brief=excluded.brief,
       urgency=excluded.urgency, urgency_overridden=excluded.urgency_overridden, updated_at=excluded.updated_at,
       last_visited_at=excluded.last_visited_at, discharged_at=excluded.discharged_at,
       deleted_at=excluded.deleted_at, sync_status='pending'`,
      patient.id, patient.wardId, patient.bed, JSON.stringify(patient.fields), patient.brief,
      patient.urgency, patient.urgencyOverridden ? 1 : 0, patient.version, patient.updatedAt,
      patient.lastVisitedAt, patient.dischargedAt, patient.deletedAt,
    );
    await tx.runAsync(
      `INSERT INTO outbox (id, entity_id, operation, payload_json, expected_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      randomUUID(), patient.id, patient.deletedAt ? 'delete' : 'upsert', JSON.stringify(patient), patient.version, patient.updatedAt,
    );
  });
  return patient;
}

export async function getOutbox(): Promise<OutboxRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM outbox ORDER BY created_at LIMIT 100');
  return rows.map((row) => ({ id: row.id, entityId: row.entity_id, operation: row.operation, payload: JSON.parse(row.payload_json), expectedVersion: row.expected_version, attempts: row.attempts }));
}

export async function markMutationSynced(outboxId: string, patientId: string, version: number, updatedAt: string) {
  const db = await getDatabase();
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync('DELETE FROM outbox WHERE id = ?', outboxId);
    await tx.runAsync("UPDATE patients SET version = ?, updated_at = ?, sync_status = 'synced' WHERE id = ?", version, updatedAt, patientId);
  });
}

export async function markMutationFailed(outboxId: string, patientId: string, error: string, conflict = false) {
  const db = await getDatabase();
  await db.runAsync('UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?', error.slice(0, 500), outboxId);
  if (conflict) await db.runAsync("UPDATE patients SET sync_status = 'conflict' WHERE id = ?", patientId);
}

export async function mergeRemotePatients(records: any[], wardId: string, cursor: string) {
  const db = await getDatabase();
  await db.withExclusiveTransactionAsync(async (tx) => {
    for (const record of records) {
      const pending = await tx.getFirstAsync('SELECT 1 FROM outbox WHERE entity_id = ? LIMIT 1', record.id);
      if (pending) continue;
      await tx.runAsync(
        `INSERT INTO patients (id, ward_id, bed, fields_json, brief, urgency, urgency_overridden, version, updated_at, last_visited_at, discharged_at, deleted_at, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')
         ON CONFLICT(id) DO UPDATE SET bed=excluded.bed, fields_json=excluded.fields_json, brief=excluded.brief,
         urgency=excluded.urgency, urgency_overridden=excluded.urgency_overridden, version=excluded.version,
         updated_at=excluded.updated_at, last_visited_at=excluded.last_visited_at,
         discharged_at=excluded.discharged_at, deleted_at=excluded.deleted_at, sync_status='synced'`,
        record.id, record.ward_id, record.bed, JSON.stringify(record.fields), record.brief, record.urgency,
        record.urgency_overridden ? 1 : 0, record.version, record.updated_at,
        record.last_visited_at, record.discharged_at, record.deleted_at,
      );
    }
    await tx.runAsync(`INSERT INTO sync_state (ward_id, last_pulled_at) VALUES (?, ?)
      ON CONFLICT(ward_id) DO UPDATE SET last_pulled_at=excluded.last_pulled_at`, wardId, cursor);
  });
}

export async function getSyncCursor(wardId: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ last_pulled_at: string | null }>('SELECT last_pulled_at FROM sync_state WHERE ward_id = ?', wardId);
  return row?.last_pulled_at ?? '1970-01-01T00:00:00.000Z';
}

