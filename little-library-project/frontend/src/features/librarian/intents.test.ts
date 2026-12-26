import { describe, expect, it } from 'vitest';
import { parseIntent } from './intents';

describe('librarian intent parsing', () => {
  it('understands the five core requests with or without trailing punctuation', () => {
    expect(parseIntent('I want to add a book.')).toEqual({ kind: 'add', query: null });
    expect(parseIntent('Find The Picture of Dorian Gray.')).toEqual({
      kind: 'search',
      query: 'The Picture of Dorian Gray',
    });
    expect(parseIntent('I want to delete a book.')).toEqual({ kind: 'delete', query: null });
    expect(parseIntent('Show me a book I already have.')).toEqual({ kind: 'show_local', query: null });
    expect(parseIntent('Cancel the current operation.')).toEqual({ kind: 'cancel' });
  });

  it('extracts a title from polite phrasings', () => {
    expect(parseIntent('Could you please find The Picture of Dorian Gray?')).toEqual({
      kind: 'search',
      query: 'The Picture of Dorian Gray',
    });
    expect(parseIntent("I'd like to add Dracula by Bram Stoker")).toEqual({
      kind: 'search',
      query: 'Dracula by Bram Stoker',
    });
    expect(parseIntent('Delete Jane Eyre')).toEqual({ kind: 'delete', query: 'Jane Eyre' });
  });

  it('recognises greetings, help and confirmations', () => {
    expect(parseIntent('Good day, Miss Wren!').kind).toBe('greet');
    expect(parseIntent('What can you do?').kind).toBe('help');
    expect(parseIntent('Yes, shelve this edition.').kind).toBe('confirm');
    expect(parseIntent('Never mind').kind).toBe('cancel');
  });

  it('treats a bare title as a catalogue lookup', () => {
    expect(parseIntent('Dracula')).toEqual({ kind: 'search', query: 'Dracula' });
  });
});
