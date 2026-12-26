import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import sanitizeHtml from 'sanitize-html';
import { formatTimestamp } from '../../features/books/formatters';
import {
  formatBytes,
  NOTEBOOK_LIMITS,
  sniffAttachmentType,
} from '../../features/notebook/notebookValidation';
import { describeError } from '../../services/httpClient';
import { notebookApi } from '../../services/notebookApi';
import {
  CODE_LANGUAGES,
  NOTEBOOK_TYPE_LABELS,
  type NotebookAttachment,
  type NotebookEntry,
  type NotebookEntryInput,
  type NotebookEntryType,
} from '../../types/notebook';
import type { Book } from '../../types/book';
import { Modal } from '../ui/Modal';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('csharp', csharp);
hljs.registerLanguage('css', css);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('php', php);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('python', python);
hljs.registerLanguage('ruby', ruby);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);

const HLJS_LANGUAGES: Record<string, string> = {
  plain: 'plaintext',
  python: 'python',
  javascript: 'javascript',
  typescript: 'typescript',
  sql: 'sql',
  html: 'xml',
  css: 'css',
  json: 'json',
  bash: 'bash',
  java: 'java',
  csharp: 'csharp',
  cpp: 'cpp',
  go: 'go',
  rust: 'rust',
  ruby: 'ruby',
  php: 'php',
  markdown: 'markdown',
};

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'em', 'u', 's', 'b', 'i', 'h2', 'h3',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'a',
];

const FILTER_TABS: Array<{ value: 'all' | NotebookEntryType; label: string }> = [
  { value: 'all', label: 'All notes' },
  { value: 'note', label: 'Notes' },
  { value: 'quote', label: 'Quotes' },
  { value: 'idea', label: 'Ideas' },
  { value: 'code', label: 'Code' },
  { value: 'image', label: 'Images' },
  { value: 'attachment', label: 'Other attachments' },
];

interface Draft {
  entryId: string | null;
  title: string;
  content: string;
  entry_type: NotebookEntryType;
  language: string;
  category: string;
  tags: string;
}

interface DraftRecovery extends Draft {
  savedAt?: string;
}

export interface BookNotebookProps {
  book: Book;
  onClose: () => void;
  /** Called after entries or attachments change, so the caller can refresh summaries. */
  onNotebookChanged?: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Syntax highlighting only: saved code is rendered as inert text, never executed. */
function highlightCode(code: string, language: string): string {
  const name = HLJS_LANGUAGES[language];
  if (!name || !hljs.getLanguage(name)) return escapeHtml(code);
  return hljs.highlight(code, { language: name }).value;
}

function sanitizeRichHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
  });
}

function plainTextFromHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, ' ');
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  return parsed.body.textContent ?? '';
}

function draftFromEntry(entry: NotebookEntry): Draft {
  return {
    entryId: entry.id,
    title: entry.title,
    content: entry.content ?? (entry.entry_type === 'code' ? '' : '<p></p>'),
    entry_type: entry.entry_type,
    language: entry.language ?? 'plain',
    category: entry.category ?? '',
    tags: entry.tags.join(', '),
  };
}

function emptyDraft(entryType: NotebookEntryType = 'note'): Draft {
  return {
    entryId: null,
    title: '',
    content: entryType === 'code' ? '' : '<p></p>',
    entry_type: entryType,
    language: 'plain',
    category: '',
    tags: '',
  };
}

function parseTags(value: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value.split(',')) {
    const tag = raw.trim();
    const key = tag.toLocaleLowerCase();
    if (tag && key.length <= NOTEBOOK_LIMITS.tag_length && !seen.has(key)) {
      seen.add(key);
      result.push(tag);
    }
  }
  return result.slice(0, NOTEBOOK_LIMITS.tag_count);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea fallback (e.g. non-secure local origins).
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

