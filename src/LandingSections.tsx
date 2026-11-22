import { M3Button } from './components/ui/M3Components';

type Lang = 'en' | 'ar';
const T = {
  en: {
    vendor: 'Vendor', rider: 'Rider', delivered: 'Delivered', locked: 'Price locked at confirmation',
    bothTitle: 'Built for both sides',
    bothLead: 'Vendors get riders on demand. Riders choose the work that suits them.',
    forVendors: 'For vendors',
    v: ['Create delivery orders as soon as your profile is complete.', 'Verification runs alongside and never blocks your orders.', 'You set and collect your own customer delivery charge.'],
    forRiders: 'For riders',
    r: ['Browse available deliveries and choose your own work.', 'See your earnings, distance and charges before you accept.', 'Approved riders accept and complete deliveries after verification.'],
    howTitle: 'How it works',
    steps: ['A vendor creates a delivery order.', 'An approved rider accepts the delivery.', 'The order is delivered at the locked price.'],
    priceTitle: 'Clear, fair pricing',
    priceText: 'Charges follow the real road route and are locked when the order is confirmed. Bulk deliveries are priced leg by leg.',
    ready: 'Ready to start?',
  },
  ar: {
    vendor: 'المتجر', rider: 'السائق', delivered: 'تم التوصيل', locked: 'السعر يُثبَّت عند التأكيد',
    bothTitle: 'مصمم للطرفين',
    bothLead: 'يحصل أصحاب المتاجر على سائقين عند الحاجة، ويختار السائقون العمل الذي يناسبهم.',
    forVendors: 'للمتاجر',
    v: ['أنشئ طلبات التوصيل فور اكتمال ملفك.', 'يجري التحقق بالتوازي ولا يوقف طلباتك.', 'تحدد رسوم التوصيل على عميلك وتحصّلها بنفسك.'],
    forRiders: 'للسائقين',
    r: ['تصفّح طلبات التوصيل المتاحة واختر ما يناسبك.', 'اطّلع على أرباحك والمسافة والرسوم قبل القبول.', 'يقبل السائقون المعتمدون الطلبات ويُنهونها بعد التحقق.'],
    howTitle: 'كيف تعمل المنصة',
    steps: ['يُنشئ المتجر طلب توصيل.', 'يقبل سائق معتمد الطلب.', 'يُسلَّم الطلب بالسعر المثبّت.'],
    priceTitle: 'تسعير واضح وعادل',
    priceText: 'تُحسب الرسوم وفق مسار الطريق الفعلي وتُثبَّت عند تأكيد الطلب، وتُسعَّر الطلبات المجمّعة لكل مرحلة.',
    ready: 'جاهز للبدء؟',
  },
};

export function HeroVisual({ language }: { language: Lang }) {
  const t = T[language];
  return (
    <div className="hero-visual">
      <div className="lp-route">
        <div className="lp-node"><span className="lp-dot">1</span><strong>{t.vendor}</strong></div>
        <span className="lp-link" />
        <div className="lp-node"><span className="lp-dot">2</span><strong>{t.rider}</strong></div>
        <span className="lp-link" />
        <div className="lp-node"><span className="lp-dot">3</span><strong>{t.delivered}</strong></div>
        <span className="lp-pill">{t.locked}</span>
      </div>
    </div>
  );
}

export function LandingSections({ language, vendorLabel, riderLabel, onVendor, onRider }: {
  language: Lang; vendorLabel: string; riderLabel: string; onVendor: () => void; onRider: () => void;
}) {
  const t = T[language];
  return (
    <>
      <section className="lp-section">
        <h2>{t.bothTitle}</h2>
        <p className="lp-lead">{t.bothLead}</p>
        <div className="lp-grid lp-grid--2">
          <article className="lp-card">
            <h3>{t.forVendors}</h3>
            <ul>{t.v.map(x => <li key={x}>{x}</li>)}</ul>
          </article>
          <article className="lp-card">
            <h3>{t.forRiders}</h3>
            <ul>{t.r.map(x => <li key={x}>{x}</li>)}</ul>
          </article>
        </div>
      </section>

      <section className="lp-section">
        <h2>{t.howTitle}</h2>
        <div className="lp-grid lp-grid--3">
          {t.steps.map((x, i) => (
            <article className="lp-card lp-step" key={x}>
              <span className="lp-dot">{i + 1}</span>
              <p>{x}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-band">
          <h2>{t.priceTitle}</h2>
          <p>{t.priceText}</p>
        </div>
      </section>

      <section className="lp-section lp-cta">
        <h2>{t.ready}</h2>
        <div className="lp-cta-actions">
          <M3Button type="button" className="button button-primary button-large" onClick={onVendor}>{vendorLabel}</M3Button>
          <M3Button type="button" className="button button-outline button-large" onClick={onRider}>{riderLabel}</M3Button>
        </div>
      </section>
    </>
  );
}
