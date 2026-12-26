/**
 * Optional demo data for the Next.js host.
 *
 *   npx tsx scripts/seed.ts           add the sample collection if the library is empty
 *   npx tsx scripts/seed.ts --force   add it even if books already exist
 *
 * Books go through the same service layer as the API, so they are validated
 * exactly like books added from the interface. The FastAPI backend has an
 * equivalent script (backend/scripts/seed.py) that reads the same JSON file.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';

async function main(): Promise<void> {
  const { bookService } = await import('../src/server/books/book.service');
  const { pool } = await import('../src/db');

  try {
    const force = process.argv.includes('--force');
    const existing = await bookService.list();
    if (existing.total > 0 && !force) {
      console.log(`The library already holds ${existing.total} books; nothing added. Use --force to add the samples anyway.`);
      return;
    }

    const file = path.resolve(process.cwd(), 'data/sample-books.json');
    const samples = JSON.parse(readFileSync(file, 'utf8')) as unknown[];
    for (const sample of samples) {
      await bookService.create(sample);
    }
    console.log(`Shelved ${samples.length} sample books.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
