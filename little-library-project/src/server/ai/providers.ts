/**
 * Version 7 optional AI provider abstraction (server-side only).
 *
 * Providers are database-independent: they receive a sanitised prompt and a
 * short read-only context string, and return a structured reply plus a
 * whitelisted read-only tool proposal. Secrets come only from the environment;
 * no API key is stored in the database or sent to the browser.
 */

import type { AiCompletion, AiProviderDescriptor, AiProviderId, AiToolName, AiToolProposal } from '@frontend/types/ai';

export const AI_TOOLS: readonly AiToolName[] = [
  'find_book',
  'find_local_books',
  'show_reading',
  'search_notes',
  'recommend',
  'related',
  'suggest_categories',
  'organize',
  'delete_book_request',
] as const;

const SYSTEM_PROMPT =
  'You are the assistant to a private personal book catalogue. ' +
  'Reply with ONLY a JSON object: {"reply": "short friendly message", ' +
  '"tool": {"name": "<tool>", "args": {"query": "<text>"}} or null}. ' +
  'Allowed tool names: ' +
  AI_TOOLS.join(', ') +
  '. Rules: never invent book titles, authors, notes or ids; never propose writing, ' +
  'updating or deleting data; use delete_book_request ONLY to ask which book the ' +
  'reader means (it never deletes anything); keep queries under 200 characters.';

const BUILTIN_RULES: Array<[RegExp, AiToolName]> = [
  [/\b(my currently reading|currently reading|what am i reading|reading shelf|books? i('m| am) reading)\b/i, 'show_reading'],
  [/\b(notes?|quotes?|passages?|snippets?|code)\b.*\b(about|on|wrote|saved|find|search|show)\b|\b(find|search|show)\b.*\b(notes?|quotes?|code)\b/i, 'search_notes'],
  [/\b(recommend|suggest (a |some )?book|what should i read|reading next)\b/i, 'recommend'],
  [/\b(related|similar (books?|to)|more like)\b/i, 'related'],
  [/\b(suggest categor|which categor|categor(y|ies) for)\b/i, 'suggest_categories'],
  [/\b(organi[sz]e|tidy|clean up|group) (my )?(collection|library|shelves?|notes?)\b/i, 'organize'],
  [/\b(delete|remove|get rid of|erase)\b/i, 'delete_book_request'],
  [/\b(subject|about|on the topic of|books? (on|about))\b/i, 'find_book'],
  [/\b(in my (library|collection|shelves?)|already (have|own)|do i have|on my shelves?)\b/i, 'find_local_books'],
  [/\b(find|look (up|for)|search|get me|add|shelve)\b/i, 'find_book'],
];

export function builtinInterpret(message: string): AiToolProposal | null {
  for (const [pattern, name] of BUILTIN_RULES) {
    if (pattern.test(message)) return { name, args: { query: message.replace(/\s+/g, ' ').trim().slice(0, 200) } };
  }
  return null;
}

function cleanArgs(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const args: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string' || typeof item === 'number') {
      const text = String(item).trim().slice(0, 200);
      if (text) args[key.slice(0, 40)] = text;
    }
  }
  return args;
}

function validateCompletion(payload: unknown, fallback: string, provider: AiProviderId, model: string): AiCompletion {
  const reply =
    typeof payload === 'object' && payload !== null && typeof (payload as { reply?: unknown }).reply === 'string' &&
    (payload as { reply: string }).reply.trim()
      ? (payload as { reply: string }).reply.trim().slice(0, 600)
      : fallback;
  let tool: AiToolProposal | null = null;
  if (typeof payload === 'object' && payload !== null) {
    const candidate = (payload as { tool?: unknown }).tool;
    if (typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)) {
      const name = (candidate as { name?: unknown }).name;
      if (typeof name === 'string' && (AI_TOOLS as readonly string[]).includes(name)) {
        tool = { name: name as AiToolName, args: cleanArgs((candidate as { args?: unknown }).args) };
      }
    }
  }
  return { reply, tool, source: 'ai', provider, model };
}

interface Provider {
  descriptor: AiProviderDescriptor;
  complete(message: string, context: string, model: string): Promise<AiCompletion>;
}

function openAiCompatible(descriptor: AiProviderDescriptor, baseUrl: string, apiKey: string): Provider {
  return {
    descriptor,
    async complete(message, context, model) {
      const chosen = descriptor.models.includes(model) ? model : descriptor.models[0];
      try {
        const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          signal: AbortSignal.timeout(12000),
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: chosen,
            temperature: 0,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: `${SYSTEM_PROMPT}\nLibrary context:\n${context.slice(0, 6000)}` },
              { role: 'user', content: message.slice(0, 2000) },
            ],
          }),
        });
        if (!response.ok) throw new Error(`Provider HTTP ${response.status}`);
        const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const content = payload.choices?.[0]?.message?.content ?? '';
        return validateCompletion(JSON.parse(content), '', descriptor.id, chosen);
      } catch {
        return {
          reply: 'The AI provider could not answer, so I am using my built-in catalogue lookup instead.',
          tool: builtinInterpret(message),
          source: 'builtin',
          provider: descriptor.id,
          model: chosen,
        };
      }
    },
  };
}

