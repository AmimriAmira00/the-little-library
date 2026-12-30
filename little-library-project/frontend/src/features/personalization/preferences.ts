import { READING_STATUSES, type ReadingStatus, type StampType } from '../../types/book';
import { ATMOSPHERE_IDS } from '../atmosphere/types';
import type { AiProviderId, PersonalPreferences } from '../../types/ai';

export const AI_PROVIDER_IDS: readonly AiProviderId[] = ['builtin', 'openai_compatible', 'anthropic'] as const;

export interface SavedAtmosphere {
  id: string;
  name: string;
  atmosphere: string;
  intensity: number;
  soundEnabled: boolean;
  volume: number;
}

export type PersonalPreferencePatch = Partial<Omit<PersonalPreferences, 'favourite_book_ids'>>;

export const DEFAULT_PERSONAL_PREFERENCES: PersonalPreferences = {
  favourite_book_ids: [],
  shelf_order: [],
  saved_atmospheres: [],
  librarian_greeting: '',
  reading_preferences: {
    annual_goal: null,
    default_status: 'unread',
    preferred_genres: [],
  },
  ai_provider: 'builtin',
  ai_model: 'builtin-v1',
  ai_enabled: false,
};

function stringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const clean = item.trim().slice(0, maxLength);
      if (clean && !out.includes(clean)) out.push(clean);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Validate a personal preferences patch. API keys are never part of this contract. */
export function validatePersonalPatch(patch: Record<string, unknown>): PersonalPreferencePatch {
  const result: PersonalPreferencePatch = {};
  if ('shelf_order' in patch) {
    result.shelf_order = stringArray(patch.shelf_order, 500, 64);
  }
  if ('librarian_greeting' in patch) {
    result.librarian_greeting =
      typeof patch.librarian_greeting === 'string' ? patch.librarian_greeting.trim().slice(0, 200) : '';
  }
  if ('saved_atmospheres' in patch) {
    const list: SavedAtmosphere[] = [];
    if (Array.isArray(patch.saved_atmospheres)) {
      for (const entry of patch.saved_atmospheres.slice(0, 12)) {
        if (typeof entry !== 'object' || entry === null) continue;
        const candidate = entry as Record<string, unknown>;
        const atmosphere = typeof candidate.atmosphere === 'string' ? candidate.atmosphere : '';
        if (!(ATMOSPHERE_IDS as readonly string[]).includes(atmosphere)) continue;
        const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 60) : atmosphere;
        list.push({
          id:
            typeof candidate.id === 'string' && /^[a-zA-Z0-9:_-]{1,64}$/.test(candidate.id)
              ? candidate.id
              : `atm-${list.length + 1}`,
          name: name || atmosphere,
          atmosphere,
          intensity: typeof candidate.intensity === 'number' ? Math.max(0, Math.min(1, candidate.intensity)) : 0.5,
          soundEnabled: candidate.soundEnabled === true,
          volume: typeof candidate.volume === 'number' ? Math.max(0, Math.min(1, candidate.volume)) : 0.3,
        });
      }
    }
    result.saved_atmospheres = list;
  }
  if ('reading_preferences' in patch) {
    const candidate =
      typeof patch.reading_preferences === 'object' && patch.reading_preferences !== null
        ? (patch.reading_preferences as Record<string, unknown>)
        : {};
    const goal =
      typeof candidate.annual_goal === 'number' && Number.isInteger(candidate.annual_goal)
        ? Math.max(1, Math.min(1000, candidate.annual_goal))
        : null;
    const defaultStatus =
      typeof candidate.default_status === 'string' && (READING_STATUSES as readonly string[]).includes(candidate.default_status)
        ? (candidate.default_status as ReadingStatus)
        : 'unread';
    result.reading_preferences = {
      annual_goal: goal,
      default_status: defaultStatus,
      preferred_genres: stringArray(candidate.preferred_genres, 12, 80),
    };
  }
  if ('ai_provider' in patch) {
    if (typeof patch.ai_provider === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(patch.ai_provider)) {
      result.ai_provider = patch.ai_provider as AiProviderId;
    }
  }
  if ('ai_model' in patch) {
    result.ai_model = typeof patch.ai_model === 'string' ? patch.ai_model.trim().slice(0, 100) : '';
  }
  if ('ai_enabled' in patch) {
    result.ai_enabled = patch.ai_enabled === true;
  }
  return result;
}

/** Compose the personal preferences view from stored JSONB values and real stamps. */
export function readPersonalPreferences(
  stored: Record<string, unknown>,
  favouriteBookIds: string[],
): PersonalPreferences {
  const patch = validatePersonalPatch(stored);
  return {
    ...DEFAULT_PERSONAL_PREFERENCES,
    ...patch,
    reading_preferences: {
      ...DEFAULT_PERSONAL_PREFERENCES.reading_preferences,
      ...(patch.reading_preferences ?? {}),
    },
    favourite_book_ids: favouriteBookIds,
  };
}

export function isFavouriteStamp(stampType: StampType): boolean {
  return stampType === 'favourite';
}
