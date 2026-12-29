/**
 * Version 6 backup & restore.
 *
 * Format: little-library-backup-v6.zip
 *   backup.json         structured JSON (format, version, exported_at, data)
 *   covers/<id>         original cover image bytes
 *   files/<id>          original notebook attachment bytes
 *
 * Restore validates the archive completely before touching the database, and
 * refuses to replace existing data unless confirm=true is supplied explicitly.
 */

import { sql } from 'drizzle-orm';
import { db } from '@/db';
import {
  bookStamps,
  bookTags,
  books,
  categories,
  coverImages,
  notebookAttachments,
  notebookEntries,
  readingEvents,
  tags,
  userPreferences,
} from '@/db/schema';
import { ValidationError } from '@/server/http/errors';
import { attachmentStorage } from '@/server/storage/storage';
import { createZip, readZip, type ZipEntry } from './zip';

export const BACKUP_FORMAT = 'little-library-backup';
export const BACKUP_VERSION = 6;

export interface BackupSummary {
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

export interface ParsedBackup {
  data: Record<string, unknown>;
  summary: BackupSummary;
  files: Map<string, Buffer>;
}

const DATA_ARRAYS = [
  'books', 'categories', 'tags', 'book_tags', 'book_stamps', 'reading_events',
  'cover_images', 'notebook_entries', 'notebook_attachments',
] as const;

export async function exportBackup(): Promise<Buffer> {
  const [
    bookRows, categoryRows, tagRows, bookTagRows, stampRows, eventRows,
    coverRows, entryRows, attachmentRows, preferenceRows,
  ] = await Promise.all([
    db.select().from(books),
    db.select().from(categories),
    db.select().from(tags),
    db.select().from(bookTags),
    db.select().from(bookStamps),
    db.select().from(readingEvents),
    db.select().from(coverImages),
    db.select().from(notebookEntries),
    db.select().from(notebookAttachments),
    db.select().from(userPreferences),
  ]);

  const entries: ZipEntry[] = [];
  const coverMeta = [];
  for (const cover of coverRows) {
    const path = `covers/${cover.id}`;
    entries.push({ name: path, data: Buffer.from(cover.data) });
    coverMeta.push({ id: cover.id, content_type: cover.contentType, byte_size: cover.byteSize, created_at: cover.createdAt.toISOString(), path });
  }
  const attachmentMeta = [];
  for (const attachment of attachmentRows) {
    const path = `files/${attachment.id}`;
    let data: Buffer = Buffer.alloc(0);
    try {
      data = await attachmentStorage.read(attachment.storageKey);
    } catch {
      // A missing physical file is recorded with byte_size 0 rather than failing the export.
    }
    entries.push({ name: path, data });
    attachmentMeta.push({
      id: attachment.id,
      entry_id: attachment.entryId,
      book_id: attachment.bookId,
      filename: attachment.filename,
      content_type: attachment.contentType,
      byte_size: data.length,
      created_at: attachment.createdAt.toISOString(),
      path,
    });
  }

  // Use the shared PostgreSQL column names so both API hosts export/restore
  // the exact same structured JSON.
  const serializeRow = (row: object): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
        value instanceof Date ? value.toISOString() : value,
      ]),
    );

  const data = {
    books: bookRows.map(serializeRow),
    categories: categoryRows.map(serializeRow),
    tags: tagRows.map(serializeRow),
    book_tags: bookTagRows.map(serializeRow),
    book_stamps: stampRows.map(serializeRow),
    reading_events: eventRows.map(serializeRow),
    cover_images: coverMeta,
    notebook_entries: entryRows.map(serializeRow),
    notebook_attachments: attachmentMeta,
    preferences: Object.fromEntries(preferenceRows.map((row) => [row.key, row.value])),
  };
  entries.push({
    name: 'backup.json',
    data: Buffer.from(JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exported_at: new Date().toISOString(),
      data,
    }, null, 2)),
  });
  return createZip(entries);
}

