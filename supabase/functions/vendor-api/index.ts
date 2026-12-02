import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (message: string, status = 400, code = "REQUEST_FAILED") =>
  json({ error: { code, message } }, status);

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY")!;
if (!url || !anonKey || !serviceKey) throw new Error("Supabase function secrets are not configured.");
const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "rabta_live_" + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function safeWebhook(raw: string): boolean {
  try {
    const u = new URL(raw), host = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password || !host || host === "localhost" || host.endsWith(".local")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    return true;
  } catch { return false; }
}
async function signedIn(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Sign in is required.");
  const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) throw new Error("Your session is invalid or expired.");
  return { user: data.user };
}
async function vendorFor(userId: string) {
  const { data, error } = await adminDb.from("vendor_profiles").select("user_id,business_name,account_status").eq("user_id", userId).maybeSingle();
  if (error || !data) throw new Error("An active RABTA Vendor profile is required.");
  if (data.account_status !== "active") throw new Error("Your Vendor account must be approved and active before API access.");
  return data;
}
async function adminFor(userId: string, required: string) {
  const { data: staff, error } = await adminDb.from("admin_staff").select("user_id,role_key,full_name,is_active").eq("user_id", userId).maybeSingle();
  if (error || !staff?.is_active) throw new Error("Active Admin access is required.");
  const { data: role, error: roleError } = await adminDb.from("admin_roles").select("permissions").eq("role_key", staff.role_key).single();
  if (roleError) throw new Error("Admin permissions could not be verified.");
  const permissions = (role?.permissions ?? []) as string[];
  if (!permissions.includes("*") && !permissions.includes(required)) throw new Error("Your Admin role does not have permission for this action.");
  return staff;
}
async function adminForAny(userId: string, required: string[]) {
  const { data: staff, error } = await adminDb.from("admin_staff").select("user_id,role_key,full_name,is_active").eq("user_id", userId).maybeSingle();
  if (error || !staff?.is_active) throw new Error("Active Admin access is required.");
  const { data: role, error: roleError } = await adminDb.from("admin_roles").select("permissions").eq("role_key", staff.role_key).single();
  if (roleError) throw new Error("Admin permissions could not be verified.");
  const permissions = (role?.permissions ?? []) as string[];
  if (!permissions.includes("*") && !required.some(p => permissions.includes(p))) throw new Error("Your Admin role does not have permission for this action.");
  return staff;
}
async function audit(actorId: string, action: string, targetId: string, details: Record<string, unknown>) {
  const { error } = await adminDb.from("admin_audit_log").insert({ actor_id: actorId, action, target_type: "vendor_api", target_id: targetId, details });
  if (error) throw new Error("The action could not be audited; no change was made.");
}
async function vendorAccount(userId: string) {
  const { data, error } = await adminDb.from("vendor_api_accounts").select("*").eq("vendor_user_id", userId).maybeSingle();
  if (error) throw error;
  return data;
}
async function apiGloballyEnabled() {
  const { data, error } = await adminDb.from("platform_settings").select("setting_value").eq("setting_key", "vendor_api_global_enabled").maybeSingle();
  if (error) throw error;
  return Number(data?.setting_value ?? 0) === 1;
}
async function apiCredential(req: Request) {
  if (!await apiGloballyEnabled()) throw new Error("RABTA Vendor API access is temporarily disabled by the Platform Owner.");
  const raw = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!raw.startsWith("rabta_live_")) throw new Error("A valid RABTA vendor API key is required.");
  const { data: credential, error } = await adminDb.from("vendor_api_credentials").select("id,vendor_user_id,status,expires_at").eq("key_hash", await sha256(raw)).maybeSingle();
  if (error || !credential || credential.status !== "active" || (credential.expires_at && new Date(credential.expires_at) <= new Date())) throw new Error("The API credential is invalid, expired or revoked.");
  const account = await vendorAccount(credential.vendor_user_id);
  if (!account || account.status !== "active") throw new Error("The vendor API integration is not active.");
  await vendorFor(credential.vendor_user_id);
  await adminDb.from("vendor_api_credentials").update({ last_used_at: new Date().toISOString() }).eq("id", credential.id);
  return { credential, account };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST" && req.method !== "GET") return fail("Method not allowed.", 405);
  const path = new URL(req.url).pathname.replace(/\/$/, "");
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const action = String((body as Record<string, unknown>).action ?? "");
    if (path.endsWith("/v1/account") || path.endsWith("/v1/orders")) {
      const { credential, account } = await apiCredential(req);
      if (path.endsWith("/v1/account")) return json({ vendor_user_id: credential.vendor_user_id, available_balance: account.available_balance, reserved_balance: account.reserved_balance, currency: "KWD", billing_mode: "prepaid" });
      return fail("API order intake is not enabled until server-side route verification and atomic prepaid reservation are deployed.", 503, "ORDER_INTAKE_NOT_ENABLED");
    }

    const { user } = await signedIn(req);
    if (action.startsWith("vendor_")) {
      await vendorFor(user.id);
      if (action === "vendor_request_access") {
        const existing = await vendorAccount(user.id);
        if (existing) return json({ account: existing });
        const { data, error } = await adminDb.from("vendor_api_accounts").insert({ vendor_user_id: user.id, status: "pending" }).select("*").single();
        if (error) throw error;
        return json({ account: data });
      }
      const account = await vendorAccount(user.id);
      if (action === "vendor_summary" && !account) return json({ account: null, credentials: [], topups: [], ledger: [], webhooks: [] });
      if (!account) throw new Error("Request API access before managing your integration.");
      if (action === "vendor_summary") {
        const [credentials, topups, ledger, webhooks] = await Promise.all([
          adminDb.from("vendor_api_credentials").select("id,label,key_prefix,status,last_used_at,expires_at,created_at").eq("vendor_user_id", user.id).order("created_at", { ascending: false }),
          adminDb.from("vendor_api_topup_requests").select("id,amount,payment_reference,payment_method,status,submitted_at,reviewed_at,review_note").eq("vendor_user_id", user.id).order("submitted_at", { ascending: false }).limit(20),
          adminDb.from("vendor_api_ledger").select("id,entry_type,amount,balance_effect,available_balance_after,reserved_balance_after,description,created_at").eq("vendor_user_id", user.id).order("created_at", { ascending: false }).limit(30),
          adminDb.from("vendor_api_webhooks").select("id,endpoint_url,subscribed_events,status,created_at").eq("vendor_user_id", user.id).order("created_at", { ascending: false }),
        ]);
        for (const result of [credentials, topups, ledger, webhooks]) if (result.error) throw result.error;
        return json({ account, global_enabled: await apiGloballyEnabled(), credentials: credentials.data, topups: topups.data, ledger: ledger.data, webhooks: webhooks.data });
      }
      if (action === "vendor_issue_credential") {
        if (!await apiGloballyEnabled()) throw new Error("RABTA Vendor API access is not globally enabled.");
        if (account.status !== "active") throw new Error("API access must be approved before generating credentials.");
        const { count, error: countError } = await adminDb.from("vendor_api_credentials").select("id", { count: "exact", head: true }).eq("vendor_user_id", user.id).eq("status", "active");
        if (countError) throw countError;
        if ((count ?? 0) >= 3) throw new Error("You can have up to three active integration credentials.");
        const raw = randomKey(), label = String(body.label ?? "Store integration").trim().slice(0, 80) || "Store integration";
        const { data, error } = await adminDb.from("vendor_api_credentials").insert({ vendor_user_id: user.id, label, key_prefix: raw.slice(0, 18), key_hash: await sha256(raw) }).select("id,label,key_prefix,status,created_at").single();
        if (error) throw error;
        return json({ credential: data, secret: raw, warning: "Copy this key now. It will not be shown again." });
      }
      if (action === "vendor_revoke_credential") {
        const id = String(body.credential_id ?? "");
        const { data, error } = await adminDb.from("vendor_api_credentials").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", id).eq("vendor_user_id", user.id).eq("status", "active").select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Active credential not found.");
        return json({ success: true });
      }
      if (action === "vendor_submit_topup") {
        if (account.status !== "active") throw new Error("API access must be approved before submitting a top-up.");
        const amount = Number(body.amount), reference = String(body.payment_reference ?? "").trim();
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) throw new Error("Enter a valid top-up amount.");
        if (reference.length < 4 || reference.length > 120) throw new Error("Enter a valid payment reference.");
        const { data, error } = await adminDb.from("vendor_api_topup_requests").insert({ vendor_user_id: user.id, amount, payment_reference: reference, payment_method: String(body.payment_method ?? "manual_transfer").slice(0, 40) }).select("id,amount,payment_reference,status,submitted_at").single();
        if (error) throw error;
        return json({ topup: data, message: "Submitted for Finance verification. Your balance has not been credited." });
      }
      if (action === "vendor_save_webhook") {
        if (account.status !== "active") throw new Error("API access must be approved before configuring webhooks.");
        const endpoint = String(body.endpoint_url ?? "").trim();
        if (!safeWebhook(endpoint)) throw new Error("Use a public HTTPS webhook URL. Local/private network destinations are not allowed.");
        const allowed = new Set(["order.created","order.accepted","order.status_changed","order.picked_up","order.delivered","order.cancelled","order.return_started","order.returned","payment.required","payment.settled","return.exception"]);
        const events = Array.isArray(body.subscribed_events) ? body.subscribed_events.filter((x: unknown) => allowed.has(String(x))) : [];
        if (!events.length) throw new Error("Select at least one supported event.");
        const { data, error } = await adminDb.from("vendor_api_webhooks").insert({ vendor_user_id: user.id, endpoint_url: endpoint, subscribed_events: events, status: "pending" }).select("id,endpoint_url,subscribed_events,status").single();
        if (error) throw error;
        return json({ webhook: data, message: "Webhook saved and awaiting Admin review." });
      }
      throw new Error("Unknown vendor API action.");
    }

    if (action.startsWith("admin_")) {
      if (action === "admin_list") {
        await adminForAny(user.id, ["vendors.view","vendors.manage","finance.view","finance.manage"]);
        const [accounts, topups] = await Promise.all([
          adminDb.from("vendor_api_accounts").select("vendor_user_id,status,billing_mode,available_balance,reserved_balance,low_balance_threshold,approved_by,approved_at,created_at").order("created_at", { ascending: false }),
          adminDb.from("vendor_api_topup_requests").select("id,vendor_user_id,amount,payment_reference,payment_method,status,submitted_at,reviewed_at,review_note").order("submitted_at", { ascending: false }).limit(100),
        ]);
        if (accounts.error) throw accounts.error;
        if (topups.error) throw topups.error;
        const ids = [...new Set((accounts.data ?? []).map(x => x.vendor_user_id))];
        const vendors = ids.length ? await adminDb.from("vendor_profiles").select("user_id,business_name,vendor_number,account_status").in("user_id", ids) : { data: [], error: null };
        if (vendors.error) throw vendors.error;
        return json({ accounts: accounts.data, topups: topups.data, vendors: vendors.data });
      }
      if (action === "admin_set_status") {
        await adminFor(user.id, "vendors.manage");
        const vendorId = String(body.vendor_user_id ?? ""), status = String(body.status ?? "");
        if (!["active","suspended","revoked"].includes(status)) throw new Error("Invalid API account status.");
        if (status === "active") await vendorFor(vendorId);
        const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
        if (status === "active") { patch.approved_by = user.id; patch.approved_at = new Date().toISOString(); patch.suspended_at = null; patch.suspension_reason = null; }
        if (status === "suspended") { patch.suspended_at = new Date().toISOString(); patch.suspension_reason = String(body.reason ?? "Suspended by Admin").slice(0, 300); }
        const { data, error } = await adminDb.from("vendor_api_accounts").update(patch).eq("vendor_user_id", vendorId).select("vendor_user_id,status").single();
        if (error) throw error;
        if (status !== "active") await adminDb.from("vendor_api_credentials").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("vendor_user_id", vendorId).eq("status", "active");
        await audit(user.id, "vendor_api.account_status_changed", vendorId, { status, reason: body.reason ?? null });
        return json({ account: data });
      }
      if (action === "admin_review_topup") {
        await adminFor(user.id, "finance.manage");
        const id = String(body.topup_id ?? ""), decision = String(body.decision ?? "");
        if (!["confirmed","rejected"].includes(decision)) throw new Error("Invalid Finance decision.");
        const { data: current, error: readError } = await adminDb.from("vendor_api_topup_requests").select("*").eq("id", id).maybeSingle();
        if (readError || !current) throw new Error("Top-up request not found.");
        if (current.status !== "pending") throw new Error("This top-up has already been reviewed.");
        if (decision === "confirmed") {
          const { error } = await adminDb.rpc("rabta_api_confirm_topup", { p_topup_id: id, p_actor_id: user.id, p_note: String(body.note ?? "").slice(0, 500) });
          if (error) throw error;
        } else {
          const { error } = await adminDb.from("vendor_api_topup_requests").update({ status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: user.id, review_note: String(body.note ?? "").slice(0, 500) }).eq("id", id).eq("status", "pending");
          if (error) throw error;
        }
        await audit(user.id, "vendor_api.topup_reviewed", id, { decision, note: body.note ?? null, amount: current.amount, vendor_user_id: current.vendor_user_id });
        return json({ success: true });
      }
      throw new Error("Unknown Admin API action.");
    }
    return fail("Unknown API action or route.", 404, "NOT_FOUND");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected API error.";
    const status = /sign in|session|credential|permission|active RABTA|approved and active/i.test(message) ? 403 : 400;
    return fail(message, status);
  }
});
