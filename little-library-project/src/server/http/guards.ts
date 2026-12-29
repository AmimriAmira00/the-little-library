/**
 * Route guards for Version 6: authentication, CSRF/origin checks, security
 * headers, idempotent offline mutations and optimistic-concurrency conflicts.
 */

import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { syncMutations } from '@/db/schema';
import { ConflictError } from './errors';
import { handleRoute, json } from './route';
import {
  authEnabled,
  BASE_REVISION_HEADER,
  corsOrigins,
  CSRF_HEADER,
  IDEMPOTENCY_HEADER,
  readSessionToken,
  SESSION_COOKIE,
  sessionSecret,
  verifySessionToken,
} from '@/server/security/auth';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const PUBLIC_PATHS = new Set(['/api/health', '/api/auth/login', '/api/auth/session']);
const NO_IDEMPOTENCY_PREFIXES = ['/api/auth/', '/api/backup/'];
const MAX_STORED_RESPONSE_BYTES = 1_000_000;

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function withHeaders(response: Response, request: Request): Response {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(key, value);
  const origin = request.headers.get('origin');
  if (origin && corsOrigins().includes(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  }
  return response;
}

export function baseRevision(request: Request): number | null {
  const raw = request.headers.get(BASE_REVISION_HEADER);
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function assertRevision(
  request: Request,
  expected: number | null,
  currentRevision: number,
  resource: string,
  server: unknown,
): void {
  if (expected === null || expected === currentRevision) return;
  throw new ConflictError(resource, server);
}

/** Wraps handleRoute with auth, origin checks and idempotent mutation replay. */
export async function guardRoute(request: Request, handler: () => Promise<Response>): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const enabled = authEnabled();

  if (enabled && path.startsWith('/api/') && !PUBLIC_PATHS.has(path)) {
    const bearer = /^bearer /i.test(request.headers.get('authorization') ?? '')
      ? (request.headers.get('authorization') ?? '').slice(7).trim()
      : null;
    const token = bearer ?? readSessionToken(request);
    if (!verifySessionToken(sessionSecret(), token)) {
      return withHeaders(json({ detail: 'Sign in to access the library.' }, 401), request);
    }
    if (MUTATING.has(request.method) && bearer === null && request.headers.get(CSRF_HEADER) !== '1') {
      return withHeaders(json({ detail: "Missing the library's request header." }, 403), request);
    }
    const origin = request.headers.get('origin');
    if (origin) {
      const allowed = new Set([...corsOrigins(), url.origin]);
      if (!allowed.has(origin)) {
        return withHeaders(json({ detail: 'This browser origin is not allowed.' }, 403), request);
      }
    }
  }

  const key = request.headers.get(IDEMPOTENCY_HEADER)?.trim() ?? '';
  const canDedupe =
    MUTATING.has(request.method) &&
    key.length >= 1 &&
    key.length <= 128 &&
    path.startsWith('/api/') &&
    !NO_IDEMPOTENCY_PREFIXES.some((prefix) => path.startsWith(prefix));

  if (canDedupe) {
    const [existing] = await db.select().from(syncMutations).where(eq(syncMutations.clientMutationId, key)).limit(1);
    if (existing) return withHeaders(json(existing.body, existing.status), request);
  }

  const response = await handleRoute(handler);
  if (canDedupe && response.status >= 200 && response.status < 300 && response.headers.get('content-type')?.includes('application/json')) {
    const bytes = await response.clone().arrayBuffer();
    if (bytes.byteLength <= MAX_STORED_RESPONSE_BYTES) {
      try {
        const body = JSON.parse(Buffer.from(bytes).toString('utf8')) as unknown;
        await db
          .insert(syncMutations)
          .values({ clientMutationId: key, status: response.status, body })
          .onConflictDoNothing();
      } catch {
        // A concurrent replay already stored this mutation.
      }
    }
  }
  return withHeaders(response, request);
}

export function sessionCookieOptions(maxAge: number): string {
  const secure = process.env.ENVIRONMENT?.toLowerCase() !== 'development' ? '; Secure' : '';
  return `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

export { SESSION_COOKIE };
