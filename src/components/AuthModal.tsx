import React, { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, Lock, Mail, User, X } from "lucide-react";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { isSupabaseConfigured } from "@/lib/supabase";

export function AuthModal() {
  const {
    user,
    authModalOpen,
    authModalMode,
    authRedirectError,
    setAuthModalOpen,
    clearAuthRedirectError,
    pendingRecoveryModal,
    setPendingRecoveryModal,
    signIn,
    signUp,
    resendConfirmationEmail,
    sendPasswordReset,
    resetLocalPassword,
    updatePassword,
  } = useRefind();

  const { showToast } = useToast();

  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(authModalMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (authModalOpen && !user.isGuest) {
      setAuthModalOpen(false);
    }
  }, [authModalOpen, setAuthModalOpen, user.isGuest]);

  useEffect(() => {
    if (authModalOpen) {
      setMode(authModalMode);
      setError(null);
      setNotice(null);
    } else {
      setPassword("");
      setConfirmPassword("");
      setShowPassword(false);
      setShowConfirmPassword(false);
      setConfirmationEmail(null);
      setError(null);
      setNotice(null);
    }
  }, [authModalOpen, authModalMode]);

  useEffect(() => {
    if (!pendingRecoveryModal) {
      setNewPassword("");
      setConfirmNewPassword("");
      setShowRecoveryPassword(false);
      setError(null);
    }
  }, [pendingRecoveryModal]);

  function switchMode(nextMode: "signin" | "signup" | "forgot") {
    setMode(nextMode);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError(null);
    setNotice(null);
    if (nextMode !== "signin") {
      setConfirmationEmail(null);
    }
    if (authRedirectError) {
      clearAuthRedirectError();
    }
  }

  function handleCloseModal() {
    if (authRedirectError) {
      clearAuthRedirectError();
    }
    setAuthModalOpen(false);
  }

  if (pendingRecoveryModal) {
    return (
      <ModalFrame
        open={pendingRecoveryModal}
        onClose={() => setPendingRecoveryModal(false)}
        ariaLabel="Set a new password"
        maxWidthClassName="max-w-md"
      >
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#18181B] dark:text-white">
                Set a new password
              </h2>
              <p className="mt-1 text-xs text-[#71717A] dark:text-zinc-400">
                Choose a new password with at least 6 characters for your ReFind
                account.
              </p>
            </div>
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
              if (newPassword !== confirmNewPassword) {
                setError("Passwords do not match.");
                return;
              }
              setBusy(true);
              try {
                await updatePassword(newPassword);
                setNewPassword("");
                setConfirmNewPassword("");
                showToast("Password updated successfully", "success");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Update failed.");
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label
                htmlFor="recovery-new-password"
                className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300"
              >
                New password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  id="recovery-new-password"
                  type={showRecoveryPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-10 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowRecoveryPassword((v) => !v)}
                  aria-label={
                    showRecoveryPassword ? "Hide password" : "Show password"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#71717A] hover:text-[#18181B] dark:hover:text-white"
                >
                  {showRecoveryPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            <div>
              <label
                htmlFor="recovery-confirm-password"
                className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300"
              >
                Confirm new password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  id="recovery-confirm-password"
                  type={showRecoveryPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-3 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
              </div>
            </div>
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3 py-2 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200"
              >
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] py-2.5 text-sm font-semibold text-white hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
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
    if (authRedirectError) {
      clearAuthRedirectError();
    }
    setBusy(true);
    try {
      if (mode === "signin") {
        await signIn(email, password);
        showToast("Signed in to ReFind", "success");
      } else if (mode === "signup") {
        if (!name.trim()) {
          throw new Error("Please enter your display name.");
        }
        if (password.length < 6) {
          throw new Error("Password must be at least 6 characters.");
        }
        if (password !== confirmPassword) {
          throw new Error("Passwords do not match.");
        }
        const normalized = email.trim().toLowerCase();
        const res = await signUp(name, normalized, password);
        if (res.needsEmailConfirmation) {
          setConfirmationEmail(normalized);
          setPassword("");
          setConfirmPassword("");
          setMode("signin");
          setNotice(
            "Account created! Check your email inbox to confirm your address before signing in.",
          );
        } else {
          showToast("Account created! Welcome to ReFind.", "success");
        }
      } else if (isSupabaseConfigured) {
        await sendPasswordReset(email);
        setNotice("Password reset link sent. Check your email inbox.");
      } else {
        if (password.length < 6) {
          throw new Error("New password must be at least 6 characters.");
        }
        if (password !== confirmPassword) {
          throw new Error("Passwords do not match.");
        }
        await resetLocalPassword(email, password);
        setPassword("");
        setConfirmPassword("");
        setMode("signin");
        setNotice(
          "Password reset! You can now sign in with your new password.",
        );
        showToast("Password reset successfully", "success");
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Authentication failed.";
      setError(msg);
      if (msg.toLowerCase().includes("confirm your email")) {
        const normalized = email.trim().toLowerCase();
        if (normalized) {
          setConfirmationEmail(normalized);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResendConfirmation() {
    const targetEmail = (confirmationEmail || email).trim().toLowerCase();
    if (!targetEmail || resending) return;
    setError(null);
    setResending(true);
    try {
      await resendConfirmationEmail(targetEmail);
      setNotice(
        `Confirmation link resent to ${targetEmail}. Check your inbox and spam folder.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not resend confirmation email.",
      );
    } finally {
      setResending(false);
    }
  }

  const displayError = error ?? authRedirectError;

  return (
    <ModalFrame
      open={authModalOpen}
      onClose={handleCloseModal}
      ariaLabel="Account authentication"
      maxWidthClassName="max-w-md"
    >
      <div className="p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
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
                ? isSupabaseConfigured
                  ? "Enter your account email and we'll send you a recovery link."
                  : "Local workspace mode — enter your account email to set a new password."
                : isSupabaseConfigured
                  ? "Post lost/found items, run AI photo searches, and verify claims securely."
                  : "Local workspace mode — accounts are saved in this browser."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={handleCloseModal}
            className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode !== "forgot" && (
          <div
            role="tablist"
            aria-label="Account mode"
            className="mb-4 grid grid-cols-2 rounded-xl border border-[#E4E1D8] bg-[#F5F4F0] p-1 dark:border-[#272F2F] dark:bg-[#111616]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signin"}
              onClick={() => switchMode("signin")}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === "signin"
                  ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1E2626] dark:text-white"
                  : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => switchMode("signup")}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === "signup"
                  ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1E2626] dark:text-white"
                  : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <div>
              <label
                htmlFor="auth-full-name"
                className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300"
              >
                Full name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  id="auth-full-name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Chen"
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-3 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300"
            >
              Email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-3 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
              />
            </div>
          </div>

          {(mode !== "forgot" || !isSupabaseConfigured) && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#52525B] dark:text-zinc-300"
                >
                  {mode === "forgot" ? "New password" : "Password"}
                </label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    mode === "signin" ? "current-password" : "new-password"
                  }
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === "signin" ? "••••••••" : "At least 6 characters"
                  }
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-10 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#71717A] hover:text-[#18181B] dark:hover:text-white"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {(mode === "signup" ||
            (mode === "forgot" && !isSupabaseConfigured)) && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="mb-1 block text-xs font-medium text-[#52525B] dark:text-zinc-300"
              >
                {mode === "forgot"
                  ? "Confirm new password"
                  : "Confirm password"}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] py-2.5 pl-9 pr-10 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={
                    showConfirmPassword
                      ? "Hide confirm password"
                      : "Show confirm password"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#71717A] hover:text-[#18181B] dark:hover:text-white"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {displayError && (
            <div
              role="alert"
              className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3 py-2 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200"
            >
              {displayError}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1] px-3 py-2 text-xs text-[#0F766E] dark:border-teal-900/50 dark:bg-[#0B2E2B] dark:text-teal-300"
            >
              {notice}
            </div>
          )}

          {isSupabaseConfigured && confirmationEmail && mode === "signin" && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3 py-2 text-xs dark:border-[#272F2F] dark:bg-[#0E1111]">
              <span className="text-[#52525B] dark:text-zinc-400">
                Didn&apos;t get the email?
              </span>
              <button
                type="button"
                disabled={resending}
                onClick={() => void handleResendConfirmation()}
                className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline disabled:opacity-50 dark:text-teal-400"
              >
                {resending && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>Resend confirmation</span>
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] py-2.5 text-sm font-semibold text-white hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signin"
              ? "Sign In"
              : mode === "signup"
                ? "Create Account"
                : isSupabaseConfigured
                  ? "Send Recovery Link"
                  : "Reset Password"}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-[#71717A] dark:text-zinc-400">
          {mode === "signin" ? (
            <button
              type="button"
              onClick={() => switchMode("signup")}
              className="font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
            >
              Need an account? Create one
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
            >
              {mode === "signup"
                ? "Already have an account? Sign in"
                : "Back to sign in"}
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}
