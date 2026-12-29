import { historyService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return guardRoute(request, async () => json(await historyService.list()));
}