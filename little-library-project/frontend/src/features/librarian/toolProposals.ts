/** Whitelisted read-only tool proposals and deterministic fallback interpretation. */

import type { AiToolName, AiToolProposal } from '../../types/ai';
import type { LibrarianIntent } from './intents';

export const AI_TOOL_NAMES: readonly AiToolName[] = [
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

/** Deterministic fallback used when AI is disabled, offline or unavailable. */
export function builtinInterpret(message: string): AiToolProposal | null {
  for (const [pattern, name] of BUILTIN_RULES) {
    if (pattern.test(message)) {
      return { name, args: { query: message.replace(/\s+/g, ' ').trim().slice(0, 200) } };
    }
  }
  return null;
}

/** Maps the V1–V6 conversation intents onto the same safe read-only tool layer. */
export function intentToProposal(intent: LibrarianIntent, raw: string): AiToolProposal | null {
  const args = { query: raw.replace(/\s+/g, ' ').trim().slice(0, 200) };
  switch (intent.kind) {
    case 'search':
    case 'add':
      return { name: 'find_book', args: { query: intent.query ?? '' } };
    case 'show_local':
      return { name: 'find_local_books', args: { query: intent.query ?? '' } };
    case 'delete':
      return { name: 'delete_book_request', args: { query: intent.query ?? '' } };
    case 'currently_reading':
      return { name: 'show_reading', args };
    case 'notes':
      return { name: 'search_notes', args: { query: intent.query } };
    case 'recommend':
      return { name: 'recommend', args: { query: intent.query } };
    case 'related':
      return { name: 'related', args: { query: intent.query } };
    case 'organize':
      return { name: 'organize', args };
    case 'categories':
      return { name: 'suggest_categories', args: { query: intent.query } };
    default:
      return null;
  }
}
