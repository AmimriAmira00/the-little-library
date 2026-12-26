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
