import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type ResponsiveModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ResponsiveModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: ResponsiveModalSize;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

let openModalCount = 0;
let previousBodyOverflow = '';

const SIZE_CLASS: Record<ResponsiveModalSize, string> = {
  sm: 'rt-modal-sm',
  md: 'rt-modal-md',
  lg: 'rt-modal-lg',
  xl: 'rt-modal-xl',
};

/**
 * Unified responsive overlay:
 * - Mobile (< 768px): slides up from the bottom as a native bottom sheet with drag handle.
 * - Tablet & Desktop (>= 768px): renders as a centered dialog.
 */
export function ResponsiveModal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  headerActions,
  footer,
  children,
}: ResponsiveModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    if (openModalCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalCount += 1;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="rt-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`rt-modal-panel ${SIZE_CLASS[size]}`}
      >
        <div className="rt-modal-grab-wrap" aria-hidden="true">
          <span className="rt-modal-grab" />
        </div>

        <header className="rt-modal-head">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="rt-modal-title">
              {title}
            </h2>
            {subtitle ? <p className="rt-modal-subtitle">{subtitle}</p> : null}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rt-modal-close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="rt-modal-body">{children}</div>

        {footer ? <footer className="rt-modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
