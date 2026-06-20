import NetInfo from '@react-native-community/netinfo';
import { getOutbox, getSyncCursor, markMutationFailed, markMutationSynced, mergeRemotePatients } from '../db/database';
import { isCloudConfigured, supabase } from '../lib/supabase';

let activeSync: Promise<SyncResult> | null = null;

export type SyncResult = { pushed: number; pulled: number; skipped?: string };

export function isGoodSyncConnection(state: Awaited<ReturnType<typeof NetInfo.fetch>>) {
  if (!state.isConnected || state.isInternetReachable === false) return false;
  if (state.type === 'wifi' || state.type === 'ethernet') return true;
  if (state.type !== 'cellular') return false;
  const details = state.details;
  const fastCellular = details.cellularGeneration === '4g' || details.cellularGeneration === '5g';
  return fastCellular && details.isConnectionExpensive !== true;
}

function toCloudPayload(patient: any) {
  return {
    id: patient.id, ward_id: patient.wardId, bed: patient.bed, fields: patient.fields,
    brief: patient.brief, urgency: patient.urgency, urgency_overridden: patient.urgencyOverridden,
    last_visited_at: patient.lastVisitedAt, discharged_at: patient.dischargedAt, deleted_at: patient.deletedAt,
  };
}

async function performSync(wardId: string): Promise<SyncResult> {
  if (!isCloudConfigured) return { pushed: 0, pulled: 0, skipped: 'cloud-not-configured' };
  if (!wardId || wardId === 'demo-ward') return { pushed: 0, pulled: 0, skipped: 'ward-not-configured' };
  const network = await NetInfo.fetch();
  if (!isGoodSyncConnection(network)) return { pushed: 0, pulled: 0, skipped: 'connection-not-suitable' };
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return { pushed: 0, pulled: 0, skipped: 'not-authenticated' };

  let pushed = 0;
  for (const mutation of await getOutbox()) {
    const { data, error } = await supabase.rpc('apply_patient_mutation', {
      patient_record: toCloudPayload(mutation.payload),
      expected_version: mutation.expectedVersion,
    });
    if (error) {
      await markMutationFailed(mutation.id, mutation.entityId, error.message, error.code === '40001');
      if (error.code === '40001') continue;
      throw error;
    }
    const saved = Array.isArray(data) ? data[0] : data;
    await markMutationSynced(mutation.id, mutation.entityId, saved.version, saved.updated_at);
    pushed += 1;
  }

  const cursor = await getSyncCursor(wardId);
  const { data: remote, error: pullError } = await supabase
    .from('patients').select('*').eq('ward_id', wardId).gt('updated_at', cursor).order('updated_at');
  if (pullError) throw pullError;
  const nextCursor = remote?.length ? remote[remote.length - 1].updated_at : new Date().toISOString();
  await mergeRemotePatients(remote ?? [], wardId, nextCursor);
  return { pushed, pulled: remote?.length ?? 0 };
}

export function syncNow(wardId: string) {
  activeSync ??= performSync(wardId).finally(() => { activeSync = null; });
  return activeSync;
}

