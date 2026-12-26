import { rmSync } from 'node:fs';
import path from 'node:path';
import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach } from 'vitest';

// Keep notebook test attachments out of the development storage directory.
export const TEST_NOTEBOOK_STORAGE = path.resolve(process.cwd(), 'data', '.test-notebook-uploads');
process.env.NOTEBOOK_STORAGE_DIR = TEST_NOTEBOOK_STORAGE;

// Animations finish immediately so tests assert on outcomes, not on timing.
MotionGlobalConfig.skipAnimations = true;

if (typeof window !== 'undefined') {
  // jsdom lacks geometry APIs that ProseMirror calls while editing.
  if (!document.elementFromPoint) {
    document.elementFromPoint = () => null;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    const emptyRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {
          // No rectangles in jsdom.
        },
      }) as unknown as DOMRectList;
    Range.prototype.getClientRects = emptyRects;
    Range.prototype.getBoundingClientRect = () =>
      ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
  }
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  // jsdom does not implement matchMedia (used for prefers-reduced-motion).
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

afterEach(() => {
  if (typeof document !== 'undefined') cleanup();
  rmSync(TEST_NOTEBOOK_STORAGE, { recursive: true, force: true });
});
