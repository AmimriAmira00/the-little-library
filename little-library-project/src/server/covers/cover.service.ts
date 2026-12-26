import type { CoverUploadResponse } from '@frontend/types/book';
import { bookRepository } from '@/server/books/book.repository';
import { AppError, NotFoundError, ValidationError } from '@/server/http/errors';
import { isUuid } from '@/server/http/route';
import { coverRepository, type CoverRow } from './cover.repository';

export const COVER_MAX_BYTES = 2 * 1024 * 1024;

const UPLOADED_COVER_URL = /^\/api\/uploads\/covers\/([0-9a-f-]{36})$/i;

/** Detects the image type from the file's first bytes rather than trusting the client. */
function sniffImageType(bytes: Buffer): string | null {
  const ascii = (start: number, end: number) => bytes.subarray(start, end).toString('latin1');
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return 'image/gif';
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Business rules for uploaded cover images. */
export const coverService = {
  async store(file: unknown): Promise<CoverUploadResponse> {
    if (!(file instanceof Blob) || file.size === 0) {
      throw new ValidationError([{ field: 'file', message: 'Choose an image file to upload.' }]);
    }
    if (file.size > COVER_MAX_BYTES) {
      throw new AppError('The cover image must be 2 MB or smaller.', 413);
    }
    const data = Buffer.from(await file.arrayBuffer());
    const contentType = sniffImageType(data);
    if (!contentType) {
      throw new AppError('Cover images must be JPEG, PNG, WebP or GIF files.', 415);
    }
    const row = await coverRepository.insert({ contentType, byteSize: data.length, data });
    return { url: `/api/uploads/covers/${row.id}` };
  },

  async get(id: string): Promise<CoverRow> {
    if (!isUuid(id)) {
      throw new ValidationError([{ field: 'cover_id', message: 'The cover identifier is not valid.' }]);
    }
    const row = await coverRepository.findById(id);
    if (!row) throw new NotFoundError('That cover image does not exist.');
    return row;
  },

  /** Deletes an uploaded cover once no book points at it any more. */
  async removeIfUnused(url: string | null): Promise<void> {
    if (!url) return;
    const match = UPLOADED_COVER_URL.exec(url);
    if (!match || !isUuid(match[1])) return;
    if (await bookRepository.isCoverReferenced(url)) return;
    await coverRepository.remove(match[1]);
  },
};
