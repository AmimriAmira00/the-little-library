/**
 * Environment-driven password authentication shared with the FastAPI host.
 * The frontend never sees the password hash or the session signing secret.
 */

import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

export const SESSION_COOKIE = 'little_library_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const CSRF_HEADER = 'X-Little-Library';
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const BASE_REVISION_HEADER = 'X-Base-Revision';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export function authEnabled(): boolean {
  return /^(1|true|yes)$/i.test(process.env.AUTH_ENABLED?.trim() ?? '');
}

export function sessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() ?? '';
}

export function corsOrigins(): string[] {
  return (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => Boolean(origin) && origin !== '*');
}

export function hashPassword(password: string, salt = randomBytes(16)): string {
  const digest = scryptSync(password, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${salt.toString('hex')}$${digest.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.trim().split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = scryptSync(password, salt, expected.length, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function b64url(data: Buffer | string): string {
  return Buffer.from(data).toString('base64url');
}

export function createSessionToken(secret: string, ttl = SESSION_TTL_SECONDS): { token: string; expires: number } {
  const now = Math.floor(Date.now() / 1000);
  const expires = now + ttl;
  const body = b64url(JSON.stringify({ iat: now, exp: expires, nonce: randomBytes(12).toString('hex') }));
  const signature = b64url(createHmac('sha256', secret).update(body).digest());
  return { token: `${body}.${signature}`, expires };
}

export function verifySessionToken(secret: string, token: string | null | undefined): boolean {
  if (!secret || !token || !token.includes('.')) return false;
  const [body, signature] = token.split('.');
  if (!body || !signature) return false;
  const expected = b64url(createHmac('sha256', secret).update(body).digest());
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { exp?: number; iat?: number };
    return typeof payload.exp === 'number' && typeof payload.iat === 'number' && Math.floor(Date.now() / 1000) < payload.exp;
  } catch {
    return false;
  }
}

export function readSessionToken(request: Request): string | null {
  const authorization = request.headers.get('authorization') ?? '';
  if (/^bearer /i.test(authorization)) return authorization.slice(7).trim();
  const cookie = request.headers.get('cookie') ?? '';
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return null;
}
