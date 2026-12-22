import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

type ModalProps = {
  title: string;
  /** Without it the window has no close button and only its own buttons end it. */
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
  /** Ignore Esc and clicks on the backdrop; only the buttons close it. */
  locked?: boolean;
  /** Only the window, with this class: the content draws its own heading and margins. */
  bare?: string;
};

/** Native <dialog> shown as a modal while mounted. */
export function Modal({ title, onClose, children, wide, locked: lockedProp, bare }: ModalProps) {
  const locked = lockedProp || !onClose;
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    let mounted = true;
    // Chrome closes a dialog on a repeated Esc even when cancel is prevented;
    // a locked dialog reopens itself.
    const reopen = () => mounted && locked && !dialog.open && dialog.showModal();
    dialog.addEventListener('close', reopen);
    if (!dialog.open) dialog.showModal();
    // showModal() focuses the close button; start in the first field (or a marked button) instead.
    dialog.querySelector<HTMLElement>('[data-autofocus], form input:not([type=file]), form textarea')?.focus();
    return () => {
      mounted = false;
      dialog.removeEventListener('close', reopen);
      dialog.close();
    };
  }, [locked]);

  return (
    <dialog
      ref={ref}
      className={bare ? `dialog ${bare}` : 'dialog'}
      aria-label={title}
      style={wide ? { width: 'min(760px, calc(100vw - 32px))' } : undefined}
      onKeyDown={(e) => {
        // Keys from a dialog opened on top of this one are that dialog's business.
        if ((e.target as Element).closest('dialog') !== ref.current) return;
        // Handling Esc here stops the browser from starting a cancel at all.
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!locked) onClose?.();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) onClose?.();
      }}
      onClick={(e) => {
        if (!locked && e.target === ref.current) onClose?.();
      }}
    >
      {bare ? children : (
        <div className="dialog-body">
          <div className="dialog-head">
            <h2>{title}</h2>
            {onClose && (
              <button className="icon-btn" aria-label="Fechar" onClick={onClose}>
                <Icon name="close" />
              </button>
            )}
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
