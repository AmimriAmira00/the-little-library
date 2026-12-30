import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { BOOK_LIMITS, validateBookInput } from '../../features/books/bookValidation';
import { resolveAssetUrl } from '../../services/config';
import { ApiError, describeError } from '../../services/httpClient';
import type { Book, BookInput, FieldError, ReadingStatus } from '../../types/book';
import type { CategoryOption, TagOption } from '../../types/reading';
import { Modal } from '../ui/Modal';
import { StatusPicker } from '../ui/StatusPicker';

export interface AddBookFormProps {
  /** When given, the form edits this book instead of adding a new one. */
  book?: Book | null;
  /** Editable preset and custom categories from the collection vocabulary. */
  categories?: CategoryOption[];
  /** Reusable tags from the collection vocabulary. */
  tags?: TagOption[];
  /** Personal default shelf for newly added books (Version 7). */
  defaultStatus?: ReadingStatus;
  /**
   * Saves the book. `coverFile` is an image the reader chose to upload; the
   * caller uploads it and puts the resulting address in `cover_image_url`.
   */
  onSubmit: (input: BookInput, coverFile: File | null) => Promise<void>;
  onCancel: () => void;
}

type TextFieldName =
  | 'title'
  | 'subtitle'
  | 'author'
  | 'description'
  | 'isbn'
  | 'publisher'
  | 'publication_date'
  | 'language'
  | 'genre';

type FormValues = Record<TextFieldName, string> & {
  reading_status: ReadingStatus;
  categories: string[];
  tags: string[];
};
type FieldErrors = Partial<Record<string, string>>;
type CoverMode = 'url' | 'upload';

interface TextFieldOptions {
  required?: boolean;
  hint?: string;
  wide?: boolean;
  multiline?: boolean;
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
}

export const COVER_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const COVER_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function initialValues(book?: Book | null, defaultStatus: ReadingStatus = 'unread'): FormValues {
  return {
    title: book?.title ?? '',
    subtitle: book?.subtitle ?? '',
    author: book?.author ?? '',
    description: book?.description ?? '',
    isbn: book?.isbn ?? '',
    publisher: book?.publisher ?? '',
    publication_date: book?.publication_date ?? '',
    language: book?.language ?? '',
    genre: book?.genre ?? '',
    reading_status: book?.reading_status ?? defaultStatus,
    categories: book?.categories ?? [],
    tags: book?.tags ?? [],
  };
}

function toggleLabel(values: string[], label: string): string[] {
  const match = values.find((item) => item.toLocaleLowerCase() === label.toLocaleLowerCase());
  return match ? values.filter((item) => item !== match) : [...values, label];
}

function toFieldErrors(errors: FieldError[]): FieldErrors {
  const result: FieldErrors = {};
  for (const error of errors) {
    // Upload failures are reported against the cover field.
    const field = error.field === 'file' ? 'cover_image_url' : error.field;
    if (!result[field]) result[field] = error.message;
  }
  return result;
}

/**
 * The add / edit form. Alongside the librarian, this is how books enter the library; the
 * librarian takes over in Version 2. Validation uses the same rules as the API.
 */
