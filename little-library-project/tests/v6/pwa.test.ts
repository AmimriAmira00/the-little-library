// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from '@frontend/features/pwa/pwa';
import { usePwaInstall } from '@frontend/hooks/usePwaInstall';

const root = process.cwd();
const publicDir = path.resolve(root, 'public');

function pngSize(file: string): [number, number] {
  const bytes = readFileSync(path.join(publicDir, file));
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Version 6 PWA installation', () => {
  it('ships a valid standalone manifest and PNG icons at the required sizes', () => {
    const manifest = JSON.parse(readFileSync(path.join(publicDir, 'manifest.webmanifest'), 'utf8'));
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === 'maskable')).toBe(true);
    expect(pngSize('icon-192.png')).toEqual([192, 192]);
    expect(pngSize('icon-512.png')).toEqual([512, 512]);
    expect(pngSize('icon-maskable-512.png')).toEqual([512, 512]);
    expect(pngSize('apple-touch-icon.png')).toEqual([180, 180]);
  });

  it('registers the service worker at the root scope', async () => {
    const register = vi.fn().mockResolvedValue({ addEventListener: vi.fn() });
    Object.defineProperty(window.navigator, 'serviceWorker', { value: { register }, configurable: true });
    const registration = await registerServiceWorker();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    expect(registration).toBeTruthy();
  });

  it('caches the app shell and media, but never caches auth, backup or sync endpoints', () => {
    const source = readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
    expect(source).toContain("const VERSION = 'v6'");
    expect(source).toContain("'/manifest.webmanifest'");
    expect(source).toContain("'/icon-192.png'");
    expect(source).toContain("CACHE_URLS");
    expect(source).toContain("NO_CACHE_API = /^\\/api\\/(auth|backup|catalog|health|sync)\\//");
    expect(source).toContain("request.method !== 'GET'");
  });

  it('advertises both hosts as installable', () => {
    const html = [
      readFileSync(path.join(root, 'frontend/index.html'), 'utf8'),
      readFileSync(path.join(root, 'src/app/layout.tsx'), 'utf8'),
    ].join('\n');
    expect(html).toContain('manifest.webmanifest');
    expect(html).toContain('apple-touch-icon.png');
    expect(html).toContain('theme-color');
    expect(html).toContain('apple-mobile-web-app-capable');
  });

  it('captures the native install prompt and reports installed state', async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    const { result } = renderHook(() => usePwaInstall());

    expect(result.current.isInstalled).toBe(false);
    expect(result.current.canPrompt).toBe(false);

    const event = Object.assign(new Event('beforeinstallprompt'), { prompt, userChoice });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(result.current.canPrompt).toBe(true);

    await act(async () => {
      expect(await result.current.promptInstall()).toBe('accepted');
    });
    expect(prompt).toHaveBeenCalledOnce();
    expect(result.current.isInstalled).toBe(true);
  });
});
