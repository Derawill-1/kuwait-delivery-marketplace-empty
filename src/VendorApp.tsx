import { useAutoTranslate } from './lib/autoTranslate';
import { VendorPayDialog } from './VendorPayDialog';
import { VendorWallet } from './VendorWallet';
import VendorApiIntegration from './VendorApiIntegration';
import { VendorAlerts } from './VendorAlerts';
import { VendorCancelDialog } from './VendorCancelDialog';
import { reverseGeocode } from './lib/geocode';
import { M3Toast } from './components/ui/M3Toast';
import { VendorWhen } from './VendorWhen';
import { VendorHome } from './VendorHome';
import { VendorOrdersFilter, filterOrderGroups } from './VendorOrdersFilter';
import { orderMatches as orderTextMatches } from './orderStatus';
import { VendorQuote, vqPickup, vqPt } from './VendorQuote';
import { VendorOrderList } from './VendorOrderCards';
import { M3PasswordInput } from './components/ui/M3PasswordInput';
import { M3Button } from './components/ui/M3Components';
import { useEffect, useState, type FormEvent, useRef } from "react";
import { supabase } from "./lib/supabase";
import LocationPicker from "./LocationPicker";
import AddressFields, { type AddressValue } from "./AddressFields";
import "./VendorApp.css";
import { getPortalInfoContent } from "./App";
import LanguageToggle from "./LanguageToggle";

const DELIVERY_WINDOWS = [
  { start: "08:00", end: "11:00", label: "8:00 AM – 11:00 AM" },
  { start: "11:00", end: "14:00", label: "11:00 AM – 2:00 PM" },
  { start: "14:00", end: "17:00", label: "2:00 PM – 5:00 PM" },
  { start: "17:00", end: "20:00", label: "5:00 PM – 8:00 PM" },
  { start: "21:00", end: "00:00", label: "9:00 PM – 12:00 AM" },
];

function getKuwaitDate(offsetDays = 0): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuwait",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const year = Number(parts.find(p => p.type === "year")?.value);
  const month = Number(parts.find(p => p.type === "month")?.value);
  const day = Number(parts.find(p => p.type === "day")?.value);

  return new Date(Date.UTC(year, month - 1, day + offsetDays))
    .toISOString()
    .slice(0, 10);
}

function getKuwaitMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuwait",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const hour = Number(parts.find(p => p.type === "hour")?.value);
  const minute = Number(parts.find(p => p.type === "minute")?.value);

  return hour * 60 + minute;
}

function isKuwaitWindowExpired(end: string): boolean {
  const [hours, minutes] = end.split(":").map(Number);
  const endMinutes = hours * 60 + minutes || 1440;
  return getKuwaitMinutes() >= endMinutes;
}

function getDeliveryScheduleValues(
  type: "instant" | "same_day" | "scheduled",
  selectedDate: string,
  selectedWindow: string
) {
  if (type === "instant") {
    return {
      schedule_type: "instant",
      scheduled_date: null,
      delivery_window_start: null,
      delivery_window_end: null,
    };
  }

  const window = DELIVERY_WINDOWS.find(
    item => `${item.start}|${item.end}` === selectedWindow
  );

  if (!window) {
    throw new Error("Please select a valid delivery time window.");
  }

  const today = getKuwaitDate();
  const date = type === "same_day" ? today : selectedDate;

  if (!date) {
    throw new Error("Please select a delivery date.");
  }

  if (type === "scheduled" && date <= today) {
    throw new Error("Next-day or future delivery must use a future Kuwait date.");
  }

  if (type === "same_day" && isKuwaitWindowExpired(window.end)) {
    throw new Error("This same-day delivery window has expired. Please select a later window.");
  }

  return {
    schedule_type: type,
    scheduled_date: date,
    delivery_window_start: window.start,
    delivery_window_end: window.end,
  };
}

type VendorProfile = {
  vendor_number: string;
  business_name: string | null;
  mobile_number: string | null;
  business_category: string | null;
  location_address: string | null;
  location_area: string | null;
  location_block: string | null;
  location_street: string | null;
  location_building: string | null;
  pickup_instructions: string | null;
  location_lat: number | null;
  location_lng: number | null;
  account_status: string;
};

type DeliveryOrder = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_mobile: string;
  delivery_address: string;
  status: string;
  created_at: string;
  vendor_serial?: number | null;
  vendor_order_number?: string | null;
  rabta_service_fee?: number | null;
  payment_status?: string;
  credit_applied?: number | null;
  paid_at?: string | null;
  source_channel?: string | null;
  api_integration_vendor_user_id?: string | null;
  external_order_reference?: string | null;
  schedule_type: string;
  scheduled_date: string | null;
  delivery_window_start: string | null;
  delivery_window_end: string | null;
  batch_id: string | null;
  batch: { batch_number: string }[] | null;
};

type BulkDelivery = {
  id: string;
  customerName: string;
  customerMobile: string;
  address: AddressValue;
  lat: number | null;
  lng: number | null;
};

type Section = "overview" | "create" | "orders" | "notifications" | "settings" | "finance" | "api";

function formatScheduleDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kuwait",
  }).format(new Date(Date.UTC(year, month - 1, day, 9)));
}

function formatScheduleTime(value: string): string {
  const [hours, minutes] = value.split(":").map(Number);

  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2020, 0, 1, hours, minutes)));
}

function getDeliveryScheduleDisplay(order: DeliveryOrder) {
  if (order.schedule_type === "instant") {
    return {
      label: "Instant delivery",
      details: "Urgent delivery · As soon as possible",
    };
  }

  const label = order.schedule_type === "same_day"
    ? "Same-day delivery"
    : "Scheduled delivery";

  const date = order.scheduled_date
    ? formatScheduleDate(order.scheduled_date)
    : "Date not set";

  const start = order.delivery_window_start
    ? formatScheduleTime(order.delivery_window_start)
    : "";

  const end = order.delivery_window_end
    ? formatScheduleTime(order.delivery_window_end)
    : "";

  return {
    label,
    details: `${date}${start && end ? ` · ${start} – ${end}` : ""}`,
  };
}

