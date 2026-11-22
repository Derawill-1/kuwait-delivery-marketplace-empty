import { useEffect } from 'react';
import { pairs as vendorPairs, tails } from './vendor-ar';
import { adminPairs } from './admin-ar';
import { adminPairs2 } from './admin-ar2';
import { legacyPairs } from './admin-ar-legacy';
const pairs = [...legacyPairs, ...vendorPairs, ...adminPairs, ...adminPairs2];

type Lang = 'en' | 'ar';
const SKIP = 'script,style,textarea,code,pre,.leaflet-container,[data-no-translate]';
const ATTRS = ['placeholder', 'aria-label', 'title'];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = new Map<string, string>();
const ci = new Map<string, string>();
const tpl: { re: RegExp; names: string[]; out: string; len: number }[] = [];

for (const [k, v] of pairs) {
  if (/\{\w+\}/.test(k)) {
    const names: string[] = [];
    const src = k.split(/(\{\w+\})/).map(part => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (m) { names.push(m[1]); return '(.+?)'; }
      return esc(part);
    }).join('');
    tpl.push({ re: new RegExp('^' + src + '$'), names, out: v, len: k.length });
  } else {
    exact.set(k, v);
    ci.set(k.toLowerCase(), v);
  }
}
tpl.sort((a, b) => b.len - a.len);

const lastSet = new WeakMap<Node, string>();
const originals = new Map<Text, string>();
const missing = new Set<string>();

function addr(s: string): string {
  return s.replace(/\bBlock\b/g, 'قطعة').replace(/\bStreet\b/g, 'شارع').replace(/\bBuilding\b/g, 'مبنى')
    .replace(/\bHouse\b/g, 'منزل').replace(/\bFloor\b/g, 'طابق').replace(/\bApartment\b/g, 'شقة');
}

function translate(core: string): string | null {
  core = core.replace(/\s+/g, ' ');
  if (core.includes(' — ')) {
    const parts = core.split(' — ');
    const tr = parts.map(x => translate(x));
    if (tr.some(x => x !== null)) return parts.map((x, i) => tr[i] ?? x).join(' — ');
  }
  let out = exact.get(core) ?? ci.get(core.toLowerCase());
  if (out === undefined) {
    for (const t of tpl) {
      const m = t.re.exec(core);
      if (m) {
        const vals: Record<string, string> = {};
        t.names.forEach((nm, i) => { if (vals[nm] === undefined) vals[nm] = m[i + 1]; });
        out = t.out.replace(/\{(\w+)\}/g, (_x, nm: string) => vals[nm] ?? '');
        break;
      }
    }
  }
  if (out === undefined) {
    if (/^[+−-]?\d[\d.,]*\s*KWD$/.test(core)) out = core;
    else if (/\b(Block|Street|Building|House|Floor|Apartment)\s+[\w-]+/.test(core)) out = addr(core);
    else return null;
  }
  let res = out;
  for (const [re, rep] of tails) res = res.replace(re, rep);
  return res;
}

function collect(n: Text, s: string) {
  const core = s.trim();
  if (core.length < 3 || core.length > 160 || !/[A-Za-z]{3}/.test(core)) return;
  if (/[\u0600-\u06FF]/.test(core)) return;
  if (/^[{}\["]/.test(core) || /^[0-9a-f-]{16,}$/i.test(core) || /^[A-Za-z0-9]{20,}$/.test(core)) return;
  if (n.parentElement?.closest('dd,.m3-record__title,.m3-record__sub,.vendor-recent__main,.vendor-brand')) return;
  if (/^[#A-Z0-9 .·-]+$/.test(core) && /\d/.test(core)) return;
  missing.add(core);
}

function walk(root: Node) {
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement && !n.parentElement.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes: Text[] = [];
  while (tw.nextNode()) nodes.push(tw.currentNode as Text);
  for (const n of nodes) {
    const cur = n.data;
    if (lastSet.get(n) === cur) continue;
    const core = cur.trim();
    if (!core || !/[A-Za-z]/.test(core)) continue;
    const out = translate(core);
    if (out !== null) {
      const lead = /^\s*/.exec(cur)![0];
      const trail = /\s*$/.exec(cur)![0];
      const next = lead + out + trail;
      originals.set(n, cur);
      lastSet.set(n, next);
      n.data = next;
    } else {
      collect(n, cur);
    }
  }
}

function walkAttrs(root: ParentNode) {
  root.querySelectorAll('[placeholder],[aria-label],[title]').forEach(el => {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      if (el.getAttribute('data-t-' + a) === v) continue;
      const out = translate(v.trim());
      if (out !== null) {
        el.setAttribute('data-o-' + a, v);
        el.setAttribute('data-t-' + a, out);
        el.setAttribute(a, out);
      } else if (/[A-Za-z]{3}/.test(v)) {
        missing.add(v.trim());
      }
    }
  });
}

function restore() {
  originals.forEach((orig, n) => { if (n.isConnected) n.data = orig; });
  originals.clear();
  document.querySelectorAll('[data-o-placeholder],[data-o-aria-label],[data-o-title]').forEach(el => {
    for (const a of ATTRS) {
      const o = el.getAttribute('data-o-' + a);
      if (o !== null) { el.setAttribute(a, o); el.removeAttribute('data-o-' + a); el.removeAttribute('data-t-' + a); }
    }
  });
}

function installPanel() {
  if (!/[?&]missing=1/.test(window.location.search) || document.getElementById('rabta-missing-btn')) return;
  const b = document.createElement('button');
  b.id = 'rabta-missing-btn';
  b.type = 'button';
  b.setAttribute('data-no-translate', '1');
  b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;padding:10px 16px;border:0;border-radius:20px;background:#064E55;color:#fff;font:600 13px sans-serif;cursor:pointer';
  document.body.appendChild(b);
  const refresh = () => { b.textContent = 'Missing translations: ' + missing.size; };
  refresh();
  window.setInterval(refresh, 1500);
  b.onclick = () => {
    const box = document.createElement('div');
    box.setAttribute('data-no-translate', '1');
    box.style.cssText = 'position:fixed;inset:12px;z-index:100000;display:flex;flex-direction:column;gap:8px;padding:16px;border-radius:16px;background:#fff;color:#111;box-shadow:0 8px 32px rgba(0,0,0,.4);font:14px sans-serif';
    const note = document.createElement('div');
    note.textContent = 'Copy this list. Delete any line that is a customer name or address before sending it.';
    const ta = document.createElement('textarea');
    ta.value = Array.from(missing).join('\n');
    ta.style.cssText = 'flex:1;width:100%;box-sizing:border-box;font:13px monospace';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.style.cssText = 'align-self:flex-end;padding:8px 20px;border:0;border-radius:16px;background:#064E55;color:#fff;font:600 14px sans-serif';
    close.onclick = () => box.remove();
    box.append(note, ta, close);
    document.body.appendChild(box);
  };
}

export function useAutoTranslate(lang: Lang) {
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    let obs: MutationObserver | null = null;
    let raf = 0;
    const apply = () => { walk(document.body); walkAttrs(document.body); obs?.takeRecords(); };
    if (lang === 'ar') {
      apply();
      obs = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(apply); });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    } else {
      restore();
    }
    installPanel();
    return () => { obs?.disconnect(); cancelAnimationFrame(raf); };
  }, [lang]);
}
