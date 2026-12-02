import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from './lib/supabase';
import { M3Button } from './components/ui/M3Components';

type Article = {
  id: string;
  slug: string;
  category: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  sort_order: number;
  is_published: boolean;
};

type Draft = Omit<Article, 'id'>;
const blank: Draft = {
  slug: '',
  category: 'onboarding',
  title_en: '',
  title_ar: '',
  body_en: '',
  body_ar: '',
  sort_order: 100,
  is_published: false,
};

const supportKeys = [
  'support_whatsapp','support_email','support_message_en',
  'support_message_ar','support_hours_en','support_hours_ar'
] as const;
type SupportKey = typeof supportKeys[number];
const emptySupport: Record<SupportKey,string> = {
  support_whatsapp: '',
  support_email: '',
  support_message_en: '',
  support_message_ar: '',
  support_hours_en: '',
  support_hours_ar: '',
};

const categories = [
  ['onboarding', 'Onboarding'],
  ['accepting_tasks', 'Finding and accepting tasks'],
  ['pickup_delivery', 'Pickup and delivery'],
  ['bulk_deliveries', 'Bulk deliveries'],
  ['history_active_task', 'History and active tasks'],
  ['support', 'Contact support'],
] as const;

export default function AdminRiderHelp({ language = 'en', canManage, canManageSupportSettings = false }: {
  language?: 'en' | 'ar';
  canManage: boolean;
  canManageSupportSettings?: boolean;
}) {
  const ar = language === 'ar';
  const [articles, setArticles] = useState<Article[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [supportDraft, setSupportDraft] = useState<Record<SupportKey,string>>({ ...emptySupport });
  const [supportLoading, setSupportLoading] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportNotice, setSupportNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: e } = await supabase.rpc('rabta_admin_list_rider_help_articles');
    if (e) setError(e.message);
    else setArticles((data ?? []) as Article[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!canManageSupportSettings) return;
    let alive = true;
    setSupportLoading(true);
    void supabase.from('platform_settings')
      .select('setting_key,setting_value')
      .in('setting_key', [...supportKeys])
      .then(({ data, error: e }) => {
        if (!alive) return;
        if (e) setError(e.message);
        else {
          const values = { ...emptySupport };
          (data ?? []).forEach((item: any) => {
            const key = item.setting_key as SupportKey;
            if (supportKeys.includes(key)) values[key] = String(item.setting_value ?? '');
          });
          setSupportDraft(values);
        }
        setSupportLoading(false);
      });
    return () => { alive = false; };
  }, [canManageSupportSettings]);

  function edit(article: Article) {
    const { id, ...rest } = article;
    setSelectedId(id);
    setDraft({ ...rest, sort_order: Number(rest.sort_order) });
    setError('');
    setNotice('');
  }

  function startNew() {
    setSelectedId(null);
    setDraft({ ...blank });
    setError('');
    setNotice('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canManage || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const { data: savedId, error: e } = await supabase.rpc('rabta_admin_upsert_rider_help_article', {
      p_id: selectedId,
      p_slug: draft.slug.trim(),
      p_category: draft.category,
      p_title_en: draft.title_en.trim(),
      p_title_ar: draft.title_ar.trim(),
      p_body_en: draft.body_en.trim(),
      p_body_ar: draft.body_ar.trim(),
      p_sort_order: Number(draft.sort_order),
      p_is_published: draft.is_published,
    });
    setBusy(false);
    if (e) {
      setError(e.message);
      return;
    }
    if (savedId) setSelectedId(String(savedId));
    setNotice(ar ? 'تم حفظ دليل السائق.' : 'Rider guide saved successfully.');
    await load();
  }

  const label = (en: string, arabic: string) => ar ? arabic : en;

  async function saveSupportSettings(event: FormEvent) {
    event.preventDefault();
    if (!canManageSupportSettings || supportBusy) return;
    const whatsapp = supportDraft.support_whatsapp.trim();
    const email = supportDraft.support_email.trim();
    if (whatsapp && !/^[0-9]{7,15}$/.test(whatsapp)) {
      setError(label('Enter WhatsApp as 7–15 digits including country code.','أدخل رقم واتساب من 7 إلى 15 رقماً مع رمز الدولة.'));
      return;
    }
    if (email && !/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$/i.test(email)) {
      setError(label('Enter a valid support email address.','أدخل بريداً إلكترونياً صحيحاً للدعم.'));
      return;
    }
    if (supportKeys.some(key => supportDraft[key].length > 500)) {
      setError(label('Each support setting must be 500 characters or fewer.','يجب ألا يتجاوز كل حقل دعم 500 حرف.'));
      return;
    }
    setSupportBusy(true);
    setError('');
    setSupportNotice('');
    try {
      for (const key of supportKeys) {
        const { error: e } = await supabase.rpc('rabta_admin_update_setting', {
          p_key: key,
          p_value: supportDraft[key].trim(),
        });
        if (e) throw e;
      }
      setSupportNotice(label('Support contacts and instructions saved.','تم حفظ بيانات الاتصال وتعليمات الدعم.'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSupportBusy(false);
    }
  }

  return (
    <section className="admin-panel admin-rider-help">
      <div className="admin-verification-heading">
        <div>
          <h2>{label('Rider help & training','مساعدة السائق والتدريب')}</h2>
          <p className="admin-muted">{label(
            'Manage the guides shown in Rider Android, iOS and web. Published changes are shared across all Rider platforms.',
            'إدارة الأدلة التي تظهر في تطبيق السائق على أندرويد وiOS والويب. تتم مشاركة التغييرات المنشورة عبر جميع منصات السائق.'
          )}</p>
        </div>
        {canManage && <M3Button className="admin-secondary" type="button" onClick={startNew}>
          {label('New guide','دليل جديد')}
        </M3Button>}
      </div>

      {error && <div className="admin-error" role="alert">{error}</div>}
      {notice && <div className="admin-success" role="status">{notice}</div>}

      <div className="admin-help-article-list">
        {loading ? <p className="admin-muted">{label('Loading guides…','جارٍ تحميل الأدلة…')}</p> :
          articles.length ? articles.map(article => (
            <button
              type="button"
              key={article.id}
              className={selectedId === article.id ? 'admin-help-article is-selected' : 'admin-help-article'}
              onClick={() => edit(article)}
            >
              <span>
                <strong>{ar ? article.title_ar : article.title_en}</strong>
                <small>{article.category.replaceAll('_',' ')} · {article.is_published ? label('Published','منشور') : label('Draft / hidden','مسودة / مخفي')}</small>
              </span>
              <span aria-hidden="true">›</span>
            </button>
          )) : <p className="admin-muted">{label('No guides have been created yet.','لم تتم إضافة أدلة بعد.')}</p>}
      </div>

      {canManageSupportSettings && (
        <form className="admin-form-grid admin-help-support-settings" onSubmit={saveSupportSettings}>
          <h3>{label('Rider support contacts','بيانات التواصل مع دعم السائقين')}</h3>
          <p className="admin-muted">{label('These details appear in the Help section on Rider Android, iOS and web.','تظهر هذه البيانات في قسم المساعدة بتطبيق السائق على أندرويد وiOS والويب.')}</p>
          {supportLoading ? <p className="admin-muted">{label('Loading support settings…','جارٍ تحميل إعدادات الدعم…')}</p> : <>
            <label>{label('WhatsApp number (country code, digits only)','رقم واتساب (رمز الدولة، أرقام فقط)')}
              <input inputMode="numeric" value={supportDraft.support_whatsapp} onChange={e=>setSupportDraft(v=>({...v,support_whatsapp:e.target.value}))} />
            </label>
            <label>{label('Support email','البريد الإلكتروني للدعم')}
              <input type="email" value={supportDraft.support_email} onChange={e=>setSupportDraft(v=>({...v,support_email:e.target.value}))} />
            </label>
            <label>{label('English support message','رسالة الدعم بالإنجليزية')}
              <textarea rows={3} maxLength={500} value={supportDraft.support_message_en} onChange={e=>setSupportDraft(v=>({...v,support_message_en:e.target.value}))} />
            </label>
            <label>{label('Arabic support message','رسالة الدعم بالعربية')}
              <textarea rows={3} maxLength={500} dir="rtl" value={supportDraft.support_message_ar} onChange={e=>setSupportDraft(v=>({...v,support_message_ar:e.target.value}))} />
            </label>
            <label>{label('Support hours (English)','ساعات الدعم (الإنجليزية)')}
              <input maxLength={500} value={supportDraft.support_hours_en} onChange={e=>setSupportDraft(v=>({...v,support_hours_en:e.target.value}))} />
            </label>
            <label>{label('Support hours (Arabic)','ساعات الدعم (العربية)')}
              <input maxLength={500} dir="rtl" value={supportDraft.support_hours_ar} onChange={e=>setSupportDraft(v=>({...v,support_hours_ar:e.target.value}))} />
            </label>
            {supportNotice && <p className="admin-success" role="status">{supportNotice}</p>}
            <div className="admin-actions">
              <M3Button type="submit" className="admin-button" disabled={supportBusy}>{supportBusy ? label('Saving…','جارٍ الحفظ…') : label('Save support settings','حفظ إعدادات الدعم')}</M3Button>
            </div>
          </>}
        </form>
      )}

      {(canManage || selectedId) && (
        <form className="admin-form-grid admin-help-editor" onSubmit={save}>
          <h3>{selectedId ? label('Edit guide','تعديل الدليل') : label('Create guide','إنشاء دليل')}</h3>
          <label>{label('Article slug','معرّف الدليل')}
            <input value={draft.slug} disabled={!canManage} onChange={e => setDraft(v => ({...v,slug:e.target.value}))} placeholder="e.g. safe-delivery-practice" required />
          </label>
          <label>{label('Category','الفئة')}
            <select value={draft.category} disabled={!canManage} onChange={e => setDraft(v => ({...v,category:e.target.value}))}>
              {categories.map(([value,title]) => <option key={value} value={value}>{title}</option>)}
            </select>
          </label>
          <label>{label('English title','العنوان بالإنجليزية')}
            <input maxLength={120} value={draft.title_en} disabled={!canManage} onChange={e => setDraft(v => ({...v,title_en:e.target.value}))} required />
          </label>
          <label>{label('Arabic title','العنوان بالعربية')}
            <input maxLength={120} dir="rtl" value={draft.title_ar} disabled={!canManage} onChange={e => setDraft(v => ({...v,title_ar:e.target.value}))} required />
          </label>
          <label>{label('English guide','الدليل بالإنجليزية')}
            <textarea rows={6} maxLength={6000} value={draft.body_en} disabled={!canManage} onChange={e => setDraft(v => ({...v,body_en:e.target.value}))} required />
          </label>
          <label>{label('Arabic guide','الدليل بالعربية')}
            <textarea rows={6} maxLength={6000} dir="rtl" value={draft.body_ar} disabled={!canManage} onChange={e => setDraft(v => ({...v,body_ar:e.target.value}))} required />
          </label>
          <label>{label('Display order','ترتيب العرض')}
            <input type="number" min={0} max={10000} value={draft.sort_order} disabled={!canManage} onChange={e => setDraft(v => ({...v,sort_order:Number(e.target.value)}))} required />
          </label>
          <label className="admin-check-row">
            <input type="checkbox" checked={draft.is_published} disabled={!canManage} onChange={e => setDraft(v => ({...v,is_published:e.target.checked}))} />
            {label('Published and visible to Riders','منشور ومرئي للسائقين')}
          </label>
          {canManage && <div className="admin-actions">
            <M3Button type="submit" className="admin-button" disabled={busy}>{busy ? label('Saving…','جارٍ الحفظ…') : label('Save guide','حفظ الدليل')}</M3Button>
            <M3Button type="button" className="admin-secondary" disabled={busy} onClick={startNew}>{label('Clear','مسح')}</M3Button>
          </div>}
        </form>
      )}
    </section>
  );
}
