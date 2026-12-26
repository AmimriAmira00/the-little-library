import { Modal } from '../ui/Modal';
import { BellIcon } from '../ui/Ornaments';

export interface LibrarianNoticeProps {
  onClose: () => void;
  onAddBook: () => void;
}

/**
 * Entry point for the librarian, who arrives in Version 2. For now the desk
 * is unattended and this notice says so.
 */
export function LibrarianNotice({ onClose, onAddBook }: LibrarianNoticeProps) {
  return (
    <Modal titleId="librarian-title" onClose={onClose} size="sm" className="librarian-notice">
      <BellIcon className="librarian-notice__bell" />
      <p className="modal__eyebrow">The librarian’s desk</p>
      <h2 className="modal__title" id="librarian-title">
        The librarian is away from the desk
      </h2>
      <p className="modal__body">
        A librarian will take up this post in the next edition of The Little Library, ready to find books for
        you and keep the catalogue in order.
      </p>
      <p className="modal__body">Until then, you are welcome to shelve books yourself.</p>
      <div className="modal__actions">
        <button type="button" className="btn btn--ink" onClick={onClose}>
          Very well
        </button>
        <button type="button" className="btn btn--brass" onClick={onAddBook} data-autofocus="">
          Add a book myself
        </button>
      </div>
    </Modal>
  );
}
