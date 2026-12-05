// rider-push-dispatch: sends Expo push notifications for orders that became dispatchable (payment confirmed).
// NOT DEPLOYED. Invoked by a database webhook / scheduled call (requires pg_net, pending approval) or manually.
//
// Required secrets (set by the project owner, never in source):
//   RIDER_PUSH_DISPATCH_SECRET  shared secret sent in the x-rabta-dispatch-secret header (fail closed when unset)
//   EXPO_ACCESS_TOKEN           optional; required only if "Enhanced Security for Push Notifications" is enabled in Expo
// Provided automatically by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Deploy with verify_jwt disabled (the caller authenticates with the shared secret, not a user JWT).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { chunk, classifyReceipt, classifyTicket, outcomeForOutbox, planDispatch, safeEqual, type ClaimRow, type Ticket } from './lib.ts';

const EXPO_SEND = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function expoHeaders(): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const token = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const secret = Deno.env.get('RIDER_PUSH_DISPATCH_SECRET');
  if (!secret) return json(500, { error: 'not configured' });
  if (!safeEqual(req.headers.get('x-rabta-dispatch-secret') ?? '', secret)) return json(401, { error: 'unauthorized' });

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json(500, { error: 'not configured' });
  const db = createClient(url, key, { auth: { persistSession: false } });

  const stats = { claimed: 0, sent: 0, invalid: 0, errors: 0, receipts: 0 };
  try {
    const { data, error } = await db.rpc('rider_push_claim', { p_limit: 20 });
    if (error) throw error;
    const plan = planDispatch((data ?? []) as ClaimRow[]);
    stats.claimed = plan.outboxIds.length;

    const perOutbox = new Map<string, { sent: number; transient: number; devices: number }>();
    for (const id of plan.outboxIds) perOutbox.set(id, { sent: 0, transient: 0, devices: 0 });
    for (const bad of plan.badTokens) {
      await db.rpc('rider_push_record', { p_outbox: bad.outboxId, p_device: bad.deviceId, p_ticket: null, p_status: 'invalid_token', p_error: 'malformed token' });
      stats.invalid++;
    }

    for (const group of chunk(plan.targets, 100)) {
      let tickets: Ticket[] | null = null;
      let transportError = '';
      try {
        const res = await fetch(EXPO_SEND, { method: 'POST', headers: expoHeaders(), body: JSON.stringify(group.map(t => t.message)) });
        if (!res.ok) transportError = `Expo HTTP ${res.status}`;
        else tickets = ((await res.json()) as { data?: Ticket[] }).data ?? null;
      } catch (e) { transportError = e instanceof Error ? e.message : 'network error'; }

      for (let i = 0; i < group.length; i++) {
        const target = group[i];
        const acc = perOutbox.get(target.outboxId)!;
        acc.devices++;
        if (!tickets) {
          // Whole request failed: retry later (the outbox row goes back to pending, capped at 5 attempts in SQL).
          acc.transient++; stats.errors++;
          continue;
        }
        const outcome = classifyTicket(tickets[i]);
        if (outcome.kind === 'sent') {
          acc.sent++; stats.sent++;
          await db.rpc('rider_push_record', { p_outbox: target.outboxId, p_device: target.deviceId, p_ticket: outcome.ticketId, p_status: 'sent', p_error: null });
        } else if (outcome.kind === 'invalid_token') {
          stats.invalid++;
          await db.rpc('rider_push_record', { p_outbox: target.outboxId, p_device: target.deviceId, p_ticket: null, p_status: 'invalid_token', p_error: outcome.error });
        } else {
          acc.transient++; stats.errors++;
          await db.rpc('rider_push_record', { p_outbox: target.outboxId, p_device: target.deviceId, p_ticket: null, p_status: 'error', p_error: outcome.error });
        }
      }
      if (transportError) console.error('rider-push-dispatch: ' + transportError);
    }

    for (const [outboxId, acc] of perOutbox) {
      const result = outcomeForOutbox(acc.sent, acc.transient, acc.devices > 0);
      await db.rpc('rider_push_finish', { p_outbox: outboxId, p_status: result.status, p_error: result.error ?? null });
    }

    // Receipts for tickets older than 2 minutes: mark delivered, or disable tokens Expo reports as unregistered.
    const pending = await db.rpc('rider_push_pending_receipts', { p_limit: 200 });
    if (!pending.error && pending.data?.length) {
      const rows = pending.data as { delivery_id: string; device_id: string; ticket_id: string }[];
      for (const part of chunk(rows, 300)) {
        try {
          const res = await fetch(EXPO_RECEIPTS, { method: 'POST', headers: expoHeaders(), body: JSON.stringify({ ids: part.map(r => r.ticket_id) }) });
          if (!res.ok) continue;
          const receipts = ((await res.json()) as { data?: Record<string, Ticket> }).data ?? {};
          for (const r of part) {
            if (!receipts[r.ticket_id]) continue; // not ready yet; checked again on the next run
            const o = classifyReceipt(receipts[r.ticket_id]);
            await db.rpc('rider_push_apply_receipt', { p_delivery: r.delivery_id, p_ok: o.ok, p_error: o.error, p_invalid: o.invalid });
            stats.receipts++;
          }
        } catch (e) { console.error('rider-push-dispatch receipts: ' + (e instanceof Error ? e.message : 'error')); }
      }
    }
    return json(200, stats);
  } catch (e) {
    console.error('rider-push-dispatch failed: ' + (e instanceof Error ? e.message : 'error'));
    return json(500, { error: 'dispatch failed', ...stats });
  }
});
