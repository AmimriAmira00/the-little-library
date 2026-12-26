import { useState } from 'react';
import { describeError } from '../../services/httpClient';
import type { Book } from '../../types/book';
import { Modal } from '../ui/Modal';

export interface DeleteConfirmationProps {
  book: Book;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

/** Nothing leaves the library without the reader confirming it. */
export function DeleteConfirmation({ book, onConfirm, onCancel }: DeleteConfirmationProps) {
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setIsRemoving(true);
    setError(null);
    try {
      await onConfirm();
    } catch (failure) {
      setError(describeError(failure));
      setIsRemoving(false);
    }
  };

  return (
    <Modal titleId="delete-book-title" onClose={isRemoving ? () => undefined : onCancel} size="sm">
      <p className="modal__eyebrow">Withdraw from the collection</p>
      <h2 className="modal__title" id="delete-book-title">
        Remove this book?
      </h2>
      <p className="modal__body">
        <strong>{book.title}</strong> by {book.author} will be permanently removed from the library. This cannot
        be undone.
      </p>
      {error && (
        <p className="form-alert" role="alert">
          {error}
        </p>
      )}
      <div className="modal__actions">
        <button type="button" className="btn btn--ink" onClick={onCancel} disabled={isRemoving} data-autofocus="">
          Keep the book
        </button>
        <button type="button" className="btn btn--danger" onClick={confirm} disabled={isRemoving}>
          {isRemoving ? 'Removing…' : 'Remove permanently'}
        </button>
      </div>
    </Modal>
  );
}
