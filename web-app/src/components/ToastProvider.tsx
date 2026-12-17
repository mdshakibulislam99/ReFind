"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useState,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

type ToastKind = "success" | "info" | "error";

interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
}

interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, message, kind }]);
      setTimeout(() => {
        dismiss(id);
      }, 3200);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 right-4 z-[70] flex max-w-sm flex-col gap-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md transition ${
                t.kind === "success"
                  ? "border-[#0F766E]/25 bg-white text-[#18181B] dark:border-teal-800 dark:bg-[#151A1A] dark:text-zinc-100"
                  : t.kind === "error"
                    ? "border-[#C2410C]/30 bg-[#FFF1EB] text-[#9A3412] dark:border-orange-900/60 dark:bg-[#2E160B] dark:text-orange-200"
                    : "border-[#E4E1D8] bg-white text-[#18181B] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100"
              }`}
            >
              {t.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
              ) : t.kind === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-[#C2410C] dark:text-orange-400" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
              )}
              <span className="flex-1">{t.message}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => dismiss(t.id)}
                className="rounded p-0.5 text-[#71717A] hover:text-[#18181B] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: () => {},
    };
  }
  return ctx;
}