function anthropic(descriptor: AiProviderDescriptor, apiKey: string): Provider {
  return {
    descriptor,
    async complete(message, context, model) {
      const chosen = descriptor.models.includes(model) ? model : descriptor.models[0];
      try {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: AbortSignal.timeout(12000),
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: chosen,
            max_tokens: 400,
            system: `${SYSTEM_PROMPT}\nLibrary context:\n${context.slice(0, 6000)}`,
            messages: [{ role: 'user', content: message.slice(0, 2000) }],
          }),
        });
        if (!response.ok) throw new Error(`Provider HTTP ${response.status}`);
        const payload = (await response.json()) as { content?: Array<{ type: string; text?: string }> };
        const content = payload.content?.find((block) => block.type === 'text')?.text ?? '';
        return validateCompletion(JSON.parse(content), '', descriptor.id, chosen);
      } catch {
        return {
          reply: 'The AI provider could not answer, so I am using my built-in catalogue lookup instead.',
          tool: builtinInterpret(message),
          source: 'builtin',
          provider: descriptor.id,
          model: chosen,
        };
      }
    },
  };
}

export interface AiRegistry {
  providers: AiProviderDescriptor[];
  selectedProvider: AiProviderId;
  selectedModel: string;
  aiEnabled: boolean;
  get(id: AiProviderId): Provider;
}

/** Builds the provider catalog from environment variables + saved preferences. */
export function aiRegistry(preferences: Record<string, unknown> = {}): AiRegistry {
  const openAiKey = process.env.AI_OPENAI_API_KEY?.trim() ?? '';
  const anthropicKey = process.env.AI_ANTHROPIC_API_KEY?.trim() ?? '';
  const openAiModels = (process.env.AI_OPENAI_MODELS?.trim() || 'gpt-4o-mini,gpt-4o')
    .split(',').map((item) => item.trim()).filter(Boolean);
  const anthropicModels = (process.env.AI_ANTHROPIC_MODELS?.trim() || 'claude-3-5-haiku-latest')
    .split(',').map((item) => item.trim()).filter(Boolean);

  const builtin: Provider = {
    descriptor: {
      id: 'builtin' as const,
      label: 'Built-in librarian (offline)',
      description: 'Deterministic intent matching with no external model or API key.',
      models: ['builtin-v1'],
      configured: true,
      requires_api_key: false,
    },
    async complete(message) {
      return {
        reply: 'I can look that up in your library right away.',
        tool: builtinInterpret(message),
        source: 'builtin',
        provider: 'builtin',
        model: 'builtin-v1',
      };
    },
  };
  const openAi = openAiCompatible(
    {
      id: 'openai_compatible',
      label: 'OpenAI-compatible endpoint',
      description: 'Connect OpenAI, Ollama, LM Studio or OpenRouter from environment configuration.',
      models: openAiModels,
      configured: Boolean(openAiKey),
      requires_api_key: true,
    },
    process.env.AI_OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1',
    openAiKey,
  );
  const claude = anthropic(
    {
      id: 'anthropic',
      label: 'Anthropic Messages',
      description: 'Connect Claude models by setting AI_ANTHROPIC_API_KEY in the environment.',
      models: anthropicModels,
      configured: Boolean(anthropicKey),
      requires_api_key: true,
    },
    anthropicKey,
  );

  const providers = [builtin, openAi, claude];
  const byId = new Map(providers.map((provider) => [provider.descriptor.id, provider]));
  const requested = typeof preferences.ai_provider === 'string' ? (preferences.ai_provider as AiProviderId) : 'builtin';
  let chosen = byId.get(requested);
  if (!chosen || !chosen.descriptor.configured || chosen.descriptor.id === 'builtin') chosen = builtin;
  const requestedModel = typeof preferences.ai_model === 'string' ? preferences.ai_model : '';
  const selectedModel = chosen.descriptor.models.includes(requestedModel)
    ? requestedModel
    : chosen.descriptor.models[0];
  return {
    providers: providers.map((provider) => provider.descriptor),
    selectedProvider: chosen.descriptor.id,
    selectedModel,
    aiEnabled: preferences.ai_enabled === true && chosen.descriptor.id !== 'builtin' && chosen.descriptor.configured,
    get(id) {
      return byId.get(id) ?? builtin;
    },
  };
}
