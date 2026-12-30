import { describe, expect, it } from 'vitest';
import { searchSnapshot } from './searchApi';
import type { Book } from '../types/book';
import type { NotebookEntry } from '../types/notebook';

const book = {
  id: 'b1',
  title: 'The Memory Garden',
  author: 'Clara Vale',
  description: 'A quiet study of recollection.',
  categories: ['Fiction'],
  tags: ['memory'],
  stamps: [],
} as unknown as Book;

const entry = {
  id: 'e1',
  book_id: 'b1',
  title: 'Notes on memory',
  content: 'The house smelled of rain.',
  entry_type: 'note',
  tags: [],
} as unknown as NotebookEntry & { book_id: string };

describe('offline unified search snapshot', () => {
  it('searches books, tags, notes, quotes and code while linking to real records', () => {
    const result = searchSnapshot('memory', [book], [entry]);
    expect(result.query).toBe('memory');
    expect(result.results.map((item) => item.kind)).toEqual(expect.arrayContaining(['book', 'tag', 'note']));
    expect(result.results.every((item) => item.book_id === 'b1' && item.link.startsWith('/books/b1'))).toBe(true);
    expect(result.types).toContain('note');
  });

  it('honours type filters and rejects empty queries', () => {
    expect(searchSnapshot('  ', [book], [entry])).toEqual({ query: '', total: 0, results: [], types: [] });
    const onlyNotes = searchSnapshot('memory', [book], [entry], ['note']);
    expect(onlyNotes.results.every((item) => item.kind === 'note')).toBe(true);
  });
});
