import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface AuthenticatedRequest {
  admin: SupabaseClient;
  userId: string;
}

export function createAdminClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase function secrets are not configured.");
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function authenticate(
  request: Request,
): Promise<AuthenticatedRequest> {
  const authorization = request.headers.get("Authorization");
  if (!authorization) throw new Error("Authentication is required.");

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    throw new Error("Supabase function secrets are not configured.");
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await caller.auth.getUser();
  if (error || !data.user) throw new Error("Authentication is invalid.");
  if (data.user.is_anonymous) {
    throw new Error("A registered account is required.");
  }

  return {
    userId: data.user.id,
    admin: createAdminClient(),
  };
}

export function isUnauthorizedError(error: unknown): error is Error {
  return error instanceof Error &&
    (error.message === "Authentication is required." ||
    error.message === "Authentication is invalid." ||
    error.message === "A registered account is required.");
}
