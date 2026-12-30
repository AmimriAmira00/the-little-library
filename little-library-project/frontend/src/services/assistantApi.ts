import { builtinInterpret } from '../features/librarian/toolProposals';
import { DEFAULT_PERSONAL_PREFERENCES } from '../features/personalization/preferences';
import { offlineDb } from '../features/sync/offlineDb';
import type {
  AiInterpretResponse,
  AiProvidersResponse,
  AssistantOrganizeResponse,
  AssistantRecommendationsResponse,
  PersonalPreferences,
} from '../types/ai';
import { ApiError, request } from './httpClient';

const FALLBACK_PROVIDERS: AiProvidersResponse = {
  providers: [
    {
      id: 'builtin',
      label: 'Built-in librarian (offline)',
      description: 'Deterministic intent matching with no external model or API key.',
      models: ['builtin-v1'],
      configured: true,
      requires_api_key: false,
    },
    {
      id: 'openai_compatible',
      label: 'OpenAI-compatible endpoint',
      description: 'Connect OpenAI, Ollama, LM Studio or OpenRouter from environment configuration.',
      models: ['gpt-4o-mini'],
      configured: false,
      requires_api_key: true,
    },
    {
      id: 'anthropic',
      label: 'Anthropic Messages',
      description: 'Connect Claude models by setting AI_ANTHROPIC_API_KEY in the environment.',
      models: ['claude-3-5-haiku-latest'],
      configured: false,
      requires_api_key: true,
    },
  ],
  selected_provider: 'builtin',
  selected_model: 'builtin-v1',
  ai_enabled: false,
};

function offlineFallback(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

/** Version 7 assistant endpoints; every method degrades safely offline. */
export const assistantApi = {
  async providers(): Promise<AiProvidersResponse> {
    try {
      return await request<AiProvidersResponse>('/ai/providers');
    } catch (error) {
      if (offlineFallback(error)) return FALLBACK_PROVIDERS;
      throw error;
    }
  },

  async interpret(message: string): Promise<AiInterpretResponse> {
    const fallback = (): AiInterpretResponse => ({
      reply: 'I can look that up in your library right away.',
      source: 'builtin',
      provider: 'builtin',
      model: 'builtin-v1',
      tool: builtinInterpret(message),
    });
    try {
      return await request<AiInterpretResponse>('/ai/interpret', {
        method: 'POST',
        body: JSON.stringify({ message }),
      });
    } catch (error) {
      if (offlineFallback(error)) return fallback();
      throw error;
    }
  },

  async recommendations(bookId?: string | null): Promise<AssistantRecommendationsResponse> {
    try {
      return await request<AssistantRecommendationsResponse>(
        `/assistant/recommendations${bookId ? `?book_id=${encodeURIComponent(bookId)}` : ''}`,
      );
    } catch (error) {
      if (offlineFallback(error)) {
        return {
          is_recommendation: true,
          source: 'collection',
          label: 'Suggestion based on your collection — not a catalogue record.',
          items: [],
        };
      }
      throw error;
    }
  },

  async suggestCategories(query: string): Promise<{ is_recommendation: true; source: 'collection'; label: string; items: string[] }> {
    try {
      return await request(`/assistant/suggest-categories?q=${encodeURIComponent(query)}`);
    } catch (error) {
      if (offlineFallback(error)) {
        return {
          is_recommendation: true,
          source: 'collection',
          label: 'Suggestion based on your collection — not a catalogue record.',
          items: [],
        };
      }
      throw error;
    }
  },

  async organize(): Promise<AssistantOrganizeResponse> {
    try {
      return await request<AssistantOrganizeResponse>('/assistant/organize');
    } catch (error) {
      if (offlineFallback(error)) return { suggestions: [] };
      throw error;
    }
  },

  async personalPreferences(): Promise<PersonalPreferences> {
    try {
      return await request<PersonalPreferences>('/personalization');
    } catch (error) {
      if (offlineFallback(error)) {
        const cached = await offlineDb.get<Record<string, unknown>>('settings', 'preferences');
        return {
          ...DEFAULT_PERSONAL_PREFERENCES,
          ...(cached ?? {}),
          reading_preferences: {
            ...DEFAULT_PERSONAL_PREFERENCES.reading_preferences,
            ...(typeof cached?.reading_preferences === 'object' && cached.reading_preferences !== null
              ? (cached.reading_preferences as object)
              : {}),
          },
          favourite_book_ids: [],
        };
      }
      throw error;
    }
  },

  async savePersonalPreferences(patch: Record<string, unknown>): Promise<PersonalPreferences> {
    return request<PersonalPreferences>('/personalization', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },
};
