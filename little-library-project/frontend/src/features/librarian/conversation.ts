import type { AssistantOrganizeResponse, RecommendationItem } from '../../types/ai';
import type { Book } from '../../types/book';
import type { CatalogEdition, CatalogSearchResponse } from '../../types/catalog';
import type { UnifiedSearchResult } from '../../types/search';

export type LibrarianMood = 'idle' | 'greeting' | 'thinking' | 'searching' | 'happy' | 'confirming';

export type ConversationPhase =
  | 'idle'
  | 'awaiting_add_query'
  | 'awaiting_delete_query'
  | 'searching'
  | 'editions'
  | 'confirm_add'
  | 'confirm_delete'
  | 'choosing_delete_match'
  | 'error';

export type MessageKind =
  | 'text'
  | 'editions'
  | 'local_books'
  | 'confirm_edition'
  | 'confirm_delete'
  | 'duplicate'
  | 'search_results'
  | 'recommendations'
  | 'categories'
  | 'organize'
  | 'error';

export interface ChatMessage {
  id: string;
  role: 'librarian' | 'user';
  text: string;
  kind: MessageKind;
  editions?: CatalogEdition[];
  books?: Book[];
  edition?: CatalogEdition;
  book?: Book;
  action?: 'open' | 'delete';
  retryQuery?: string;
  /** V7: assistant replies display whether an external AI model interpreted them. */
  source?: 'ai' | 'builtin';
  searchResults?: UnifiedSearchResult[];
  recommendations?: RecommendationItem[];
  categoryItems?: string[];
  organizeSuggestions?: AssistantOrganizeResponse['suggestions'];
  recommendationLabel?: string;
}

export const QUICK_ACTIONS = [
  'I want to add a book',
  'Find The Picture of Dorian Gray',
  'Show me a book I already have',
  'I want to delete a book',
  'Cancel',
] as const;

export const ASSISTANT_ACTIONS = [
  'What am I currently reading?',
  'Recommend something for me',
  'Find notes about memory',
  'Help me organize my collection',
] as const;

let messageCounter = 0;

export function makeMessage(role: ChatMessage['role'], text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  messageCounter += 1;
  return { id: `msg-${messageCounter}-${Date.now()}`, role, text, kind: 'text', ...extra };
}

export function moodForPhase(phase: ConversationPhase, isBusy: boolean): LibrarianMood {
  if (isBusy) return 'searching';
  switch (phase) {
    case 'idle':
      return 'idle';
    case 'awaiting_add_query':
    case 'awaiting_delete_query':
    case 'choosing_delete_match':
      return 'thinking';
    case 'searching':
      return 'searching';
    case 'editions':
      return 'thinking';
    case 'confirm_add':
    case 'confirm_delete':
      return 'confirming';
    case 'error':
      return 'thinking';
  }
}

export function greetingText(bookCount: number): string {
  return bookCount === 0
    ? 'Good day. The shelves are waiting for their first volume. Tell me a title and I shall find it for you.'
    : `Good day. I see ${bookCount} ${bookCount === 1 ? 'volume' : 'volumes'} in your care. How may I help you today?`;
}

export function editionsText(response: CatalogSearchResponse): string {
  if (response.editions.length === 0) {
    return `I searched the catalogues for “${response.query}” but found no editions with both a title and an author. Could you check the spelling or add a few words?`;
  }
  const warnings = response.warnings.length ? ` ${response.warnings.join(' ')}` : '';
  return `I found ${response.editions.length} ${response.editions.length === 1 ? 'edition' : 'editions'} for “${response.query}”. Please choose the one you meant before I shelve anything.${warnings}`;
}

export function confirmAddText(edition: CatalogEdition): string {
  return `Shall I add “${edition.title}” by ${edition.author} to your Unread shelf? I will keep its cover and catalogue details.`;
}

export function confirmDeleteText(book: Book): string {
  return `Shall I remove “${book.title}” by ${book.author} from the library? This cannot be undone.`;
}

export function formatEditionFacts(edition: CatalogEdition): string[] {
  const facts: string[] = [];
  if (edition.publisher) facts.push(edition.publisher);
  if (edition.publication_date) facts.push(edition.publication_date);
  if (edition.isbn) facts.push(`ISBN ${edition.isbn}`);
  if (edition.language) facts.push(edition.language);
  return facts;
}

export function providerLabel(provider: CatalogEdition['provider']): string {
  return provider === 'google_books' ? 'Google Books' : 'Open Library';
}

export function cancelText(phase: ConversationPhase): string {
  switch (phase) {
    case 'confirm_delete':
    case 'choosing_delete_match':
      return 'Very well, I shall leave your collection exactly as it is.';
    case 'confirm_add':
    case 'editions':
    case 'awaiting_add_query':
      return 'No problem. Nothing has been added or changed.';
    default:
      return 'Of course. Shall we start again?';
  }
}
