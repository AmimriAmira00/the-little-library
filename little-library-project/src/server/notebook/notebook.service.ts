import {
  safeFilename,
  sniffAttachmentType,
  NOTEBOOK_LIMITS,
} from '@frontend/features/notebook/notebookValidation';
import {
  NOTEBOOK_ENTRY_TYPES,
  type NotebookAttachment,
  type NotebookEntry,
  type NotebookEntryType,
  type NotebookListResponse,
  type NotebookSummary,
} from '@frontend/types/notebook';
import { bookRepository } from '@/server/books/book.repository';
import { AppError, NotFoundError, ValidationError } from '@/server/http/errors';
import { isUuid } from '@/server/http/route';
import { attachmentStorage, type AttachmentStorage } from '@/server/storage/storage';
import { parseNotebookEntryPayload } from './notebookValidation';
import type { ValidatedEntry } from '@frontend/features/notebook/notebookValidation';
import { notebookRepository, type AttachmentRow, type EntryRow } from './notebook.repository';

function parseId(value: string, label: string): string {
  if (!isUuid(value)) throw new ValidationError([{ field: label, message: `The ${label} is not valid.` }]);
  return value;
}

function toAttachment(row: AttachmentRow): NotebookAttachment {
  return {
    id: row.id,
    entry_id: row.entryId,
    book_id: row.bookId,
    filename: row.filename,
    content_type: row.contentType,
    byte_size: row.byteSize,
    url: `/api/uploads/notebook/${row.id}`,
    created_at: row.createdAt.toISOString(),
  };
}

function toEntry(row: EntryRow, attachments: AttachmentRow[]): NotebookEntry {
  return {
    id: row.id,
    book_id: row.bookId,
    title: row.title,
    content: row.content,
    entry_type: row.entryType as NotebookEntryType,
    language: row.language,
    category: row.category,
    tags: row.tags ?? [],
    attachments: attachments.filter((item) => item.entryId === row.id).map(toAttachment),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    revision: row.revision,
  };
}

async function removeFiles(storage: AttachmentStorage, keys: string[]): Promise<void> {
  for (const key of keys) {
    try {
      await storage.delete(key);
    } catch (error) {
      console.error(`[notebook] Could not remove attachment file ${key}`, error);
    }
  }
}

