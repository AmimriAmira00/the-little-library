/**
 * Where the API lives.
 *
 * The value is inlined at build time by whichever host bundles the UI:
 * - Next.js replaces `process.env.NEXT_PUBLIC_API_BASE_URL`.
 * - Vite replaces the same expression through `define` in vite.config.mts
 *   (fed by VITE_API_BASE_URL).
 *
 * The default, "/api", is same-origin: the Next.js route handlers in the
 * hosted preview, or the Vite dev-server proxy to FastAPI in local development.
 */
export const API_BASE_URL: string = (process.env.NEXT_PUBLIC_API_BASE_URL || '/api').replace(/\/+$/, '');

/**
 * Uploaded covers are stored as site-relative paths ("/api/uploads/covers/…").
 * When the API is on another origin they must be resolved against it.
 */
export function resolveAssetUrl(url: string): string {
  if (url.startsWith('/') && /^https?:\/\//i.test(API_BASE_URL)) {
    return new URL(url, API_BASE_URL).toString();
  }
  return url;
}
