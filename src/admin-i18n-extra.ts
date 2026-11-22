import { createElement } from 'react'
import type { ReactNode } from 'react'
import { extraAr, headerAr, statusAr } from './admin-i18n-data'
import { moreAr } from './admin-i18n-more'
import { ACTION_LABELS, TARGET_LABELS } from './lib/auditLabels'

type Lang = 'en' | 'ar'
const norm = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '_')

const errorPatterns: [RegExp, string][] = [
  [/not authorized|not authorised/i, 'غير مصرح لك بتنفيذ هذا الإجراء.'],
  [/permission denied|row-level security/i, 'ليست لديك صلاحية لتنفيذ هذا الإجراء.'],
  [/failed to fetch|network/i, 'تعذر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.'],
  [/jwt expired|session expired/i, 'انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.'],
  [/invalid login credentials/i, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'],
  [/duplicate key|already exists/i, 'هذا السجل موجود مسبقاً.'],
]

export function lookupExtra(value: string): string | undefined {
  if (extraAr[value]) return extraAr[value]
  if (moreAr[value]) return moreAr[value]
  if (value.length > 12) for (const [re, text] of errorPatterns) if (re.test(value)) return text
  return undefined
}

export function translateStatus(value: string, lang: Lang): string {
  if (lang !== 'ar') return value
  return statusAr[norm(value)] ?? value
}

export function translateHeader(key: string, lang: Lang): string {
  const plain = key.replace(/_/g, ' ')
  if (lang !== 'ar') return plain
  return headerAr[plain.toLowerCase()] ?? plain
}

const STATUS_KEYS = /status|type|kind|role|priority|severity|category|state|decision/i
const DATE_KEYS = /(_at|date|time)$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const nice = (s: string) => s.replace(/[._]/g, ' ').replace(/^./, c => c.toUpperCase())

function flat(v: unknown, p = ''): [string, string][] {
  if (v === null || v === undefined || v === '') return []
  if (typeof v === 'object' && !Array.isArray(v)) {
    return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => flat(x, p ? p + ' ' + k : k))
  }
  return [[p || 'value', Array.isArray(v) ? JSON.stringify(v) : String(v)]]
}

export function translateCell(key: string, value: unknown, lang: Lang): ReactNode {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return lang === 'ar' ? (value ? 'نعم' : 'لا') : (value ? 'Yes' : 'No')
  if (typeof value === 'object') {
    const rows = flat(value).filter(([k]) => !/(^|[ _])id$/i.test(k))
    if (!rows.length) return '—'
    return createElement('div', { className: 'admin-kv' },
      rows.map(([k, v], i) => createElement('div', { key: i }, createElement('small', null, nice(k)), ' ', createElement('span', null, v))))
  }
  const s = String(value)
  if (UUID.test(s)) return s.slice(0, 8) + '…'
  if (/^(action|event|event_type|event_key)$/i.test(key) && ACTION_LABELS[s]) return ACTION_LABELS[s]
  if (/^(target_type|entity_type)$/i.test(key) && TARGET_LABELS[s]) return TARGET_LABELS[s]
  if (DATE_KEYS.test(key) && /^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s)
    if (!isNaN(d.getTime())) return d.toLocaleString(lang === 'ar' ? 'ar-KW-u-nu-latn' : undefined)
  }
  if (lang === 'ar' && STATUS_KEYS.test(key)) return statusAr[norm(s)] ?? s
  return s
}
