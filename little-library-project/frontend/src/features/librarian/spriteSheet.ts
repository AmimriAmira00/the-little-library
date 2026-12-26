import type { LibrarianMood } from './conversation';

/**
 * Pixel-art sprite sheet for Miss Beatrice Wren, the librarian.
 * One sheet, six animation strips (one per mood), rendered as inline SVG
 * with crisp pixel edges and played with CSS steps() animations.
 */

export const FRAME_W = 32;
export const FRAME_H = 40;
export const SPRITE_SCALE = 4;
export const MOOD_COUNT = 6;

const PALETTE = {
  hair: '#d8d0c0',
  hairLight: '#f2ebdc',
  hairShade: '#9c9384',
  skin: '#e8c19c',
  skinShade: '#c79773',
  blush: '#d98f85',
  eye: '#24170d',
  glass: '#3c2a1b',
  lens: '#c9dfe4',
  lensGlint: '#f4faf9',
  cardigan: '#734258',
  cardiganShade: '#4e293a',
  blouse: '#f1e6cf',
  skirt: '#354c5b',
  brass: '#d8b45c',
  woodDark: '#3a2212',
  woodMid: '#5b3820',
  woodLight: '#815334',
  book: '#85282d',
  bookDark: '#571518',
  pages: '#f4ead2',
  lamp: '#2c6b4b',
  ink: '#24170d',
} as const;

type Color = keyof typeof PALETTE;
type Rect = [x: number, y: number, w: number, h: number, color: Color];

const r = (x: number, y: number, w: number, h: number, color: Color): Rect => [x, y, w, h, color];

/** Every frame starts from the same portrait behind her desk. */
function baseFrame(frame: number): Rect[] {
  const breathe = frame % 4 === 2 ? 1 : 0;
  return [
    // Hair bun and silver coils behind the head.
    r(21, 3, 6, 6, 'hairShade'),
    r(22, 3, 5, 5, 'hair'),
    r(23, 4, 3, 2, 'hairLight'),
    r(9, 4, 14, 15, 'hairShade'),
    r(10, 3, 12, 14, 'hair'),
    r(11, 3, 9, 3, 'hairLight'),
    r(9, 9, 2, 7, 'hair'),
    r(21, 8, 2, 7, 'hair'),

    // Shoulders, vintage cardigan and blouse.
    r(5, 18 + breathe, 22, 14, 'cardiganShade'),
    r(6, 18 + breathe, 20, 13, 'cardigan'),
    r(12, 18 + breathe, 8, 11, 'blouse'),
    r(15, 18 + breathe, 2, 10, 'cardiganShade'),
    r(12, 19 + breathe, 2, 2, 'brass'),
    r(18, 19 + breathe, 2, 2, 'brass'),
    r(7, 20 + breathe, 3, 9, 'cardiganShade'),
    r(22, 20 + breathe, 3, 9, 'cardiganShade'),
    r(8, 25 + breathe, 4, 4, 'skin'),
    r(20, 25 + breathe, 4, 4, 'skin'),

    // Face, ears and swept fringe.
    r(9, 8, 2, 4, 'skinShade'),
    r(21, 8, 2, 4, 'skinShade'),
    r(10, 7, 12, 12, 'skin'),
    r(10, 16, 12, 3, 'skinShade'),
    r(10, 6, 12, 4, 'hair'),
    r(11, 6, 8, 3, 'hairLight'),
    r(10, 9, 2, 3, 'hair'),
    r(20, 9, 2, 3, 'hair'),
    r(15, 13, 2, 2, 'skinShade'),
    r(12, 15, 2, 1, 'blush'),
    r(18, 15, 2, 1, 'blush'),
  ];
}

