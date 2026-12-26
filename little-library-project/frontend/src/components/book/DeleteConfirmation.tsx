import { useState } from 'react';
import { describeError } from '../../services/httpClient';
import type { Book } from '../../types/book';
import { Modal } from '../ui/Modal';

export interface DeleteConfirmationProps {
  book: Book;
  notebookSummary?: { entries: number; attachments: number } | null;
  onConfirm: (confirmNotebookDeletion: boolean) => Promise<void>;
  onCancel: () => void;
}

/** Nothing leaves the library without the reader confirming it. */
export function DeleteConfirmation({ book, notebookSummary, onConfirm, onCancel }: DeleteConfirmationProps) {
  const hasNotebook = (notebookSummary?.entries ?? 0) > 0;
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setIsRemoving(true);
    setError(null);
    try {
      await onConfirm(hasNotebook);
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
      {hasNotebook && notebookSummary && (
        <div className="modal__warning" role="note">
          <strong>This book has a notebook.</strong> Removing it will also permanently delete{' '}
          {notebookSummary.entries} {notebookSummary.entries === 1 ? 'notebook entry' : 'notebook entries'} and{' '}
          {notebookSummary.attachments} attached {notebookSummary.attachments === 1 ? 'file' : 'files'}. Keep the
          book if you want to preserve your notes.
        </div>
      )}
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