/** TipTap rich-text editor with a compact journal toolbar. */
function RichTextEditor({
  content,
  resetKey,
  onChange,
}: {
  content: string;
  resetKey: string;
  onChange: (html: string) => void;
}) {
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ heading: { levels: [2, 3] } }),
        Placeholder.configure({ placeholder: 'Write a note, a passage, or a thought worth keeping…' }),
      ],
      content: content || '<p></p>',
      immediatelyRender: false,
      editorProps: {
        attributes: { class: 'notebook__prosemirror', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Entry text' },
      },
      onUpdate: ({ editor: current }) => onChange(current.getHTML()),
    },
    [resetKey],
  );

  const toggle = (run: (instance: Editor) => void) => () => {
    if (editor) run(editor);
  };

  return (
    <div className="notebook__editor">
      <div className="notebook__toolbar" role="toolbar" aria-label="Text formatting">
        <button
          type="button"
          className={editor?.isActive('bold') ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleBold().run())}
          aria-label="Bold"
          title="Bold"
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={editor?.isActive('italic') ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleItalic().run())}
          aria-label="Italic"
          title="Italic"
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={editor?.isActive('heading', { level: 2 }) ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleHeading({ level: 2 }).run())}
          aria-label="Heading"
          title="Heading"
        >
          H2
        </button>
        <button
          type="button"
          className={editor?.isActive('bulletList') ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleBulletList().run())}
          aria-label="Bulleted list"
          title="Bulleted list"
        >
          • List
        </button>
        <button
          type="button"
          className={editor?.isActive('orderedList') ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleOrderedList().run())}
          aria-label="Numbered list"
          title="Numbered list"
        >
          1. List
        </button>
        <button
          type="button"
          className={editor?.isActive('blockquote') ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleBlockquote().run())}
          aria-label="Quotation"
          title="Quotation"
        >
          “ ”
        </button>
        <button
          type="button"
          className={editor?.isActive('codeBlock') ? 'is-active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().toggleCodeBlock().run())}
          aria-label="Code block"
          title="Code block"
        >
          {'</>'}
        </button>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().undo().run())}
          aria-label="Undo"
          title="Undo"
          disabled={!editor?.can().undo()}
        >
          ↶
        </button>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle((instance) => instance.chain().focus().redo().run())}
          aria-label="Redo"
          title="Redo"
          disabled={!editor?.can().redo()}
        >
          ↷
        </button>
      </div>
      <EditorContent editor={editor} className="notebook__editor-surface" />
    </div>
  );
}

/**
 * Vintage journal for one book: entries, formatting, code snippets, original
 * attachments and organisation. All data lives in PostgreSQL and the storage
 * abstraction; unsaved writing is guarded and kept in localStorage for recovery.
 */
