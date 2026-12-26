export interface LoadingStateProps {
  message?: string;
}

/** Shown inside the bookcase while the catalogue is being fetched. */
export function LoadingState({ message = 'Lighting the lamps and fetching the catalogue' }: LoadingStateProps) {
  return (
    <div className="shelf-state" role="status" aria-live="polite">
      <span className="shelf-state__lamp" aria-hidden="true" />
      <p className="shelf-state__text">
        {message}
        <span className="shelf-state__dots" aria-hidden="true">
          …
        </span>
      </p>
    </div>
  );
}
