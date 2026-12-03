import { HeroVisual, LandingSections } from './LandingSections';
import { M3PasswordInput } from './components/ui/M3PasswordInput';
import { M3Button } from './components/ui/M3Components';

import { useEffect, useState, type FormEvent, useRef } from "react";
import "./App.css";
import LanguageToggle from "./LanguageToggle";
import { supabase } from "./lib/supabase";

type Page = "home" | "signup" | "login" | "success" | "info" | "download";
type Language = "en" | "ar";
type InfoSection = "about" | "how" | "vendors" | "riders" | "contact" | "policies";

const translations = {
  en: {
    home: "Home", about: "About RABTA", how: "How it works",
    vendors: "For Vendors", riders: "For Riders", contact: "Contact",
    language: "Language", english: "English", arabic: "العربية",
    lightMode: "Light mode", darkMode: "Dark mode",
    eyebrow: "BUSINESS, LINKED.",
    headline1: "Your business,", headline2: "linked to a rider", headline3: "in minutes.",
    homeText: "RABTA connects local businesses with verified riders. Create an order, see a locked delivery fee up front and follow it to the door.",
    joinVendor: "Join as a Vendor", joinRider: "Join as a Rider",
    discover: "DISCOVER RABTA", registerRider: "Register as a Rider",
    vendorComing: "Vendor website coming soon", back: "Back",
    footer: "Your Business. Your Rider. Connected.",
    aboutTitle: "About RABTA",
    aboutIntro: "RABTA is a delivery marketplace designed to connect businesses with independent delivery riders through one simple, organised platform.",
    aboutHeading1: "A connection between businesses and riders",
    aboutText1: "Businesses need a dependable way to send orders to customers. Riders need opportunities to receive delivery requests and earn from their work. RABTA is being developed to bring these two sides together.",
    aboutHeading2: "Built around flexibility",
    aboutText2: "RABTA aims to give businesses more flexibility when arranging deliveries while giving riders access to available delivery opportunities. The platform is designed to make the process easier to manage and follow.",
    aboutHeading3: "Our vision",
    aboutText3: "Our vision is to build a practical delivery network that supports local businesses, creates opportunities for riders and makes everyday deliveries more organised.",
    howTitle: "How RABTA Works",
    howIntro: "RABTA is designed to make the delivery process straightforward for both businesses and riders.",
    step1Title: "1. A business creates a delivery request",
    step1Text: "A registered business enters the order details, pickup location and delivery destination through its vendor platform.",
    step2Title: "2. The delivery becomes available",
    step2Text: "The delivery request is made available to eligible riders on the RABTA rider platform.",
    step3Title: "3. A rider accepts the delivery",
    step3Text: "An eligible rider reviews the available request and accepts a delivery that suits their availability.",
    step4Title: "4. The rider collects the order",
    step4Text: "The rider goes to the business pickup location, confirms the order and collects the package.",
    step5Title: "5. The order is delivered",
    step5Text: "The rider takes the package to the destination and completes the delivery. The delivery status can be followed through the platform.",
    step6Title: "6. Delivery records are updated",
    step6Text: "The platform is designed to keep delivery records organised so businesses and riders can follow their respective activity.",
    howNote: "RABTA is under development. Some features, including live order tracking, notifications and payments, will become available as the platform is completed.",
    vendorsTitle: "For Vendors",
    vendorsIntro: "RABTA is being built to help businesses arrange deliveries without having to manage their own delivery fleet.",
    vendorsHeading1: "Manage delivery requests",
    vendorsText1: "The planned vendor platform will allow businesses to submit delivery requests, provide pickup and destination details and follow their orders.",
    vendorsHeading2: "Designed for different businesses",
    vendorsText2: "RABTA aims to support businesses across different categories, including fashion, clothing, beauty products, books, food and other retail services.",
    vendorsHeading3: "More control and flexibility",
    vendorsText3: "Businesses will be able to arrange deliveries according to their needs and use available riders through the platform.",
    vendorNotice: "The dedicated vendor website is still being prepared. Vendor registration is not active yet.",
    ridersTitle: "For Riders",
    ridersIntro: "RABTA is designed to connect delivery riders with businesses that need their delivery services.",
    ridersHeading1: "Access available deliveries",
    ridersText1: "Riders will be able to view available delivery requests and choose opportunities that suit their availability.",
    ridersHeading2: "Complete rider verification",
    ridersText2: "Riders will submit their Civil ID details and required documents through the rider app. Verification and approval will be required before accepting and completing deliveries.",
    ridersHeading3: "Follow your activity",
    ridersText3: "The planned rider app will include delivery history, earnings information, profile details and account notifications.",
    riderNotice: "Rider registration is currently a preview. Real account creation, WhatsApp OTP and delivery access will be activated after the backend is connected.",
    contactTitle: "Contact RABTA",
    contactIntro: "We welcome enquiries from businesses, delivery riders and potential partners who are interested in the RABTA platform.",
    contactHeading1: "Business enquiries",
    contactText1: "Businesses interested in joining RABTA can follow the platform's development and look out for the launch of vendor registration.",
    contactHeading2: "Rider enquiries",
    contactText2: "People interested in joining as delivery riders can use the rider registration page to preview the registration process.",
    contactHeading3: "Partnerships and general enquiries",
    contactText3: "For partnership proposals, general questions or other enquiries, official contact channels will be published here when they are ready.",
    contactNotice: "Official phone, WhatsApp and email contact details will be added before the public launch.",
    policiesTitle: "Policies & Transparency",
    policiesIntro: "These pages explain RABTA's intended service principles. Conditions that have not yet been approved are clearly marked and will be published before the relevant service becomes operational.",
    policyPricingTitle: "Pricing and service fees",
    policyPricingText: "RABTA service charges will be shown separately from any customer-facing delivery charge set by a vendor. Final rates, calculation details and platform charges are still being finalized.",
    policyPaymentsTitle: "Vendor payments and rider payouts",
    policyPaymentsText: "Payment instructions and available payout methods will be displayed in the relevant account areas. Verification requirements, processing arrangements and timelines remain subject to final approval.",
    policyCancellationTitle: "Cancellations",
    policyCancellationText: "Cancellation stages, eligibility, required reasons and any review process are still being finalized. Applicable conditions will be displayed before the relevant action becomes operational.",
    policyRefundsTitle: "Refunds and adjustments",
    policyRefundsText: "Refund eligibility, responsible parties, evidence requirements and adjustment methods have not yet been finalized. This preview does not promise a refund outcome or timeline.",
    policyDisputesTitle: "Order disputes and failed deliveries",
    policyDisputesText: "RABTA is designing a recorded process for incorrect orders, inaccessible destinations, failed handovers and other delivery disputes. Evidence and review procedures will be published before launch.",
    policyVendorTitle: "Vendor responsibilities",
    policyVendorText: "Vendors will be expected to provide accurate order and location details, prepare the correct package, make it available for pickup and communicate relevant changes. Detailed service standards are being finalized.",
    policyRiderTitle: "Rider responsibilities",
    policyRiderText: "Riders will be expected to follow accepted task details, handle packages responsibly, record required pickup and delivery actions and report problems promptly. Detailed service standards are being finalized.",
    policyPrivacyTitle: "Privacy",
    policyPrivacyText: "RABTA will explain what account, location, order and payment-related information it uses and why. Retention periods, disclosures, security controls and user rights remain under review.",
    policyTermsTitle: "Terms of service",
    policyTermsText: "The binding terms governing account eligibility, platform roles, responsibilities, liability and dispute handling are not yet finalized. This preview is not a substitute for the final terms.",
    policySupportTitle: "Complaints and support",
    policySupportText: "RABTA intends to provide a clear channel for complaints, account support and delivery-related reports. Official contact details and response arrangements will be published before launch.",
    policyPlaceholder: "This policy is being finalized. Detailed conditions will be published before the relevant service becomes operational.",
    policyUpdated: "Last updated: 15 November 2026",
    policiesLink: "Policies & Transparency",
    registerVendor: "Join as a Vendor",
    contactLink: "Contact RABTA",
    signupEyebrow: "JOIN RABTA", signupTitle: "Create your rider account.",
    signupIntro: "Enter your registration details below.",
    fullName: "Full name", civilName: "Name as written on Civil ID",
    email: "Email address", emailPlaceholder: "you@example.com",
    mobile: "Mobile number", mobilePlaceholder: "WhatsApp mobile number",
    password: "Password", passwordPlaceholder: "At least 8 characters",
    confirmPassword: "Confirm password", confirmPlaceholder: "Enter password again",
    passwordError: "Password must contain at least 8 characters.",
    matchError: "Passwords do not match.",
    otpNotice: "Email and password are used to create your account for now. Your WhatsApp number is saved for contact; Civil ID verification and approval take place inside the rider app.",
    continue: "Continue", successEyebrow: "RABTA RIDERS",
    successTitle: "Thank you for registering.",
    successText: "Your account registration was received. If email confirmation is required, confirm your email before signing in to the rider portal.",
    appNotice: "You can now continue to the rider portal and sign in with your email and password. Civil ID verification and admin approval remain separate.",
    appComing: "Open rider portal", returnHome: "Return to homepage",
  },
  ar: {
    home: "الرئيسية", about: "عن رابطة", how: "كيف تعمل المنصة",
    vendors: "لأصحاب الأعمال", riders: "للسائقين", contact: "اتصل بنا",
    language: "اللغة", english: "English", arabic: "العربية",
    lightMode: "الوضع الفاتح", darkMode: "الوضع الداكن",
    eyebrow: "أعمالك، مترابطة.",
    headline1: "أعمالك،", headline2: "مرتبطة بسائق", headline3: "في دقائق.",
    homeText: "تربط رابطة الأعمال المحلية بسائقين موثّقين. أنشئ الطلب، واطّلع على رسوم توصيل ثابتة مسبقًا، وتابعه حتى الباب.",
    joinVendor: "انضم كتاجر", joinRider: "انضم كمندوب",
    discover: "اكتشف رابطة", registerRider: "التسجيل كمندوب",
    vendorComing: "موقع التجار قريباً", back: "رجوع",
    footer: "عملك التجاري. مندوبك. في تواصل.",
    aboutTitle: "عن رابطة",
    aboutIntro: "رابطة هي منصة لسوق خدمات التوصيل، تهدف إلى ربط الأنشطة التجارية بمندوبي التوصيل المستقلين من خلال منصة واحدة سهلة ومنظمة.",
    aboutHeading1: "حلقة وصل بين الأنشطة التجارية والمندوبين",
    aboutText1: "تحتاج الأنشطة التجارية إلى وسيلة موثوقة لإرسال الطلبات إلى العملاء، ويحتاج المندوبون إلى فرص لاستلام طلبات التوصيل وتحقيق الدخل. تعمل رابطة على جمع الطرفين في منصة واحدة.",
    aboutHeading2: "مرونة في تنظيم التوصيل",
    aboutText2: "تهدف رابطة إلى منح الأنشطة التجارية مرونة أكبر في ترتيب عمليات التوصيل، مع إتاحة فرص التوصيل للمندوبين حسب توفرهم.",
    aboutHeading3: "رؤيتنا",
    aboutText3: "نسعى إلى بناء شبكة توصيل عملية تدعم الأنشطة التجارية المحلية، وتوفر فرصاً للمندوبين، وتجعل عمليات التوصيل اليومية أكثر تنظيماً.",
    howTitle: "كيف تعمل رابطة",
    howIntro: "تم تصميم رابطة لتسهيل عملية التوصيل وجعلها واضحة للأنشطة التجارية ومندوبي التوصيل.",
    step1Title: "١. إنشاء طلب توصيل",
    step1Text: "يقوم النشاط التجاري المسجل بإدخال تفاصيل الطلب وموقع الاستلام وعنوان التسليم من خلال منصة التجار.",
    step2Title: "٢. إتاحة الطلب للمندوبين",
    step2Text: "يظهر طلب التوصيل للمندوبين المؤهلين من خلال منصة رابطة الخاصة بالمندوبين.",
    step3Title: "٣. قبول طلب التوصيل",
    step3Text: "يستعرض المندوب الطلبات المتاحة ويختار الطلب المناسب حسب وقته وتوفره.",
    step4Title: "٤. استلام الطلب",
    step4Text: "يتوجه المندوب إلى موقع النشاط التجاري، ويتأكد من الطلب ثم يستلم الطرد.",
    step5Title: "٥. توصيل الطلب",
    step5Text: "ينقل المندوب الطرد إلى الوجهة المحددة ويكمل عملية التوصيل. ويمكن متابعة حالة الطلب من خلال المنصة.",
    step6Title: "٦. تحديث سجل التوصيل",
    step6Text: "تهدف المنصة إلى تنظيم سجلات التوصيل حتى تتمكن الأنشطة التجارية والمندوبون من متابعة نشاطهم.",
    howNote: "رابطة لا تزال قيد التطوير. ستتوفر بعض الميزات، مثل تتبع الطلبات والإشعارات والمدفوعات، عند اكتمال المنصة.",
    vendorsTitle: "لأصحاب الأعمال",
    vendorsIntro: "يتم تطوير رابطة لمساعدة الأنشطة التجارية على تنظيم عمليات التوصيل دون الحاجة إلى إدارة أسطول توصيل خاص بها.",
    vendorsHeading1: "إدارة طلبات التوصيل",
    vendorsText1: "ستتيح منصة التجار إرسال طلبات التوصيل وإضافة تفاصيل الاستلام والوجهة ومتابعة الطلبات.",
    vendorsHeading2: "مناسبة لأنشطة تجارية متنوعة",
    vendorsText2: "تهدف رابطة إلى دعم أنشطة مختلفة، مثل الملابس والأزياء ومنتجات التجميل والكتب والأطعمة وغيرها من خدمات البيع بالتجزئة.",
    vendorsHeading3: "مرونة وتحكم أكبر",
    vendorsText3: "سيتمكن أصحاب الأعمال من ترتيب عمليات التوصيل وفق احتياجاتهم والاستفادة من المندوبين المتاحين عبر المنصة.",
    vendorNotice: "لا يزال موقع التجار المستقل قيد الإعداد، ولم يبدأ التسجيل التجاري بعد.",
    ridersTitle: "للمندوبين",
    ridersIntro: "تهدف رابطة إلى ربط مندوبي التوصيل بالأنشطة التجارية التي تحتاج إلى خدمات التوصيل.",
    ridersHeading1: "الاطلاع على الطلبات المتاحة",
    ridersText1: "سيتمكن المندوبون من مشاهدة طلبات التوصيل المتاحة واختيار الفرص التي تناسب أوقاتهم.",
    ridersHeading2: "استكمال التحقق من الهوية",
    ridersText2: "سيتم تقديم بيانات البطاقة المدنية والمستندات المطلوبة من خلال تطبيق المندوبين. ويجب إكمال التحقق والموافقة قبل قبول الطلبات وتنفيذها.",
    ridersHeading3: "متابعة نشاطك",
    ridersText3: "سيحتوي تطبيق المندوبين المخطط له على سجل التوصيلات ومعلومات الأرباح والملف الشخصي وإشعارات الحساب.",
    riderNotice: "التسجيل الحالي للمندوبين هو نسخة تجريبية. سيتم تفعيل إنشاء الحسابات والتحقق عبر واتساب والوصول إلى الطلبات بعد ربط النظام الخلفي.",
    contactTitle: "اتصل برابطة",
    contactIntro: "نرحب باستفسارات الأنشطة التجارية ومندوبي التوصيل والشركاء المحتملين المهتمين بمنصة رابطة.",
    contactHeading1: "استفسارات الأنشطة التجارية",
    contactText1: "يمكن للأنشطة التجارية المهتمة بالانضمام متابعة تطور المنصة وانتظار إطلاق التسجيل الخاص بالتجار.",
    contactHeading2: "استفسارات المندوبين",
    contactText2: "يمكن للراغبين في الانضمام كمندوبي توصيل زيارة صفحة تسجيل المندوبين للاطلاع على خطوات التسجيل.",
    contactHeading3: "الشراكات والاستفسارات العامة",
    contactText3: "سيتم نشر قنوات التواصل الرسمية للاستفسارات العامة والشراكات والمقترحات عند جاهزيتها.",
    contactNotice: "ستتم إضافة أرقام الهاتف وواتساب والبريد الإلكتروني الرسمية قبل الإطلاق العام.",
    policiesTitle: "السياسات والشفافية",
    policiesIntro: "توضح هذه الصفحات مبادئ خدمات رابطة. وقد تم تمييز الشروط التي لم تعتمد بعد، وسيتم نشرها قبل بدء الخدمة المعنية.",
    policyPricingTitle: "الأسعار ورسوم الخدمة",
    policyPricingText: "ستعرض رسوم خدمة رابطة بشكل منفصل عن رسوم التوصيل التي يحددها التاجر لعملائه. ولا تزال الأسعار النهائية وآلية الحساب ورسوم المنصة قيد الإعداد.",
    policyPaymentsTitle: "مدفوعات التجار ومستحقات المندوبين",
    policyPaymentsText: "ستظهر تعليمات الدفع ووسائل صرف المستحقات في الحسابات المعنية. ولا تزال متطلبات التحقق وإجراءات المعالجة والمواعيد خاضعة للاعتماد النهائي.",
    policyCancellationTitle: "إلغاء الطلبات",
    policyCancellationText: "لا تزال شروط الإلغاء والمراحل المسموح بها والأسباب المطلوبة وإجراءات المراجعة قيد الإعداد.",
    policyRefundsTitle: "المبالغ المستردة والتسويات",
    policyRefundsText: "لم تعتمد بعد شروط الاسترداد والجهة المسؤولة والمستندات المطلوبة وطرق التسوية. ولا تتضمن هذه الصفحة وعداً بنتيجة أو موعد للاسترداد.",
    policyDisputesTitle: "نزاعات الطلبات وتعذر التوصيل",
    policyDisputesText: "تعمل رابطة على إعداد آلية للإبلاغ عن الطلبات غير الصحيحة وتعذر الوصول أو التسليم ومشكلات التوصيل الأخرى.",
    policyVendorTitle: "مسؤوليات التاجر",
    policyVendorText: "يتوقع من التاجر تقديم معلومات دقيقة وتجهيز الطرد الصحيح وإتاحته للاستلام والإبلاغ عن تغييرات الطلب. ولا تزال معايير الخدمة التفصيلية قيد الإعداد.",
    policyRiderTitle: "مسؤوليات المندوب",
    policyRiderText: "يتوقع من المندوب الالتزام بتفاصيل المهمة والمحافظة على الطرود وتسجيل إجراءات الاستلام والتسليم والإبلاغ عن المشكلات.",
    policyPrivacyTitle: "الخصوصية",
    policyPrivacyText: "ستوضح رابطة بيانات الحساب والموقع والطلبات والمدفوعات التي تستخدمها وأسباب استخدامها. ولا تزال فترات الاحتفاظ والإفصاح وضوابط الأمان وحقوق المستخدم قيد المراجعة.",
    policyTermsTitle: "شروط الاستخدام",
    policyTermsText: "لم تعتمد بعد الشروط الملزمة لاستخدام رابطة وأهلية الحسابات وأدوار المنصة والمسؤولية وتسوية النزاعات. وهذه الصفحة لا تحل محل الشروط النهائية.",
    policySupportTitle: "الشكاوى والدعم",
    policySupportText: "تهدف رابطة إلى توفير قناة واضحة للشكاوى ودعم الحسابات وبلاغات التوصيل. وسيتم نشر بيانات التواصل الرسمية قبل الإطلاق العام.",
    policyPlaceholder: "هذه السياسة قيد الإعداد. سيتم نشر الشروط التفصيلية قبل بدء الخدمة المعنية.",
    policyUpdated: "آخر تحديث: ١٥ نوفمبر ٢٠٢٦",
    policiesLink: "السياسات والشفافية",
    registerVendor: "انضم كتاجر",
    contactLink: "تواصل مع رابطة",
    signupEyebrow: "انضم إلى رابطة", signupTitle: "أنشئ حساب المندوب.",
    signupIntro: "أدخل بيانات التسجيل أدناه.",
    fullName: "الاسم الكامل", civilName: "الاسم كما هو مكتوب في البطاقة المدنية",
    email: "البريد الإلكتروني", emailPlaceholder: "you@example.com",
    mobile: "رقم الهاتف", mobilePlaceholder: "رقم واتساب",
    password: "كلمة المرور", passwordPlaceholder: "٨ أحرف على الأقل",
    confirmPassword: "تأكيد كلمة المرور", confirmPlaceholder: "أدخل كلمة المرور مرة أخرى",
    passwordError: "يجب أن تتكون كلمة المرور من ٨ أحرف على الأقل.",
    matchError: "كلمتا المرور غير متطابقتين.",
    otpNotice: "نستخدم البريد الإلكتروني وكلمة المرور لإنشاء الحساب حالياً. سيتم حفظ رقم واتساب للتواصل، ويجري التحقق من البطاقة المدنية والموافقة من خلال تطبيق المندوبين.",
    continue: "متابعة", successEyebrow: "مندوبو رابطة",
    successTitle: "شكراً لتسجيلك.",
    successText: "تم استلام تسجيل حسابك. إذا طُلب تأكيد البريد الإلكتروني، يرجى تأكيده قبل تسجيل الدخول إلى بوابة المندوبين.",
    appNotice: "يمكنك الآن الانتقال إلى بوابة المندوبين وتسجيل الدخول بالبريد الإلكتروني وكلمة المرور. يظل التحقق من البطاقة المدنية وموافقة الإدارة إجراءً منفصلاً.",
    appComing: "فتح بوابة المندوبين", returnHome: "العودة إلى الصفحة الرئيسية",
  },
};

