import { guardRoute, sessionCookieOptions } from '@/server/http/guards';
import { json } from '@/server/http/route';
import { SESSION_COOKIE } from '@/server/security/auth';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return guardRoute(request, async () => {
    const response = json({ authenticated: false });
    response.headers.append('Set-Cookie', `${SESSION_COOKIE}=; ${sessionCookieOptions(0)}`);
    return response;
  });
}
