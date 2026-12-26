import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach } from 'vitest';

// Animations finish immediately so tests assert on outcomes, not on timing.
MotionGlobalConfig.skipAnimations = true;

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
});
