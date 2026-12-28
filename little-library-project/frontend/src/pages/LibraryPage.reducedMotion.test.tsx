// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Framer Motion reads prefers-reduced-motion once on first hook use, so this
 * suite installs the media query stub before the page module is loaded.
 */
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      const body = path.includes('/categories')
        ? { items: [], total: 0 }
        : path.includes('/tags')
          ? { items: [], total: 0 }
          : { items: [], total: 0 };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
});

describe('reduced motion behaviour', () => {
  it('omits weather particle loops and keeps the library fully usable', async () => {
    const { LibraryPage } = await import('./LibraryPage');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getByText('The shelves are bare')).toBeTruthy());
    expect(document.querySelector('.weather-layer')).toBeNull();
    expect(document.querySelector('.library')?.getAttribute('data-atmosphere')).toBe('rainy-afternoon');
    expect(document.querySelector('.bookcase')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Atmosphere' })).toBeTruthy();
  });
});
