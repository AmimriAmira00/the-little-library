import { afterEach, describe, expect, it } from 'vitest';
import type { AiInterpretResponse, AiProvidersResponse, AssistantRecommendationsResponse, PersonalPreferences } from '@frontend/types/ai';
import type { Book } from '@frontend/types/book';
import type { UnifiedSearchResponse } from '@frontend/types/search';
import { pool } from '@/db';
import { callApi } from '../helpers/inProcessApi';

const marker = `v7-${Date.now()}`;
const createdIds = new Set<string>();

async function postBook(overrides: Record<string, unknown> = {}): Promise<Book> {
  const response = await callApi('POST', '/api/books', {
    title: `${marker} Memory Garden`,
    author: 'Clara Vale',
    ...overrides,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  const book = (await response.json()) as Book;
  createdIds.add(book.id);
  return book;
}

afterEach(async () => {
  if (createdIds.size) {
    await pool.query('DELETE FROM books WHERE id = ANY($1::uuid[])', [[...createdIds]]);
    createdIds.clear();
  }
  await pool.query("DELETE FROM user_preferences WHERE key LIKE 'v7-%'");
});

describe('Version 7 unified search', () => {
  it('finds books, authors, categories, tags, notes, quotes, code and attachments with links', async () => {
    const book = await postBook({
      description: `A quiet study of ${marker} recollection.`,
      categories: ['Fiction'],
      tags: ['memory'],
    });
    const note = await (
      await callApi('POST', `/api/books/${book.id}/notebook`, {
        title: `Notes on ${marker} memory`,
        content: '<p>The house smelled of rain.</p>',
        entry_type: 'note',
      })
    ).json() as { id: string };
    await callApi('POST', `/api/books/${book.id}/notebook`, {
      title: `Quote about ${marker}`,
      content: '<p>Time is a garden.</p>',
      entry_type: 'quote',
    });
    await callApi('POST', `/api/books/${book.id}/notebook`, {
      title: `Code about ${marker}`,
      content: 'print("remember")',
      entry_type: 'code',
    });
    const form = new FormData();
    form.append('file', new Blob([Buffer.from('memory index')]), `${marker}-memory-index.txt`);
    const upload = await callApi('POST', `/api/books/${book.id}/notebook/${note.id}/attachments`, form);
    expect(upload.status, await upload.clone().text()).toBe(201);

    const response = await callApi('GET', `/api/search?q=${encodeURIComponent(marker)}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as UnifiedSearchResponse;
    const kinds = new Set(body.results.map((result) => result.kind));
    expect(kinds).toEqual(new Set(['book', 'description', 'note', 'quote', 'code', 'attachment']));
    expect(body.results.every((result) => result.book_id === book.id && result.link.startsWith(`/books/${book.id}`))).toBe(true);

    const tags = await (await callApi('GET', '/api/search?q=memory&types=tag')).json() as UnifiedSearchResponse;
    expect(tags.results.some((result) => result.title === 'memory')).toBe(true);
    expect((await callApi('GET', `/api/search?q=${'x'.repeat(201)}`)).status).toBe(422);
  });
});

describe('Version 7 AI abstraction and reading assistance', () => {
  it('exposes configured providers without secrets and returns only read-only tool proposals', async () => {
    const providers = await (await callApi('GET', '/api/ai/providers')).json() as AiProvidersResponse;
    expect(providers.providers.map((item) => item.id)).toEqual(['builtin', 'openai_compatible', 'anthropic']);
    expect(providers.selected_provider).toBe('builtin');
    expect(providers.ai_enabled).toBe(false);
    expect(JSON.stringify(providers)).not.toContain('AI_ANTHROPIC_API_KEY=');
    expect(providers.providers.every((item) => !('apiKey' in item) && !('key' in item))).toBe(true);

    const response = await callApi('POST', '/api/ai/interpret', { message: 'What am I currently reading?' });
    expect(response.status).toBe(200);
    const interpreted = (await response.json()) as AiInterpretResponse;
    expect(interpreted.source).toBe('builtin');
    expect(interpreted.tool?.name).toBe('show_reading');
    expect(Object.keys(interpreted.tool?.args ?? {})).toEqual(['query']);

    const notes = await (await callApi('POST', '/api/ai/interpret', { message: 'Find notes about memory' })).json() as AiInterpretResponse;
    expect(notes.tool?.name).toBe('search_notes');
    expect((await (await callApi('POST', '/api/ai/interpret', { message: '   ' })).json() as AiInterpretResponse).tool).toBeNull();
  });

  it('recommends only real collection books and labels every suggestion', async () => {
    const first = await postBook({ title: `${marker} Gothic Castle`, author: 'Mira Stone', categories: ['Gothic'], reading_status: 'read' });
    const second = await postBook({ title: `${marker} Gothic Letters`, author: 'Mira Stone', categories: ['Gothic'] });
    const recommendations = await (
      await callApi('GET', `/api/assistant/recommendations?book_id=${first.id}`)
    ).json() as AssistantRecommendationsResponse;
    expect(recommendations.is_recommendation).toBe(true);
    expect(recommendations.source).toBe('collection');
    expect(recommendations.label).toContain('not a catalogue record');
    expect(recommendations.items[0].book_id).toBe(second.id);

    const categories = await (await callApi('GET', `/api/assistant/suggest-categories?q=${encodeURIComponent(`${marker} Gothic Castle`)}`)).json();
    expect(categories.items).toContain('Gothic');
    const organize = await (await callApi('GET', '/api/assistant/organize')).json();
    expect(Array.isArray(organize.suggestions)).toBe(true);
  });
});

describe('Version 7 personalization', () => {
  it('derives favourites from stamps and rejects secret keys', async () => {
    const book = await postBook({ title: `${marker} Favourite` });
    await callApi('POST', `/api/books/${book.id}/stamps`, {
      stamp_type: 'favourite',
      style: 'wax',
      label: 'Favourite',
    });

    const response = await callApi('PUT', '/api/personalization', {
      librarian_greeting: 'Welcome back.',
      shelf_order: [book.id],
      reading_preferences: { annual_goal: 24, default_status: 'reading' },
      saved_atmospheres: [
        { id: 'atm-1', name: 'Rainy', atmosphere: 'rainy-afternoon', intensity: 0.8, soundEnabled: true, volume: 0.2 },
      ],
      ai_provider: 'builtin',
      ai_model: 'builtin-v1',
      ai_enabled: false,
      ai_openai_api_key: 'ignored-secret',
    });
    expect(response.status).toBe(200);
    const saved = (await response.json()) as PersonalPreferences;
    expect(saved.favourite_book_ids).toContain(book.id);
    expect(saved.librarian_greeting).toBe('Welcome back.');
    expect(saved.reading_preferences.annual_goal).toBe(24);
    expect(saved.saved_atmospheres[0].atmosphere).toBe('rainy-afternoon');
    expect(Object.keys(saved)).not.toContain('ai_openai_api_key');

    const rows = await pool.query("SELECT key FROM user_preferences WHERE key = 'ai_openai_api_key'");
    expect(rows.rowCount).toBe(0);
    expect((await (await callApi('GET', '/api/personalization')).json() as PersonalPreferences)).toEqual(saved);
    expect((await callApi('PUT', '/api/personalization', 'not-an-object')).status).toBe(422);
  });
});
