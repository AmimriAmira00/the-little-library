import { historyService } from '@/server/books/book.service';
import { handleRoute, json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

export function GET() {
  return handleRoute(async () => json(await historyService.list()));
}