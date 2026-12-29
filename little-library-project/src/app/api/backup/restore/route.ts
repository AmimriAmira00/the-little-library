import { parseBackup, requiresConfirmation, restoreBackup } from '@/server/backup/backupService';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

const MAX_BACKUP_BYTES = 100 * 1024 * 1024;

/**
 * POST /api/backup/restore (multipart "file", optional "confirm"="true").
 * Always validates first; never replaces existing data without confirm=true.
 */
export function POST(request: Request) {
  return guardRoute(request, async () => {
    const form = await request.formData().catch(() => null);
    if (!form) return json({ detail: 'Send a backup ZIP file as multipart form data.' }, 400);
    const file = form.get('file');
    if (!(file instanceof File)) return json({ detail: 'Choose a backup ZIP file to restore.' }, 422);
    if (file.size > MAX_BACKUP_BYTES) return json({ detail: 'That backup file is larger than the 100 MB limit.' }, 413);
    const bytes = Buffer.from(await file.arrayBuffer());
    const parsed = parseBackup(bytes);
    if (!requiresConfirmation(new URL(request.url), { confirm: form.get('confirm') })) {
      return json(
        {
          detail: `Valid backup: ${parsed.summary.books} books, ${parsed.summary.notebook_entries} notes, ${parsed.summary.notebook_attachments} attachments. Confirm replacement to restore.`,
          confirmation_required: true,
          summary: parsed.summary,
        },
        409,
      );
    }
    const summary = await restoreBackup(parsed);
    return json({ ok: true, restored: summary });
  });
}
