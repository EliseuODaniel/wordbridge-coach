/**
 * Modal — wrapper único para todos os modais do app.
 *
 * Uso:
 * ```tsx
 * <Modal isOpen={open} onClose={() => setOpen(false)} title="Título" variant="danger">
 *   <p>Conteúdo</p>
 *   <div className="flex justify-end gap-2">
 *     <button className="btn btn-secondary" onClick={onClose}>Cancelar</button>
 *     <button className="btn btn-primary" onClick={onConfirm}>Confirmar</button>
 *   </div>
 * </Modal>
 * ```
 *
 * Garante: role="dialog" ou "alertdialog", aria-modal, focus trap,
 * foco inicial no primeiro elemento focável, fecha por ESC e clique no overlay,
 * restaura body.style.overflow ao valor anterior.
 */
import React, { useEffect, useRef } from 'react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  variant?: 'default' | 'danger';
  labelledById?: string;
  describedById?: string;
  closeOnOverlayClick?: boolean;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  );
}

const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  variant = 'default',
  labelledById,
  describedById,
  closeOnOverlayClick = true,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousOverflowRef = useRef<string>('');
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const headingId = React.useId();
  const bodyId = React.useId();
  const resolvedLabelId = labelledById ?? headingId;
  const resolvedDescId = describedById ?? bodyId;

  // Scroll lock + restore
  useEffect(() => {
    if (!isOpen) return;
    previousActiveRef.current = document.activeElement as HTMLElement | null;
    previousOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflowRef.current;
      // restore focus to trigger element
      if (previousActiveRef.current && previousActiveRef.current.focus) {
        previousActiveRef.current.focus();
      }
    };
  }, [isOpen]);

  // Focus first focusable element inside dialog
  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = getFocusableElements(dialog);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        dialog.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  // ESC handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Focus trap
  const handleTrapKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusables = getFocusableElements(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (active === first) {
        event.preventDefault();
        last.focus();
      }
    } else {
      if (active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  if (!isOpen) return null;

  const handleOverlayClick = (event: React.MouseEvent) => {
    if (closeOnOverlayClick && event.target === overlayRef.current) {
      onClose();
    }
  };

  return (
    <div
      ref={overlayRef}
      onClick={handleOverlayClick}
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/70 p-4 backdrop-blur-sm"
      aria-hidden={false}
    >
      <div
        ref={dialogRef}
        role={variant === 'danger' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={resolvedLabelId}
        aria-describedby={resolvedDescId}
        tabIndex={-1}
        onKeyDown={handleTrapKeyDown}
        className="surface-panel max-h-[90vh] w-full max-w-lg overflow-y-auto p-0 outline-none"
      >
        <div className="border-b border-white/[0.07] px-6 py-5">
          <h2 id={resolvedLabelId} className="text-lg font-semibold text-white">
            {title}
          </h2>
        </div>
        <div id={resolvedDescId} className="px-6 py-5">
          {children}
        </div>
      </div>
    </div>
  );
};

export default Modal;
