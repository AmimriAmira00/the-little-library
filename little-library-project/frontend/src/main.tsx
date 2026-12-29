import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LibraryPage } from './pages/LibraryPage';
import { AuthGate } from './components/auth/AuthGate';
import { startOfflineRuntime } from './features/sync/startOfflineRuntime';
import './styles/fonts';
import './styles/index.css';

/** Entry point for the Vite host. The Next.js host renders the same LibraryPage. */
startOfflineRuntime();

const container = document.getElementById('root');

if (!container) {
  throw new Error('The #root element is missing from index.html.');
}

createRoot(container).render(
  <StrictMode>
    <AuthGate>
      <LibraryPage />
    </AuthGate>
  </StrictMode>,
);