export function createNotebookService(storage: AttachmentStorage = attachmentStorage) {
  async function requireBook(bookId: string): Promise<void> {
    parseId(bookId, 'book identifier');
    if ((await bookRepository.findById(bookId)) === null) throw new NotFoundError();
  }

  return {
    async list(
      bookId: string,
      filters: { entry_type?: string | null; category?: string | null; tag?: string | null; q?: string | null },
    ): Promise<NotebookListResponse> {
      await requireBook(bookId);
      if (filters.entry_type && !NOTEBOOK_ENTRY_TYPES.includes(filters.entry_type as NotebookEntryType)) {
        throw new ValidationError([{ field: 'entry_type', message: 'Choose one of the notebook entry types.' }]);
      }
      const entries = await notebookRepository.findAll(bookId);
      const attachments = await notebookRepository.attachmentsForBook(bookId);
      const needle = (filters.q ?? '').trim().toLocaleLowerCase();
      const items = entries
        .filter((entry) => {
          if (filters.entry_type && entry.entryType !== filters.entry_type) return false;
          if (filters.category && (entry.category ?? '').toLocaleLowerCase() !== filters.category.toLocaleLowerCase()) {
            return false;
          }
          if (filters.tag && !(entry.tags ?? []).some((tag) => tag.toLocaleLowerCase() === filters.tag?.toLocaleLowerCase())) {
            return false;
          }
          if (needle) {
            const haystack = [
              entry.title,
              entry.content ?? '',
              entry.entryType,
              entry.category ?? '',
              ...(entry.tags ?? []),
              ...attachments.filter((item) => item.entryId === entry.id).map((item) => item.filename),
            ]
              .join(' ')
              .toLocaleLowerCase();
            if (!haystack.includes(needle)) return false;
          }
          return true;
        })
        .map((entry) => toEntry(entry, attachments));
      return { items, total: items.length };
    },

    async summary(bookId: string): Promise<NotebookSummary> {
      await requireBook(bookId);
      return notebookRepository.summary(bookId);
    },

    async get(bookId: string, entryId: string): Promise<NotebookEntry> {
      await requireBook(bookId);
      parseId(entryId, 'entry identifier');
      const entry = await notebookRepository.findById(bookId, entryId);
      if (!entry) throw new NotFoundError('That notebook entry does not exist.');
      return toEntry(entry, await notebookRepository.attachmentsForBook(bookId, entryId));
    },

    async create(bookId: string, payload: unknown): Promise<NotebookEntry> {
      await requireBook(bookId);
      const result = parseNotebookEntryPayload(payload);
      if (!result.ok) throw new ValidationError(result.errors);
      // An offline client supplies its entry UUID so retried creates are idempotent.
      const suppliedId =
        typeof payload === 'object' && payload !== null && 'id' in payload
          ? (payload as { id?: unknown }).id
          : undefined;
      const id = typeof suppliedId === 'string' && isUuid(suppliedId) ? suppliedId : undefined;
      if (id) {
        const existing = await notebookRepository.findById(bookId, id);
        if (existing) return toEntry(existing, await notebookRepository.attachmentsForBook(bookId, id));
      }
      const row = await notebookRepository.insert({ ...(id ? { id } : {}), bookId, ...toValues(result.value) });
      return toEntry(row, []);
    },

    async update(bookId: string, entryId: string, payload: unknown): Promise<NotebookEntry> {
      await requireBook(bookId);
      parseId(entryId, 'entry identifier');
      const result = parseNotebookEntryPayload(payload);
      if (!result.ok) throw new ValidationError(result.errors);
      const row = await notebookRepository.update(bookId, entryId, toValues(result.value));
      if (!row) throw new NotFoundError('That notebook entry does not exist.');
      return toEntry(row, await notebookRepository.attachmentsForBook(bookId, entryId));
    },

    async remove(bookId: string, entryId: string): Promise<void> {
      await requireBook(bookId);
      parseId(entryId, 'entry identifier');
      const keys = (await notebookRepository.attachmentsForBook(bookId, entryId)).map((item) => item.storageKey);
      const row = await notebookRepository.remove(bookId, entryId);
      if (!row) throw new NotFoundError('That notebook entry does not exist.');
      await removeFiles(storage, keys);
    },

    async addAttachment(bookId: string, entryId: string, filename: string, data: Buffer): Promise<NotebookAttachment> {
      await requireBook(bookId);
      parseId(entryId, 'entry identifier');
      if ((await notebookRepository.findById(bookId, entryId)) === null) {
        throw new NotFoundError('That notebook entry does not exist.');
      }
      if (data.length === 0) throw new AppError('Choose a file to upload.', 422);
      if (data.length > NOTEBOOK_LIMITS.attachment_bytes) {
        throw new AppError('Attachments must be 10 MB or smaller.', 413);
      }
      const contentType = sniffAttachmentType(data, filename);
      if (contentType === null) {
        throw new AppError('Attachments must be PNG, JPEG, WebP or TXT files.', 415);
      }
      const key = await storage.save(data, contentType);
      try {
        const row = await notebookRepository.insertAttachment({
          entryId,
          bookId,
          filename: safeFilename(filename),
          contentType,
          byteSize: data.length,
          storageKey: key,
        });
        return toAttachment(row);
      } catch (error) {
        await removeFiles(storage, [key]);
        throw error;
      }
    },

    async getAttachment(attachmentId: string): Promise<AttachmentRow> {
      parseId(attachmentId, 'attachment identifier');
      const row = await notebookRepository.findAttachmentById(attachmentId);
      if (!row) throw new NotFoundError('That attachment does not exist.');
      return row;
    },

    async readAttachment(row: AttachmentRow): Promise<Buffer> {
      try {
        return await storage.read(row.storageKey);
      } catch {
        throw new NotFoundError("That attachment's file is no longer available.");
      }
    },

    async removeAttachment(bookId: string, entryId: string, attachmentId: string): Promise<void> {
      await requireBook(bookId);
      parseId(entryId, 'entry identifier');
      parseId(attachmentId, 'attachment identifier');
      const row = await notebookRepository.removeAttachment(bookId, entryId, attachmentId);
      if (!row) throw new NotFoundError('That attachment does not exist.');
      await removeFiles(storage, [row.storageKey]);
    },
  };
}

function toValues(value: ValidatedEntry) {
  return {
    title: value.title,
    content: value.content,
    entryType: value.entry_type,
    language: value.language,
    category: value.category,
    tags: value.tags,
  };
}

export const notebookService = createNotebookService();
