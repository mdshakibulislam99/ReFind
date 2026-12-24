export const isAndroidApp = import.meta.env?.MODE === "android";

export function getAuthRedirectUrl(): string | undefined {
  if (isAndroidApp) return "com.refind.recovery://auth/callback";
  return typeof window !== "undefined" ? window.location.origin : undefined;
}
