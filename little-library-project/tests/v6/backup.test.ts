import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readZip, createZip } from '@/server/backup/zip';
import { BACKUP_FORMAT, BACKUP_VERSION } from '@/server/backup/backupService';
import { callApi } from '../helpers/inProcessApi';

/**
 * These tests exercise the real Next.js backup routes and PostgreSQL database.
 * The original database state is exported first and restored at the end so no
 * other suite's data is left changed.
 */

const marker = `v6-backup-${Date.now()}`;
let originalBackup: Buffer;

function form(file: Blob, confirm = false): FormData {
  const data = new FormData();
  data.append('file', file, 'backup.zip');
  if (confirm) data.append('confirm', 'true');
  return data;
}

function emptyManifest(rootOverrides: Record<string, unknown> = {}, dataOverrides: Record<string, unknown> = {}): Buffer {
  return createZip([
    {
      name: 'backup.json',
      data: Buffer.from(JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exported_at: new Date().toISOString(),
        ...rootOverrides,
        data: {
          books: [], categories: [], tags: [], book_tags: [], book_stamps: [],
          reading_events: [], cover_images: [], notebook_entries: [], notebook_attachments: [],
          preferences: {},
          ...dataOverrides,
        },
      })),
    },
  ]);
}

beforeAll(async () => {
  const response = await callApi('GET', '/api/backup/export');
  expect(response.status).toBe(200);
  originalBackup = Buffer.from(await response.arrayBuffer());
  expect(readZip(originalBackup).some((entry) => entry.name === 'backup.json')).toBe(true);
});

afterAll(async () => {
  const response = await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(originalBackup)], { type: 'application/zip' }), true));
  expect(response.status).toBe(200);
});

describe('Version 6 backup and restore', () => {
  it('exports books, history, categories, tags, notebook entries, attachments, covers and preferences', async () => {
    const created = await callApi('POST', '/api/books', { title: `${marker} Volume`, author: 'A. Author' });
    expect(created.status).toBe(201);
    const book = await created.json() as { id: string };

    const entry = await (await callApi('POST', `/api/books/${book.id}/notebook`, {
      title: `${marker} Note`,
      content: '<p>Backup content</p>',
      entry_type: 'note',
    })).json() as { id: string };

    const fileForm = new FormData();
    fileForm.append('file', new Blob(['original attachment text'], { type: 'text/plain' }), 'note.txt');
    const upload = await callApi('POST', `/api/books/${book.id}/notebook/${entry.id}/attachments`, fileForm);
    expect(upload.status).toBe(201);

    await callApi('PUT', '/api/preferences', { 'theme:test': 'preserved' });

    const response = await callApi('GET', '/api/backup/export');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/zip');
    expect(response.headers.get('content-disposition')).toContain('attachment; filename=');
    const zip = readZip(Buffer.from(await response.arrayBuffer()));
    const manifest = JSON.parse(zip.find((item) => item.name === 'backup.json')!.data.toString('utf8'));
    expect(manifest.format).toBe(BACKUP_FORMAT);
    expect(manifest.version).toBe(BACKUP_VERSION);
    expect(manifest.data.books.some((row: { id: string }) => row.id === book.id)).toBe(true);
    expect(manifest.data.notebook_entries.some((row: { id: string }) => row.id === entry.id)).toBe(true);
    expect(manifest.data.notebook_attachments.length).toBeGreaterThan(0);
    expect(manifest.data.preferences['theme:test']).toBe('preserved');
    expect(zip.some((item) => item.name.startsWith('files/'))).toBe(true);

    // The FastAPI host parses the exact ZIP produced by Next.js.
    const parsedByFastApi = execFileSync(
      'python',
      ['-c', 'import sys; sys.path.insert(0, "backend"); from app.services.backup_service import parse_backup; data, files, summary = parse_backup(sys.stdin.buffer.read()); print(summary["books"] >= 1 and len(files) >= 1 and data["preferences"].get("theme:test") == "preserved")'],
      { input: Buffer.from(await (await callApi('GET', '/api/backup/export')).arrayBuffer()), cwd: process.cwd(), encoding: 'utf8' },
    ).trim();
    expect(parsedByFastApi).toBe('True');

    // A valid backup never replaces data without explicit confirmation.
    const unconfirmed = await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(originalBackup)], { type: 'application/zip' })));
    expect(unconfirmed.status).toBe(409);
    expect((await unconfirmed.json() as { confirmation_required: boolean }).confirmation_required).toBe(true);
    expect((await (await callApi('GET', `/api/books/${book.id}`))).status).toBe(200);
  });

  it('rejects invalid, incomplete and unsafe backup archives', async () => {
    const invalid = await callApi('POST', '/api/backup/restore', form(new Blob(['not a zip'], { type: 'application/zip' })));
    expect(invalid.status).toBe(422);

    const noManifest = await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(createZip([{ name: 'other.txt', data: Buffer.from('x') }]))], { type: 'application/zip' })));
    expect(noManifest.status).toBe(422);

    const wrongVersion = emptyManifest({ version: 5 });
    expect((await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(wrongVersion)], { type: 'application/zip' })))).status).toBe(422);

    const unsafe = createZip([
      { name: 'backup.json', data: emptyManifest() },
      { name: '../escape.txt', data: Buffer.from('bad') },
    ]);
    expect((await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(unsafe)], { type: 'application/zip' })))).status).toBe(422);

    const missingFile = emptyManifest({}, {
      cover_images: [{ id: '33333333-3333-4333-8333-333333333333', content_type: 'image/png', path: 'covers/33333333-3333-4333-8333-333333333333' }],
    });
    expect((await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(missingFile)], { type: 'application/zip' })))).status).toBe(422);
  });

  it('restores a validated backup only after confirm=true', async () => {
    const originalManifest = JSON.parse(readZip(originalBackup).find((item) => item.name === 'backup.json')!.data.toString('utf8'));
    const expectedCount = originalManifest.data.books.length;

    const restore = await callApi('POST', '/api/backup/restore', form(new Blob([new Uint8Array(originalBackup)], { type: 'application/zip' }), true));
    expect(restore.status).toBe(200);
    expect((await restore.json() as { ok: boolean }).ok).toBe(true);

    const after = await callApi('GET', '/api/backup/export');
    const afterManifest = JSON.parse(readZip(Buffer.from(await after.arrayBuffer())).find((item) => item.name === 'backup.json')!.data.toString('utf8'));
    expect(afterManifest.data.books.length).toBe(expectedCount);
  });
});
