import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY")!;
if (!url || !anonKey || !serviceKey) throw new Error("Supabase function secrets are not configured.");
const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

// verify_jwt is OFF for this function (vendor API keys are not JWTs), so every session-authenticated action
// is verified here with an explicit Supabase Auth round trip: auth.getUser(token) validates signature, expiry and revocation.
const handle = createHandler({
  adminDb,
  getUser: (token) => {
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    return authClient.auth.getUser(token);
  },
});

Deno.serve(handle);
