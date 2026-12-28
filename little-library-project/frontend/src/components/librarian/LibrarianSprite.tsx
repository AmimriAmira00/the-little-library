import { motion } from 'framer-motion';
import type { CSSProperties } from 'react';
import type { LibrarianMood } from '../../features/librarian/conversation';
import {
  FRAME_H,
  FRAME_W,
  LIBRARIAN_SPRITE_SHEET,
  MAX_FRAMES,
  MOOD_COUNT,
  MOOD_SPRITES,
  SPRITE_SCALE,
} from '../../features/librarian/spriteSheet';

export interface LibrarianSpriteProps {
  mood: LibrarianMood;
  scale?: number;
  className?: string;
}

const MOOD_LABELS: Record<LibrarianMood, string> = {
  idle: 'Miss Beatrice Wren, the librarian, standing at her desk',
  greeting: 'Miss Beatrice Wren greets you with a wave',
  thinking: 'Miss Beatrice Wren considers your request',
  searching: 'Miss Beatrice Wren searches the catalogues',
  happy: 'Miss Beatrice Wren smiles',
  confirming: 'Miss Beatrice Wren confirms an entry in the ledger',
};

/**
 * Reusable pixel-art sprite: one SVG sheet, one CSS animation per mood.
 * Mood changes fade in gently rather than snapping between strips; the
 * character's appearance (palette, proportions, desk) never changes.
 */
export function LibrarianSprite({ mood, scale = SPRITE_SCALE, className }: LibrarianSpriteProps) {
  const sprite = MOOD_SPRITES[mood];
  const style = {
    '--sprite-scale': scale,
    '--sprite-row': sprite.row,
    '--sprite-frames': sprite.frames,
    '--sprite-max-frames': MAX_FRAMES,
    '--sprite-moods': MOOD_COUNT,
    '--frame-w': `${FRAME_W}px`,
    '--frame-h': `${FRAME_H}px`,
    '--sprite-duration': `${sprite.durationMs}ms`,
    '--sprite-iterations': sprite.loop ? 'infinite' : '1',
    width: FRAME_W * scale,
    height: FRAME_H * scale,
    backgroundImage: `url("${LIBRARIAN_SPRITE_SHEET}")`,
  } as CSSProperties;

  return (
    <motion.div
      key={mood}
      className={['librarian-sprite', `librarian-sprite--${mood}`, className].filter(Boolean).join(' ')}
      style={style}
      role="img"
      aria-label={MOOD_LABELS[mood]}
      initial={{ opacity: 0.25 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
    />
  );
}
