import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "./http.ts";

export type RateLimitedAction =
  | "index-report"
  | "search-photo"
  | "verify-photo"
  | "browse-reports";

export async function enforceRateLimit(
  admin: SupabaseClient,
  userId: string,
  action: RateLimitedAction,
): Promise<Response | null> {
  const { data, error } = await admin.rpc("consume_edge_api_rate_limit", {
    p_user_id: userId,
    p_action: action,
  });
  if (error) {
    throw new Error("Could not verify the account's request limit.");
  }
  if (data === true) return null;

  return new Response(
    JSON.stringify({ error: "Hourly request limit reached. Try again later." }),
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
