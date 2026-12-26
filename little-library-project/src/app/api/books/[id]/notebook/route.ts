import { notebookService } from '@/server/notebook/notebook.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** GET /api/books/:id/notebook?entry_type=&category=&tag=&q= */
export function GET(request: Request, { params }: Context) {
  return handleRoute(async () => {
    const query = new URL(request.url).searchParams;
    return json(
      await notebookService.list((await params).id, {
        entry_type: query.get('entry_type'),
        category: query.get('category'),
        tag: query.get('tag'),
        q: query.get('q'),
      }),
    );
  });
}

/** POST /api/books/:id/notebook */
export function POST(request: Request, { params }: Context) {
  return handleRoute(async () =>
    json(await notebookService.create((await params).id, await readJsonBody(request)), 201),
  );
}