export function parseBackup(buffer: Buffer): ParsedBackup {
  let entries: ZipEntry[];
  try {
    entries = readZip(buffer);
  } catch (error) {
    throw new ValidationError([{ field: 'file', message: error instanceof Error ? error.message : 'That backup file is not valid.' }]);
  }
  const manifest = entries.find((item) => item.name === 'backup.json');
  if (!manifest) {
    throw new ValidationError([{ field: 'file', message: 'This ZIP does not contain a backup.json manifest.' }]);
  }
  let parsed: { format?: unknown; version?: unknown; exported_at?: unknown; data?: Record<string, unknown> };
  try {
    parsed = JSON.parse(manifest.data.toString('utf8'));
  } catch {
    throw new ValidationError([{ field: 'file', message: 'The backup manifest is not valid JSON.' }]);
  }
  if (parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION || !parsed.data || typeof parsed.data !== 'object') {
    throw new ValidationError([{ field: 'file', message: 'This file is not a The Little Library Version 6 backup.' }]);
  }
  for (const key of DATA_ARRAYS) {
    if (!Array.isArray(parsed.data[key])) {
      throw new ValidationError([{ field: 'file', message: `The backup is missing the "${key}" section.` }]);
    }
  }
  const files = new Map<string, Buffer>();
  for (const entry of entries) {
    if (entry.name === 'backup.json') continue;
    if (!/^(covers|files)\/[0-9a-f-]{36}$/i.test(entry.name)) {
      throw new ValidationError([{ field: 'file', message: 'The backup contains an unexpected file.' }]);
    }
    files.set(entry.name, entry.data);
  }
  const data = parsed.data;
  const asArray = (key: (typeof DATA_ARRAYS)[number]) => data[key] as unknown[];
  for (const meta of asArray('cover_images') as Array<{ path?: string }>) {
    if (!meta.path || !files.has(meta.path)) {
      throw new ValidationError([{ field: 'file', message: 'A cover image referenced by the backup is missing.' }]);
    }
  }
  for (const meta of asArray('notebook_attachments') as Array<{ path?: string }>) {
    if (!meta.path || !files.has(meta.path)) {
      throw new ValidationError([{ field: 'file', message: 'A notebook attachment referenced by the backup is missing.' }]);
    }
  }
  const summary: BackupSummary = {
    books: asArray('books').length,
    categories: asArray('categories').length,
    tags: asArray('tags').length,
    stamps: asArray('book_stamps').length,
    history_events: asArray('reading_events').length,
    notebook_entries: asArray('notebook_entries').length,
    notebook_attachments: asArray('notebook_attachments').length,
    cover_images: asArray('cover_images').length,
    preferences: Object.keys((data.preferences as object | undefined) ?? {}).length,
  };
  return { data, summary, files };
}

