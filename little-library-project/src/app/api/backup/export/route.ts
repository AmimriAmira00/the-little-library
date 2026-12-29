import { exportBackup } from '@/server/backup/backupService';
import { guardRoute } from '@/server/http/guards';

export const dynamic = 'force-dynamic';

/** GET /api/backup/export — ZIP archive with backup.json + original files. */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const bytes = await exportBackup();
    const date = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="little-library-backup-${date}.zip"`,
        'Content-Length': String(bytes.length),
        'Cache-Control': 'no-store',
      },
    });
  });
}
