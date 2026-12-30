/**
 * Version 7 separate tool-execution layer.
 *
 * Conversation parsing (intents.ts / optional AI interpret) produces only a
 * whitelisted read-only tool proposal. This module resolves that proposal into
 * a safe outcome; it NEVER writes, updates or deletes records. Any destructive
 * result is a confirmation request that still requires explicit UI approval
 * and must go through the validated backend services.
 */

import type { AiToolProposal } from '../../types/ai';
import type { Book } from '../../types/book';
import type { CatalogEdition, CatalogSearchResponse } from '../../types/catalog';
import type { RecommendationItem, AssistantOrganizeResponse } from '../../types/ai';
import type { UnifiedSearchResult } from '../../types/search';
import { AI_TOOL_NAMES } from './toolProposals';

export type ToolOutcome =
  | { kind: 'editions'; query: string; response: CatalogSearchResponse; localMatches: Book[] }
  | { kind: 'local_books'; query: string; books: Book[]; action: 'open' | 'delete' }
  | { kind: 'currently_reading'; books: Book[] }
  | { kind: 'notes'; query: string; results: UnifiedSearchResult[] }
  | { kind: 'recommendations'; items: RecommendationItem[]; bookId?: string }
  | { kind: 'categories'; items: string[] }
  | { kind: 'organize'; suggestions: AssistantOrganizeResponse['suggestions'] }
  | { kind: 'message'; text: string };

export interface ToolServices {
  listBooks(): Promise<Book[]>;
  searchCatalogues(query: string): Promise<CatalogSearchResponse>;
  findLocalBooks(query: string): Promise<Book[]>;
  unifiedSearch(query: string): Promise<UnifiedSearchResult[]>;
  recommendations(bookId?: string | null): Promise<RecommendationItem[]>;
  suggestCategories(query: string): Promise<string[]>;
  organize(): Promise<AssistantOrganizeResponse['suggestions']>;
}

function normaliseQuery(proposal: AiToolProposal): string {
  return (proposal.args.query ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** Resolves a validated tool proposal using only the injected read-only services. */
export async function executeToolProposal(
  proposal: AiToolProposal | null,
  services: ToolServices,
): Promise<ToolOutcome> {
  if (!proposal || !(AI_TOOL_NAMES as readonly string[]).includes(proposal.name)) {
    return {
      kind: 'message',
      text: 'I am afraid I did not quite follow. I can find a book, show one you already have, search your notes, recommend something to read, or remove one with your confirmation.',
    };
  }
  const query = normaliseQuery(proposal);
  const books = await services.listBooks();

  switch (proposal.name) {
    case 'show_reading': {
      const reading = books.filter((book) => book.reading_status === 'reading');
      return { kind: 'currently_reading', books: reading };
    }
    case 'find_local_books': {
      if (!query) return { kind: 'local_books', query, books: books.slice(0, 8), action: 'open' };
      const matches = await services.findLocalBooks(query);
      return { kind: 'local_books', query, books: matches, action: 'open' };
    }
    case 'delete_book_request': {
      // Destructive requests only identify the intended book; they never delete it.
      if (!query) return { kind: 'local_books', query, books: [], action: 'delete' };
      const matches = await services.findLocalBooks(query);
      return { kind: 'local_books', query, books: matches, action: 'delete' };
    }
    case 'search_notes': {
      const searchQuery = query || 'note';
      const results = await services.unifiedSearch(searchQuery);
      return {
        kind: 'notes',
        query: searchQuery,
        results: results.filter((item) =>
          ['note', 'quote', 'code', 'attachment'].includes(item.kind),
        ),
      };
    }
    case 'find_book': {
      if (!query) {
        return { kind: 'message', text: 'What title or subject shall I look for?' };
      }
      const [response, localResults] = await Promise.all([
        services.searchCatalogues(query),
        services.unifiedSearch(query).catch(() => [] as UnifiedSearchResult[]),
      ]);
      const localIds = new Set(localResults.map((item) => item.book_id));
      return {
        kind: 'editions',
        query,
        response,
        localMatches: books.filter((book) => localIds.has(book.id)).slice(0, 4),
      };
    }
    case 'recommend': {
      const target = books.find((book) => query && query.toLocaleLowerCase().includes(book.title.toLocaleLowerCase()));
      const items = await services.recommendations(target?.id ?? null);
      return { kind: 'recommendations', items, bookId: target?.id };
    }
    case 'related': {
      const target = books.find((book) => query && query.toLocaleLowerCase().includes(book.title.toLocaleLowerCase()));
      const items = await services.recommendations(target?.id ?? null);
      return { kind: 'recommendations', items, bookId: target?.id };
    }
    case 'suggest_categories':
      return { kind: 'categories', items: await services.suggestCategories(query) };
    case 'organize':
      return { kind: 'organize', suggestions: await services.organize() };
    default:
      return { kind: 'message', text: 'That operation is not available.' };
  }
}

/** Render safe, honest copy for an outcome without inventing catalogue facts. */
export function describeOutcome(outcome: ToolOutcome): string {
  switch (outcome.kind) {
    case 'editions':
      return outcome.response.editions.length
        ? `I found ${outcome.response.editions.length} ${outcome.response.editions.length === 1 ? 'edition' : 'editions'} for “${outcome.query}”. Choose one before I shelve anything.`
        : `I searched the catalogues for “${outcome.query}” but found no editions with both a title and an author.`;
    case 'local_books':
      if (outcome.action === 'delete') {
        return outcome.books.length === 0
          ? 'Tell me which book you would like me to remove, and I will show its details before changing anything.'
          : outcome.books.length === 1
            ? 'Please review the book below and confirm before I remove anything.'
            : `I found ${outcome.books.length} matching books. Choose the one you mean before I remove anything.`;
      }
      return outcome.books.length === 0
        ? `I do not see “${outcome.query}” on your shelves yet.`
        : `I found ${outcome.books.length} ${outcome.books.length === 1 ? 'book' : 'books'} on your shelves.`;
    case 'currently_reading':
      return outcome.books.length === 0
        ? 'No books are marked as currently reading right now.'
        : `You are currently reading ${outcome.books.length} ${outcome.books.length === 1 ? 'book' : 'books'}.`;
    case 'notes':
      return outcome.results.length === 0
        ? `I could not find notes, quotes or code about “${outcome.query}” in your library.`
        : `I found ${outcome.results.length} notebook match${outcome.results.length === 1 ? '' : 'es'} for “${outcome.query}”.`;
    case 'recommendations':
      return outcome.items.length === 0
        ? 'Add a few books first and I can suggest related reading from your own collection.'
        : 'These are suggestions based only on books already in your collection — not new catalogue records.';
    case 'categories':
      return outcome.items.length === 0
        ? 'I could not find a matching category in your collection yet.'
        : 'These existing categories might fit:';
    case 'organize':
      return outcome.suggestions.length === 0
        ? 'Your collection and notebooks look tidy to me.'
        : `I noticed ${outcome.suggestions.length} organisation opportunit${outcome.suggestions.length === 1 ? 'y' : 'ies'} in your real records:`;
    case 'message':
      return outcome.text;
  }
}

export function outcomeToCatalogueEditions(outcome: ToolOutcome): CatalogEdition[] | null {
  return outcome.kind === 'editions' ? outcome.response.editions : null;
}
