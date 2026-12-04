/* eslint-disable @typescript-eslint/no-explicit-any */
const pad = (n: unknown) => '#' + String(n).padStart(6, '0');

/**
 * Rider earning for a job, from the server-calculated `rider_pay` only. It is never derived from the vendor's
 * delivery charge. Returns 0 when any part is missing so the UI shows "Price pending" instead of a wrong total.
 */
export function riderPayOf(task: any, stops: any[]): number {
  const one = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  if (task?.task_type === 'batch') {
    if (!stops.length) return 0;
    const parts = stops.map((x: any) => one(x?.rider_pay));
    return parts.some((p) => p == null) ? 0 : Math.round(parts.reduce((a: number, b) => a + (b as number), 0) * 1000) / 1000;
  }
  return one(task?.rider_pay) ?? 0;
}
export function jobTitle(task: any): string {
  if (task?.task_type === 'batch') return String(task.batch_number ?? 'Bulk');
  return [task?.order_number, task?.vendor_order_number].filter(Boolean).join(' · ') || (task?.vendor_serial ? pad(task.vendor_serial) : '');
}
export function vendorLine(task: any): string {
  return [task?.vendor_name, task?.vendor_number].filter(Boolean).join(' · ');
}
export function stopLabel(stop: any): string {
  const s = stop?.vendor_serial ?? stop?.order?.vendor_serial;
  const rbt = stop?.order_number ?? stop?.order?.order_number;
  const vref = stop?.vendor_order_number ?? stop?.order?.vendor_order_number;
  const both = [rbt, vref].filter(Boolean).join(' · ');
  return both || (s ? pad(s) : 'Delivery');
}