/** Round spectacles and expression, layered over the face. */
function face(frame: number, mood: LibrarianMood, total: number): Rect[] {
  const blink =
    mood === 'idle' && frame === 3
      ? true
      : mood === 'confirming' && frame === total - 1;
  const lookRight = mood === 'searching' && frame % 2 === 1;
  const eyeX = lookRight ? 13 : 12;

  const glasses: Rect[] = [
    // Two round lenses drawn as square rings with clipped corners.
    r(10, 10, 5, 5, 'glass'),
    r(11, 10, 3, 1, 'lens'),
    r(10, 11, 1, 3, 'lens'),
    r(14, 11, 1, 3, 'lens'),
    r(11, 14, 3, 1, 'lens'),
    r(17, 10, 5, 5, 'glass'),
    r(18, 10, 3, 1, 'lens'),
    r(17, 11, 1, 3, 'lens'),
    r(21, 11, 1, 3, 'lens'),
    r(18, 14, 3, 1, 'lens'),
    r(15, 11, 2, 1, 'glass'),
    r(9, 11, 1, 1, 'brass'),
    r(22, 11, 1, 1, 'brass'),
    r(11, 11, 1, 1, 'lensGlint'),
    r(18, 11, 1, 1, 'lensGlint'),
  ];

  const eyes: Rect[] = blink
    ? [r(eyeX, 12, 3, 1, 'eye'), r(eyeX + 5, 12, 3, 1, 'eye')]
    : [r(eyeX, 12, 2, 2, 'eye'), r(eyeX + 5, 12, 2, 2, 'eye')];

  let mouth: Rect;
  if (mood === 'happy') {
    mouth = frame % 2 === 0 ? r(14, 16, 4, 2, 'eye') : r(14, 16, 4, 1, 'eye');
  } else if (mood === 'thinking') {
    mouth = r(15, 17, 2, 1, 'eye');
  } else if (mood === 'greeting' || mood === 'confirming') {
    mouth = r(14, 16, 4, 1, 'eye');
  } else {
    mouth = r(14, 16, 4, 1, 'skinShade');
  }

  return [...glasses, ...eyes, mouth];
}

/** A leather-bound ledger held in her hands above the desk. */
function book(): Rect[] {
  return [
    r(17, 25, 9, 8, 'bookDark'),
    r(18, 25, 8, 6, 'book'),
    r(19, 26, 1, 4, 'brass'),
    r(24, 26, 1, 3, 'pages'),
    r(18, 31, 8, 2, 'pages'),
    r(16, 28, 3, 3, 'skin'),
    r(24, 28, 3, 3, 'skin'),
  ];
}

/** The walnut desk, card drawer and banker's lamp. */
function desk(): Rect[] {
  return [
    // Lamp on the left of the desk.
    r(2, 23, 5, 3, 'lamp'),
    r(3, 22, 3, 1, 'brass'),
    r(4, 26, 1, 5, 'brass'),
    r(2, 30, 5, 1, 'brass'),

    // Desk top and front panels.
    r(0, 30, 32, 2, 'woodLight'),
    r(0, 32, 32, 8, 'woodMid'),
    r(1, 33, 13, 5, 'woodDark'),
    r(2, 34, 11, 3, 'woodMid'),
    r(16, 33, 10, 5, 'woodDark'),
    r(17, 34, 8, 3, 'woodMid'),
    r(0, 39, 32, 1, 'woodDark'),
    r(15, 32, 1, 7, 'woodLight'),

    // Brass nameplate and catalogue drawer.
    r(3, 34, 9, 3, 'brass'),
    r(4, 35, 7, 1, 'woodDark'),
    r(27, 33, 4, 5, 'woodDark'),
    r(27, 34, 4, 3, 'woodLight'),
    r(28, 35, 2, 1, 'brass'),
  ];
}

