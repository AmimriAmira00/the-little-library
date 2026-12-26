import { useRef, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';

export interface ModalProps {
  /** id of the element that titles the dialog. */
  titleId: string;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  backdropClassName?: string;
  /** Set to false for forms, so a stray click outside does not discard what was typed. */
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

/** Parchment dialog shell. Wrap it in <AnimatePresence> to animate it out. */
export function Modal({
  titleId,
  onClose,
  size = 'md',
  className,
  backdropClassName,
  closeOnBackdrop = true,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(panelRef, onClose);

  return (
    <motion.div
      className={['modal', backdropClassName].filter(Boolean).join(' ')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={['modal__panel', `modal__panel--${size}`, className].filter(Boolean).join(' ')}
        initial={{ opacity: 0, y: 22, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}
