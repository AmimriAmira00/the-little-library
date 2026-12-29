import { useCallback, useEffect, useState } from 'react';
import {
  captureServerState,
  flushOutbox,
  hydrateOfflineCache,
  resolveConflict,
  subscribeSync,
  type SyncStatus,
} from '../features/sync/syncEngine';
import { offlineDb, type SyncConflict } from '../features/sync/offlineDb';

export interface OfflineSyncState extends SyncStatus {
  conflictItems: SyncConflict[];
  resolve: (clientMutationId: string, choice: 'local' | 'server') => Promise<void>;
  retry: () => Promise<void>;
}

/** Subscribes to the shared sync engine and exposes conflicts for the UI. */
export function useOfflineSync(): OfflineSyncState {
  const [status, setStatus] = useState<SyncStatus>({
    online: true,
    syncing: false,
    pending: 0,
    conflicts: 0,
    lastSyncedAt: null,
    error: null,
  });
  const [conflictItems, setConflictItems] = useState<SyncConflict[]>([]);

  const loadConflicts = useCallback(async () => {
    setConflictItems(await offlineDb.conflicts());
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void hydrateOfflineCache().then(() => {
      if (!active) return;
      unsubscribe = subscribeSync(setStatus);
      void loadConflicts();
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadConflicts]);

  // Refresh conflicts whenever the conflict count changes.
  useEffect(() => {
    void loadConflicts();
  }, [status.conflicts, loadConflicts]);

  const resolve = useCallback(
    async (clientMutationId: string, choice: 'local' | 'server') => {
      await resolveConflict(clientMutationId, choice);
      await loadConflicts();
    },
    [loadConflicts],
  );

  const retry = useCallback(async () => {
    await hydrateOfflineCache();
    await flushOutbox();
    await captureServerState();
    await loadConflicts();
  }, [loadConflicts]);

  return { ...status, conflictItems, resolve, retry };
}