export function AddBookForm({
  book = null,
  categories = [],
  tags = [],
  defaultStatus = 'unread',
  onSubmit,
  onCancel,
}: AddBookFormProps) {
  const isEditing = book !== null;
  const existingCover = book?.cover_image_url ?? '';
  const existingIsUpload = existingCover.startsWith('/');

  const formRef = useRef<HTMLFormElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [values, setValues] = useState<FormValues>(() => initialValues(book, defaultStatus));
  const [coverMode, setCoverMode] = useState<CoverMode>(existingIsUpload ? 'upload' : 'url');
  const [coverUrl, setCoverUrl] = useState(existingIsUpload ? '' : existingCover);
  const [keptUpload, setKeptUpload] = useState<string | null>(existingIsUpload ? existingCover : null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(existingIsUpload ? resolveAssetUrl(existingCover) : null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [newCategory, setNewCategory] = useState('');
  const [newTag, setNewTag] = useState('');

  // Release the preview of a chosen file when the form closes.
  useEffect(
    () => () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    },
    [],
  );

  // After a failed submit, take the reader to the first field that needs attention.
  useEffect(() => {
    if (focusRequest > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [focusRequest]);

  const clearError = (field: string) => {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const setValue = (field: TextFieldName, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    clearError(field);
  };

  const showErrors = (fieldErrors: FieldError[]) => {
    setErrors(toFieldErrors(fieldErrors));
    setFormError(null);
    setFocusRequest((current) => current + 1);
  };

  const releasePreview = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;

    let problem: string | null = null;
    if (!COVER_UPLOAD_TYPES.includes(file.type)) problem = 'Cover images must be JPEG, PNG, WebP or GIF files.';
    else if (file.size > COVER_UPLOAD_MAX_BYTES) problem = 'The cover image must be 2 MB or smaller.';
    if (problem) {
      event.target.value = '';
      setErrors((current) => ({ ...current, cover_image_url: problem ?? undefined }));
      return;
    }

    clearError('cover_image_url');
    releasePreview();
    objectUrlRef.current = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
    setCoverFile(file);
    setKeptUpload(null);
    setPreviewUrl(objectUrlRef.current);
  };

  const removeUpload = () => {
    releasePreview();
    setCoverFile(null);
    setKeptUpload(null);
    setPreviewUrl(null);
    clearError('cover_image_url');
    const input = formRef.current?.querySelector<HTMLInputElement>('#book-cover-file');
    if (input) input.value = '';
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const fileToUpload = coverMode === 'upload' ? coverFile : null;
    const coverValue = coverMode === 'url' ? coverUrl : fileToUpload ? '' : (keptUpload ?? '');
    const result = validateBookInput({ ...values, cover_image_url: coverValue });
    if (!result.ok) {
      showErrors(result.errors);
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    setErrors({});
    try {
      await onSubmit(result.value, fileToUpload);
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors.length > 0) {
        showErrors(error.fieldErrors);
      } else {
        setFormError(describeError(error));
      }
      setIsSubmitting(false);
    }
  };

  const textField = (name: TextFieldName, label: string, options: TextFieldOptions = {}) => {
    const id = `book-${name}`;
    const error = errors[name];
    const describedBy =
      [options.hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
    const control = {
      id,
      name,
      className: 'field__control',
      value: values[name],
      placeholder: options.placeholder,
      maxLength: options.maxLength,
      'aria-invalid': error ? (true as const) : undefined,
      'aria-required': options.required ? (true as const) : undefined,
      'aria-describedby': describedBy,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValue(name, event.target.value),
    };

    return (
      <div className={`field${options.wide ? ' field--wide' : ''}`}>
        <label className="field__label" htmlFor={id}>
          {label}
          {options.required && (
            <span className="field__required" aria-hidden="true">
              {' '}
              *
            </span>
          )}
        </label>
        {options.multiline ? (
          <textarea rows={5} {...control} />
        ) : (
          <input type="text" autoComplete="off" data-autofocus={options.autoFocus ? '' : undefined} {...control} />
        )}
        {options.hint && (
          <p className="field__hint" id={`${id}-hint`}>
            {options.hint}
          </p>
        )}
        {error && (
          <p className="field__error" id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
      </div>
    );
  };

  const addCustomLabel = (kind: 'categories' | 'tags') => {
    const raw = kind === 'categories' ? newCategory : newTag;
    const label = raw.trim();
    if (!label) return;
    if (!values[kind].some((item) => item.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      setValues((current) => ({ ...current, [kind]: [...current[kind], label] }));
    }
    if (kind === 'categories') setNewCategory('');
    else setNewTag('');
    clearError(kind);
  };

  const labelField = (
    kind: 'categories' | 'tags',
    legend: string,
    options: CategoryOption[] | TagOption[],
    value: string,
    setValueText: (text: string) => void,
    placeholder: string,
    limit: number,
  ) => {
    const all = [
      ...options.map((option) => option.name),
      ...values[kind].filter((name) => !options.some((option) => option.name.toLocaleLowerCase() === name.toLocaleLowerCase())),
    ];
    const error = errors[kind];
    return (
      <fieldset className="field field--wide label-field">
        <legend className="field__label">{legend}</legend>
        <p className="field__hint">Choose several, or type a new one and press Add.</p>
        <div className="label-field__chips">
          {all.map((name) => {
            const checked = values[kind].some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase());
            return (
              <label key={name} className={`label-chip${checked ? ' label-chip--selected' : ''}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    setValues((current) => ({ ...current, [kind]: toggleLabel(current[kind], name) }));
                    clearError(kind);
                  }}
                />
                {name}
              </label>
            );
          })}
        </div>
        <div className="label-field__new">
          <input
            className="field__control"
            type="text"
            aria-label={kind === 'categories' ? 'New category' : 'New tag'}
            placeholder={placeholder}
            maxLength={limit}
            value={value}
            onChange={(event) => setValueText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addCustomLabel(kind);
              }
            }}
          />
          <button type="button" className="btn btn--ink btn--small" onClick={() => addCustomLabel(kind)}>
            Add
          </button>
        </div>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
      </fieldset>
    );
  };

  const coverError = errors.cover_image_url;
  const errorCount = Object.keys(errors).length;

  return (
    <Modal
      titleId="book-form-title"
      onClose={isSubmitting ? () => undefined : onCancel}
      size="lg"
      closeOnBackdrop={false}
    >
      <form ref={formRef} className="book-form" onSubmit={handleSubmit} noValidate>
        <p className="modal__eyebrow">{isEditing ? 'Catalogue record' : 'Accession slip'}</p>
        <h2 className="modal__title" id="book-form-title">
          {isEditing ? 'Amend the details of this book' : 'Add a book to the library'}
        </h2>
        <p className="book-form__intro">
          Only the title and author are required. Everything else can be filled in later.
        </p>

        {errorCount > 0 && (
          <p className="form-alert" role="alert">
            {errorCount === 1
              ? 'One detail needs your attention before this book can be shelved.'
              : `${errorCount} details need your attention before this book can be shelved.`}
          </p>
        )}
        {formError && (
          <p className="form-alert" role="alert">
            {formError}
          </p>
        )}

        <div className="book-form__grid">
          {textField('title', 'Title', { required: true, wide: true, autoFocus: true, maxLength: BOOK_LIMITS.title })}
          {textField('subtitle', 'Subtitle', { wide: true, maxLength: BOOK_LIMITS.subtitle })}
          {textField('author', 'Author', { required: true, maxLength: BOOK_LIMITS.author })}
          {textField('genre', 'Genre', { maxLength: BOOK_LIMITS.genre })}
          {textField('publisher', 'Publisher', { maxLength: BOOK_LIMITS.publisher })}
          {textField('publication_date', 'Publication date', {
            hint: 'A year (1890), a year and month (1890-07) or a full date (1890-07-01).',
            placeholder: 'YYYY-MM-DD',
          })}
          {textField('language', 'Language', { maxLength: BOOK_LIMITS.language })}
          {textField('isbn', 'ISBN', { hint: '10 or 13 digits; hyphens are fine.' })}

          <fieldset className="field field--wide cover-field">
            <legend className="field__label">Cover image</legend>
            <div className="cover-field__modes">
              <label className="choice">
                <input
                  type="radio"
                  name="cover-mode"
                  checked={coverMode === 'url'}
                  onChange={() => setCoverMode('url')}
                />
                Web address
              </label>
              <label className="choice">
                <input
                  type="radio"
                  name="cover-mode"
                  checked={coverMode === 'upload'}
                  onChange={() => setCoverMode('upload')}
                />
                Upload an image
              </label>
            </div>

            {coverMode === 'url' ? (
              <input
                id="book-cover_image_url"
                type="text"
                inputMode="url"
                autoComplete="off"
                className="field__control"
                aria-label="Cover image web address"
                placeholder="https://"
                value={coverUrl}
                maxLength={BOOK_LIMITS.cover_image_url}
                aria-invalid={coverError ? true : undefined}
                aria-describedby={coverError ? 'book-cover-error' : undefined}
                onChange={(event) => {
                  setCoverUrl(event.target.value);
                  clearError('cover_image_url');
                }}
              />
            ) : (
              <div className="cover-field__upload">
                {previewUrl && <img className="cover-field__preview" src={previewUrl} alt="Chosen cover" />}
                <div className="cover-field__chooser">
                  <input
                    id="book-cover-file"
                    type="file"
                    className="cover-field__file"
                    aria-label="Cover image file"
                    accept={COVER_UPLOAD_TYPES.join(',')}
                    aria-invalid={coverError ? true : undefined}
                    aria-describedby={coverError ? 'book-cover-error' : 'book-cover-hint'}
                    onChange={handleFileChange}
                  />
                  <p className="field__hint" id="book-cover-hint">
                    JPEG, PNG, WebP or GIF, up to 2 MB.
                  </p>
                  {(coverFile || keptUpload) && (
                    <button type="button" className="btn btn--ink btn--small" onClick={removeUpload}>
                      Remove this image
                    </button>
                  )}
                </div>
              </div>
            )}
            {coverError && (
              <p className="field__error" id="book-cover-error" role="alert">
                {coverError}
              </p>
            )}
          </fieldset>

          {textField('description', 'Back-cover description', {
            wide: true,
            multiline: true,
            maxLength: BOOK_LIMITS.description,
          })}

          <div className="field field--wide">
            <StatusPicker
              name="form-reading-status"
              legend="Which shelf does it belong on?"
              value={values.reading_status}
              onChange={(status) => setValues((current) => ({ ...current, reading_status: status }))}
            />
            {errors.reading_status && (
              <p className="field__error" role="alert">
                {errors.reading_status}
              </p>
            )}
          </div>

          {labelField(
            'categories',
            'Categories',
            categories,
            newCategory,
            setNewCategory,
            'e.g. Science fiction',
            BOOK_LIMITS.category,
          )}
          {labelField('tags', 'Tags', tags, newTag, setNewTag, 'e.g. Gift, Signed', BOOK_LIMITS.tag)}
        </div>

        <div className="modal__actions">
          <button type="button" className="btn btn--ink" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn--brass" disabled={isSubmitting}>
            {isSubmitting ? (isEditing ? 'Saving…' : 'Shelving…') : isEditing ? 'Save changes' : 'Shelve this book'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
