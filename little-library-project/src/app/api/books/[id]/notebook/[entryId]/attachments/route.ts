import { AppError } from '@/server/http/errors';
import { guardRoute } from '@/server/http/guards';
import { json  } from '@/server/http/route';
import { notebookService } from '@/server/notebook/notebook.service';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; entryId: string }> };

/** POST /api/books/:id/notebook/:entryId/attachments (multipart "file") */
export function POST(request: Request, { params }: Context) {
  return guardRoute(request, async () => {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new AppError('Upload the file as multipart form data with a "file" field.', 422);
    }
    const file = form.get('file');
    if (!(file instanceof File)) {
      throw new AppError('Choose a file to upload.', 422);
    }
    const data = Buffer.from(await file.arrayBuffer());
    const { id, entryId } = await params;
    return json(await notebookService.addAttachment(id, entryId, file.name, data), 201);
  });
}
