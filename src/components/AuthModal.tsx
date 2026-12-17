import React, { useState } from "react";
import { Loader2, Lock, Mail, User, X } from "lucide-react";
import { ModalFrame } from "@/components/ModalFrame";
import { useRefind } from "@/context/RefindContext";
import { isSupabaseConfigured } from "@/lib/supabase";

export function AuthModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    pendingRecoveryModal,
    setPendingRecoveryModal,
    signIn,
    signUp,
    sendPasswordReset,
    updatePassword,
  } = useRefind();

  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (pendingRecoveryModal) {
    return (
      <ModalFrame
        open={pendingRecoveryModal}
        onClose={() => setPendingRecoveryModal(false)}
        ariaLabel="Set a new password"
        maxWidthClassName="max-w-md"
      >
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#18181B] dark:text-white">
              Set a new password
            </h2>
            <button
              type="button"
              aria-label="Close password recovery dialog"
              onClick={() => setPendingRecoveryModal(false)}
              className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              if (newPassword.length < 6) {
                setError("Password must be at least 6 characters.");
                return;
              }
              setBusy(true);
              try {
                await updatePassword(newPassword);
                setNewPassword("");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Update failed.");
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300">
                New password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3.5 py-2.5 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
              />
            </div>
            {error && (
              <p className="text-xs text-[#C2410C] dark:text-orange-400">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] py-2.5 text-sm font-semibold text-white hover:bg-[#0D5E57] disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Update Password
            </button>
          </form>
        </div>
      </ModalFrame>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === "signin") {
        await signIn(email, password);
      } else if (mode === "signup") {
        if (!name.trim()) {
          throw new Error("Please enter your display name.");
        }
        const res = await signUp(name, email, password);
        if (res.needsEmailConfirmation) {
          setNotice(
            "Account created! Check your email inbox to confirm your address before signing in.",
          );
          setMode("signin");
        }
      } else {
        await sendPasswordReset(email);
        setNotice("Password reset link sent. Check your email inbox.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      open={authModalOpen}
      onClose={() => setAuthModalOpen(false)}
      ariaLabel="Account authentication"
      maxWidthClassName="max-w-md"
    >
      <div className="p-6">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold text-[#18181B] dark:text-white">
              {mode === "signin"
                ? "Sign in to ReFind"
                : mode === "signup"
                  ? "Create your account"
                  : "Reset password"}
            </h2>
            <p className="mt-1 text-xs text-[#71717A] dark:text-zinc-400">
              {mode === "forgot"
                ? "We'll email you a recovery link."
                : isSupabaseConfigured
                  ? "Post lost/found items, run AI photo searches, and verify claims securely."
                  : "Local workspace mode — accounts are saved in this browser."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={() => setAuthModalOpen(false)}
            className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300">
                Full name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Chen"
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-3 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300">
              Email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-3 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
              />
            </div>
          </div>

          {mode !== "forgot" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-3 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3 py-2 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1] px-3 py-2 text-xs text-[#0F766E] dark:border-teal-900/50 dark:bg-[#0B2E2B] dark:text-teal-300">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] py-2.5 text-sm font-semibold text-white hover:bg-[#0D5E57] disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signin"
              ? "Sign In"
              : mode === "signup"
                ? "Create Account"
                : "Send Recovery Link"}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-[#71717A] dark:text-zinc-400">
          {mode === "signin" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setNotice(null);
                }}
                className="font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
              >
                Need an account? Sign up
              </button>
              {isSupabaseConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("forgot");
                    setError(null);
                    setNotice(null);
                  }}
                  className="hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError(null);
                setNotice(null);
              }}
              className="font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
            >
              Back to sign in
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}