function moodOverlay(mood: LibrarianMood, frame: number, total: number): Rect[] {
  if (mood === 'greeting') {
    const up = frame % 2 === 0;
    return up
      ? [r(4, 20, 3, 8, 'cardigan'), r(3, 16, 4, 5, 'skin'), r(3, 14, 1, 2, 'skin'), r(5, 14, 1, 2, 'skin'), r(2, 26, 5, 3, 'cardiganShade')]
      : [r(4, 22, 3, 7, 'cardigan'), r(3, 19, 4, 4, 'skin'), r(2, 26, 5, 3, 'cardiganShade')];
  }
  if (mood === 'thinking') {
    const dot = frame === 0 ? [r(24, 7, 2, 2, 'blouse'), r(27, 4, 1, 1, 'blouse')]
      : frame === 1 ? [r(26, 5, 2, 2, 'blouse'), r(24, 2, 1, 1, 'blouse')]
      : [r(27, 3, 2, 2, 'blouse'), r(25, 1, 1, 1, 'blouse')];
    return [
      r(19, 18, 3, 6, 'cardigan'),
      r(19, 15, 3, 4, 'skin'),
      r(10, 9, 5, 1, 'hairShade'), // raised eyebrow
      ...dot,
    ];
  }
  if (mood === 'searching') {
    const lensX = frame % 2 === 0 ? 19 : 22;
    const lensY = frame % 2 === 0 ? 24 : 26;
    return [
      r(lensX, lensY, 5, 5, 'glass'),
      r(lensX + 1, lensY + 1, 3, 3, 'lens'),
      r(lensX + 4, lensY + 4, 3, 1, 'woodDark'),
      r(lensX + 1, lensY + 1, 1, 1, 'lensGlint'),
    ];
  }
  if (mood === 'happy') {
    const bounce = frame % 2 === 0 ? 0 : 1;
    return [
      r(10, 15 - bounce, 2, 2, 'blush'),
      r(20, 15 - bounce, 2, 2, 'blush'),
      r(3, 28 - bounce, 3, 2, 'brass'),
    ];
  }
  if (mood === 'confirming') {
    const stamped = frame >= total - 2;
    return [
      r(25, stamped ? 23 : 20, 5, 4, stamped ? 'book' : 'woodDark'),
      r(26, stamped ? 24 : 21, 3, 2, stamped ? 'pages' : 'woodLight'),
      r(14, 16, 4, 1, 'eye'),
    ];
  }
  return [];
}

function renderFrame(mood: LibrarianMood, frame: number, total: number, offsetX: number, offsetY: number): string {
  const rects = [...baseFrame(frame), ...face(frame, mood, total), ...book(), ...desk(), ...moodOverlay(mood, frame, total)];
  const byColor = new Map<Color, Rect[]>();
  for (const rect of rects) {
    const list = byColor.get(rect[4]) ?? [];
    list.push(rect);
    byColor.set(rect[4], list);
  }
  const paths: string[] = [];
  for (const [color, list] of byColor) {
    const d = list
      .map(([x, y, w, h]) => `M${x + offsetX} ${y + offsetY}h${w}v${h}h-${w}z`)
      .join('');
    paths.push(`<path fill="${PALETTE[color]}" d="${d}"/>`);
  }
  return paths.join('');
}

export interface MoodSprite {
  row: number;
  frames: number;
  durationMs: number;
  loop: boolean;
}

export const MOOD_SPRITES: Record<LibrarianMood, MoodSprite> = {
  idle: { row: 0, frames: 4, durationMs: 2600, loop: true },
  greeting: { row: 1, frames: 4, durationMs: 1100, loop: true },
  thinking: { row: 2, frames: 3, durationMs: 1500, loop: true },
  searching: { row: 3, frames: 4, durationMs: 1300, loop: true },
  happy: { row: 4, frames: 4, durationMs: 1400, loop: true },
  confirming: { row: 5, frames: 3, durationMs: 1000, loop: false },
};

export const MAX_FRAMES = Math.max(...Object.values(MOOD_SPRITES).map((sprite) => sprite.frames));

function buildSheet(): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAX_FRAMES * FRAME_W} ${6 * FRAME_H}" shape-rendering="crispEdges">`,
  ];
  for (const [mood, sprite] of Object.entries(MOOD_SPRITES) as [LibrarianMood, MoodSprite][]) {
    for (let frame = 0; frame < sprite.frames; frame += 1) {
      parts.push(renderFrame(mood, frame, sprite.frames, frame * FRAME_W, sprite.row * FRAME_H));
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

/** A single reusable sprite sheet data URL for every librarian animation. */
export const LIBRARIAN_SPRITE_SHEET = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildSheet())}`;
