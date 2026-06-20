export type Urgency = 'rojo' | 'amarillo' | 'verde';
export type SyncStatus = 'synced' | 'pending' | 'conflict';

export interface PatientRecord {
  id: string;
  wardId: string;
  bed: string | null;
  fields: Record<string, string | null>;
  brief: string | null;
  urgency: Urgency;
  urgencyOverridden: boolean;
  version: number;
  updatedAt: string;
  lastVisitedAt: string | null;
  dischargedAt: string | null;
  deletedAt: string | null;
  syncStatus: SyncStatus;
}

export interface OutboxRecord {
  id: string;
  entityId: string;
  operation: 'upsert' | 'delete';
  payload: PatientRecord;
  expectedVersion: number;
  attempts: number;
}

