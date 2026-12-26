import type { Book } from '../../types/book';

/**
 * Gives every book a stable physical appearance (cloth colour, height, width,
 * tooling) derived from its id, and decides how its title fits on the spine.
 * Nothing is random at render time, so a book always looks the same.
 */

export interface SpinePalette {
  name: string;
  /** Cloth or leather colour. */
  cloth: string;
  /** Foil colour used for lettering and tooling. */
  ink: string;
  /** Pale bindings carry dark lettering; everything else is dark with gilt lettering. */
  tone?: 'light';
}

export const SPINE_ORNAMENTS = ['banded', 'raised', 'label', 'framed', 'plain'] as const;
export type SpineOrnament = (typeof SPINE_ORNAMENTS)[number];
export type SpineTitleSize = 'lg' | 'md' | 'sm';

export interface SpineAppearance {
  palette: SpinePalette;
  ornament: SpineOrnament;
  /** Height as a fraction of the tallest spine a shelf allows (0.76 – 1). */
  heightScale: number;
  /** Width in px. */
  width: number;
  titleLines: 1 | 2;
  titleSize: SpineTitleSize;
  /** The title as lettered on the spine (may be shortened). */
  displayTitle: string;
  isTitleShortened: boolean;
}

/** Dark Academia bindings. Dark tones are listed more often so they dominate a shelf. */
const PALETTES: readonly SpinePalette[] = [
  { name: 'oxblood', cloth: '#5c1a1b', ink: '#e6c98a' },
  { name: 'burgundy', cloth: '#6b2230', ink: '#ecd9a6' },
  { name: 'forest', cloth: '#1f3a2b', ink: '#d9c184' },
  { name: 'bottle', cloth: '#2b4a3a', ink: '#e8d5a0' },
  { name: 'navy', cloth: '#1c2a44', ink: '#d8c48c' },
  { name: 'prussian', cloth: '#25405a', ink: '#e3d2a4' },
  { name: 'tobacco', cloth: '#5a3a22', ink: '#ead7a8' },
  { name: 'chestnut', cloth: '#6e4326', ink: '#f0deb0' },
  { name: 'aubergine', cloth: '#3d2338', ink: '#dcc48f' },
  { name: 'charcoal', cloth: '#2a2420', ink: '#cfb573' },
  { name: 'moss', cloth: '#474d2f', ink: '#eadba6' },
  { name: 'slate', cloth: '#37454e', ink: '#e2d3a3' },
  { name: 'oxblood', cloth: '#541719', ink: '#e6c98a' },
  { name: 'forest', cloth: '#213d2e', ink: '#d9c184' },
  { name: 'ochre', cloth: '#8a6a2f', ink: '#2a1a0c', tone: 'light' },
  { name: 'vellum', cloth: '#c9b68c', ink: '#3a2414', tone: 'light' },
];

/** FNV-1a: small, fast and stable across server and browser. */
export function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Title fitting is calculated for the smallest shelf (phones), where the
 * tallest spine is 150px. Larger screens simply have room to spare.
 */
const SMALLEST_FULL_SPINE = 150;
/** Space taken by the sticker, tooling and padding. */
const RESERVED = 50;
/** Approximate vertical advance per character, including letter spacing. */
const CHAR_ADVANCE: Record<SpineTitleSize, number> = { lg: 7.2, md: 6.3, sm: 5.5 };
/** Two wrapped lines never fill completely because breaks fall between words. */
const TWO_LINE_FILL = 0.85;

/** Fallback for titles too long for any spine: keep the main title, or cut at a word. */
export function shortenTitle(title: string, capacity: number): string {
  const mainTitle = title.split(/\s*[:;(\u2014\u2013]\s*|\s+-\s+/)[0].trim();
  if (mainTitle.length >= 3 && mainTitle.length <= capacity) return mainTitle;

  const limit = Math.max(4, capacity - 1);
  const cut = title.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  const endsOnWord = title.length <= limit || title[limit] === ' ';
  const atWord = endsOnWord || lastSpace <= limit * 0.5 ? cut : cut.slice(0, lastSpace);
  return `${atWord.replace(/[\s,;:.&-]+$/, '')}\u2026`;
}

export function getSpineAppearance(book: Pick<Book, 'id' | 'title'>): SpineAppearance {
  const hash = hashString(book.id);
  const title = book.title.trim();
  const length = title.length;

  let heightScale = 0.76 + ((hash >>> 3) % 9) * 0.03;
  const scaleNeeded = (size: SpineTitleSize) => (length * CHAR_ADVANCE[size] + RESERVED) / SMALLEST_FULL_SPINE;

  let titleLines: 1 | 2 = 1;
  let titleSize: SpineTitleSize = 'md';
  let displayTitle = title;
  let isTitleShortened = false;

  if (scaleNeeded('md') <= 1) {
    // Fits on one line; a taller book is chosen when the title needs the room.
    titleSize = scaleNeeded('lg') <= heightScale ? 'lg' : 'md';
    heightScale = Math.max(heightScale, scaleNeeded('md'));
  } else if (scaleNeeded('sm') <= 1) {
    titleSize = 'sm';
    heightScale = Math.max(heightScale, scaleNeeded('sm'));
  } else {
    // Long titles get a thicker, taller book and two lines of lettering.
    titleLines = 2;
    heightScale = Math.max(heightScale, 0.94);
    const capacity = (scale: number, size: SpineTitleSize) =>
      Math.floor(Math.floor((SMALLEST_FULL_SPINE * scale - RESERVED) / CHAR_ADVANCE[size]) * 2 * TWO_LINE_FILL);
    if (length <= capacity(heightScale, 'md')) {
      titleSize = 'md';
    } else {
      titleSize = 'sm';
      // Try the tallest book a shelf allows before giving up on the full title.
      if (length > capacity(heightScale, 'sm')) heightScale = 1;
      if (length > capacity(heightScale, 'sm')) {
        displayTitle = shortenTitle(title, capacity(heightScale, 'sm'));
        isTitleShortened = true;
      }
    }
  }

  heightScale = Math.min(1, Math.ceil(heightScale * 100) / 100);
  const width = titleLines === 1 ? 30 + ((hash >>> 12) % 4) * 4 : 46 + ((hash >>> 12) % 3) * 4;

  return {
    palette: PALETTES[(hash >>> 16) % PALETTES.length],
    ornament: SPINE_ORNAMENTS[(hash >>> 7) % SPINE_ORNAMENTS.length],
    heightScale,
    width,
    titleLines,
    titleSize,
    displayTitle,
    isTitleShortened,
  };
}
