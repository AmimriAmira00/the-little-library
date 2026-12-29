import { guardRoute, sessionCookieOptions } from '@/server/http/guards';
import { json, readJsonBody } from '@/server/http/route';
import {
  authEnabled,
  createSessionToken,
  CSRF_HEADER,
  SESSION_COOKIE,
  sessionSecret,
  verifyPassword,
} from '@/server/security/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return guardRoute(request, async () => {
    const body = (await readJsonBody(request)) as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    if (!authEnabled()) return json({ enabled: false, authenticated: true });
    const hash = process.env.AUTH_PASSWORD_HASH?.trim() ?? '';
    const secret = sessionSecret();
    if (!hash || !secret || !verifyPassword(password, hash)) {
      return json({ detail: 'That password is not correct. Please try again.' }, 401);
    }
    const { token, expires } = createSessionToken(secret);
    const response = json({ enabled: true, authenticated: true, expires_at: new Date(expires * 1000).toISOString(), [CSRF_HEADER]: '1' });
    response.headers.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${sessionCookieOptions(expires - Math.floor(Date.now() / 1000))}`);
    return response;
  });
}
