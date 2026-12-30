/**
 * Deterministic, rule-based intent parsing for the librarian.
 * No AI model and no paid API: requests map to a small set of safe,
 * predefined operations implemented by the backend. Version 7 adds
 * natural reading-assistance intents without changing the V1–V6 rules.
 */

export type LibrarianIntent =
  | { kind: 'cancel' }
  | { kind: 'greet' }
  | { kind: 'help' }
  | { kind: 'confirm' }
  | { kind: 'add'; query: string | null }
  | { kind: 'search'; query: string }
  | { kind: 'delete'; query: string | null }
  | { kind: 'show_local'; query: string | null }
  | { kind: 'currently_reading' }
  | { kind: 'notes'; query: string }
  | { kind: 'recommend'; query: string }
  | { kind: 'related'; query: string }
  | { kind: 'organize' }
  | { kind: 'categories'; query: string }
  | { kind: 'unknown' };

const CANCEL = /\b(cancel|stop|abort|never mind|forget it|leave it|go back|do not|don't)\b/i;
const GREET = /^(hi|hello|good (morning|afternoon|evening|day)|hey|greetings)\b/i;
const HELP = /\b(help|what can you do|how do (i|we)|commands|options)\b/i;
const CONFIRM = /^(yes|yeah|yep|confirm|please do|go ahead|shelve it|add it|remove it|delete it|that's the one|okay|ok|sure)\b/i;
const DELETE = /\b(delete|remove|get rid of|take (it|this|that)?\s*off|throw away|discard|erase)\b/i;
const SHOW_LOCAL = /\b(show me a book i already have|what('s| is) on my shelves|what books do i have|my (books|library|collection|shelves)|already (have|own|in my)|do i have|on my shelf|in my library|which book (do i|have i))\b/i;
const LOOKUP = /\b(find|look (up|for)|search (the catalogues?|for)|get me|order|fetch|i('m| am) looking for|i want to (add|find|get)|i'd like to (add|find|get)|please (find|get|add)|can you (find|get|add)|a book called|book titled)\b/i;
const ADD = /\b(add|shelve|put .* on (the|a) shelf|acquire)\b/i;

const CURRENTLY_READING = /\b(my currently reading|currently reading|what am i reading|my reading shelf|books? i('m| am) reading)\b/i;
const NOTES = /\b(notes?|quotes?|passages?|snippets?|code)\b.*\b(about|on|wrote|written|write|saved|find|search|show|from)\b|\b(find|search|show|where|what)\b.*\b(notes?|quotes?|code)\b/i;
const RECOMMEND = /\b(recommend|suggest (a |some |another )?book|what should i read|reading next|something (else )?to read)\b/i;
const RELATED = /\b(related|similar (books?|to)|more like|books? like)\b/i;
const ORGANIZE = /\b(organi[sz]e|tidy|clean up|group) (my )?(collection|library|shelves?|notes?)\b/i;
const CATEGORIES = /\b(suggest categor|which categor|categor(y|ies) for)\b/i;

const NO_TITLE = /^(i want to add a book|add a book|i'd like to add a book|i would like to add a book|i want to add|add|please add a book|can you add a book|shelve a book|i want to delete a book|delete a book|remove a book|i want to remove a book|please delete a book|can you delete a book|show me a book i already have|show me a book|what books do i have|what('s| is) on my shelves|help)$/i;

/** Remove polite prefixes, leading articles and trailing punctuation to get the book query. */
function extractQuery(input: string): string {
  let text = input.trim().replace(/[?!.,;]+$/g, '').trim();
  text = text
    .replace(/^(oh |well |please |hey |hello |hi |miss wren |librarian |dear |could you |would you |can you |i would like to |i'd like to |i want to |i need to |i'm looking for |i am looking for |help me |kindly )+/i, '')
    .replace(/^(find|search for|look up|look for|get me|get|fetch|order|add|shelve|delete|remove|show me|show|do i have|i have)\s+/i, '')
    .replace(/^(the |a |an |my )?book\s+/i, '')
    .replace(/^(called|titled|named|entitled|by)\s+/i, '')
    .replace(/^(i already have|already in my library|in my collection)\s+/i, '')
    .replace(/\s+(please|from the library|from my shelves|from my library|on my shelves)$/i, '')
    .trim();
  return text.replace(/\s+/g, ' ');
}

const TOPIC_PREFIXES = [
  /^(oh |well |please |hey |miss wren |could you |can you |would you |i would like you to |i'd like you to |i want you to )+/i,
  /^(find|search|show me|show|where are|what|which|recommend|suggest)\s+/i,
  /^(me\s+)?(the |a |an |my |some |any )?(notes?|quotes?|passages?|snippets?|code|books?|entries)\s*/i,
  /^(do |did |can |could |would |will )?(i|you|we) (have|wrote|written|write|saved|added|read|keep|kept)\s+(some |any |the |my )?/i,
  /^(i|we) (have|wrote|written|write|saved|added|read)\s+(some |any |the |my )?/i,
  /^(about|on|regarding|for|like|similar to|related to)\s+/i,
];

/** Extract the subject/topic phrase from a natural note or recommendation request. */
function extractTopic(input: string): string {
  let text = input.trim().replace(/[?!.,;]+$/g, '').replace(/\s+/g, ' ');
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const pattern of TOPIC_PREFIXES) {
      const next = text.replace(pattern, '').trim();
      if (next !== text) {
        text = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return text
    .replace(/\s+(in my (notebooks?|notes|library|collection)|from my (notebooks?|notes)|i wrote|i saved|please)$/i, '')
    .trim();
}

export function parseIntent(input: string): LibrarianIntent {
  const raw = input.trim().replace(/[?!.,;]+$/g, '').trim();
  if (!raw) return { kind: 'unknown' };
  if (CANCEL.test(raw)) return { kind: 'cancel' };

  // Version 7 reading-assistance intents take precedence over V1–V6 help/greeting
  // patterns (for example "Help me organize my collection").
  if (CURRENTLY_READING.test(raw)) return { kind: 'currently_reading' };
  if (ORGANIZE.test(raw)) return { kind: 'organize' };
  if (NOTES.test(raw)) return { kind: 'notes', query: extractTopic(raw) };
  if (RELATED.test(raw)) return { kind: 'related', query: extractTopic(raw) };
  if (RECOMMEND.test(raw)) return { kind: 'recommend', query: extractTopic(raw) };
  if (CATEGORIES.test(raw)) return { kind: 'categories', query: extractTopic(raw) };

  if (HELP.test(raw)) return { kind: 'help' };
  if (GREET.test(raw)) return { kind: 'greet' };

  const query = extractQuery(raw);
  const genericBook = /^(the |a |an |my )?books?$/i.test(query);
  const noSpecificTitle = genericBook || NO_TITLE.test(raw) || !query || query.length < 2;

  const genericTarget = /\b(this edition|that edition|selected edition|that one|it)\b/i.test(raw);
  if (CONFIRM.test(raw) && (noSpecificTitle || genericTarget)) return { kind: 'confirm' };
  if (DELETE.test(raw)) {
    return noSpecificTitle ? { kind: 'delete', query: null } : { kind: 'delete', query };
  }
  if (SHOW_LOCAL.test(raw)) {
    return noSpecificTitle ? { kind: 'show_local', query: null } : { kind: 'show_local', query };
  }
  if (LOOKUP.test(raw) || ADD.test(raw)) {
    return noSpecificTitle ? { kind: 'add', query: null } : { kind: 'search', query };
  }
  // A bare title is treated as a catalogue lookup.
  if (/[a-z]/i.test(raw)) return { kind: 'search', query };
  return { kind: 'unknown' };
}
