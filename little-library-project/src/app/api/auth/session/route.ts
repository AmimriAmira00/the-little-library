import { authEnabled, readSessionToken, SESSION_COOKIE, sessionSecret, verifySessionToken } from '@/server/security/auth';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return guardRoute(request, async () => {
    if (!authEnabled()) return json({ enabled: false, authenticated: true });
    return json({
      enabled: true,
      authenticated: verifySessionToken(sessionSecret(), readSessionToken(request)),
    });
  });
}
