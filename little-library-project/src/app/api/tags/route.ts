import { tagService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

export function GET() {
  return handleRoute(async () => json(await tagService.list()));
}

export function POST(request: Request) {
  return handleRoute(async () => json(await tagService.create(await readJsonBody(request)), 201));
}