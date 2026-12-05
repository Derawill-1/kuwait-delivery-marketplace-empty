// Web date formatting: Kuwait time, Latin digits in Arabic. Mirrors rabta-native/src/lib/format.ts.
const isArabic = () => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
const loc = () => (isArabic() ? 'ar-KW-u-nu-latn' : 'en-GB');
const toDate = (v: unknown) => { if (v == null || v === '') return null; const d = new Date(String(v)); return Number.isNaN(d.getTime()) ? null : d; };
export function fmtDateTime(v: unknown): string {
  const d = toDate(v); if (!d) return '';
  return new Intl.DateTimeFormat(loc(), { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}
export function fmtDate(v: unknown): string {
  const d = toDate(v); if (!d) return '';
  return new Intl.DateTimeFormat(loc(), { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}
