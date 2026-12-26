import type { ReactNode } from 'react';

export interface LibraryLayoutProps {
  header: ReactNode;
  children: ReactNode;
}

/** The room: the hall backdrop, the header beam, the floor and the footer. */
export function LibraryLayout({ header, children }: LibraryLayoutProps) {
  return (
    <div className="library" id="top">
      <div className="library__backdrop" aria-hidden="true" />
      {header}
      <main className="library__main">
        <div className="library__hall" aria-hidden="true">
          <span className="library__sconce library__sconce--left" />
          <span className="library__sconce library__sconce--right" />
        </div>
        {children}
        <div className="library__floor" aria-hidden="true" />
      </main>
      <footer className="library__footer">
        <p>The Little Library · First edition</p>
      </footer>
    </div>
  );
}
