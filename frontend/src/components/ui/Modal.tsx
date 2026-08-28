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
import { createPortal } from 'react-dom';

const modalStack: string[] = [];
let originalBodyOverflow: string | null = null;
let originalRootInert: boolean | null = null;

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  variant?: 'default' | 'danger';
  labelledById?: string;
  describedById?: string | null;
  closeOnOverlayClick?: boolean;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((element) => (
    !element.hidden
    && element.getAttribute('aria-hidden') !== 'true'
    && !element.closest('[inert]')
    && window.getComputedStyle(element).display !== 'none'
    && window.getComputedStyle(element).visibility !== 'hidden'
  ));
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
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const modalId = React.useId();
  const headingId = React.useId();
  const resolvedLabelId = labelledById ?? headingId;
  const resolvedDescId = describedById ?? undefined;

  // Scroll lock + restore
  useEffect(() => {
    if (!isOpen) return;
    previousActiveRef.current = document.activeElement as HTMLElement | null;
    if (modalStack.length === 0) {
      originalBodyOverflow = document.body.style.overflow;
      const appRoot = document.getElementById('root');
      originalRootInert = appRoot?.inert ?? false;
      if (appRoot) appRoot.inert = true;
    }
    modalStack.push(modalId);
    document.body.style.overflow = 'hidden';

    return () => {
      const stackIndex = modalStack.lastIndexOf(modalId);
      if (stackIndex >= 0) modalStack.splice(stackIndex, 1);
      if (modalStack.length === 0) {
        document.body.style.overflow = originalBodyOverflow ?? '';
        originalBodyOverflow = null;
        const appRoot = document.getElementById('root');
        if (appRoot) appRoot.inert = originalRootInert ?? false;
        originalRootInert = null;
      }
      const restoreTarget = previousActiveRef.current;
      const containingModalId = restoreTarget
        ?.closest<HTMLElement>('[data-modal-id]')
        ?.dataset.modalId;
      const activeModalId = modalStack[modalStack.length - 1];
      if (
        restoreTarget?.isConnected
        && (modalStack.length === 0 || containingModalId === activeModalId)
      ) {
        restoreTarget.focus();
      }
    };
  }, [isOpen, modalId]);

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
        if (modalStack[modalStack.length - 1] !== modalId) return;
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, modalId, onClose]);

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
    if (
      closeOnOverlayClick
      && event.target === overlayRef.current
      && modalStack[modalStack.length - 1] === modalId
    ) {
      onClose();
    }
  };

  return createPortal(
    <div
      ref={overlayRef}
      data-modal-id={modalId}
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
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-6 py-5">
          <h2 id={resolvedLabelId} className="text-lg font-semibold text-white">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-gray-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
            aria-label="Fechar"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="px-6 py-5">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default Modal;
