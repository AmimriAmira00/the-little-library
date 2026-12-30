import { describe, expect, it, vi } from 'vitest';
import type { CatalogSearchResponse } from '../../types/catalog';
import type { UnifiedSearchResult } from '../../types/search';
import { executeToolProposal, describeOutcome, type ToolServices } from './toolExecutor';
import { intentToProposal } from './toolProposals';
import { parseIntent } from './intents';

const EMPTY_CATALOG: CatalogSearchResponse = { query: '', editions: [], providers: [], warnings: [] };

function services(overrides: Partial<ToolServices> = {}): ToolServices {
  return {
    listBooks: vi.fn(async () => []),
    searchCatalogues: vi.fn(async () => EMPTY_CATALOG),
    findLocalBooks: vi.fn(async () => []),
    unifiedSearch: vi.fn(async (): Promise<UnifiedSearchResult[]> => []),
    recommendations: vi.fn(async () => []),
    suggestCategories: vi.fn(async () => []),
    organize: vi.fn(async () => []),
    ...overrides,
  };
}

describe('Version 7 natural librarian intents', () => {
  it('recognises reading assistance requests without breaking V1-V6 intents', () => {
    expect(parseIntent('What am I currently reading?')).toEqual({ kind: 'currently_reading' });
    expect(parseIntent('Find notes about memory')).toEqual({ kind: 'notes', query: 'memory' });
    expect(parseIntent('Show me the notes I wrote about memory')).toEqual({ kind: 'notes', query: 'memory' });
    expect(parseIntent('Find quotes about time')).toEqual({ kind: 'notes', query: 'time' });
    expect(parseIntent('Recommend something for me')).toEqual({ kind: 'recommend', query: 'something for me' });
    expect(parseIntent('Help me organize my collection')).toEqual({ kind: 'organize' });
    expect(parseIntent('I want to delete a book.')).toEqual({ kind: 'delete', query: null });
    expect(parseIntent('Find The Picture of Dorian Gray.')).toEqual({ kind: 'search', query: 'The Picture of Dorian Gray' });
  });

  it('maps V1-V6 intents onto the same safe whitelisted tools', () => {
    expect(intentToProposal(parseIntent('I want to delete a book.'), 'I want to delete a book.')).toEqual({
      name: 'delete_book_request',
      args: { query: '' },
    });
    expect(intentToProposal(parseIntent('What am I currently reading?'), 'What am I currently reading?')?.name).toBe('show_reading');
  });
});

describe('separate tool execution layer', () => {
  it('never writes, updates or deletes data and rejects unknown or mutating tool names', async () => {
    const svc = services();
    const unknown = await executeToolProposal({ name: 'drop_database' as never, args: {} }, svc);
    expect(unknown.kind).toBe('message');
    expect(svc.searchCatalogues).not.toHaveBeenCalled();
    expect(svc.findLocalBooks).not.toHaveBeenCalled();
    expect(svc.unifiedSearch).not.toHaveBeenCalled();
  });

  it('turns destructive requests into an identification step only', async () => {
    const book = { id: 'b1', title: 'Dracula', author: 'Bram Stoker' } as never;
    const svc = services({ findLocalBooks: vi.fn(async () => [book]) });
    const outcome = await executeToolProposal(
      { name: 'delete_book_request', args: { query: 'Dracula' } },
      svc,
    );
    expect(outcome).toEqual({ kind: 'local_books', query: 'Dracula', books: [book], action: 'delete' });
    expect(describeOutcome(outcome)).toContain('confirm');
  });

  it('uses only injected read-only services for reading assistance', async () => {
    const svc = services({
      unifiedSearch: vi.fn(async (): Promise<UnifiedSearchResult[]> => [
        { id: '1', kind: 'note', title: 'Memory', snippet: '', book_id: 'b1', book_title: 'Dracula', book_author: 'Bram Stoker', link: '/books/b1' },
      ]),
      recommendations: vi.fn(async () => []),
    });
    const notes = await executeToolProposal({ name: 'search_notes', args: { query: 'memory' } }, svc);
    expect(notes.kind).toBe('notes');
    if (notes.kind === 'notes') expect(notes.results).toHaveLength(1);
    expect(svc.unifiedSearch).toHaveBeenCalledWith('memory');
  });
});