function iso(value: unknown): Date {
  const date = new Date(typeof value === 'string' ? value : '');
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export async function restoreBackup(parsed: ParsedBackup): Promise<BackupSummary> {
  const data = parsed.data;
  const rows = (key: (typeof DATA_ARRAYS)[number]) => data[key] as Record<string, unknown>[];
  const [savedAttachmentKeys] = await Promise.all([
    db.select({ storageKey: notebookAttachments.storageKey }).from(notebookAttachments),
  ]);

  await db.transaction(async (tx) => {
    await tx.execute(sql`truncate table user_preferences, notebook_attachments, notebook_entries, reading_events, book_stamps, book_tags, books, cover_images, categories, tags cascade`);

    if (rows('categories').length) {
      await tx.insert(categories).values(rows('categories').map((row) => ({
        id: String(row.id),
        name: String(row.name),
        slug: String(row.slug),
        isPreset: Boolean(row.is_preset),
        createdAt: iso(row.created_at),
      })));
    }
    if (rows('tags').length) {
      await tx.insert(tags).values(rows('tags').map((row) => ({
        id: String(row.id), name: String(row.name), slug: String(row.slug), createdAt: iso(row.created_at),
      })));
    }
    if (rows('books').length) {
      await tx.insert(books).values(rows('books').map((row) => ({
        id: String(row.id),
        title: String(row.title),
        subtitle: (row.subtitle as string | null) ?? null,
        author: String(row.author),
        description: (row.description as string | null) ?? null,
        coverImageUrl: (row.cover_image_url as string | null) ?? null,
        isbn: (row.isbn as string | null) ?? null,
        publisher: (row.publisher as string | null) ?? null,
        publicationDate: (row.publication_date as string | null) ?? null,
        language: (row.language as string | null) ?? null,
        genre: (row.genre as string | null) ?? null,
        readingStatus: String(row.reading_status ?? 'unread'),
        sourceProvider: (row.source_provider as string | null) ?? null,
        sourceId: (row.source_id as string | null) ?? null,
        sourceUrl: (row.source_url as string | null) ?? null,
        categories: (row.categories as string[] | null) ?? null,
        currentPage: (row.current_page as number | null) ?? null,
        totalPages: (row.total_pages as number | null) ?? null,
        readingPercentage: (row.reading_percentage as number | null) ?? null,
        readingStartDate: (row.reading_start_date as string | null) ?? null,
        lastReadingDate: (row.last_reading_date as string | null) ?? null,
        completionDate: (row.completion_date as string | null) ?? null,
        revision: Number(row.revision ?? 1),
        createdAt: iso(row.created_at),
        updatedAt: iso(row.updated_at),
      })));
    }
    if (rows('cover_images').length) {
      await tx.insert(coverImages).values(rows('cover_images').map((row) => {
        const bytes = parsed.files.get(String(row.path))!;
        return {
          id: String(row.id),
          contentType: String(row.content_type ?? 'image/jpeg'),
          byteSize: bytes.length,
          data: bytes,
          createdAt: iso(row.created_at),
        };
      }));
    }
    if (rows('book_tags').length) {
      await tx.insert(bookTags).values(rows('book_tags').map((row) => ({
        bookId: String(row.book_id), tagId: String(row.tag_id),
      })));
    }
    if (rows('book_stamps').length) {
      await tx.insert(bookStamps).values(rows('book_stamps').map((row) => ({
        id: String(row.id), bookId: String(row.book_id), stampType: String(row.stamp_type),
        label: String(row.label), stampDate: String(row.stamp_date), style: String(row.style ?? 'wax'),
        createdAt: iso(row.created_at),
      })));
    }
    if (rows('reading_events').length) {
      await tx.insert(readingEvents).values(rows('reading_events').map((row) => ({
        id: String(row.id), bookId: String(row.book_id), eventType: String(row.event_type),
        fromStatus: (row.from_status as string | null) ?? null,
        toStatus: (row.to_status as string | null) ?? null,
        detail: (row.detail as string | null) ?? null,
        eventDate: String(row.event_date), createdAt: iso(row.created_at),
      })));
    }
    if (rows('notebook_entries').length) {
      await tx.insert(notebookEntries).values(rows('notebook_entries').map((row) => ({
        id: String(row.id), bookId: String(row.book_id), title: String(row.title),
        content: (row.content as string | null) ?? null,
        entryType: String(row.entry_type ?? 'note'),
        language: (row.language as string | null) ?? null,
        category: (row.category as string | null) ?? null,
        tags: (row.tags as string[] | null) ?? [],
        revision: Number(row.revision ?? 1),
        createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
      })));
    }
    if (rows('notebook_attachments').length) {
      await tx.insert(notebookAttachments).values(rows('notebook_attachments').map((row) => ({
        id: String(row.id), entryId: String(row.entry_id), bookId: String(row.book_id),
        filename: String(row.filename), contentType: String(row.content_type),
        byteSize: Number(row.byte_size ?? 0),
        storageKey: `restored/${String(row.id)}`,
        createdAt: iso(row.created_at),
      })));
    }
    const preferences = (data.preferences as Record<string, unknown> | undefined) ?? {};
    for (const [key, value] of Object.entries(preferences)) {
      await tx.insert(userPreferences).values({ key, value, updatedAt: new Date() });
    }
  });

  for (const row of rows('notebook_attachments')) {
    const bytes = parsed.files.get(String(row.path)) ?? Buffer.alloc(0);
    await attachmentStorage.saveAt(`restored/${String(row.id)}`, bytes);
  }
  for (const row of savedAttachmentKeys) {
    try {
      await attachmentStorage.delete(row.storageKey);
    } catch {
      // Old files outside the restored set are cleaned up best-effort.
    }
  }
  return parsed.summary;
}

export function requiresConfirmation(url: URL, body?: unknown): boolean {
  if (url.searchParams.get('confirm') === 'true') return true;
  if (body && typeof body === 'object' && 'confirm' in body) {
    const value = (body as { confirm?: unknown }).confirm;
    return value === true || value === 'true';
  }
  return false;
}

