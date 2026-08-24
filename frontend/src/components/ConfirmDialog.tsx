/** Confirm Dialog — sobre o Modal da Fase A. */
import React from 'react';

import Modal from './ui/Modal';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: 'danger' | 'primary';
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onCancel,
  variant = 'danger',
}) => {
  const messageId = React.useId();
  return (
  <Modal isOpen={isOpen} onClose={onCancel} title={title} variant={variant === 'danger' ? 'danger' : 'default'} describedById={messageId}>
    <p id={messageId} className="text-sm leading-6 text-gray-300">{message}</p>
    <div className="mt-6 flex gap-3">
      <button type="button" onClick={onCancel} className="btn btn-secondary flex-1">
        {cancelText}
      </button>
      <button
        type="button"
        onClick={onConfirm}
        className={`btn flex-1 ${variant === 'danger' ? 'bg-red-600 text-white hover:bg-red-500' : 'btn-primary'}`}
      >
        {confirmText}
      </button>
    </div>
  </Modal>
  );
};

export default ConfirmDialog;
