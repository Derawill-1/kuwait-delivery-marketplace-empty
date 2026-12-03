/* eslint-disable @typescript-eslint/no-explicit-any */
const pad = (n: unknown) => '#' + String(n).padStart(6, '0');

export function riderPayOf(task: any, stops: any[]): number {
  if (task?.task_type === 'batch') return stops.reduce((sum: number, x: any) => sum + Number(x?.rider_pay ?? 0), 0);
  return Number(task?.rider_pay ?? 0);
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
