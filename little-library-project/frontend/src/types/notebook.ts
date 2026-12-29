/** Wire contract for the personal book notebook, shared by both API implementations. */

export const NOTEBOOK_ENTRY_TYPES = ['note', 'quote', 'idea', 'code', 'image', 'attachment'] as const;
export type NotebookEntryType = (typeof NOTEBOOK_ENTRY_TYPES)[number];

export const NOTEBOOK_TYPE_LABELS: Record<NotebookEntryType, string> = {
  note: 'Notes',
  quote: 'Quotes',
  idea: 'Ideas',
  code: 'Code',
  image: 'Images',
  attachment: 'Other attachments',
};

export const CODE_LANGUAGES = [
  { value: 'plain', label: 'Plain text' },
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'sql', label: 'SQL' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'bash', label: 'Shell / Bash' },
  { value: 'java', label: 'Java' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'php', label: 'PHP' },
  { value: 'markdown', label: 'Markdown' },
] as const;

export interface NotebookAttachment {
  id: string;
  entry_id: string;
  book_id: string;
  filename: string;
  content_type: string;
  byte_size: number;
  url: string;
  created_at: string;
}

export interface NotebookEntry {
  id: string;
  book_id: string;
  title: string;
  /** Rich HTML for note/quote/idea entries, plain code for code entries, or null. */
  content: string | null;
  entry_type: NotebookEntryType;
  language: string | null;
  category: string | null;
  tags: string[];
  attachments: NotebookAttachment[];
  created_at: string;
  updated_at: string;
  revision?: number;
}

export interface NotebookListResponse {
  items: NotebookEntry[];
  total: number;
}

export interface NotebookSummary {
  entries: number;
  attachments: number;
}

/** Everything a client may set when creating or updating an entry. */
export interface NotebookEntryInput {
  title: string;
  content?: string | null;
  entry_type?: NotebookEntryType;
  language?: string | null;
  category?: string | null;
  tags?: string[];
}

/** Uploading a file returns the stored attachment itself. */
export type AttachmentUploadResponse = NotebookAttachment;

export interface FieldError {
  field: string;
  message: string;
}
