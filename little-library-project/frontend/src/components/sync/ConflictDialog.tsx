import type { SyncConflict } from '../../features/sync/offlineDb';
import { Modal } from '../ui/Modal';

export interface ConflictDialogProps {
  conflicts: SyncConflict[];
  onResolve: (clientMutationId: string, choice: 'local' | 'server') => Promise<void>;
  onClose: () => void;
}

function describe(record: unknown): string {
  if (!record || typeof record !== 'object') return 'Saved record';
  const item = record as { title?: string; reading_status?: string; content?: string | null };
  if (item.title) {
    return item.reading_status ? `${item.title} (${item.reading_status})` : item.title;
  }
  return item.content ? item.content.slice(0, 120) : 'Record';
}

/** Shows edits that collide with a newer change from another device. */
export function ConflictDialog({ conflicts, onResolve, onClose }: ConflictDialogProps) {
  return (
    <Modal titleId="conflict-title" onClose={onClose} size="md">
      <p className="modal__eyebrow">Sync</p>
      <h2 className="modal__title" id="conflict-title">Changes from another device</h2>
      <p className="modal__intro">
        These records changed elsewhere before your offline edit reached the library. Nothing has been discarded —
        choose which version to keep for each one.
      </p>
      <div className="conflict-list">
        {conflicts.map((conflict) => {
          const server = (conflict.server as { server?: unknown } | null)?.server;
          const local = conflict.mutation.body as { title?: unknown; content?: unknown } | undefined;
          return (
            <div className="conflict-card" key={conflict.mutation.clientMutationId}>
              <p className="conflict-card__label">{conflict.mutation.label} · {conflict.detectedAt.slice(0, 16).replace('T', ' ')}</p>
              <dl>
                <div>
                  <dt>This device</dt>
                  <dd>{describe(local ?? server)}</dd>
                </div>
                <div>
                  <dt>Library copy</dt>
                  <dd>{describe(server)}</dd>
                </div>
              </dl>
              <div className="conflict-card__actions">
                <button
                  type="button"
                  className="btn btn--brass btn--small"
                  onClick={() => void onResolve(conflict.mutation.clientMutationId, 'local')}
                >
                  Keep this device’s edit
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => void onResolve(conflict.mutation.clientMutationId, 'server')}
                >
                  Use the library copy
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
