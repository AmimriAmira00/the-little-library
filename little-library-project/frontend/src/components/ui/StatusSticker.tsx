import { STATUS_LABELS } from '../../features/books/shelves';
import type { ReadingStatus } from '../../types/book';

export interface StatusStickerProps {
  status: ReadingStatus;
}

/**
 * The small round sticker on a spine: red for unread, amber with a ring for
 * currently reading, green with a tick for read. It is decorative — the
 * status is always also available as text next to it or in an accessible name.
 */
export function StatusSticker({ status }: StatusStickerProps) {
  return <span className={`sticker sticker--${status}`} title={STATUS_LABELS[status]} aria-hidden="true" />;
}
