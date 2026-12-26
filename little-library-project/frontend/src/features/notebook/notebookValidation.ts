import {
  CODE_LANGUAGES,
  NOTEBOOK_ENTRY_TYPES,
  type FieldError,
  type NotebookEntryInput,
  type NotebookEntryType,
} from '../../types/notebook';

export const NOTEBOOK_LIMITS = {
  title: 200,
  content: 100_000,
  language: 64,
  category: 80,
  tag_length: 40,
  tag_count: 12,
  attachment_bytes: 10 * 1024 * 1024,
} as const;

export const ALLOWED_ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'text/plain'] as const;

export const VALID_LANGUAGES = new Set<string>(CODE_LANGUAGES.map((language) => language.value));

export type ValidatedEntry = {
  title: string;
  content: string | null;
  entry_type: NotebookEntryType;
  language: string | null;
  category: string | null;
  tags: string[];
};

export function validateNotebookEntry(payload: unknown): { ok: true; value: ValidatedEntry } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const body = (typeof payload === 'object' && payload !== null && !Array.isArray(payload)
    ? payload
    : {}) as Record<string, unknown>;

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) errors.push({ field: 'title', message: 'A title is required.' });
  else if (title.length > NOTEBOOK_LIMITS.title) {
    errors.push({ field: 'title', message: `The title must be ${NOTEBOOK_LIMITS.title} characters or fewer.` });
  }

  let content: string | null = null;
  if (body.content !== undefined && body.content !== null) {
    if (typeof body.content !== 'string') {
      errors.push({ field: 'content', message: 'The content must be text.' });
    } else if (body.content.length > NOTEBOOK_LIMITS.content) {
      errors.push({ field: 'content', message: `The content must be ${NOTEBOOK_LIMITS.content} characters or fewer.` });
    } else {
      content = body.content;
    }
  }

  const entryType = body.entry_type === undefined || body.entry_type === null || body.entry_type === '' ? 'note' : body.entry_type;
  if (typeof entryType !== 'string' || !NOTEBOOK_ENTRY_TYPES.includes(entryType as NotebookEntryType)) {
    errors.push({ field: 'entry_type', message: 'Choose one of the notebook entry types.' });
  }

  let language: string | null = null;
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    if (typeof body.language !== 'string' || !VALID_LANGUAGES.has(body.language)) {
      errors.push({ field: 'language', message: 'Choose a supported programming language.' });
    } else {
      language = body.language;
    }
  }

  let category: string | null = null;
  if (body.category !== undefined && body.category !== null && body.category !== '') {
    if (typeof body.category !== 'string') {
      errors.push({ field: 'category', message: 'The category must be text.' });
    } else {
      const trimmed = body.category.trim();
      if (trimmed.length > NOTEBOOK_LIMITS.category) {
        errors.push({ field: 'category', message: `The category must be ${NOTEBOOK_LIMITS.category} characters or fewer.` });
      } else if (trimmed) {
        category = trimmed;
      }
    }
  }

  const tags: string[] = [];
  if (body.tags !== undefined && body.tags !== null) {
    if (!Array.isArray(body.tags)) {
      errors.push({ field: 'tags', message: 'Tags must be a list of short labels.' });
    } else {
      const seen = new Set<string>();
      for (const raw of body.tags) {
        if (typeof raw !== 'string') {
          errors.push({ field: 'tags', message: 'Tags must be a list of short labels.' });
          break;
        }
        const tag = raw.trim();
        if (!tag) continue;
        if (tag.length > NOTEBOOK_LIMITS.tag_length) {
          errors.push({ field: 'tags', message: `Each tag must be ${NOTEBOOK_LIMITS.tag_length} characters or fewer.` });
          break;
        }
        const key = tag.toLocaleLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          tags.push(tag);
        }
      }
      if (tags.length > NOTEBOOK_LIMITS.tag_count) {
        errors.push({ field: 'tags', message: `Use at most ${NOTEBOOK_LIMITS.tag_count} tags.` });
      }
    }
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      content,
      entry_type: entryType as NotebookEntryType,
      language,
      category,
      tags,
    },
  };
}

/** Detects the allowed file type from its bytes, never from the client's MIME header alone. */
export function sniffAttachmentType(bytes: Uint8Array, filename: string): string | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (filename.toLowerCase().endsWith('.txt')) {
    // A TXT file is UTF-8 text without NUL or other binary control bytes.
    if (bytes.some((byte) => byte === 0 || (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d))) {
      return null;
    }
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return 'text/plain';
    } catch {
      return null;
    }
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function safeFilename(name: string): string {
  const base = name.replace(/[\\/]+/g, ' ').trim();
  return base.slice(0, 255) || 'attachment.txt';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Used by the editor's draft recovery so the shape stays consistent across both hosts. */
export function emptyEntryInput(entryType: NotebookEntryType = 'note'): NotebookEntryInput {
  return { title: '', content: entryType === 'code' ? '' : '<p></p>', entry_type: entryType, language: 'plain', category: '', tags: [] };
}