const infoSections = {
  about: {
    title: "aboutTitle", intro: "aboutIntro",
    sections: [
      ["aboutHeading1", "aboutText1"],
      ["aboutHeading2", "aboutText2"],
      ["aboutHeading3", "aboutText3"],
    ],
  },
  how: {
    title: "howTitle", intro: "howIntro",
    sections: [
      ["step1Title", "step1Text"], ["step2Title", "step2Text"],
      ["step3Title", "step3Text"], ["step4Title", "step4Text"],
      ["step5Title", "step5Text"], ["step6Title", "step6Text"],
    ],
    notice: "howNote",
  },
  vendors: {
    title: "vendorsTitle", intro: "vendorsIntro",
    sections: [
      ["vendorsHeading1", "vendorsText1"],
      ["vendorsHeading2", "vendorsText2"],
      ["vendorsHeading3", "vendorsText3"],
    ],
    notice: "vendorNotice",
  },
  riders: {
    title: "ridersTitle", intro: "ridersIntro",
    sections: [
      ["ridersHeading1", "ridersText1"],
      ["ridersHeading2", "ridersText2"],
      ["ridersHeading3", "ridersText3"],
    ],
    notice: "riderNotice",
  },
  contact: {
    title: "contactTitle", intro: "contactIntro",
    sections: [
      ["contactHeading1", "contactText1"],
      ["contactHeading2", "contactText2"],
      ["contactHeading3", "contactText3"],
    ],
    notice: "contactNotice",
  },
  policies: {
    title: "policiesTitle", intro: "policiesIntro",
    sections: [
      ["policyPricingTitle", "policyPricingText"],
      ["policyPaymentsTitle", "policyPaymentsText"],
      ["policyCancellationTitle", "policyCancellationText"],
      ["policyRefundsTitle", "policyRefundsText"],
      ["policyDisputesTitle", "policyDisputesText"],
      ["policyVendorTitle", "policyVendorText"],
      ["policyRiderTitle", "policyRiderText"],
      ["policyPrivacyTitle", "policyPrivacyText"],
      ["policyTermsTitle", "policyTermsText"],
      ["policySupportTitle", "policySupportText"],
    ],
    notice: "policyPlaceholder",
  },
} as const;


