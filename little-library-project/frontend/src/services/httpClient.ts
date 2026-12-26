import type { ApiErrorBody, FieldError } from '../types/book';
import { API_BASE_URL } from './config';

/** A failed API call, normalised so components never inspect raw responses. */
export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors: FieldError[];
  /** The parsed error response, for structured details such as a duplicate book. */
  readonly payload: unknown;

  constructor(message: string, status: number, fieldErrors: FieldError[] = [], payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.payload = payload;
  }
}

const UNREACHABLE = 'The library catalogue could not be reached. Check your connection and try again.';

export function describeError(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(UNREACHABLE, 0);
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const body = (payload ?? {}) as Partial<ApiErrorBody>;
    const detail =
      typeof body.detail === 'string' && body.detail
        ? body.detail
        : `The library could not complete that request (error ${response.status}).`;
    throw new ApiError(detail, response.status, Array.isArray(body.errors) ? body.errors : [], body);
  }

  return payload as T;
}