export function BookNotebook({ book, onClose, onNotebookChanged }: BookNotebookProps) {
  const draftKey = `little-library:notebook-draft:${book.id}`;

  const [allEntries, setAllEntries] = useState<NotebookEntry[]>([]);
  const [visibleEntries, setVisibleEntries] = useState<NotebookEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<'all' | NotebookEntryType>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [recovery, setRecovery] = useState<DraftRecovery | null>(null);
  const [discardPrompt, setDiscardPrompt] = useState<(() => void) | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NotebookEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isDirty = Boolean(draft && baseline && JSON.stringify(draft) !== JSON.stringify(baseline));
  const editorOpen = draft !== null;

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  // Check for a draft left behind by an interrupted session.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<DraftRecovery>;
      if (
        typeof parsed.title === 'string' &&
        typeof parsed.content === 'string' &&
        typeof parsed.entry_type === 'string'
      ) {
        setRecovery({
          entryId: typeof parsed.entryId === 'string' ? parsed.entryId : null,
          title: parsed.title,
          content: parsed.content,
          entry_type: parsed.entry_type as NotebookEntryType,
          language: typeof parsed.language === 'string' ? parsed.language : 'plain',
          category: typeof parsed.category === 'string' ? parsed.category : '',
          tags: typeof parsed.tags === 'string' ? parsed.tags : '',
          savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : undefined,
        });
      }
    } catch {
      // Ignore unreadable or disabled browser storage.
    }
  }, [draftKey]);

  // Keep unsaved writing safe across accidental closes and reloads.
  useEffect(() => {
    if (!editorOpen) return;
    try {
      if (isDirty && draft) {
        window.localStorage.setItem(draftKey, JSON.stringify({ ...draft, savedAt: new Date().toISOString() }));
      } else {
        window.localStorage.removeItem(draftKey);
      }
    } catch {
      // Storage can be unavailable in private mode; the in-memory draft still survives.
    }
  }, [draft, draftKey, editorOpen, isDirty]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [all, filtered] = await Promise.all([
        notebookApi.list(book.id),
        notebookApi.list(book.id, {
          entry_type: typeFilter === 'all' ? undefined : typeFilter,
          category: categoryFilter || undefined,
          tag: tagFilter || undefined,
          q: query || undefined,
        }),
      ]);
      setAllEntries(all.items);
      setVisibleEntries(filtered.items);
      setError(null);
      onNotebookChanged?.();
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      setLoading(false);
    }
  }, [book.id, categoryFilter, onNotebookChanged, query, tagFilter, typeFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectedEntry = useMemo(
    () => allEntries.find((entry) => entry.id === selectedId) ?? null,
    [allEntries, selectedId],
  );

  const facets = useMemo(() => {
    const categories = new Set<string>();
    const tags = new Set<string>();
    for (const entry of allEntries) {
      if (entry.category) categories.add(entry.category);
      for (const tag of entry.tags) tags.add(tag);
    }
    return {
      categories: [...categories].sort((a, b) => a.localeCompare(b)),
      tags: [...tags].sort((a, b) => a.localeCompare(b)),
    };
  }, [allEntries]);

  const clearDraftStorage = useCallback(() => {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // No storage available.
    }
  }, [draftKey]);

  const guard = useCallback(
    (action: () => void) => {
      if (isDirty) {
        setDiscardPrompt(() => action);
        return;
      }
      action();
    },
    [isDirty],
  );

  const openNew = useCallback((entryType: NotebookEntryType = 'note') => {
    const blank = emptyDraft(entryType);
    setSelectedId(null);
    setDraft(blank);
    setBaseline(blank);
    setUploadError(null);
    setStatus(null);
  }, []);

  const openEntry = useCallback((entry: NotebookEntry) => {
    setSelectedId(entry.id);
    setDraft(null);
    setBaseline(null);
    setUploadError(null);
    setStatus(null);
  }, []);

  const startEdit = (entry: NotebookEntry) => {
    const fromEntry = draftFromEntry(entry);
    setSelectedId(entry.id);
    setDraft(fromEntry);
    setBaseline(fromEntry);
    setUploadError(null);
    setStatus(null);
  };

  const requestClose = () => guard(onClose);

  const discardAndContinue = () => {
    const action = discardPrompt;
    setDiscardPrompt(null);
    clearDraftStorage();
    setDraft(null);
    setBaseline(null);
    action?.();
  };

  const saveDraft = async (): Promise<boolean> => {
    if (!draft || isSaving) return false;
    const title = draft.title.trim();
    if (!title) {
      setUploadError('A title is required.');
      return false;
    }
    const content = draft.entry_type === 'code' ? draft.content : draft.content || '<p></p>';
    if (content.length > NOTEBOOK_LIMITS.content) {
      setUploadError('The content is too long for one entry.');
      return false;
    }
    const input: NotebookEntryInput = {
      title,
      content,
      entry_type: draft.entry_type,
      language: draft.entry_type === 'code' ? draft.language : null,
      category: draft.category.trim() || null,
      tags: parseTags(draft.tags),
    };

    setIsSaving(true);
    setUploadError(null);
    try {
      const saved = draft.entryId
        ? await notebookApi.update(book.id, draft.entryId, input)
        : await notebookApi.create(book.id, input);
      clearDraftStorage();
      setRecovery(null);
      setDraft(null);
      setBaseline(null);
      setSelectedId(saved.id);
      setStatus('Saved to this book’s notebook.');
      await refresh();
      return true;
    } catch (reason) {
      setUploadError(describeError(reason));
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const saveAndContinue = async () => {
    const action = discardPrompt;
    if (await saveDraft()) {
      setDiscardPrompt(null);
      action?.();
    }
  };

  const handleDeleteEntry = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    try {
      await notebookApi.remove(book.id, deleteTarget.id);
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setDraft(null);
        setBaseline(null);
      }
      setDeleteTarget(null);
      setStatus('The entry was removed. The book remains in your library.');
      await refresh();
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedEntry) return;
    setUploadError(null);
    if (file.size === 0) {
      setUploadError('Choose a non-empty file.');
      return;
    }
    if (file.size > NOTEBOOK_LIMITS.attachment_bytes) {
      setUploadError('Attachments must be 10 MB or smaller.');
      return;
    }
    if (!/\.(png|jpe?g|webp|txt)$/i.test(file.name)) {
      setUploadError('Attachments must be PNG, JPEG, WebP or TXT files.');
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (sniffAttachmentType(bytes, file.name) === null) {
        setUploadError('That file’s contents do not match a PNG, JPEG, WebP or TXT file.');
        return;
      }
      await notebookApi.uploadAttachment(book.id, selectedEntry.id, file);
      setStatus(`“${file.name}” was attached and stored.`);
      await refresh();
    } catch (reason) {
      setUploadError(describeError(reason));
    }
  };

  const handleRemoveAttachment = async (entry: NotebookEntry, attachment: NotebookAttachment) => {
    setUploadError(null);
    try {
      await notebookApi.removeAttachment(book.id, entry.id, attachment.id);
      setStatus(`“${attachment.filename}” was removed.`);
      await refresh();
    } catch (reason) {
      setUploadError(describeError(reason));
    }
  };

  const handleCopy = async (entry: NotebookEntry) => {
    const text =
      entry.entry_type === 'code'
        ? entry.content ?? ''
        : plainTextFromHtml(sanitizeRichHtml(entry.content ?? ''));
    if (!(await copyText(text))) {
      setUploadError('The browser would not allow copying to the clipboard.');
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const restoreRecovery = () => {
    if (!recovery) return;
    const { savedAt: _savedAt, ...rest } = recovery;
    const restored = { ...rest, entryId: rest.entryId && allEntries.some((e) => e.id === rest.entryId) ? rest.entryId : null };
    setRecovery(null);
    setSelectedId(restored.entryId);
    setDraft(restored);
    setBaseline(restored);
    setStatus('Your unsaved entry was restored. Save it when you are ready.');
  };

  const discardRecovery = () => {
    clearDraftStorage();
    setRecovery(null);
  };

  const setDraftField = <K extends keyof Draft>(field: K, value: Draft[K]) => {
    setDraft((current) => (current ? { ...current, [field]: value } : current));
  };

  const entryTypeOptions = FILTER_TABS.filter((tab) => tab.value !== 'all');

  return (
    <>
      <Modal
        titleId="notebook-title"
        size="lg"
        className="notebook"
        backdropClassName="notebook-backdrop"
        closeOnBackdrop={false}
        onClose={requestClose}
      >
        <div className="notebook__shell">
          <header className="notebook__header">
            <div className="notebook__heading">
              <p className="modal__eyebrow">A personal notebook</p>
              <h2 className="modal__title" id="notebook-title">
                {book.title}
              </h2>
              <p className="notebook__subtitle">
                Notes, quotations, code and keepsakes bound to this volume.
              </p>
            </div>
            <div className="notebook__header-actions">
              <button
                type="button"
                className="btn btn--brass btn--small"
                onClick={() => guard(() => openNew())}
                data-autofocus=""
              >
                New entry
              </button>
              <button type="button" className="btn btn--ink btn--small" onClick={requestClose}>
                Close notebook
              </button>
            </div>
          </header>

          {recovery && (
            <div className="notebook__recovery" role="status">
              <span>
                <strong>Unsaved writing found.</strong> You left an entry unfinished
                {recovery.savedAt ? ` on ${formatTimestamp(recovery.savedAt)}` : ''}.
              </span>
              <div className="notebook__recovery-actions">
                <button type="button" className="btn btn--ink btn--small" onClick={restoreRecovery}>
                  Restore draft
                </button>
                <button type="button" className="btn btn--ink btn--small" onClick={discardRecovery}>
                  Discard draft
                </button>
              </div>
            </div>
          )}

          <div className="notebook__layout">
            <aside className="notebook__sidebar" aria-label="Notebook organisation">
              <label className="field">
                <span className="field__label">Search this notebook</span>
                <input
                  type="search"
                  className="field__control notebook__search"
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  placeholder="Words, tags, file names…"
                />
              </label>

              <div className="notebook__tabs" role="group" aria-label="Filter by type">
                {FILTER_TABS.map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    className={`notebook__tab${typeFilter === tab.value ? ' is-active' : ''}`}
                    aria-pressed={typeFilter === tab.value}
                    onClick={() => setTypeFilter(tab.value)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="notebook__facets">
                <label className="field">
                  <span className="field__label">Filter by category</span>
                  <select
                    className="field__control"
                    value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value)}
                  >
                    <option value="">All categories</option>
                    {facets.categories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field__label">Filter by tag</span>
                  <select
                    className="field__control"
                    value={tagFilter}
                    onChange={(event) => setTagFilter(event.target.value)}
                  >
                    <option value="">All tags</option>
                    {facets.tags.map((tag) => (
                      <option key={tag} value={tag}>
                        #{tag}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <p className="notebook__count" role="status">
                {loading ? 'Opening the notebook…' : `${visibleEntries.length} ${visibleEntries.length === 1 ? 'entry' : 'entries'}`}
              </p>

              <ul className="notebook__list">
                {visibleEntries.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={`notebook__list-item${selectedId === entry.id && !editorOpen ? ' is-selected' : ''}`}
                      onClick={() => guard(() => openEntry(entry))}
                    >
                      <span className="notebook__list-head">
                        <span className="notebook__list-title">{entry.title}</span>
                        <span className="notebook__badge">{NOTEBOOK_TYPE_LABELS[entry.entry_type]}</span>
                      </span>
                      <span className="notebook__list-meta">
                        {formatTimestamp(entry.updated_at)}
                        {entry.attachments.length > 0
                          ? ` · ${entry.attachments.length} ${entry.attachments.length === 1 ? 'file' : 'files'}`
                          : ''}
                      </span>
                    </button>
                  </li>
                ))}
                {!loading && visibleEntries.length === 0 && (
                  <li className="notebook__empty-list">
                    {allEntries.length === 0
                      ? 'This notebook is still blank. Start with a new entry.'
                      : 'No entries match these filters.'}
                  </li>
                )}
              </ul>
            </aside>

            <section className="notebook__pane" aria-label="Notebook entry">
              {error && (
                <p className="form-alert" role="alert">
                  {error}
                </p>
              )}
              {status && (
                <p className="notebook__status" role="status">
                  {status}
                </p>
              )}
              {uploadError && (
                <p className="form-alert" role="alert">
                  {uploadError}
                </p>
              )}

              {draft ? (
                <div className="notebook__form">
                  <div className="notebook__form-head">
                    <p className="modal__eyebrow">
                      {draft.entryId ? 'Edit entry' : 'New entry'}
                      {isDirty ? ' · Unsaved changes' : ''}
                    </p>
                    <h3 className="notebook__form-title">{draft.entryId ? 'Revise this page' : 'Write a new page'}</h3>
                  </div>

                  <div className="notebook__form-grid">
                    <label className="field field--wide">
                      <span className="field__label">Title</span>
                      <input
                        type="text"
                        className="field__control"
                        value={draft.title}
                        maxLength={NOTEBOOK_LIMITS.title}
                        onChange={(event) => setDraftField('title', event.target.value)}
                        placeholder="A name for this entry"
                      />
                    </label>

                    <label className="field">
                      <span className="field__label">Entry type</span>
                      <select
                        className="field__control"
                        value={draft.entry_type}
                        onChange={(event) => {
                          const nextType = event.target.value as NotebookEntryType;
                          setDraft((current) => {
                            if (!current) return current;
                            const wasCode = current.entry_type === 'code';
                            const isCode = nextType === 'code';
                            let content = current.content;
                            if (isCode && !wasCode) {
                              content = plainTextFromHtml(current.content);
                            } else if (wasCode && !isCode) {
                              content = current.content
                                ? `<p>${escapeHtml(current.content).replace(/\n/g, '<br>')}</p>`
                                : '<p></p>';
                            }
                            return {
                              ...current,
                              entry_type: nextType,
                              content,
                              language: isCode ? current.language : 'plain',
                            };
                          });
                        }}
                      >
                        {entryTypeOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    {draft.entry_type === 'code' && (
                      <label className="field">
                        <span className="field__label">Programming language</span>
                        <select
                          className="field__control"
                          value={draft.language}
                          onChange={(event) => setDraftField('language', event.target.value)}
                        >
                          {CODE_LANGUAGES.map((language) => (
                            <option key={language.value} value={language.value}>
                              {language.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="field">
                      <span className="field__label">Category</span>
                      <input
                        type="text"
                        className="field__control"
                        list="notebook-categories"
                        value={draft.category}
                        maxLength={NOTEBOOK_LIMITS.category}
                        onChange={(event) => setDraftField('category', event.target.value)}
                        placeholder="e.g. Reading journal"
                      />
                      <datalist id="notebook-categories">
                        {facets.categories.map((category) => (
                          <option key={category} value={category} />
                        ))}
                      </datalist>
                    </label>

                    <label className="field">
                      <span className="field__label">Tags</span>
                      <input
                        type="text"
                        className="field__control"
                        value={draft.tags}
                        onChange={(event) => setDraftField('tags', event.target.value)}
                        placeholder="comma, separated, tags"
                      />
                    </label>

                    <div className="field field--wide">
                      {draft.entry_type === 'code' ? (
                        <label className="field__label" htmlFor="notebook-code-input">
                          Code snippet (never executed)
                        </label>
                      ) : (
                        <span className="field__label">Entry text</span>
                      )}
                      {draft.entry_type === 'code' ? (
                        <>
                          <textarea
                            id="notebook-code-input"
                            className="field__control notebook__code-input"
                            value={draft.content}
                            onChange={(event) => setDraftField('content', event.target.value)}
                            spellCheck={false}
                            rows={10}
                            placeholder="Paste or write your code here…"
                          />
                          <pre className="notebook__code-preview" aria-label="Syntax highlighted preview">
                            <code
                              className="hljs"
                              dangerouslySetInnerHTML={{
                                __html: highlightCode(draft.content, draft.language),
                              }}
                            />
                          </pre>
                        </>
                      ) : (
                        <RichTextEditor
                          content={draft.content}
                          resetKey={`${draft.entryId ?? 'new'}:${draft.entry_type}`}
                          onChange={(html) => setDraftField('content', html)}
                        />
                      )}
                    </div>
                  </div>

                  {!draft.entryId && (
                    <p className="field__hint notebook__hint">
                      Save this entry first to attach PNG, JPEG, WebP or TXT files to it.
                    </p>
                  )}

                  <div className="modal__actions">
                    <button
                      type="button"
                      className="btn btn--ink"
                      onClick={() => guard(() => {
                        setDraft(null);
                        setBaseline(null);
                      })}
                      disabled={isSaving}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn--brass"
                      onClick={() => void saveDraft()}
                      disabled={isSaving}
                    >
                      {isSaving ? 'Saving…' : 'Save entry'}
                    </button>
                  </div>
                </div>
              ) : selectedEntry ? (
                <article className="notebook__entry">
                  <div className="notebook__entry-head">
                    <div>
                      <p className="modal__eyebrow">
                        {NOTEBOOK_TYPE_LABELS[selectedEntry.entry_type]}
                        {selectedEntry.language && selectedEntry.entry_type === 'code'
                          ? ` · ${CODE_LANGUAGES.find((item) => item.value === selectedEntry.language)?.label ?? selectedEntry.language}`
                          : ''}
                      </p>
                      <h3 className="notebook__entry-title">{selectedEntry.title}</h3>
                      <p className="notebook__entry-dates">
                        Created {formatTimestamp(selectedEntry.created_at)} · Last edited{' '}
                        {formatTimestamp(selectedEntry.updated_at)}
                      </p>
                    </div>
                    <div className="notebook__entry-actions">
                      <button
                        type="button"
                        className="btn btn--ink btn--small"
                        onClick={() => void handleCopy(selectedEntry)}
                        disabled={!selectedEntry.content}
                      >
                        {copied ? 'Copied' : 'Copy content'}
                      </button>
                      <button type="button" className="btn btn--ink btn--small" onClick={() => startEdit(selectedEntry)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--ink btn--ink-danger btn--small"
                        onClick={() => setDeleteTarget(selectedEntry)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {(selectedEntry.category || selectedEntry.tags.length > 0) && (
                    <div className="notebook__labels">
                      {selectedEntry.category && (
                        <button
                          type="button"
                          className="notebook__label notebook__label--category"
                          onClick={() => setCategoryFilter(selectedEntry.category ?? '')}
                        >
                          {selectedEntry.category}
                        </button>
                      )}
                      {selectedEntry.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          className="notebook__label"
                          onClick={() => setTagFilter(tag)}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedEntry.content && selectedEntry.entry_type === 'code' && (
                    <pre className="notebook__code-preview notebook__code-preview--view" aria-label="Syntax highlighted preview">
                      <code
                        className="hljs"
                        dangerouslySetInnerHTML={{
                          __html: highlightCode(selectedEntry.content, selectedEntry.language ?? 'plain'),
                        }}
                      />
                    </pre>
                  )}
                  {selectedEntry.content && selectedEntry.entry_type !== 'code' && (
                    <div
                      className="notebook__rich-content"
                      dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(selectedEntry.content) }}
                    />
                  )}

                  <div className="notebook__attachments">
                    <div className="notebook__attachments-head">
                      <h4 className="field__label">Attachments</h4>
                      <label className="notebook__upload">
                        <span className="btn btn--ink btn--small">Attach a file</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,.txt,image/png,image/jpeg,image/webp,text/plain"
                          onChange={(event) => void handleUpload(event)}
                          aria-label="Attach PNG, JPEG, WebP or TXT file"
                        />
                      </label>
                    </div>
                    <p className="field__hint">
                      Original PNG, JPEG, WebP and TXT files up to 10 MB are kept with this entry.
                    </p>
                    {selectedEntry.attachments.length === 0 ? (
                      <p className="notebook__hint">No files attached to this entry yet.</p>
                    ) : (
                      <ul className="notebook__attachment-list">
                        {selectedEntry.attachments.map((attachment) => (
                          <li key={attachment.id} className="notebook__attachment">
                            {attachment.content_type.startsWith('image/') ? (
                              <a
                                href={notebookApi.attachmentUrl(attachment.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="notebook__image-link"
                              >
                                <img
                                  src={notebookApi.attachmentUrl(attachment.id)}
                                  alt={attachment.filename}
                                  className="notebook__image-preview"
                                />
                              </a>
                            ) : (
                              <a
                                href={notebookApi.attachmentUrl(attachment.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="notebook__file-badge"
                                aria-label={`Open ${attachment.filename}`}
                              >
                                TXT
                              </a>
                            )}
                            <div className="notebook__attachment-info">
                              <span className="notebook__attachment-name">{attachment.filename}</span>
                              <span className="notebook__attachment-size">{formatBytes(attachment.byte_size)}</span>
                              <div className="notebook__attachment-actions">
                                <a
                                  href={notebookApi.attachmentUrl(attachment.id)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Open original
                                </a>
                                <a href={notebookApi.attachmentUrl(attachment.id, true)}>Download</a>
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveAttachment(selectedEntry, attachment)}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </article>
              ) : (
                <div className="notebook__welcome">
                  <p className="notebook__welcome-mark" aria-hidden="true">
                    ✦
                  </p>
                  <h3>Keep a journal beside this book</h3>
                  <p>
                    Record notes, favourite passages, ideas, code snippets, images and text files.
                    Everything you save stays with <em>{book.title}</em>.
                  </p>
                  <button type="button" className="btn btn--brass" onClick={() => guard(() => openNew())}>
                    Write the first entry
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      </Modal>

      {discardPrompt && (
        <Modal
          titleId="notebook-unsaved-title"
          size="sm"
          backdropClassName="notebook-confirm-backdrop"
          onClose={() => setDiscardPrompt(null)}
        >
          <p className="modal__eyebrow">Unsaved writing</p>
          <h2 className="modal__title" id="notebook-unsaved-title">
            Keep your changes?
          </h2>
          <p className="modal__body">
            This entry has unsaved changes. You can save it now, or leave it as it was before you started
            editing.
          </p>
          <div className="modal__actions">
            <button type="button" className="btn btn--ink" onClick={() => setDiscardPrompt(null)} data-autofocus="">
              Keep writing
            </button>
            <button type="button" className="btn btn--ink btn--ink-danger" onClick={discardAndContinue}>
              Discard changes
            </button>
            <button type="button" className="btn btn--brass" onClick={() => void saveAndContinue()} disabled={isSaving}>
              {isSaving ? 'Saving…' : 'Save & continue'}
            </button>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          titleId="notebook-delete-title"
          size="sm"
          backdropClassName="notebook-confirm-backdrop"
          onClose={isDeleting ? () => undefined : () => setDeleteTarget(null)}
        >
          <p className="modal__eyebrow">Remove from notebook</p>
          <h2 className="modal__title" id="notebook-delete-title">
            Delete this entry?
          </h2>
          <p className="modal__body">
            <strong>{deleteTarget.title}</strong>
            {deleteTarget.attachments.length > 0
              ? ` and its ${deleteTarget.attachments.length} attached ${
                  deleteTarget.attachments.length === 1 ? 'file' : 'files'
                }`
              : ''}{' '}
            will be permanently removed. <strong>{book.title}</strong> will remain in your library.
          </p>
          {error && (
            <p className="form-alert" role="alert">
              {error}
            </p>
          )}
          <div className="modal__actions">
            <button
              type="button"
              className="btn btn--ink"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
              data-autofocus=""
            >
              Keep the entry
            </button>
            <button type="button" className="btn btn--danger" onClick={() => void handleDeleteEntry()} disabled={isDeleting}>
              {isDeleting ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
