import { AppError, ValidationError } from './errors';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ValidationError([{ field: 'body', message: 'The request body must be valid JSON.' }]);
  }
}

/**
 * Runs a route handler and converts thrown errors into the API's error
 * contract: `{ detail, errors? }`. Route files stay free of try/catch blocks.
 */
export async function handleRoute(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof AppError) {
      const duplicate = 'duplicate' in error ? (error as { duplicate?: unknown }).duplicate : undefined;
      const notebookSummary =
        'notebookSummary' in error ? (error as { notebookSummary?: unknown }).notebookSummary : undefined;
      const code = 'code' in error ? (error as { code?: unknown }).code : undefined;
      const resource = 'resource' in error ? (error as { resource?: unknown }).resource : undefined;
      const server = 'server' in error ? (error as { server?: unknown }).server : undefined;
      return json(
        {
          detail: error.message,
          ...(error.errors ? { errors: error.errors } : {}),
          ...(duplicate ? { duplicate } : {}),
          ...(notebookSummary ? { notebook_summary: notebookSummary } : {}),
          ...(code ? { code, resource, server } : {}),
        },
        error.status,
      );
    }
    console.error('[api] Unhandled error', error);
    return json({ detail: 'The library ran into an unexpected problem. Please try again.' }, 500);
  }
}
