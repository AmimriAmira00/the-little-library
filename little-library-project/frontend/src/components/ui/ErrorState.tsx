export interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

/** Shown inside the bookcase when the catalogue cannot be loaded. */
export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div className="shelf-state" role="alert">
      <div className="shelf-note">
        <p className="shelf-note__title">The catalogue could not be opened</p>
        <p className="shelf-note__body">{message}</p>
        <button type="button" className="btn btn--ink" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}
