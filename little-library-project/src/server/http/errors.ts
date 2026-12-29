import type { FieldError } from '@frontend/types/book';

/** Errors the API knows how to turn into an HTTP response. */
export class AppError extends Error {
  readonly status: number;
  readonly errors?: FieldError[];

  constructor(message: string, status: number, errors?: FieldError[]) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.errors = errors;
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'That book is not in the library.') {
    super(message, 404);
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends AppError {
  constructor(errors: FieldError[], message = 'Some of the details provided are not valid.') {
    super(message, 422, errors);
    this.name = 'ValidationError';
  }
}

export class NotebookDeletionRequiredError extends AppError {
  readonly notebookSummary: { entries: number; attachments: number };

  constructor(entries: number, attachments: number) {
    super('This book has a notebook. Confirm that its notes and attachments will also be removed.', 409);
    this.name = 'NotebookDeletionRequiredError';
    this.notebookSummary = { entries, attachments };
  }
}

/** A sync mutation was based on a stale revision of the server record. */
export class ConflictError extends AppError {
  readonly code = 'sync_conflict';
  readonly resource: string;
  readonly server: unknown;

  constructor(resource: string, server: unknown) {
    super('This record changed on another device since you last synchronized. Choose which version to keep.', 409);
    this.name = 'ConflictError';
    this.resource = resource;
    this.server = server;
  }
}
