import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LibraryPage } from './pages/LibraryPage';
import './styles/fonts';
import './styles/index.css';

/** Entry point for the Vite host. The Next.js host renders the same LibraryPage. */
const container = document.getElementById('root');

if (!container) {
  throw new Error('The #root element is missing from index.html.');
}

createRoot(container).render(
  <StrictMode>
    <LibraryPage />
  </StrictMode>,
);
