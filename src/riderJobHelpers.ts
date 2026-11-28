/* eslint-disable @typescript-eslint/no-explicit-any */
const pad = (n: unknown) => '#' + String(n).padStart(6, '0');

export function riderPayOf(task: any, stops: any[]): number {
  if (task?.task_type === 'batch') return stops.reduce((sum: number, x: any) => sum + Number(x?.rider_pay ?? 0), 0);
  return Number(task?.rider_pay ?? 0);
}
export function jobTitle(task: any): string {
  if (task?.task_type === 'batch') return String(task.batch_number ?? 'Bulk');
  return task?.vendor_serial ? pad(task.vendor_serial) : String(task?.order_number ?? '');
}
export function vendorLine(task: any): string {
  return [task?.vendor_name, task?.vendor_number].filter(Boolean).join(' · ');
}
export function stopLabel(stop: any): string {
  const s = stop?.vendor_serial ?? stop?.order?.vendor_serial;
  return s ? pad(s) : String(stop?.order_number ?? stop?.order?.order_number ?? 'Delivery');
}
