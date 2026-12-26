import sanitizeHtml from 'sanitize-html';
import {
  validateNotebookEntry,
  type ValidatedEntry,
} from '@frontend/features/notebook/notebookValidation';
import type { FieldError } from '@frontend/types/notebook';

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'em', 'u', 's', 'b', 'i', 'h2', 'h3',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'a',
];

/** Server-side validation and HTML sanitisation, mirroring backend/app/core/notebook_validation.py. */
export function parseNotebookEntryPayload(payload: unknown):
  | { ok: true; value: ValidatedEntry }
  | { ok: false; errors: FieldError[] } {
  const result = validateNotebookEntry(payload);
  if (!result.ok) return result;
  const value = { ...result.value };
  if (value.content !== null) {
    if (value.entry_type === 'code') {
      // Code is stored verbatim and never executed or interpreted as HTML.
      value.content = value.content.trim() || null;
    } else {
      const cleaned = sanitizeHtml(value.content, {
        allowedTags: ALLOWED_TAGS,
        allowedAttributes: { a: ['href', 'target', 'rel'] },
        allowedSchemes: ['http', 'https', 'mailto'],
      });
      value.content = cleaned.trim() === '' || cleaned.trim() === '<p></p>' ? null : cleaned;
    }
  }
  return { ok: true, value };
}