function createEmptyBulkDelivery(): BulkDelivery {
  return {
    id: `${Date.now()}-${Math.random()}`,
    customerName: "",
    customerMobile: "",
    address: {
      area: "",
      block: "",
      street: "",
      building: "",
      instructions: "",
    },
    lat: null,
    lng: null,
  };
}

const categories = [
  "Clothing/Fashion",
  "Footwear",
  "Beauty",
  "Books",
  "Food",
  "Other",
];

function vendorErrorText(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message;
  const m = (e as { message?: unknown } | null)?.message;
  return typeof m === "string" && m ? m : fallback;
}

const navigation: { id: Section; label: string }[] = [
  { id: "overview", label: "Home" },
  { id: "create", label: "Request a rider" },
  { id: "orders", label: "Orders" },
  { id: "notifications", label: "Alerts" },
  { id: "settings", label: "Account" },
  { id: "finance", label: "Wallet" },
  { id: "api", label: "API Integration" },
];

export default function VendorApp() {
  const [menuOpen, setMenuOpen] = useState(false);

  // RABTA_OUTSIDE_MENU_DISMISS
  useEffect(() => {
    if (!menuOpen) return;

    const insideMenu = ".vendor-menu-panel, [aria-label='Toggle navigation menu'], [data-o-aria-label='Toggle navigation menu'], .rabta-language-toggle, .language-dropdown, .language-trigger";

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

  const [portalInfo, setPortalInfo] = useState<"about" | "how" | "contact" | "policies" | null>(null);
  const infoHistory = useRef<Array<typeof portalInfo>>([null]);
  useEffect(() => { const h = infoHistory.current; if (h[h.length - 1] !== portalInfo) h.push(portalInfo); }, [portalInfo]);
  const goBackInfo = () => { const h = infoHistory.current; h.pop(); setPortalInfo(h.length ? h[h.length - 1] : null); };
  const [language, setLanguage] = useState<"en" | "ar">(
    () => localStorage.getItem("rabta-language") === "ar" ? "ar" : "en"
  );
  const [darkMode, setDarkMode] = useState(
    () => localStorage.getItem("rabta-theme") === "dark"
  );

  useEffect(() => {
    localStorage.setItem("rabta-language", language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);

  useEffect(() => {
    localStorage.setItem("rabta-theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  const vendorText = language === "ar"
    ? {
        home: "الرئيسية",
        about: "عن رابطة",
        how: "كيف تعمل",
        vendors: "لأصحاب الأعمال",
        contact: "اتصل بنا",
        language: "اللغة",
        english: "English",
        arabic: "العربية",
        light: "الوضع الفاتح",
        dark: "الوضع الداكن",
      }
    : {
        home: "Home",
        about: "About RABTA",
        how: "How it works",
        vendors: "For Vendors",
        contact: "Contact",
        language: "Language",
        english: "English",
        arabic: "العربية",
        light: "Light mode",
        dark: "Dark mode",
      };

  const [mode, setMode] = useState<"login" | "register">("register");
  const [section, setSection] = useState<Section>("overview");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [mobile, setMobile] = useState("");
  const [category, setCategory] = useState("");
  const [profile, setProfile] = useState<VendorProfile | null>(null);
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletHistory, setWalletHistory] = useState<Array<Record<string, unknown>>>([]);
  const [cancellationCharges, setCancellationCharges] = useState<Array<Record<string, unknown>>>([]);
  const [rabtaPaymentAccount, setRabtaPaymentAccount] = useState<Record<string, unknown> | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerMobile, setCustomerMobile] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState<AddressValue>({
    area: "",
    block: "",
    street: "",
    building: "",
    instructions: "",
  });
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [orderMode, setOrderMode] = useState<"single" | "bulk">("single");
  const [orderFilter, setOrderFilter] = useState("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [toastOrders, setToastOrders] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<DeliveryOrder | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [payTarget, setPayTarget] = useState<{ ids: string[]; amount: number } | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [busyOrderIds, setBusyOrderIds] = useState<string[]>([]);
  useAutoTranslate(language);
  const [myPayments, setMyPayments] = useState<Array<Record<string, unknown>>>([]);
  async function loadMyPayments() {
    try {
      const r = await supabase.rpc("vendor_my_payments", { p_limit: 30 });
      if (!r.error) setMyPayments((r.data ?? []) as Array<Record<string, unknown>>);
    } catch {
      /* the payments list is optional */
    }
  }
  async function startPayment(ids: string[]): Promise<string> {
    setBusyOrderIds((cur) => [...cur, ...ids]);
    try {
      const r = await supabase.rpc("vendor_pay_orders_with_credit", { p_order_ids: ids });
      if (r.error) throw r.error;
      const res = r.data as { amount_to_pay?: number; paid?: boolean } | null;
      await loadOrders();
      await loadVendorFinance();

      if (res && Number(res.amount_to_pay ?? 0) > 0.0004) {
        setPayTarget({ ids, amount: Number(res.amount_to_pay) });
        return "due";
      }
      return "paid";
    } catch (e) {
      setError(vendorErrorText(e, "Could not apply your credit."));
      return "error";
    } finally {
      setBusyOrderIds((cur) => cur.filter((id) => !ids.includes(id)));
    }
  }
  function payOrder(order: DeliveryOrder) {
    void startPayment([order.id]);
  }
  async function sendOrderPayment(amount: number, reference: string) {
    if (!payTarget) return;
    setPayBusy(true);
    try {
      const r = await supabase.rpc("vendor_submit_payment_for_orders", {
        p_order_ids: payTarget.ids, p_amount: amount, p_payment_reference: reference,
      });
      if (r.error) throw r.error;
      setPayTarget(null);
      setMessage("Payment details sent. We will confirm as soon as RABTA verifies the transfer.");
      await loadOrders();
      await loadMyPayments();
    } catch (e) {
      setError(vendorErrorText(e, "Could not send the payment details."));
    } finally {
      setPayBusy(false);
    }
  }

  // Payment-first creation: nothing is created until the vendor has transferred the amount due
  // and supplied the transaction reference. The database creates the order(s) and the payment
  // record in one transaction (vendor_submit_order_with_payment) and is idempotent per key.
  const [pendingSubmitState, setPendingSubmit] = useState<null | {
    kind: "single" | "bulk"; orders: unknown[]; legs: unknown[]; singles: unknown[] | null;
    due: number; count: number; key: string;
  }>(null);
  function newIdempotencyKey() {
    try { return crypto.randomUUID(); } catch { return `k-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
  }
  async function submitPaymentFirst(reference: string, override?: NonNullable<typeof pendingSubmitState>) {
    const pendingSubmit = override ?? pendingSubmitState;
    if (!pendingSubmit) return;
    setPayBusy(true);
    setError("");
    try {
      const r = await supabase.rpc("vendor_submit_order_with_payment", {
        p_orders: pendingSubmit.orders,
        p_legs: pendingSubmit.legs,
        p_singles: pendingSubmit.singles,
        p_live_factor: 1,
        p_payment_reference: reference || null,
        p_idempotency_key: pendingSubmit.key,
      });
      if (r.error) throw r.error;
      const res = r.data as {
        paid?: boolean; amount_due?: number; batch_number?: string;
        orders?: { order_number: string; vendor_order_number?: string | null }[];
      } | null;
      if (!res?.orders?.length) throw new Error("The request was sent, but its confirmation was not returned. Check My orders before trying again.");
      const refs = res.orders.map((o) => `${o.vendor_order_number ? o.vendor_order_number + " · " : ""}${o.order_number}`);
      const label = res.batch_number ? `Bulk request · ${res.batch_number} · ${res.orders.length} deliveries` : refs[0];
      setMessage(res.paid
        ? `Request paid from your credit · ${label}`
        : `Payment details sent · ${label} · waiting for RABTA to verify your transfer. Riders will see it once it is confirmed.`);
      setPendingSubmit(null);
      setToastOrders(true);
      setQuoteInput(null);
      if (pendingSubmit.kind === "single") {
        setCustomerName(""); setCustomerMobile("");
        setDeliveryAddress({ area: "", block: "", street: "", building: "", instructions: "" });
        setDeliveryLat(null); setDeliveryLng(null);
      } else {
        setBulkOrders([createEmptyBulkDelivery(), createEmptyBulkDelivery()]);
      }
      setScheduleType("instant"); setScheduledDate(""); setSelectedWindow("08:00|11:00");
      await loadOrders();
      await loadVendorFinance();
      await loadMyPayments();
    } catch (e) {
      // Keep the pending submission (and its key) so a retry cannot create a duplicate.
      if (pendingSubmit.due <= 0.0004) setPendingSubmit(null);
      setError(vendorErrorText(e, "Could not send your request. Nothing was charged."));
    } finally {
      setPayBusy(false);
    }
  }
  function beginPaymentFirst(kind: "single" | "bulk", orders: unknown[], count: number) {
    if (!quoteInput || !quoteInput.legs || quoteInput.legs.length !== count) {
      throw new Error("The price is not ready yet. Check the addresses and wait for the price to appear.");
    }
    const total = Number(quoteInput.total ?? 0);
    const due = Math.max(0, Math.round((total - Math.min(walletBalance, total)) * 1000) / 1000);
    const next = { kind, orders, legs: quoteInput.legs, singles: kind === "bulk" ? quoteInput.singles : null, due, count, key: newIdempotencyKey() };
    setPendingSubmit(next);
    return next;
  }

  useEffect(() => {
    if (deliveryLat == null || deliveryLng == null) return;
    const ctl = new AbortController();
    const t = window.setTimeout(async () => {
      const r = await reverseGeocode(deliveryLat, deliveryLng, ctl.signal);
      if (!r) return;
      setDeliveryAddress((prev) => ({
        ...prev,
        area: prev.area || r.area,
        block: prev.block || r.block,
        street: prev.street || r.street,
        building: prev.building || r.building,
      }));
    }, 700);
    return () => { window.clearTimeout(t); ctl.abort(); };
  }, [deliveryLat, deliveryLng]);
  const [windowPrices, setWindowPrices] = useState<any[] | null>(null);
  const [quoteInput, setQuoteInput] = useState<any>(null);
  const [scheduleType, setScheduleType] = useState<"instant" | "same_day" | "scheduled">("instant");
  const [scheduledDate, setScheduledDate] = useState("");
  const [selectedWindow, setSelectedWindow] = useState("08:00|11:00");
  const [bulkOrders, setBulkOrders] = useState<BulkDelivery[]>([
    createEmptyBulkDelivery(),
    createEmptyBulkDelivery(),
  ]);

  const bulkGeo = useRef<Record<string, string>>({});
  useEffect(() => {
    const todo = bulkOrders.find((b) => b.lat != null && b.lng != null && bulkGeo.current[b.id] !== b.lat + "," + b.lng);
    if (!todo) return;
    const key = todo.lat + "," + todo.lng;
    const t = window.setTimeout(async () => {
      bulkGeo.current[todo.id] = key;
      const r = await reverseGeocode(todo.lat as number, todo.lng as number);
      if (!r) return;
      setBulkOrders((cur) => cur.map((b) => b.id !== todo.id ? b : {
        ...b,
        address: {
          ...b.address,
          area: b.address.area || r.area,
          block: b.address.block || r.block,
          street: b.address.street || r.street,
          building: b.address.building || r.building,
        },
      }));
    }, 900);
    return () => window.clearTimeout(t);
  }, [bulkOrders]);

  const [unreadAlerts, setUnreadAlerts] = useState(0);
  async function refreshUnread() {
    try {
      const r = await supabase.rpc("my_unread_notification_count");
      if (!r.error) setUnreadAlerts(Number(r.data ?? 0));
    } catch {
      /* alerts are optional */
    }
  }
  useEffect(() => {
    if (!profile) return;
    void refreshUnread();
    const t = window.setInterval(() => { void refreshUnread(); void loadOrders(); void loadMyPayments(); }, 45000);
    return () => window.clearInterval(t);
  }, [!!profile]);
  const [checkingSession, setCheckingSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { // autoLoadOrders
    if (profile) void loadOrders();
  }, [!!profile]);

  async function loadVendor(userId: string) {
    const { data, error: readError } = await supabase
      .from("vendor_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (readError) {
      setError(readError.message);
      return;
    }

    if (data) {
      setProfile(data as VendorProfile);
    } else {
      setProfile({
        vendor_number: "",
        business_name: "",
        mobile_number: "",
        business_category: "",
        location_address: "",
        location_area: "",
        location_block: "",
        location_street: "",
        location_building: "",
        pickup_instructions: "",
        location_lat: null,
        location_lng: null,
        account_status: "pending",
      });
    }
  }

  async function loadOrders() {
    setError("");
    const { data, error: readError } = await supabase
      .from("delivery_orders")
      .select("id, order_number, vendor_order_number, vendor_serial, rabta_service_fee, payment_status, credit_applied, paid_at, source_channel, api_integration_vendor_user_id, external_order_reference, customer_name, customer_mobile, delivery_address, status, created_at, schedule_type, scheduled_date, delivery_window_start, delivery_window_end, batch_id, batch:delivery_batches(batch_number)")
      .order("created_at", { ascending: false });

    if (readError) {
      setError(readError.message);
      return;
    }

    setOrders((data || []) as DeliveryOrder[]);
  }

  function cancelVendorOrder(order: DeliveryOrder) {
    setError("");
    setCancelTarget(order);
  }

  async function confirmCancelOrder(reason: string) {
    if (!cancelTarget) return;
    setCancelBusy(true);
    try {
      const { data, error: cancelError } = await supabase.rpc("rabta_vendor_cancel_order", {
        p_order_id: cancelTarget.id,
        p_reason: reason.trim(),
      });
      if (cancelError) throw cancelError;
      const info = (data ?? {}) as { charge_amount?: number; refunded_amount?: number };
      const charge = Number(info.charge_amount ?? 0);
      const refunded = Number(info.refunded_amount ?? 0);
      const label = cancelTarget.vendor_order_number || (cancelTarget.vendor_serial ? "#" + String(cancelTarget.vendor_serial).padStart(6, "0") : cancelTarget.order_number);
      setMessage("Order " + label + " cancelled · " + (refunded > 0 ? refunded.toFixed(3) + " KWD returned to your credit" : "") + (refunded > 0 && charge > 0 ? " · " : "") + (charge > 0 ? "charge " + charge.toFixed(3) + " KWD" : refunded > 0 ? "" : "no charge"));
      setCancelTarget(null);
      await loadOrders();
      await loadVendorFinance();
    } catch (e) {
      setError(vendorErrorText(e, "Unable to cancel this order."));
    } finally {
      setCancelBusy(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function checkSession() {
      const { data } = await supabase.auth.getSession();

      if (active && data.session) {
        await loadVendor(data.session.user.id);
      }

      if (active) setCheckingSession(false);
    }

    checkSession();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session) {
          window.setTimeout(() => {
            if (active) loadVendor(session.user.id);
          }, 0);
        } else if (active) {
          setProfile(null);
          setOrders([]);
        }
      }
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    setLoading(true);

    try {
      if (mode === "register") {
        if (!businessName.trim() || !mobile.trim()) {
          setError("Enter your business name and mobile number.");
          return;
        }

        const { data, error: signupError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: businessName.trim(),
              account_type: "vendor",
            },
          },
        });

        if (signupError) throw signupError;

        if (data.session && data.user) {
          const { error: insertError } = await supabase
            .from("vendor_profiles")
            .insert({
              user_id: data.user.id,
              business_name: businessName.trim(),
              mobile_number: mobile.trim(),
              business_category: category,
            });

          if (insertError) throw insertError;
          await loadVendor(data.user.id);
        } else {
          setMessage("Registration received. Check your email to confirm your account, then return here and log in.");
        }
      } else {
        const { data, error: loginError } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });

        if (loginError) throw loginError;
        if (data.user) await loadVendor(data.user.id);
      }
    } catch (err) {
      setError(vendorErrorText(err, "Something went wrong."));
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("Please log in again.");

      const { data: existing, error: checkError } = await supabase
        .from("vendor_profiles")
        .select("user_id")
        .eq("user_id", data.user.id)
        .maybeSingle();

      if (checkError) throw checkError;

      const pickupAddress = [
        profile.location_area,
        profile.location_block ? `Block ${profile.location_block}` : "",
        profile.location_street ? `Street ${profile.location_street}` : "",
        profile.location_building ? `Building ${profile.location_building}` : "",
      ].filter(Boolean).join(", ");

      if (!pickupAddress) {
        throw new Error("Please complete your pickup address.");
      }

      const values = {
        user_id: data.user.id,
        business_name: profile.business_name,
        mobile_number: profile.mobile_number,
        business_category: profile.business_category,
        location_address: pickupAddress,
        location_area: profile.location_area,
        location_block: profile.location_block,
        location_street: profile.location_street,
        location_building: profile.location_building,
        pickup_instructions: profile.pickup_instructions,
        location_lat: profile.location_lat,
        location_lng: profile.location_lng,
      };

      const result = existing
        ? await supabase.from("vendor_profiles").update(values).eq("user_id", data.user.id)
        : await supabase.from("vendor_profiles").insert(values);

      if (result.error) throw result.error;

      await loadVendor(data.user.id);
      setMessage("Your business profile has been saved.");
    } catch (err) {
      setError(vendorErrorText(err, "Unable to save profile."));
    } finally {
      setLoading(false);
    }
  }

  async function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        throw new Error("Please sign in again.");
      }

      if (!profile?.location_address?.trim()) {
        throw new Error("Save your business pickup address in Business settings first.");
      }

      const customerFullAddress = [
        deliveryAddress.area,
        `Block ${deliveryAddress.block}`,
        `Street ${deliveryAddress.street}`,
        `Building ${deliveryAddress.building}`,
      ].join(", ");

      const scheduleValues = getDeliveryScheduleValues(
        scheduleType,
        scheduledDate,
        selectedWindow
      );

      const next = beginPaymentFirst("single", [{
        customer_name: customerName.trim(),
        customer_mobile: customerMobile.trim(),
        delivery_address: customerFullAddress,
        delivery_area: deliveryAddress.area,
        delivery_block: deliveryAddress.block,
        delivery_street: deliveryAddress.street,
        delivery_building: deliveryAddress.building,
        delivery_instructions: deliveryAddress.instructions,
        delivery_lat: deliveryLat,
        delivery_lng: deliveryLng,
        pickup_instructions: profile.pickup_instructions || "",
        ...scheduleValues,
      }], 1);
      // Enough credit: no transfer needed, submit straight away. Otherwise the pay dialog collects the reference.
      if (next.due <= 0.0004) {
        setLoading(false);
        await submitPaymentFirst("", next);
        return;
      }
    } catch (err) {
      setError(vendorErrorText(err, "Unable to create order."));
    } finally {
      setLoading(false);
    }
  }

  function updateBulkDelivery(id: string, changes: Partial<BulkDelivery>) {
    setBulkOrders(current =>
      current.map(item => item.id === id ? { ...item, ...changes } : item)
    );
  }

  async function createBulkOrders(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        throw new Error("Please sign in again.");
      }

      if (!profile?.location_address?.trim()) {
        throw new Error("Save your business pickup address in Business settings first.");
      }

      if (bulkOrders.length < 2 || bulkOrders.length > 7) {
        throw new Error("A bulk batch must contain between 2 and 7 deliveries.");
      }

      const scheduleValues = getDeliveryScheduleValues(
        scheduleType,
        scheduledDate,
        selectedWindow
      );

      const preparedOrders = bulkOrders.map((item, index) => {
        const address = item.address;

        if (
          !item.customerName.trim() ||
          !item.customerMobile.trim() ||
          !address.area.trim() ||
          !address.block.trim() ||
          !address.street.trim() ||
          !address.building.trim()
        ) {
          throw new Error(`Complete all required details for delivery ${index + 1}.`);
        }

        return {
          customer_name: item.customerName.trim(),
          customer_mobile: item.customerMobile.trim(),
          delivery_address: [
            address.area.trim(),
            `Block ${address.block.trim()}`,
            `Street ${address.street.trim()}`,
            `Building ${address.building.trim()}`,
          ].join(", "),
          delivery_area: address.area.trim(),
          delivery_block: address.block.trim(),
          delivery_street: address.street.trim(),
          delivery_building: address.building.trim(),
          delivery_instructions: address.instructions || "",
          delivery_lat: item.lat,
          delivery_lng: item.lng,
          ...scheduleValues,
        };
      });

      const next = beginPaymentFirst("bulk", preparedOrders, preparedOrders.length);
      if (next.due <= 0.0004) {
        setLoading(false);
        await submitPaymentFirst("", next);
        return;
      }
    } catch (err) {
      setError(vendorErrorText(err, "Unable to create bulk batch."));
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
    setProfile(null);
    setMode("login");
    setOrders([]);
    setSection("overview");
    setMessage("");
  }

  function updateProfile(field: "business_name" | "mobile_number" | "business_category" | "location_area" | "location_block" | "location_street" | "location_building" | "pickup_instructions", value: string) {
    if (profile) setProfile({ ...profile, [field]: value });
  }

  function changeSection(next: Section) {
    setSection(next);
    setError("");
    setMessage("");
    if (next === "orders") loadOrders();
    if (next === "finance") void loadVendorFinance();
  }

  async function loadVendorFinance() {
    setError("");
    const [
      { data: summary, error: summaryError },
      { data: history, error: historyError },
      { data: account, error: accountError },
      { data: charges, error: chargesError },
    ] = await Promise.all([
      supabase.rpc("vendor_wallet_summary"),
      supabase.rpc("vendor_wallet_history", { p_limit: 50 }),
      supabase.rpc("vendor_active_payment_account"),
      supabase.rpc("vendor_outstanding_cancellation_charges"),
    ]);

    if (summaryError || historyError || accountError || chargesError) {
      setError(
        summaryError?.message ||
        historyError?.message ||
        accountError?.message ||
        chargesError?.message ||
        "Unable to load finance details."
      );
      return;
    }

    const summaryRow = Array.isArray(summary) ? summary[0] : summary;
    setWalletBalance(Number(summaryRow?.available_balance ?? 0));
    setWalletHistory((history ?? []) as Array<Record<string, unknown>>);
    setCancellationCharges((charges ?? []) as Array<Record<string, unknown>>);
    const accountRow = Array.isArray(account) ? account[0] : account;
    setRabtaPaymentAccount((accountRow ?? null) as Record<string, unknown> | null);
  }

  useEffect(() => {
    if (!profile) return;
    void loadVendorFinance();
    void loadMyPayments();
  }, [!!profile]);

  const orderGroups = Array.from(
    orders.reduce((groups, order) => {
      const key = order.batch_id ? `batch-${order.batch_id}` : `order-${order.id}`;
      const existing = groups.get(key);

      if (existing) {
        existing.orders.push(order);
      } else {
        groups.set(key, {
          batchId: order.batch_id,
          batchNumber: order.batch?.[0]?.batch_number || null,
          orders: [order],
        });
      }

      return groups;
    }, new Map<string, {
      batchId: string | null;
      batchNumber: string | null;
      orders: DeliveryOrder[];
    }>())
  ).map(([, group]) => group);

  if (checkingSession) {
    return <div className="vendor-app vendor-loading">Loading RABTA...</div>;
  }

  return (
    <div className={`vendor-app ${darkMode ? "dark-mode" : ""}`} dir={language === "ar" ? "rtl" : "ltr"}>
      <header className="vendor-header">
        {portalInfo && <M3Button className="vendor-back-icon" type="button" aria-label="Back to Vendor Portal" onClick={() => goBackInfo()}>←</M3Button>}
        <a className="vendor-brand" href="/" aria-label="RABTA home">
          <img className="vendor-brand-icon" src="/icons/rabta-master.svg" alt="" />
          <span>RABTA</span>
        </a>

        <div className="vendor-header-actions">
          <span className="vendor-header-label">VENDOR PORTAL</span>
          <M3Button
            className="vendor-header-control vendor-theme-left"
            type="button"
            aria-label={darkMode ? vendorText.light : vendorText.dark}
            title={darkMode ? vendorText.light : vendorText.dark}
            onClick={() => setDarkMode(!darkMode)}
          >
            {darkMode ? "☀" : "☾"}
          </M3Button>
          
          <M3Button
            className="vendor-header-control"
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? "✕" : "☰"}
          </M3Button>
        </div>
      </header>

      {menuOpen && (
        <nav className="vendor-menu-panel" aria-label="Vendor portal navigation">
          <a href="/">Home</a>
          <M3Button type="button" onClick={() => { setPortalInfo("about"); setMenuOpen(false); }}>About RABTA</M3Button>
          <M3Button type="button" onClick={() => { setPortalInfo("how"); setMenuOpen(false); }}>How it works</M3Button>

          <M3Button type="button" onClick={() => { setPortalInfo("contact"); setMenuOpen(false); }}>Contact</M3Button>
          <M3Button type="button" onClick={() => { setPortalInfo("policies"); setMenuOpen(false); }}>Policies &amp; Transparency</M3Button>
        </nav>
      )}

      <main className="vendor-main">
        {portalInfo ? (
          <section className="vendor-portal-info">
            {(() => {
              const content = getPortalInfoContent(portalInfo, language);
              return (
                <>
                  <span className="vendor-eyebrow">RABTA FOR BUSINESSES</span>
                  <h1>{content.title}</h1>
                  <p>{content.intro}</p>
                  {content.sections.map((item, index) => (
                    <div className="vendor-info-block" key={`${portalInfo}-${index}`}>
                      <h2>{item.heading}</h2>
                      <p>{item.body}</p>
                    </div>
                  ))}
                  {content.notice && <div className="vendor-info-notice">{content.notice}</div>}
                  {content.updated && <small>{content.updated}</small>}
                </>
              );
            })()}
          </section>
        ) : !profile ? (
          <section className="vendor-auth-card">
            <span className="vendor-eyebrow">RABTA FOR BUSINESSES</span>
            <h1>{mode === "login" ? "Welcome back." : "Join the RABTA network."}</h1>
            <p className="vendor-subtitle">
              {mode === "login" ? "Sign in to access your business account." : "Create your business account to get started."}
            </p>

            <form onSubmit={handleSubmit}>
              {mode === "register" && (
                <>
                  <label htmlFor="vendor-business-name">Business name</label>
                  <input id="vendor-business-name" value={businessName} onChange={(e) => setBusinessName(e.target.value)} required />
                  <label htmlFor="vendor-business-mobile">Business mobile number</label>
                  <input id="vendor-business-mobile" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} required />
                  <label htmlFor="vendor-business-category">Business category</label>
                  <select id="vendor-business-category" className="vendor-category-select" value={category} onChange={(e) => setCategory(e.target.value)} required>
                    <option value="" disabled>Select business category</option>
                    {categories.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </>
              )}

              <label htmlFor="vendor-login-email">Email address</label>
              <input id="vendor-login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <label htmlFor="vendor-login-password">Password</label>
              <M3PasswordInput id="vendor-login-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />

              {error && <div className="vendor-error">{error}</div>}
              {message && <div className="vendor-message">{message}</div>}

              <M3Button className="vendor-primary-button" type="submit" disabled={loading}>
                {loading ? "Please wait..." : mode === "login" ? "Sign in" : "Create vendor account"}
              </M3Button>
            </form>

            <p className="vendor-switch">
              {mode === "login" ? "New to RABTA? " : "Already registered? "}
              <M3Button type="button" onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError("");
                setMessage("");
              }}>
                {mode === "login" ? "Create account" : "Sign in"}
              </M3Button>
            </p>
          </section>
        ) : (
          <div className="vendor-dashboard">
            <aside className="vendor-sidebar">
              <div className="vendor-sidebar-heading">MENU</div>
              {navigation.map((item) => (
                <M3Button
                  key={item.id}
                  className={`vendor-nav-item ${section === item.id ? "active" : ""}`}
                  onClick={() => changeSection(item.id)}
                >
                  {item.label}{item.id === "notifications" && unreadAlerts > 0 ? <span className="vendor-badge">{unreadAlerts}</span> : null}
                </M3Button>
              ))}
            </aside>

            <section className="vendor-dashboard-content">
              <M3Toast kind="error" message={error} onClose={() => setError("")} />
              <M3Toast kind="success" message={message} action={toastOrders ? { label: "View orders", onClick: () => { setToastOrders(false); setMessage(""); changeSection("orders"); } } : undefined} onClose={() => { setToastOrders(false); setMessage(""); }} />
              {pendingSubmitState && pendingSubmitState.due > 0.0004 && <VendorPayDialog amount={pendingSubmitState.due} orderIds={Array.from({ length: pendingSubmitState.count }, (_, i) => String(i))} account={rabtaPaymentAccount} busy={payBusy} title="Pay to send your request" sendLabel="Send request" laterLabel="Back" onSend={(_a, ref) => void submitPaymentFirst(ref)} onLater={() => { if (!payBusy) setPendingSubmit(null); }} />}
              {payTarget && <VendorPayDialog amount={payTarget.amount} orderIds={payTarget.ids} account={rabtaPaymentAccount} busy={payBusy} onSend={sendOrderPayment} onLater={() => setPayTarget(null)} />}
              {cancelTarget && <VendorCancelDialog order={cancelTarget} busy={cancelBusy} onClose={() => setCancelTarget(null)} onConfirm={confirmCancelOrder} />}
              <div className="vendor-welcome">
                <div>
                  <span className="vendor-eyebrow">{profile.vendor_number ? "VENDOR ID · " + profile.vendor_number : "YOUR BUSINESS"}</span>
                  <h1>{profile.business_name || "Welcome to RABTA"}</h1>
                  <p>Send it. Track it. Delivered.</p>
                </div>
                <div className="vendor-status-wrap">
<span className="vendor-account-status">{profile.account_status}</span>
<small className="vendor-account-status-note">
{profile.account_status === 'pending'
  ? 'You can request riders right away. RABTA is still checking your contact details.'
  : profile.account_status === 'suspended'
    ? 'Your account is paused, so new requests are switched off. Please contact RABTA support.'
    : profile.account_status === 'active'
      ? ''
      : 'Your current account status is shown above.'}
</small>
</div>
              </div>

              {section === "overview" && (
                <VendorHome groups={orderGroups} onCancel={cancelVendorOrder} onPay={payOrder} profile={profile} orders={orders} onRequest={() => changeSection("create")} onOpenOrders={(f: string) => { setOrderFilter(f); changeSection("orders"); }} getSchedule={getDeliveryScheduleDisplay} />
              )}

              {section === "create" && (
                <div className="vendor-section">
                  <h2>Request a rider</h2>
                  <p className="vendor-section-description">
                    Tell us who to deliver to. A rider will collect from your business address.
                  </p>

                  <div className="vendor-card vendor-card--pickup">
                    <span>Pickup from</span>
                    <strong>{profile.location_address || "No business address saved"}</strong>
                  </div>

                  <div className="vendor-segment" style={{ display: "flex", gap: "10px", flexWrap: "wrap", margin: "18px 0" }}>
                    <M3Button
                      type="button"
                      className={`vendor-tile${orderMode === "single" ? " is-active" : ""}`}
                      onClick={() => {
                        setOrderMode("single");
                        setError("");
                        setMessage("");
                      }}
                    ><span className="vendor-tile__text"><strong>One delivery</strong><small>Send to one customer</small></span></M3Button>
                    <M3Button
                      type="button"
                      className={`vendor-tile${orderMode === "bulk" ? " is-active" : ""}`}
                      onClick={() => {
                        setOrderMode("bulk");
                        setError("");
                        setMessage("");
                      }}
                    ><span className="vendor-tile__text"><strong>Several deliveries</strong><small>2 to 7 customers, one trip</small></span></M3Button>
                  </div>

                  <VendorWhen scheduleType={scheduleType} setScheduleType={setScheduleType} scheduledDate={scheduledDate} setScheduledDate={setScheduledDate} selectedWindow={selectedWindow} setSelectedWindow={setSelectedWindow} windowPrices={windowPrices} />

                  {orderMode === "single" ? (
                  <form className="vendor-order-form" onSubmit={createOrder}>
                    <section className="vendor-card vendor-fieldset">
<h3>Who is receiving it?</h3>
<label>Customer name</label>
                    <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Enter customer's name" required />

                    <label>Customer mobile number</label>
                    <input type="tel" value={customerMobile} onChange={(e) => setCustomerMobile(e.target.value)} placeholder="Enter customer's mobile number" required />
</section>

                    <section className="vendor-card vendor-fieldset">
<h3>Where is it going?</h3>
<AddressFields
                      heading="Delivery address"
                      value={deliveryAddress}
                      onChange={setDeliveryAddress}
                      onLocationSelect={(lat, lng) => {
                        setDeliveryLat(lat);
                        setDeliveryLng(lng);
                      }}
                    />

                    <label>Pin the delivery spot on the map</label>
                    <LocationPicker
                      initialLat={deliveryLat}
                      initialLng={deliveryLng}
                      onSelect={(lat, lng) => {
                        setDeliveryLat(lat);
                        setDeliveryLng(lng);
                      }}
                    />
</section>

                    <VendorQuote pickup={vqPickup(profile)} stops={[vqPt(deliveryLat, deliveryLng)]} scheduleType={scheduleType} windowValue={selectedWindow} onWindows={setWindowPrices} onQuote={setQuoteInput} />




                    <M3Button className="vendor-primary-button" type="submit" disabled={loading}>
                      {loading ? "Sending…" : "Request a rider"}
                    </M3Button>
                  </form>
                  ) : (
                    <form className="vendor-order-form" onSubmit={createBulkOrders}>
                      <div className="vendor-card">
                        <strong>Several deliveries</strong>
                        <p>
                          Add 2 to 7 deliveries. One rider collects them all from your business address in a single trip.
                        </p>
                        <p>{bulkOrders.length} of 7 deliveries added</p>
                      </div>

                      {bulkOrders.map((item, index) => (
                        <div
                          key={item.id}
                          style={{
                            border: "1px solid #D5E3E4",
                            borderRadius: "14px",
                            padding: "16px",
                            margin: "16px 0",
                            display: "grid",
                            gap: "10px",
                          }}
                        >
                          <div style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "10px",
                          }}>
                            <h3>Delivery {index + 1}</h3>
                            {bulkOrders.length > 2 && (
                              <M3Button
                                type="button"
                                className="vendor-text-button"
                                onClick={() => setBulkOrders(current =>
                                  current.filter(order => order.id !== item.id)
                                )}
                              >
                                Remove
                              </M3Button>
                            )}
                          </div>

                          <label>Customer name</label>
                          <input
                            value={item.customerName}
                            onChange={e => updateBulkDelivery(item.id, { customerName: e.target.value })}
                            placeholder="Enter customer's name"
                            required
                          />

                          <label>Customer mobile number</label>
                          <input
                            type="tel"
                            value={item.customerMobile}
                            onChange={e => updateBulkDelivery(item.id, { customerMobile: e.target.value })}
                            placeholder="Enter customer's mobile number"
                            required
                          />

                          <AddressFields
                            heading={`Delivery ${index + 1} address`}
                            value={item.address}
                            onChange={address => updateBulkDelivery(item.id, { address })}
                            onLocationSelect={(lat, lng) => {
                              updateBulkDelivery(item.id, { lat, lng });
                            }}
                          />

                          <label>Pin the delivery spot on the map</label>
                          <LocationPicker
                            initialLat={item.lat}
                            initialLng={item.lng}
                            onSelect={(lat, lng) => {
                              updateBulkDelivery(item.id, { lat, lng });
                            }}
                          />
                        </div>
                      ))}

                      {bulkOrders.length < 7 && (
                        <M3Button
                          type="button"
                          className="vendor-text-button"
                          onClick={() => setBulkOrders(current =>
                            current.length < 7
                              ? [...current, createEmptyBulkDelivery()]
                              : current
                          )}
                        >
                          Add another delivery
                        </M3Button>
                      )}

                      <VendorQuote pickup={vqPickup(profile)} stops={bulkOrders.map((b) => vqPt(b.lat, b.lng))} scheduleType={scheduleType} windowValue={selectedWindow} onWindows={setWindowPrices} onQuote={setQuoteInput} />




                      <M3Button
                        className="vendor-primary-button"
                        type="submit"
                        disabled={loading || bulkOrders.length < 2 || bulkOrders.length > 7}
                      >
                        {loading ? "Sending…" : `Request a rider for ${bulkOrders.length} deliveries`}
                      </M3Button>
                    </form>
                  )}
                </div>
              )}

              {section === "orders" && (
                <div className="vendor-section">
                  <h2>Orders</h2>
                  <p className="vendor-section-description">Follow every delivery you have requested.</p>

                  {error && <div className="vendor-error">{error}</div>}

                  {orders.length === 0 ? (
                    <div className="vendor-placeholder">
                      <h3>No orders yet</h3>
                      <p>Requests you send will show up here.</p>
                    </div>
                  ) : (
                    <>
<label className="vendor-field">
  <span>Search orders</span>
  <input type="search" dir="auto" value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} placeholder="PP-00012, RBT-00045, customer or phone" />
</label>
<VendorOrdersFilter filter={orderFilter} onChange={setOrderFilter} orders={orders} />
<VendorOrderList groups={filterOrderGroups(orderGroups, orderFilter).filter((g: any) => !orderSearch.trim() || g.orders.some((o: any) => orderTextMatches(o, orderSearch)) || String(g.batchNumber ?? "").toLowerCase().includes(orderSearch.trim().toLowerCase()))} getSchedule={getDeliveryScheduleDisplay} onCancel={cancelVendorOrder} onPay={payOrder} busyIds={busyOrderIds} />
</>
                  )}

                  <M3Button className="vendor-text-button" onClick={loadOrders}>Refresh</M3Button>
                </div>
              )}

              {section === "notifications" && (
                <div className="vendor-section">
                  <h2>Alerts</h2>
                  <VendorAlerts onGo={(sec) => changeSection(sec as Section)} onChanged={refreshUnread} />
                </div>
              )}

              {section === "finance" && (
                <VendorWallet
                  balance={walletBalance}
                  history={walletHistory}
                  charges={cancellationCharges}
                  payments={myPayments}
                  orders={orders}
                />
              )}

              {section === "api" && <VendorApiIntegration />}

              {section === "settings" && (
                <div className="vendor-section">
                  <h2>Account</h2>
                  <p className="vendor-section-description">Manage your business profile and account preferences.</p>
                  <div className="vendor-settings-card">
                    <div className="vendor-id">
                      <span>Your vendor ID</span>
                      <strong>{profile.vendor_number || "Being generated"}</strong>
                    </div>

                    <form onSubmit={saveProfile}>
                      <label>Business name</label>
                      <input value={profile.business_name || ""} onChange={(e) => updateProfile("business_name", e.target.value)} required />

                      <label>Business mobile number</label>
                      <input type="tel" value={profile.mobile_number || ""} onChange={(e) => updateProfile("mobile_number", e.target.value)} required />

                      <label>Business category</label>
                      <select className="vendor-category-select" value={profile.business_category || ""} onChange={(e) => updateProfile("business_category", e.target.value)}>
                        <option value="" disabled>Select business category</option>
                        {categories.map((item) => <option key={item} value={item}>{item}</option>)}
                      </select>

                      <AddressFields
                        heading="Business pickup address"
                        value={{
                          area: profile.location_area || "",
                          block: profile.location_block || "",
                          street: profile.location_street || "",
                          building: profile.location_building || "",
                          instructions: profile.pickup_instructions || "",
                        }}
                        onChange={(address) => {
                          setProfile(current => current ? {
                            ...current,
                            location_area: address.area,
                            location_block: address.block,
                            location_street: address.street,
                            location_building: address.building,
                            pickup_instructions: address.instructions,
                          } : current);
                        }}
                        onLocationSelect={(lat, lng) => {
                          setProfile(current => current ? {
                            ...current,
                            location_lat: lat,
                            location_lng: lng,
                          } : current);
                        }}
                      />

                      <label>Pin your pickup spot on the map</label>
                      <LocationPicker
                        initialLat={profile.location_lat}
                        initialLng={profile.location_lng}
                        onSelect={(lat, lng) => {
                          setProfile(current => current ? {
                            ...current,
                            location_lat: lat,
                            location_lng: lng,
                          } : current);
                        }}
                      />

                      {error && <div className="vendor-error">{error}</div>}
                      {message && <div className="vendor-message">{message}</div>}

                      <M3Button className="vendor-primary-button" type="submit" disabled={loading}>
                        {loading ? "Saving..." : "Save changes"}
                      </M3Button>
                    </form>
                    <section className="vendor-account-controls">
                      <h3>Account preferences</h3>
                      <div className="vendor-account-control"><span>Language</span><LanguageToggle language={language} onChange={setLanguage} /></div>
                      <M3Button type="button" className="vendor-signout" onClick={logout}>Sign out</M3Button>
                    </section>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <footer className="vendor-footer">
        RABTA · Your Business. Your Rider. Connected.
      </footer>
    </div>
  );
}

void [DELIVERY_WINDOWS, getKuwaitDate, isKuwaitWindowExpired];
