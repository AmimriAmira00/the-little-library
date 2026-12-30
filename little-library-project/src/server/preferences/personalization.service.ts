import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { bookStamps, userPreferences } from '@/db/schema';
import { readPersonalPreferences, validatePersonalPatch } from '@frontend/features/personalization/preferences';
import type { PersonalPreferences } from '@frontend/types/ai';

const PERSONAL_KEYS = [
  'shelf_order',
  'saved_atmospheres',
  'librarian_greeting',
  'reading_preferences',
  'ai_provider',
  'ai_model',
  'ai_enabled',
] as const;

async function readStored(): Promise<Record<string, unknown>> {
  const rows = await db.select().from(userPreferences);
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export async function getPersonalPreferences(): Promise<PersonalPreferences> {
  const [stored, favourites] = await Promise.all([
    readStored(),
    db.select({ bookId: bookStamps.bookId }).from(bookStamps).where(eq(bookStamps.stampType, 'favourite')),
  ]);
  return readPersonalPreferences(stored, [...new Set(favourites.map((row) => row.bookId))]);
}

/** Persists only validated personalization keys; never stores API keys or secrets. */
export async function updatePersonalPreferences(payload: Record<string, unknown>): Promise<PersonalPreferences> {
  const patch = validatePersonalPatch(payload);
  for (const key of PERSONAL_KEYS) {
    if (!(key in patch)) continue;
    const value = patch[key];
    await db
      .insert(userPreferences)
      .values({ key, value })
      .onConflictDoUpdate({ target: userPreferences.key, set: { value, updatedAt: new Date() } });
  }
  return getPersonalPreferences();
}
