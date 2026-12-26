import type { ReactNode } from 'react';
import { Fleuron } from '../ui/Ornaments';

export interface BookcaseFrameProps {
  children: ReactNode;
}

/** The piece of furniture: carved crown, fluted sides and plinth around whatever it holds. */
export function BookcaseFrame({ children }: BookcaseFrameProps) {
  return (
    <div className="bookcase">
      <div className="bookcase__crown" aria-hidden="true">
        <Fleuron className="bookcase__crest" />
      </div>
      <div className="bookcase__body">{children}</div>
      <div className="bookcase__plinth" aria-hidden="true" />
    </div>
  );
}
