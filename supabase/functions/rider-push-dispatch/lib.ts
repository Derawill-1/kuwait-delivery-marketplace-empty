// Pure helpers for the rider-push-dispatch Edge Function (no Deno or network APIs, so they are unit tested with node).

export const EXPO_TOKEN_RE = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/;
export const isExpoPushToken = (t: unknown): t is string => typeof t === 'string' && EXPO_TOKEN_RE.test(t);

export type ClaimRow = {
  outbox_id: string; order_id: string; batch_id: string | null; order_count: number;
  device_id: string | null; user_id: string | null; expo_push_token: string | null;
};
export type PushMessage = {
  to: string; title: string; body: string; sound: 'default'; priority: 'high'; channelId: string; ttl: number;
  data: { type: 'new_delivery'; outbox_id: string; order_id: string; batch_id: string | null; order_count: number };
};
export type Target = { outboxId: string; deviceId: string; message: PushMessage };

export const CHANNEL_ID = 'rider-deliveries';

/** Generic, bilingual text. No vendor, customer, address or price information ever goes into a push payload. */
export function buildMessage(row: ClaimRow & { expo_push_token: string }): PushMessage {
  const many = row.order_count > 1;
  return {
    to: row.expo_push_token,
    title: 'New delivery available · توصيل جديد متاح',
    body: many
      ? `${row.order_count} new deliveries are waiting. Open RABTA to review. · ${row.order_count} توصيلات جديدة بانتظارك. افتح ربط للمراجعة.`
      : 'A new delivery is waiting. Open RABTA to review. · توصيل جديد بانتظارك. افتح ربط للمراجعة.',
    sound: 'default', priority: 'high', channelId: CHANNEL_ID, ttl: 120,
    data: { type: 'new_delivery', outbox_id: row.outbox_id, order_id: row.order_id, batch_id: row.batch_id, order_count: row.order_count },
  };
}

/** Groups claimed rows by outbox row; builds messages only for rows that have a well-formed token. */
export function planDispatch(rows: ClaimRow[]) {
  const outboxIds: string[] = [];
  const targets: Target[] = [];
  const badTokens: { outboxId: string; deviceId: string }[] = [];
  for (const row of rows) {
    if (!outboxIds.includes(row.outbox_id)) outboxIds.push(row.outbox_id);
    if (!row.device_id) continue;
    if (!isExpoPushToken(row.expo_push_token)) { badTokens.push({ outboxId: row.outbox_id, deviceId: row.device_id }); continue; }
    targets.push({ outboxId: row.outbox_id, deviceId: row.device_id, message: buildMessage({ ...row, expo_push_token: row.expo_push_token }) });
  }
  return { outboxIds, targets, badTokens };
}

export const chunk = <T,>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

export type Ticket = { status?: string; id?: string; message?: string; details?: { error?: string } };
export type TicketOutcome = { kind: 'sent'; ticketId: string } | { kind: 'invalid_token'; error: string } | { kind: 'error'; error: string };

export function classifyTicket(ticket: Ticket | undefined): TicketOutcome {
  if (!ticket) return { kind: 'error', error: 'missing ticket' };
  if (ticket.status === 'ok' && ticket.id) return { kind: 'sent', ticketId: ticket.id };
  const code = ticket.details?.error ?? 'unknown';
  if (code === 'DeviceNotRegistered') return { kind: 'invalid_token', error: code };
  return { kind: 'error', error: `${code}${ticket.message ? ': ' + ticket.message : ''}`.slice(0, 200) };
}

export type ReceiptOutcome = { ok: boolean; invalid: boolean; error: string | null };
export function classifyReceipt(receipt: Ticket | undefined): ReceiptOutcome {
  if (!receipt) return { ok: false, invalid: false, error: 'receipt not available yet' };
  if (receipt.status === 'ok') return { ok: true, invalid: false, error: null };
  const code = receipt.details?.error ?? 'unknown';
  return { ok: false, invalid: code === 'DeviceNotRegistered', error: `${code}${receipt.message ? ': ' + receipt.message : ''}`.slice(0, 200) };
}

/** Constant-time string comparison for the shared dispatch secret. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Decides whether an outbox row can be closed after sending. */
export function outcomeForOutbox(sent: number, transient: number, hadDevices: boolean): { status: 'done' | 'skipped' | 'pending'; error?: string } {
  if (!hadDevices) return { status: 'skipped', error: 'no eligible riders' };
  if (sent > 0) return { status: 'done' };
  if (transient > 0) return { status: 'pending', error: 'transient send failure' };
  return { status: 'done', error: 'all devices invalid' };
}
