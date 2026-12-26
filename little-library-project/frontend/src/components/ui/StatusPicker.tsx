import { SHELVES } from '../../features/books/shelves';
import type { ReadingStatus } from '../../types/book';
import { StatusSticker } from './StatusSticker';

export interface StatusPickerProps {
  /** Radio group name; must be unique among pickers on screen. */
  name: string;
  legend: string;
  value: ReadingStatus;
  onChange: (status: ReadingStatus) => void;
  disabled?: boolean;
}

/** Three-way shelf choice used by the book form and the book detail view. */
export function StatusPicker({ name, legend, value, onChange, disabled = false }: StatusPickerProps) {
  return (
    <fieldset className="status-picker" disabled={disabled}>
      <legend className="status-picker__legend">{legend}</legend>
      <div className="status-picker__options">
        {SHELVES.map((shelf) => (
          <label key={shelf.status} className="status-option">
            <input
              type="radio"
              name={name}
              value={shelf.status}
              checked={value === shelf.status}
              onChange={() => onChange(shelf.status)}
            />
            <span className="status-option__face">
              <StatusSticker status={shelf.status} />
              {shelf.title}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
