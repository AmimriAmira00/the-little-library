import { useRef, useState } from 'react';
import { API_BASE_URL } from '../../services/config';
import { Modal } from '../ui/Modal';

interface BackupSummary {
  books: number;
  categories: number;
  tags: number;
  stamps: number;
  history_events: number;
  notebook_entries: number;
  notebook_attachments: number;
  cover_images: number;
  preferences: number;
}

export interface BackupDialogProps {
  onClose: () => void;
}

const MAX_BYTES = 100 * 1024 * 1024;

/** Export the whole collection as a ZIP, or validate and explicitly restore one. */
export function BackupDialog({ onClose }: BackupDialogProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<{ file: File; summary: BackupSummary } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const exportBackup = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`${API_BASE_URL}/backup/export`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { 'X-Little-Library': '1' },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(body?.detail ?? `Export failed (error ${response.status}).`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `little-library-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Your backup ZIP is downloading.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not export the backup.');
    } finally {
      setBusy(false);
    }
  };

  const validateFile = async (file: File) => {
    setCandidate(null);
    setError(null);
    setMessage(null);
    if (file.size > MAX_BYTES) {
      setError('That backup file is larger than the 100 MB limit.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch(`${API_BASE_URL}/backup/restore`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Little-Library': '1' },
        body: form,
      });
      const body = await response.json().catch(() => null) as { detail?: string; summary?: BackupSummary } | null;
      if (response.status === 409 && body?.summary) {
        setCandidate({ file, summary: body.summary });
        setMessage('Backup checked and ready. Restoring will replace the current collection.');
        return;
      }
      throw new Error(body?.detail ?? `That backup file could not be read (error ${response.status}).`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That backup file could not be read.');
    } finally {
      setBusy(false);
    }
  };

  const confirmRestore = async () => {
    if (!candidate) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', candidate.file);
      form.append('confirm', 'true');
      const response = await fetch(`${API_BASE_URL}/backup/restore`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Little-Library': '1' },
        body: form,
      });
      const body = await response.json().catch(() => null) as { detail?: string } | null;
      if (!response.ok) throw new Error(body?.detail ?? `Restore failed (error ${response.status}).`);
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not restore that backup.');
      setBusy(false);
    }
  };

  return (
    <Modal titleId="backup-title" onClose={onClose} size="md">
      <p className="modal__eyebrow">Safeguard</p>
      <h2 className="modal__title" id="backup-title">Backup &amp; restore</h2>
      <p className="modal__intro">
        A backup is one ZIP containing structured JSON, every cover image and every original notebook attachment.
        Restoring replaces the entire collection, so it always asks for confirmation first.
      </p>

      <div className="backup-panel">
        <h3>Download a backup</h3>
        <p>Save a copy of your books, reading history, categories, tags, notebook entries, attachments and settings.</p>
        <button type="button" className="btn btn--brass" onClick={exportBackup} disabled={busy}>
          Export backup ZIP
        </button>
      </div>

      <div className="backup-panel">
        <h3>Restore from a backup</h3>
        <p>Choose a Version 6 backup ZIP. It is checked before anything on the shelf changes.</p>
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip"
          aria-label="Backup ZIP file"
          className="field__control"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void validateFile(file);
            event.target.value = '';
          }}
        />
        {candidate && (
          <div className="backup-summary" role="status">
            <p>Valid backup found:</p>
            <ul>
              <li>{candidate.summary.books} books</li>
              <li>{candidate.summary.notebook_entries} notebook entries</li>
              <li>{candidate.summary.notebook_attachments} attachments</li>
              <li>{candidate.summary.history_events} history events</li>
              <li>{candidate.summary.cover_images} cover images</li>
            </ul>
            <button type="button" className="btn btn--brass" onClick={confirmRestore} disabled={busy}>
              Replace collection with this backup
            </button>
          </div>
        )}
      </div>

      {message && <p className="form-success" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
