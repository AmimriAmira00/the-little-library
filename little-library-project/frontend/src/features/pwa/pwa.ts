/**
 * Service-worker registration shared by the Next.js and Vite hosts.
 * Both hosts serve `public/sw.js` at the site root with scope "/".
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function isPwaSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !isPwaSupported()) return Promise.resolve(null);
  if (registrationPromise) return registrationPromise;

  registrationPromise = navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((registration) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            // A new version is ready; the worker calls skipWaiting on install.
            void navigator.serviceWorker.ready.then(() => window.location.reload()).catch(() => undefined);
          }
        });
      });
      return registration;
    })
    .catch(() => null);

  return registrationPromise;
}

/** Ask the active service worker to cache images (covers / attachments) for offline use. */
export function cacheUrlsInServiceWorker(urls: string[]): void {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return;
  if (urls.length === 0) return;
  navigator.serviceWorker.controller.postMessage({ type: 'CACHE_URLS', urls });
}

export function clearServiceWorkerCaches(): void {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return;
  navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' });
}
