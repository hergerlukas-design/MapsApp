import { useEffect, useRef } from 'react';

/** Native modal dialog: focus trap, Escape and inert background come from the browser. */
const Dialog = ({ label, onClose, className = '', children }) => {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`enter ${className}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
};

export default Dialog;
