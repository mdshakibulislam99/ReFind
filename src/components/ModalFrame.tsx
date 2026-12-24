import React, { useEffect } from "react";

interface ModalFrameProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  maxWidthClassName?: string;
  roundedClassName?: string;
  children: React.ReactNode;
}

export function ModalFrame({
  open,
  onClose,
  ariaLabel,
  maxWidthClassName = "max-w-lg",
  roundedClassName = "rounded-2xl",
  children,
}: ModalFrameProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-3 backdrop-blur-xs android:backdrop-blur-none sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className={`w-full ${maxWidthClassName} max-h-[92vh] overflow-hidden ${roundedClassName} border border-[#E4E1D8] bg-white shadow-2xl dark:border-[#272F2F] dark:bg-[#151A1A]`}
      >
        {children}
      </div>
    </div>
  );
}
