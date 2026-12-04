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
async function vendorFor(userId: string, requireActive = true) {
  const { data, error } = await adminDb.from("vendor_profiles").select("user_id,business_name,account_status").eq("user_id", userId).maybeSingle();
  if (error || !data) throw new Error("A RABTA Vendor profile is required.");
  if (data.account_status === "suspended") throw new Error("Your Vendor account is suspended. Contact RABTA support.");
  if (requireActive && data.account_status !== "active") throw new Error("Your Vendor account must be approved and active before managing API access.");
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
      if (path.endsWith("/v1/account")) return json({ vendor_user_id: credential.vendor_user_id, currency: "KWD", billing_mode: "checkout_based_pending", order_intake_enabled: false });
      return fail("API order intake is not enabled until server-side route verification, verified e-commerce checkout billing, idempotency and signed webhook processing are deployed.", 503, "ORDER_INTAKE_NOT_ENABLED");
    }

    const { user } = await signedIn(req);
    if (action.startsWith("vendor_")) {
      // Pending vendors may submit an access request for Admin review.
      // Credential generation, webhooks and other API management remain active-vendor-only.
      await vendorFor(user.id, !["vendor_request_access", "vendor_summary"].includes(action));
      if (action === "vendor_request_access") {
        const existing = await vendorAccount(user.id);
        if (existing) return json({ account: existing });
        const { data, error } = await adminDb.from("vendor_api_accounts").insert({ vendor_user_id: user.id, status: "pending" }).select("*").single();
        if (error) throw error;
        return json({ account: data });
      }
      const account = await vendorAccount(user.id);
      if (action === "vendor_summary" && !account) return json({ account: null, credentials: [], webhooks: [], order_intake_enabled: false, billing_mode: "checkout_based_pending" });
      if (!account) throw new Error("Request API access before managing your integration.");
      if (action === "vendor_summary") {
        const [credentials, webhooks] = await Promise.all([
          adminDb.from("vendor_api_credentials").select("id,label,key_prefix,status,last_used_at,expires_at,created_at").eq("vendor_user_id", user.id).order("created_at", { ascending: false }),
          adminDb.from("vendor_api_webhooks").select("id,endpoint_url,subscribed_events,status,created_at").eq("vendor_user_id", user.id).order("created_at", { ascending: false }),
        ]);
        for (const result of [credentials, webhooks]) if (result.error) throw result.error;
        return json({ account: { status: account.status, billing_mode: "checkout_based_pending", created_at: account.created_at }, global_enabled: await apiGloballyEnabled(), credentials: credentials.data, webhooks: webhooks.data, order_intake_enabled: false });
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
        return fail("Upfront API wallet top-ups are not supported. RABTA will configure checkout-based billing before API order intake is activated.", 409, "TOP_UP_DISABLED");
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
        const { data: accounts, error: accountsError } = await adminDb.from("vendor_api_accounts").select("vendor_user_id,status,billing_mode,approved_by,approved_at,created_at").order("created_at", { ascending: false });
        if (accountsError) throw accountsError;
        const ids = [...new Set((accounts ?? []).map(x => x.vendor_user_id))];
        const vendors = ids.length ? await adminDb.from("vendor_profiles").select("user_id,business_name,vendor_number,account_status").in("user_id", ids) : { data: [], error: null };
        if (vendors.error) throw vendors.error;
        return json({ accounts: accounts??[], vendors: vendors.data, order_intake_enabled: false, billing_mode: "checkout_based_pending" });
      }
      if (action === "admin_set_status") {
        await adminFor(user.id, "vendors.manage");
        const vendorId = String(body.vendor_user_id ?? ""), status = String(body.status ?? "");
        if (!["active","suspended","revoked"].includes(status)) throw new Error("Invalid API account status.");
        const current = await adminDb.from("vendor_api_accounts").select("status").eq("vendor_user_id", vendorId).maybeSingle();
        if (current.error || !current.data) throw new Error("This vendor has no API application.");
        // Lifecycle (mirrored in src/vendorApiStatus.ts): pending->active|revoked, active->suspended|revoked,
        // suspended->active|revoked, revoked->nothing (permanent).
        const allowed: Record<string, string[]> = { pending: ["active","revoked"], active: ["suspended","revoked"], suspended: ["active","revoked"], revoked: [] };
        if (!(allowed[current.data.status] ?? []).includes(status)) throw new Error(`An API integration that is ${current.data.status} cannot be changed to ${status}.`);
        if (status === "active") await vendorFor(vendorId);
        const reason = String(body.reason ?? "").trim().slice(0, 300);
        const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
        if (status === "active") { patch.approved_by = user.id; patch.approved_at = new Date().toISOString(); patch.suspended_at = null; patch.suspension_reason = null; }
        if (status === "suspended") { patch.suspended_at = new Date().toISOString(); patch.suspension_reason = reason || "Suspended by Admin"; }
        const { data, error } = await adminDb.from("vendor_api_accounts").update(patch).eq("vendor_user_id", vendorId).eq("status", current.data.status).select("vendor_user_id,status").single();
        if (error) throw new Error("The API status was not changed: " + error.message);
        const problems: string[] = [];
        if (status !== "active") {
          const revoked = await adminDb.from("vendor_api_credentials").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("vendor_user_id", vendorId).eq("status", "active");
          if (revoked.error) problems.push("active keys could not be revoked");
        }
        const copy: Record<string, [string, string]> = {
          active: ["Your API access is approved", "RABTA approved your API integration. You can now create credentials."],
          suspended: ["Your API access is suspended", reason || "RABTA suspended your API integration. Active keys were revoked."],
          revoked: ["Your API access was revoked", reason || "RABTA revoked your API integration. This cannot be reversed."],
        };
        const note = await adminDb.from("notifications").insert({ user_id: vendorId, kind: "vendor_api_status", title: copy[status][0], body: copy[status][1], link_section: "api", data: { status } });
        if (note.error) problems.push("the vendor notification could not be created");
        const audited = await adminDb.from("admin_audit_log").insert({ actor_id: user.id, action: "vendor_api.account_status_changed", target_type: "vendor_api", target_id: vendorId, details: { from: current.data.status, status, reason: reason || null } });
        if (audited.error) problems.push("the audit entry could not be written");
        if (problems.length) return fail(`The API status is now ${status}, but ${problems.join(" and ")}. Check the account and retry the missing step.`, 500, "PARTIAL_FAILURE");
        return json({ account: data, notified: true });
      }
      if (action === "admin_review_topup") {
        return fail("Upfront API wallet top-ups are disabled. API billing will use the verified e-commerce checkout flow.", 409, "TOP_UP_DISABLED");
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
