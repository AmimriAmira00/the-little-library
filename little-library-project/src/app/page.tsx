import LibraryClient from './LibraryClient';

/**
 * The Next.js host is deliberately thin: it renders the same React
 * application that the Vite host mounts (frontend/src/pages/LibraryPage).
 */
export default function HomePage() {
  return <LibraryClient />;
}