export type PortalInfoSection = "about" | "how" | "contact" | "policies";

export function getPortalInfoContent(section: PortalInfoSection, language: "en" | "ar") {
  const config = infoSections[section] as {
    title: string;
    intro: string;
    sections: readonly (readonly [string, string])[];
    notice?: string;
    updated?: string;
  };
  const dictionary = translations[language] as Record<string, string>;
  return {
    title: dictionary[config.title] || dictionary.aboutTitle || "RABTA",
    intro: dictionary[config.intro] || "",
    sections: config.sections.map(([heading, body]) => ({
      heading: dictionary[heading] || "",
      body: dictionary[body] || "",
    })),
    notice: config.notice ? dictionary[config.notice] || "" : "",
    updated: config.updated ? dictionary[config.updated] || "" : "",
  };
}

type TranslationKey = keyof typeof translations.en;

function App({ initialPage = "home" }: { initialPage?: Page }) {
  const [page, setPage] = useState<Page>(initialPage);
  const pageHistory = useRef<string[]>([]);
  useEffect(() => { const h = pageHistory.current; if (h[h.length - 1] !== page) h.push(page as string); }, [page]);
  const goBackPublic = () => { const h = pageHistory.current; h.pop(); let prev = h[h.length - 1] || "home"; if (prev === "info") prev = "home"; navigate(prev as Parameters<typeof navigate>[0]); };
  const [menuOpen, setMenuOpen] = useState(false);

  // RABTA_OUTSIDE_MENU_DISMISS
  useEffect(() => {
    if (!menuOpen) return;

    const insideMenu = ".menu-panel, .public-menu-panel, [aria-label='Toggle navigation menu'], [data-o-aria-label='Toggle navigation menu'], .rabta-language-toggle, .compact-language, .language-dropdown, .language-trigger";

    const dismissOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(insideMenu)) return;

      setMenuOpen(false);
    };

    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
    };

    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissEscape);

    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissEscape);
    };
  }, [menuOpen]);

  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem("rabta-language") === "ar" ? "ar" : "en"
  );
  const [darkMode, setDarkMode] = useState(
    () => localStorage.getItem("rabta-theme") === "dark"
  );
  const [info, setInfo] = useState<InfoSection>("about");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [registrationBusy, setRegistrationBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");

  const t = translations[language];
  const isArabic = language === "ar";

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = isArabic ? "rtl" : "ltr";
    localStorage.setItem("rabta-language", language);
  }, [language, isArabic]);

  useEffect(() => {
    localStorage.setItem("rabta-theme", darkMode ? "dark" : "light");
  }, [darkMode]);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("info");
    if (requested === "contact" || requested === "policies") {
      setInfo(requested);
      setPage("info");
    }
  }, []);

  const navigate = (next: Page) => {
    setPage(next);
    setMenuOpen(false);
    setError("");
    window.scrollTo(0, 0);
  };

  const openInfo = (section: InfoSection) => {
    setInfo(section);
    navigate("info");
  };

  const submitRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password.length < 8) {
      setError(t.passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError(t.matchError);
      return;
    }

    setRegistrationBusy(true);
    try {
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name.trim(),
            whatsapp_mobile: phone.trim(),
            account_type: "rider",
          },
        },
      });

      if (signupError) throw signupError;

      if (data.session) {
        window.location.assign("/rider/app");
        return;
      }

      navigate("success");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRegistrationBusy(false);
    }
  };

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setRegistrationBusy(true);

    try {
      const { data, error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (loginError) throw loginError;

      if (data.session) {
        window.location.assign("/rider/app");
        return;
      }

      setError("Sign-in could not be completed. Please try again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to sign in. Please check your details.");
    } finally {
      setRegistrationBusy(false);
    }
  };

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    setMenuOpen(false);
  };

  const currentInfo = infoSections[info];

  return (
    <div
      className={`app-shell ${darkMode ? "dark-mode" : ""}`}
      dir={isArabic ? "rtl" : "ltr"}
      lang={language}
    >
      <header className="topbar">

        {page === "download" && (
          <section className="form-section">
            <div className="form-narrow">
              <div className="content-card">
                <span className="eyebrow">RABTA RIDERS</span>
                <h1>{isArabic ? "حمّل تطبيق رابطة للمندوبين" : "Get the RABTA Rider App"}</h1>
                <p>{isArabic ? "أنشئ حسابك وسجّل بيانات التحقق داخل تطبيق المندوبين بعد تثبيته." : "Rider registration and verification take place inside the Rider app after installation."}</p>
                <div className="notice" role="status">
                  {isArabic ? "التنزيل غير متاح بعد. روابط التطبيقات ستُضاف عند نشر النسخ الرسمية." : "Downloads are not available yet. Official links will appear here when the apps are published."}
                </div>
                <div className="lp-grid lp-grid--2">
                  <article className="lp-card">
                    <h2>Android</h2>
                    <p>{isArabic ? "ملف APK الرسمي" : "Official Android APK"}</p>
                    <button className="button button-outline button-full" type="button" disabled>
                      {isArabic ? "قريباً" : "Coming soon"}
                    </button>
                  </article>
                  <article className="lp-card">
                    <h2>iPhone</h2>
                    <p>{isArabic ? "متجر App Store" : "Apple App Store"}</p>
                    <button className="button button-outline button-full" type="button" disabled>
                      {isArabic ? "قريباً" : "Coming soon"}
                    </button>
                  </article>
                </div>
                <button className="button button-primary button-full" type="button" onClick={() => navigate("home")}>
                  {isArabic ? "العودة إلى الصفحة الرئيسية" : "Back to home"}
                </button>
              </div>
            </div>
          </section>
        )}

        {page === "info" && (
          <M3Button
            className="back-icon"
            type="button"
            aria-label={t.back}
            onClick={() => goBackPublic()}
          >
            {isArabic ? "→" : "←"}
          </M3Button>
        )}

        <M3Button className="brand" type="button" onClick={() => navigate("home")}>
          <img className="brand-mark-image" src="/icons/rabta-master.svg" alt="" />
          <span>RABTA</span>
        </M3Button>

        <div className="topbar-actions">
          <M3Button
            className="theme-button"
            type="button"
            aria-label={darkMode ? t.lightMode : t.darkMode}
            title={darkMode ? t.lightMode : t.darkMode}
            onClick={() => setDarkMode(!darkMode)}
          >
            {darkMode ? "☀" : "☾"}
          </M3Button>
          <LanguageToggle language={language} onChange={changeLanguage} />
          <M3Button
            className="menu-button"
            type="button"
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
            onClick={() => {
              setMenuOpen(!menuOpen);
            }}
          >
            {menuOpen ? "✕" : "☰"}
          </M3Button>
        </div>
      </header>

            {menuOpen && (
        <nav className="menu-panel">
          <M3Button onClick={() => navigate("home")}>{t.home}</M3Button>
          <M3Button onClick={() => openInfo("about")}>{t.about}</M3Button>
          <M3Button onClick={() => openInfo("how")}>{t.how}</M3Button>
          {page === "home" && (
<M3Button onClick={() => openInfo("vendors")}>{t.vendors}</M3Button>
)}
          {page === "home" && (
<M3Button onClick={() => openInfo("riders")}>{t.riders}</M3Button>
)}
          <M3Button onClick={() => openInfo("contact")}>{t.contact}</M3Button>
          <M3Button onClick={() => openInfo("policies")}>{t.policiesLink}</M3Button>
        </nav>
      )}



      <main className="main-content">
        {page === "home" && (
          <section className="hero-section">
            <div className="hero-copy">
              <span className="eyebrow">{t.eyebrow}</span>
              <h1>
                {t.headline1}
                <br />
                {t.headline2}
                <br />
                <span>{t.headline3}</span>
              </h1>
              <p>{t.homeText}</p>
              <div className="hero-actions">
                <a
                  className="button button-primary button-large"
                  href="/vendor"
                >
                  {t.joinVendor}
                </a>
                <M3Button
                  className="button button-outline button-large"
                  onClick={() => navigate("download")}
                >
                  {t.joinRider}
                </M3Button>
              </div>
            </div>

            <HeroVisual language={language} />
          </section>
        )}

        {page === "home" && <LandingSections language={language} vendorLabel={t.joinVendor} riderLabel={t.joinRider} onRider={() => navigate("download")} />}

        {page === "info" && (
          <section className="form-section">
            <div className="form-narrow">
              <div className="content-card">
                <span className="eyebrow">{t.discover}</span>
                <h2>{t[currentInfo.title as TranslationKey]}</h2>
                <p>{t[currentInfo.intro as TranslationKey]}</p>

                {currentInfo.sections.map(([heading, text]) => (
                  <div className="info-block" key={heading}>
                    <h3>{t[heading as TranslationKey]}</h3>
                    <p>{t[text as TranslationKey]}</p>
                  </div>
                ))}

                {"notice" in currentInfo && currentInfo.notice && (
                  <div className="notice">
                    {t[currentInfo.notice as TranslationKey]}
                  </div>
                )}

                {info === "riders" && (
                  <M3Button
                    className="button button-primary button-full"
                    onClick={() => navigate("download")}
                  >
                    {isArabic ? "احصل على تطبيق المندوب" : "Get the Rider App"}
                  </M3Button>
                )}

                {info === "vendors" && (
                  <a
                    className="button button-primary button-full"
                    href="/vendor"
                  >
                    {t.registerVendor}
                  </a>
                )}
              </div>
            </div>
          </section>
        )}

        {page === "signup" && (
          <section className="form-section">
            <div className="form-narrow">
              <div className="dashboard-heading">
                <span className="eyebrow">{t.signupEyebrow}</span>
                <h2>{t.signupTitle}</h2>
                <p>{t.signupIntro}</p>
              </div>

              <form className="form-card" onSubmit={submitRegistration}>
                <div className="field">
                  <label htmlFor="name">{t.fullName}</label>
                  <input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t.civilName}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="email">{t.email}</label>
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.emailPlaceholder}
                    autoComplete="email"
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="phone">{t.mobile}</label>
                  <input
                    id="phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t.mobilePlaceholder}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="password">{t.password}</label>
                  <M3PasswordInput
                    id="password"

                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="confirmPassword">{t.confirmPassword}</label>
                  <M3PasswordInput
                    id="confirmPassword"

                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t.confirmPlaceholder}
                    required
                  />
                </div>

                {error && <div className="notice">{error}</div>}
                <div className="notice">{t.otpNotice}</div>

                <M3Button
                  className="button button-primary button-full"
                  type="submit"
                  disabled={registrationBusy}
                >
                  {registrationBusy ? "Please wait…" : t.continue}
                </M3Button>
              </form>

              <p style={{ textAlign: "center", marginTop: "18px" }}>
                Already have an account?{" "}
                <M3Button
                  type="button"
                  onClick={() => navigate("login")}
                  style={{
                    background: "none",
                    border: 0,
                    padding: 0,
                    color: "inherit",
                    font: "inherit",
                    fontWeight: 700,
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  Sign in
                </M3Button>
              </p>
            </div>
          </section>
        )}

        {page === "login" && (
          <section className="form-section">
            <div className="form-narrow">
              <div className="dashboard-heading">
                <span className="eyebrow">RABTA RIDERS</span>
                <h2>Welcome back.</h2>
                <p>Sign in to your rider account.</p>
              </div>

              <form className="form-card" onSubmit={submitLogin}>
                <div className="field">
                  <label htmlFor="loginEmail">{t.email}</label>
                  <input
                    id="loginEmail"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.emailPlaceholder}
                    autoComplete="email"
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="loginPassword">{t.password}</label>
                  <M3PasswordInput
                    id="loginPassword"

                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    autoComplete="current-password"
                    required
                  />
                </div>

                {error && <div className="notice">{error}</div>}

                <M3Button
                  className="button button-primary button-full"
                  type="submit"
                  disabled={registrationBusy}
                >
                  {registrationBusy ? "Please wait…" : "Sign in"}
                </M3Button>
              </form>

              <p style={{ textAlign: "center", marginTop: "18px" }}>
                New rider?{" "}
                <M3Button
                  type="button"
                  onClick={() => navigate("signup")}
                  style={{
                    background: "none",
                    border: 0,
                    padding: 0,
                    color: "inherit",
                    font: "inherit",
                    fontWeight: 700,
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  Create an account
                </M3Button>
              </p>
            </div>
          </section>
        )}

        {page === "success" && (
          <section className="form-section">
            <div className="form-narrow">
              <div className="content-card">
                <div className="role-icon">✓</div>
                <span className="eyebrow">{t.successEyebrow}</span>
                <h2>{t.successTitle}</h2>
                <p>{t.successText}</p>
                <div className="notice">{t.appNotice}</div>
                <M3Button
                  className="button button-primary button-full"
                  onClick={() => window.location.assign("/rider/app")}
                >
                  {t.appComing}
                </M3Button>
                <M3Button
                  className="button button-outline button-full"
                  onClick={() => navigate("home")}
                >
                  {t.returnHome}
                </M3Button>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="footer">
        <div>
          <strong>RABTA</strong>
          <p>{t.footer}</p>
        </div>
        <div className="footer-links">
          <M3Button type="button" onClick={() => openInfo("contact")}>{t.contactLink}</M3Button>
          <M3Button type="button" onClick={() => openInfo("policies")}>{t.policiesLink}</M3Button>
          <span>© {new Date().getFullYear()} RABTA</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
