// Service-role Supabase client for Edge Functions. Never expose to the browser.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";

export function createServiceRoleClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function supabaseUrl(): string {
  return Deno.env.get("SUPABASE_URL") ?? "";
}

export function supabaseAnonKey(): string {
  return Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_ANON_PUBLIC_KEY") ?? "";
}

export function supabaseServiceRoleKey(): string {
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
