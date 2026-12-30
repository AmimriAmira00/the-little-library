/** Version 7 optional AI provider and reading-assistance contracts. */

export type AiProviderId = 'builtin' | 'openai_compatible' | 'anthropic';

export interface AiProviderDescriptor {
  id: AiProviderId;
  label: string;
  description: string;
  /** Models selectable from the interface; API keys are never exposed. */
  models: string[];
  configured: boolean;
  requires_api_key: boolean;
}

export interface AiProvidersResponse {
  providers: AiProviderDescriptor[];
  selected_provider: AiProviderId;
  selected_model: string;
  ai_enabled: boolean;
}

/** The only operations an AI provider may propose; all are read-only analysis. */
export type AiToolName =
  | 'find_book'
  | 'find_local_books'
  | 'show_reading'
  | 'search_notes'
  | 'recommend'
  | 'related'
  | 'suggest_categories'
  | 'organize'
  | 'delete_book_request';

export interface AiToolProposal {
  name: AiToolName;
  args: Record<string, string>;
}

export interface AiInterpretResponse {
  /** Human-readable explanation from the provider (never used as catalogue data). */
  reply: string;
  source: 'ai' | 'builtin';
  provider: AiProviderId;
  model: string;
  tool: AiToolProposal | null;
}

export interface AiCompletion {
  reply: string;
  tool: AiToolProposal | null;
  source: 'ai' | 'builtin';
  provider: AiProviderId;
  model: string;
}

export interface RecommendationItem {
  book_id: string;
  book_title: string;
  book_author: string;
  reason: string;
  score: number;
}

export interface AssistantRecommendationsResponse {
  /** Always true: suggestions are distinguishable from real catalogue records. */
  is_recommendation: true;
  source: 'collection' | 'ai';
  label: string;
  items: RecommendationItem[];
}

export interface AssistantOrganizeResponse {
  suggestions: Array<{ kind: 'category' | 'tag' | 'note' | 'catalogue'; text: string; book_id?: string }>;
}

export interface PersonalPreferences {
  favourite_book_ids: string[];
  shelf_order: string[];
  saved_atmospheres: Array<{
    id: string;
    name: string;
    atmosphere: string;
    intensity: number;
    soundEnabled: boolean;
    volume: number;
  }>;
  librarian_greeting: string;
  reading_preferences: {
    annual_goal: number | null;
    default_status: string;
    preferred_genres: string[];
  };
  ai_provider: AiProviderId;
  ai_model: string;
  ai_enabled: boolean;
}
