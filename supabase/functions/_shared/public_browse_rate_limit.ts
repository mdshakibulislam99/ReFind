import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, HttpError } from "./http.ts";

export async function enforcePublicBrowseRateLimit(
  request: Request,
  admin: SupabaseClient,
): Promise<Response | null> {
  const clientAddress = readClientAddress(request);
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceRoleKey) {
    throw new Error("Supabase function secrets are not configured.");
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(serviceRoleKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(clientAddress),
    ),
  );
  const addressHash = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

  const { data, error } = await admin.rpc(
    "consume_guest_browse_rate_limit",
    { p_ip_hash: addressHash },
  );
  if (error) {
    throw new Error("Could not verify the guest request limit.");
  }
  if (data === true) return null;

  return new Response(
    JSON.stringify({ error: "Browsing limit reached. Try again later." }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Retry-After": "3600",
      },
    },
  );
}

function readClientAddress(request: Request): string {
  const address = request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!address || address.length > 128) {
    throw new HttpError(503, "Guest browsing is temporarily unavailable.");
  }
  return address;
}
