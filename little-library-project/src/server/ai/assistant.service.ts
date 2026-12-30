import { eq, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { bookStamps, notebookEntries, userPreferences } from '@/db/schema';
import { bookRepository, categoryRepository } from '@/server/books/book.repository';
import { aiRegistry } from './providers';
import type {
  AiInterpretResponse,
  AssistantOrganizeResponse,
  AssistantRecommendationsResponse,
  RecommendationItem,
} from '@frontend/types/ai';

const RECOMMENDATION_LABEL = 'Suggestion based on your collection — not a catalogue record.';

type StoredBook = Awaited<ReturnType<typeof bookRepository.list>>[number];

function tokens(text: string | null | undefined): Set<string> {
  return new Set((text ?? '').toLocaleLowerCase().replace(/_/g, ' ').split(/\s+/).filter((word) => word.length > 3));
}

function bookTokens(book: StoredBook): Set<string> {
  return new Set([
    ...tokens(book.title),
    ...tokens(book.author),
    ...tokens(book.description),
    ...tokens(book.genre),
    ...tokens((book.categories ?? []).join(' ')),
  ]);
}

function score(candidate: StoredBook, liked: StoredBook[]): { score: number; reason: string } {
  const mine = bookTokens(candidate);
  let total = 0;
  const reasons: string[] = [];
  for (const other of liked) {
    const theirs = bookTokens(other);
    const otherCategories = (other.categories ?? []).map((name) => name.toLocaleLowerCase());
    for (const category of candidate.categories ?? []) {
      if (otherCategories.includes(category.toLocaleLowerCase())) {
        total += 3;
        if (!reasons.includes('shared category')) reasons.push(`shares the ${category} category with ${other.title}`);
      }
    }
    if (candidate.author.toLocaleLowerCase() === other.author.toLocaleLowerCase()) {
      total += 3;
      reasons.push(`also by ${other.author}`);
    }
    if (candidate.genre && candidate.genre.toLocaleLowerCase() === (other.genre ?? '').toLocaleLowerCase()) {
      total += 2;
      if (!reasons.includes('same genre')) reasons.push(`matches the genre of ${other.title}`);
    }
    let overlap = 0;
    for (const word of mine) if (theirs.has(word)) overlap += 1;
    total += Math.min(overlap, 8) * 0.25;
  }
  return { score: total, reason: reasons.slice(0, 2).join('; ') || 'a related read from your own shelves' };
}

async function preferencesMap(): Promise<Record<string, unknown>> {
  const rows = await db.select().from(userPreferences);
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

/** Suggestions use only real records in the collection and are labelled as such. */
export async function assistantRecommendations(bookId?: string | null): Promise<AssistantRecommendationsResponse> {
  const books = await bookRepository.list();
  let liked: StoredBook[];
  let exclude = new Set<string>();
  if (bookId) {
    const focus = books.find((book) => book.id === bookId);
    liked = focus ? [focus] : [];
    if (focus) exclude = new Set([focus.id]);
  } else {
    const favourites = new Set(
      (await db.select({ bookId: bookStamps.bookId }).from(bookStamps).where(eq(bookStamps.stampType, 'favourite'))).map(
        (row) => row.bookId,
      ),
    );
    liked = books.filter(
      (book) => book.readingStatus === 'read' || book.readingStatus === 'reading' || favourites.has(book.id),
    );
  }
  if (!liked.length) liked = books.slice(0, 5);
  const scored = books
    .filter((book) => !exclude.has(book.id))
    .map((book) => ({ book, ...score(book, liked) }))
    .sort((a, b) => b.score - a.score || a.book.title.toLocaleLowerCase().localeCompare(b.book.title.toLocaleLowerCase()));
  const items: RecommendationItem[] = scored
    .filter((item) => item.score > 0)
    .slice(0, 8)
    .map((item) => ({
      book_id: item.book.id,
      book_title: item.book.title,
      book_author: item.book.author,
      reason: item.reason,
      score: Math.round(item.score * 100) / 100,
    }));
  return { is_recommendation: true, source: 'collection', label: RECOMMENDATION_LABEL, items };
}

export async function suggestCategories(query: string): Promise<{
  is_recommendation: true;
  source: 'collection';
  label: string;
  items: string[];
}> {
  const names = (await categoryRepository.list()).map((category) => category.name);
  const needle = tokens(query);
  const matches = names.filter((name) => {
    const words = tokens(name);
    return [...needle].some((word) => words.has(word)) || name.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim());
  });
  return { is_recommendation: true, source: 'collection', label: RECOMMENDATION_LABEL, items: matches.slice(0, 8) };
}

export async function organizeSuggestions(): Promise<AssistantOrganizeResponse> {
  const books = await bookRepository.list();
  const suggestions: AssistantOrganizeResponse['suggestions'] = [];
  const uncategorised = books.filter((book) => !(book.categories ?? []).length);
  if (uncategorised.length) {
    suggestions.push({
      kind: 'catalogue',
      text: `${uncategorised.length} book(s) have no categories yet: ${uncategorised
        .slice(0, 4)
        .map((book) => book.title)
        .join(', ')}`,
    });
  }
  for (const book of books.slice(0, 20)) {
    if (book.genre && !(book.categories ?? []).length) {
      suggestions.push({
        kind: 'category',
        text: `Consider the ${book.genre} category for ${book.title}.`,
        book_id: book.id,
      });
    }
  }
  const entries = await db.select({ id: notebookEntries.id }).from(notebookEntries).where(isNull(notebookEntries.category));
  if (entries.length) {
    suggestions.push({
      kind: 'note',
      text: `${entries.length} notebook entry/entries have no category. Group quotes, code snippets and ideas by category in a book's notebook.`,
    });
  }
  return { suggestions: suggestions.slice(0, 12) };
}

/** Interprets a request into a validated read-only tool proposal via the configured provider. */
export async function interpret(message: string): Promise<AiInterpretResponse> {
  const trimmed = message.replace(/\s+/g, ' ').trim().slice(0, 2000);
  if (!trimmed) {
    return {
      reply: 'Tell me what you are looking for.',
      source: 'builtin',
      provider: 'builtin',
      model: 'builtin-v1',
      tool: null,
    };
  }
  const prefs = await preferencesMap();
  const registry = aiRegistry(prefs);
  const provider = registry.aiEnabled ? registry.get(registry.selectedProvider) : registry.get('builtin');
  const books = await bookRepository.list();
  const context = books
    .slice(0, 80)
    .map((book) => `- ${book.title} by ${book.author} (${book.readingStatus})`)
    .join('\n');
  const greeting = typeof prefs.librarianGreeting === 'string' ? prefs.librarianGreeting.trim().slice(0, 200) : '';
  const completion = await provider.complete(trimmed, greeting ? `${context}\nReader's greeting: ${greeting}` : context, registry.selectedModel);
  return {
    reply: completion.reply,
    source: completion.source,
    provider: completion.provider,
    model: completion.model,
    tool: completion.tool,
  };
}
