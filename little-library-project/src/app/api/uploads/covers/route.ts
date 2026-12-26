import { coverService } from '@/server/covers/cover.service';
import { ValidationError } from '@/server/http/errors';
import { handleRoute, json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** POST /api/uploads/covers  (multipart/form-data with a "file" field) */
export function POST(request: Request) {
  return handleRoute(async () => {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ValidationError([
        { field: 'file', message: 'Send the image as multipart form data in a "file" field.' },
      ]);
    }
    return json(await coverService.store(form.get('file')), 201);
  });
}
