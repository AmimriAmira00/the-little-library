import { afterEach, describe, expect, it } from 'vitest';
import { callApi } from '../helpers/inProcessApi';
import {
  createSessionToken,
  corsOrigins,
  CSRF_HEADER,
  hashPassword,
  SESSION_COOKIE,
  sessionSecret,
  verifyPassword,
  verifySessionToken,
} from '@/server/security/auth';

const marker = `v6-security-${Date.now()}`;
const PASSWORD = 'shelf-secret-42';
const originalEnv = { ...process.env };

function restoreEnv() {
  process.env.AUTH_ENABLED = originalEnv.AUTH_ENABLED;
  process.env.AUTH_PASSWORD_HASH = originalEnv.AUTH_PASSWORD_HASH;
  process.env.SESSION_SECRET = originalEnv.SESSION_SECRET;
  process.env.CORS_ORIGINS = originalEnv.CORS_ORIGINS;
}

afterEach(() => {
  restoreEnv();
});

describe('Version 6 security, authentication and idempotency', () => {
  it('hashes passwords with scrypt and signs expiring session tokens', () => {
    const hash = hashPassword(PASSWORD);
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword(PASSWORD, hash)).toBe(true);
    expect(verifyPassword('wrong', hash)).toBe(false);
    const secret = 'unit-test-secret';
    const { token } = createSessionToken(secret, 60);
    expect(verifySessionToken(secret, token)).toBe(true);
    expect(verifySessionToken('other-secret', token)).toBe(false);
    expect(verifySessionToken(secret, `${token}x`)).toBe(false);
  });

  it('never allows a wildcard CORS origin', () => {
    process.env.CORS_ORIGINS = '*';
    expect(corsOrigins()).toEqual([]);
    process.env.CORS_ORIGINS = 'https://library.example, *';
    expect(corsOrigins()).toEqual(['https://library.example']);
  });

  it('requires sign-in and the library request header when auth is enabled', async () => {
    process.env.AUTH_ENABLED = 'true';
    process.env.AUTH_PASSWORD_HASH = hashPassword(PASSWORD);
    process.env.SESSION_SECRET = 'test-signing-secret';

    expect((await callApi('GET', '/api/auth/session')).status).toBe(200);
    expect(await (await callApi('GET', '/api/auth/session')).json()).toEqual({ enabled: true, authenticated: false });
    expect((await callApi('GET', '/api/books')).status).toBe(401);

    const wrong = await callApi('POST', '/api/auth/login', { password: 'not-it' });
    expect(wrong.status).toBe(401);

    const login = await callApi('POST', '/api/auth/login', { password: PASSWORD });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${SESSION_COOKIE}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    const token = /little_library_session=([^;]+)/.exec(cookie)![1];
    expect(verifySessionToken(sessionSecret(), decodeURIComponent(token))).toBe(true);
    const auth = { Cookie: `${SESSION_COOKIE}=${token}` };

    expect((await callApi('GET', '/api/books', undefined, auth)).status).toBe(200);
    const missingHeader = await callApi('POST', '/api/books', { title: 'Blocked', author: 'A.' }, auth);
    expect(missingHeader.status).toBe(403);

    const allowed = await callApi(
      'POST',
      '/api/books',
      { title: `${marker} Allowed`, author: 'A.' },
      { ...auth, [CSRF_HEADER]: '1', Origin: 'http://library.test' },
    );
    expect(allowed.status).toBe(201);
    const created = await allowed.json() as { id: string };

    const badOrigin = await callApi(
      'DELETE',
      `/api/books/${created.id}`,
      undefined,
      { ...auth, [CSRF_HEADER]: '1', Origin: 'https://evil.example' },
    );
    expect(badOrigin.status).toBe(403);

    expect((await callApi('DELETE', `/api/books/${created.id}`, undefined, { ...auth, [CSRF_HEADER]: '1' })).status).toBe(204);

    const logout = await callApi('POST', '/api/auth/logout', undefined, { ...auth, [CSRF_HEADER]: '1' });
    expect(logout.status).toBe(200);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('replays an idempotent mutation instead of creating duplicates', async () => {
    const key = `v6-idem-${Date.now()}`;
    const headers = { 'Idempotency-Key': key };
    const first = await callApi('POST', '/api/books', { title: `${marker} Once`, author: 'A.' }, headers);
    expect(first.status).toBe(201);
    const book = await first.json() as { id: string };

    // A retry after the connection dropped must return the original response.
    const second = await callApi('POST', '/api/books', { title: `${marker} Once`, author: 'A.' }, headers);
    expect(second.status).toBe(201);
    expect((await second.json() as { id: string }).id).toBe(book.id);

    const list = await (await callApi('GET', `/api/books?q=${encodeURIComponent(`${marker} Once`)}`)).json() as { total: number };
    expect(list.total).toBe(1);
    expect((await callApi('DELETE', `/api/books/${book.id}`)).status).toBe(204);
  });

  it('reports optimistic-concurrency conflicts with the server copy', async () => {
    const created = await (await callApi('POST', '/api/books', {
      title: `${marker} Conflict`,
      author: 'A.',
    })).json() as { id: string; revision: number };

    const deviceB = await callApi(
      'PATCH',
      `/api/books/${created.id}/status`,
      { reading_status: 'reading' },
      { 'X-Base-Revision': String(created.revision) },
    );
    expect(deviceB.status).toBe(200);
    const updated = await deviceB.json() as { revision: number };

    const stale = await callApi(
      'PATCH',
      `/api/books/${created.id}/status`,
      { reading_status: 'read' },
      { 'X-Base-Revision': String(created.revision) },
    );
    expect(stale.status).toBe(409);
    const body = await stale.json() as { code: string; server: { reading_status: string; revision: number } };
    expect(body.code).toBe('sync_conflict');
    expect(body.server.reading_status).toBe('reading');
    expect(body.server.revision).toBe(updated.revision);

    const forced = await callApi('PATCH', `/api/books/${created.id}/status`, { reading_status: 'read' });
    expect(forced.status).toBe(200);
    expect((await callApi('DELETE', `/api/books/${created.id}`)).status).toBe(204);
  });
});
