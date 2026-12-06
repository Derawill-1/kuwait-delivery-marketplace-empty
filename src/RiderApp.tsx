import { RiderJobsScreen, RiderHistoryScreen, RiderAccountScreen, RiderHelpScreen, RiderBackBar } from './RiderScreens';
import { RiderTabs } from './RiderTabs';
import RiderEarnings from './RiderEarnings';
import { stopLabel } from './riderJobHelpers';
import { rankDispatchTasks } from './lib/dispatchRanking.mjs';


import { useRiderDialogs, } from './RiderDialogs';
import { M3PasswordInput } from './components/ui/M3PasswordInput';
import { M3Button } from './components/ui/M3Components';
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Popup,
  Polyline,
  useMap,
} from "react-leaflet";
import type { LatLngExpression } from "leaflet";
import { supabase } from "./lib/supabase";
import "leaflet/dist/leaflet.css";
import "./RiderApp.css";
import { getPortalInfoContent } from "./App";
import { useAutoTranslate } from "./lib/autoTranslate";
import LanguageToggle from "./LanguageToggle";
import RiderPayouts from "./RiderPayouts";

type Page = "home" | "history" | "profile" | "payouts" | "support";
type RiderProfile = {
  user_id: string;
  full_name: string | null;
  whatsapp_mobile: string | null;
  nationality: string | null;
  verification_status: string;
  civil_id_number?: string | null;
  civil_id_front_path?: string | null;
  civil_id_back_path?: string | null;
  profile_photo_path?: string | null;
  vehicle_type?: string | null;
  vehicle_registration?: string | null;
  payout_method?: string | null;
  payout_account?: string | null;
};
type Stop = {
  order_id: string;
  order_number: string;
  customer_name: string;
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  distance_km: number | null;
  eta_minutes: number | null;
  service_fee: number | null;
};
type AvailableTask = {
  task_type: "single" | "batch";
  task_key: string;
  order_id?: string;
  order_number?: string;
  batch_id?: string | null;
  batch_number?: string | null;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  customer_name?: string;
  delivery_address?: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  distance_km?: number | null;
  eta_minutes?: number | null;
  service_fee?: number | null;
  schedule_type: string;
  scheduled_date: string | null;
  window_start: string | null;
  window_end: string | null;
  created_at: string;
  orders?: Stop[];
  roadKm?: number | null;
  roadMinutes?: number | null;
  routeOrder?: Stop[];
  dispatchScore?: number;
  dispatchReasons?: string[];
  dispatchRank?: number;
};
type Task = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  history_date: string;
  picked_up_at: string | null;
  delivered_at: string | null;
  returned_at: string | null;
  cancelled_at: string | null;
  batch_id: string | null;
};
type TaskStop = {
  id: string;
  order_id: string;
  stop_sequence: number;
  stop_status: string;
  order?: {
    order_number: string;
    customer_name: string;
    delivery_address: string;
  };
};

const KUWAIT_CENTER: [number, number] = [29.3759, 47.9774];
const SUPPORT_WHATSAPP = "";
void SUPPORT_WHATSAPP; // Add the official RABTA support number later.
const ROUTING_URL = "https://router.project-osrm.org";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", {
    timeZone: "Asia/Kuwait",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
void formatDate;

function money(value?: number | null) {
  return value == null ? "Awaiting calculation" : `${Number(value).toFixed(3)} KD`;
}

function MapRecenter({ position }: { position: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(position, map.getZoom());
  }, [map, position]);
  return null;
}

function RiderMap({
  task,
  position,
}: {
  task: AvailableTask;
  position: [number, number] | null;
}) {
  const pickup: [number, number] | null =
    task.pickup_lat != null && task.pickup_lng != null
      ? [task.pickup_lat, task.pickup_lng]
      : null;

  const stops = task.routeOrder ?? task.orders ?? [];
  const singleStop: Stop[] =
    task.task_type === "single"
      ? [{
          order_id: task.order_id ?? "",
          order_number: task.order_number ?? "",
          customer_name: task.customer_name ?? "Customer",
          delivery_address: task.delivery_address ?? "",
          delivery_lat: task.delivery_lat ?? null,
          delivery_lng: task.delivery_lng ?? null,
          distance_km: task.distance_km ?? null,
          eta_minutes: task.eta_minutes ?? null,
          service_fee: task.service_fee ?? null,
        }]
      : stops;

  const points = singleStop.filter(
    (s) => s.delivery_lat != null && s.delivery_lng != null,
  );
  const coarse = (v: number) => Math.round(v * 100) / 100;

  const center = position ?? pickup ?? KUWAIT_CENTER;
  const line: LatLngExpression[] = [];
  if (position) line.push(position);
  if (pickup) line.push(pickup);
  points.forEach((s) => {
    line.push([coarse(s.delivery_lat!), coarse(s.delivery_lng!)]);
  });

  return (
    <div className="rider-map">
      <MapContainer
        center={center}
        zoom={11}
        scrollWheelZoom
        style={{ height: 280, width: "100%" }}
      >
        <MapRecenter position={center} />
        <TileLayer
          attribution="&copy; OpenStreetMap contributors"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {position && (
          <CircleMarker
            center={position}
            radius={9}
            pathOptions={{ color: "#fff", weight: 3, fillColor: "#202124", fillOpacity: 1 }}
          >
            <Popup>Your current location</Popup>
          </CircleMarker>
        )}
        {pickup && (
          <CircleMarker
            center={pickup}
            radius={9}
            pathOptions={{ color: "#fff", weight: 3, fillColor: "#159447", fillOpacity: 1 }}
          >
            <Popup>Vendor pickup</Popup>
          </CircleMarker>
        )}
        {points.map((stop, index) => {
          const last = index === points.length - 1;
          const color =
            task.task_type === "single"
              ? "#c43d3d"
              : last ? "#c43d3d" : "#e4a51b";
          return (
            <CircleMarker
              key={stop.order_id}
              center={[coarse(stop.delivery_lat!), coarse(stop.delivery_lng!)]}
              radius={8}
              pathOptions={{
                color: "#fff",
                weight: 3,
                fillColor: color,
                fillOpacity: 1,
              }}
            >
              <Popup>
                {task.task_type === "single" ? "Delivery area" : `Stop ${index + 1}`}
                {task.task_type === "batch" && last ? " · final stop" : ""}
              </Popup>
            </CircleMarker>
          );
        })}
        {line.length > 1 && (
          <Polyline
            positions={line}
            pathOptions={{ color: "#168653", weight: 4, opacity: 0.8, dashArray: "8 7" }}
          />
        )}
      </MapContainer>
      <div className="rider-map-legend">
        <span><i className="dot black" /> Rider</span>
        <span><i className="dot green" /> Pickup</span>
        {task.task_type === "batch" && <span><i className="dot yellow" /> Intermediate stops</span>}
        <span><i className="dot red" /> Destination / final stop</span>
      </div>
      <p className="rider-map-note">
        Map routes are indicative. Follow the live road-navigation directions when travelling.
      </p>
    </div>
  );
}

async function roadRoute(
  from: [number, number],
  to: [number, number],
): Promise<{ km: number; minutes: number; geometry?: LatLngExpression[] }> {
  const url =
    `${ROUTING_URL}/route/v1/driving/` +
    `${from[1]},${from[0]};${to[1]},${to[0]}` +
    "?overview=full&geometries=geojson&steps=false";
  const response = await fetch(url);
  if (!response.ok) throw new Error("Road route service unavailable.");
  const data = await response.json();
  if (!data.routes?.[0]) throw new Error("No road route found.");
  const route = data.routes[0];
  return {
    km: route.distance / 1000,
    minutes: route.duration / 60,
    geometry: route.geometry.coordinates.map(
      (point: [number, number]) => [point[1], point[0]] as LatLngExpression,
    ),
  };
}

async function arrangeBatchStops(
  pickup: [number, number],
  orders: Stop[],
): Promise<{ stops: Stop[]; km: number; minutes: number }> {
  const remaining = [...orders];
  const arranged: Stop[] = [];
  let current = pickup;
  let km = 0;
  let minutes = 0;

  while (remaining.length) {
    const candidates = remaining.filter(
      (s) => s.delivery_lat != null && s.delivery_lng != null,
    );
    if (!candidates.length) {
      arranged.push(...remaining);
      break;
    }

    const routes = await Promise.all(
      candidates.map(async (stop) => {
        const route = await roadRoute(
          current,
          [stop.delivery_lat!, stop.delivery_lng!],
        );
        return { stop, route };
      }),
    );

    routes.sort((a, b) => a.route.km - b.route.km);
    const chosen = routes[0];
    arranged.push(chosen.stop);
    km += chosen.route.km;
    minutes += chosen.route.minutes;
    current = [chosen.stop.delivery_lat!, chosen.stop.delivery_lng!];
    remaining.splice(remaining.findIndex((s) => s.order_id === chosen.stop.order_id), 1);
  }

  return { stops: arranged, km, minutes };
}

export default function RiderApp() {
  const [sessionReady, setSessionReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [page, setPage] = useState<Page>("home");
  const [menuOpen, setMenuOpen] = useState(false);

  // RABTA_OUTSIDE_MENU_DISMISS
  useEffect(() => {
    if (!menuOpen) return;

    const insideMenu = ".rider-site-menu, .rider-menu-panel, [aria-label='Toggle navigation menu'], [data-o-aria-label='Toggle navigation menu'], .rabta-language-toggle, .language-dropdown, .language-trigger";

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
  const [language, setLanguage] = useState<"en" | "ar">(() => {
    const saved = localStorage.getItem("rabta-language");
    return saved === "ar" || saved === "en"
      ? saved
      : (navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en";
  });

  useEffect(() => {
    localStorage.setItem("rabta-language", language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);
  useAutoTranslate(language);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [profile, setProfile] = useState<RiderProfile | null>(null);
  const [available, setAvailable] = useState<AvailableTask[]>([]);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeStops, setActiveStops] = useState<TaskStop[]>([]);
  const [history, setHistory] = useState<Task[]>([]);
  const [position, setPosition] = useState<[number, number] | null>(null);
  const dlg = useRiderDialogs(position);
  const [acctEdit, setAcctEdit] = useState(false);
  const [emergencyOpen,setEmergencyOpen]=useState(false);
  const [emergencyCategory,setEmergencyCategory]=useState("accident");
  const [emergencyDescription,setEmergencyDescription]=useState("");
  const [emergencyShareLocation,setEmergencyShareLocation]=useState(false);
  const [emergencySubmitting,setEmergencySubmitting]=useState(false);
  useEffect(() => {
    let l = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    if (!l) { l = document.createElement("link"); l.rel = "manifest"; document.head.appendChild(l); }
    l.href = "/manifest-rider.webmanifest";
  }, []);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("rabta-theme") === "dark");
  useEffect(() => {
    localStorage.setItem("rabta-theme", darkMode ? "dark" : "light");
    document.documentElement.classList.toggle("dark-mode", darkMode);
    document.documentElement.setAttribute("data-theme", darkMode ? "dark" : "light");
  }, [darkMode]);
  const posRef = useRef(position);
  useEffect(() => { posRef.current = position; }, [position]);
  useEffect(() => {
    if (!activeTask) return;
    const send = () => {
      const p = posRef.current;
      if (p) void supabase.rpc("rider_log_ping", { p_task_id: activeTask.id, p_lat: p[0], p_lng: p[1], p_accuracy: null });
    };
    send();
    const t = window.setInterval(send, 20000);
    return () => window.clearInterval(t);
  }, [activeTask?.id]);
  useEffect(() => {
    if (!activeTask) return;
    const holder: { lock: { release: () => Promise<void> } | null } = { lock: null };
    const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    const get = async () => {
      try { if (wl && document.visibilityState === "visible") holder.lock = await wl.request("screen"); } catch { /* optional */ }
    };
    void get();
    const onVis = () => { if (document.visibilityState === "visible") void get(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); void holder.lock?.release(); };
  }, [activeTask?.id]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [routeError, setRouteError] = useState("");
void routeError;
  const [profileForm, setProfileForm] = useState({
    full_name: "",
    nationality: "",
    civil_id_number: "",
    whatsapp_mobile: "",
    vehicle_type: "",
    vehicle_registration: "",
    payout_method: "WAMD",
    payout_account: "",
    payout_holder: "",
    payout_bank: "",
    payout_iban: "",
    payout_status: "not_set",
  });

  const approved = profile?.verification_status === "approved";

  const loadProfile = useCallback(async (id: string) => {
    const { data, error: readError } = await supabase
      .from("rider_profiles")
      .select("*")
      .eq("user_id", id)
      .maybeSingle();

    if (readError) throw readError;
    if (data) {
      setProfile(data as RiderProfile);
      setProfileForm({
        full_name: data.full_name ?? "",
        nationality: data.nationality ?? "",
        civil_id_number: data.civil_id_number ?? "",
        whatsapp_mobile: data.whatsapp_mobile ?? "",
        vehicle_type: data.vehicle_type ?? "",
        vehicle_registration: data.vehicle_registration ?? "",
        payout_method: "WAMD",
        payout_account: "",
        payout_holder: "",
        payout_bank: "",
        payout_iban: "",
        payout_status: "not_set",
      });
      const { data: payoutData, error: payoutError } = await supabase.rpc("rider_get_payout_destination");
      if (payoutError) throw payoutError;
      const payout = Array.isArray(payoutData) ? payoutData[0] : payoutData;
      if (payout) setProfileForm((current) => ({
        ...current,
        payout_method: payout.payout_method ?? "WAMD",
        payout_holder: payout.account_holder_name ?? "",
        payout_account: payout.wamd_number ?? "",
        payout_bank: payout.bank_name ?? "",
        payout_iban: payout.iban ?? "",
        payout_status: payout.verification_status ?? "pending",
      }));
    } else {
      const { data: authData } = await supabase.auth.getUser();
      const metadata = authData.user?.user_metadata ?? {};
      const { data: created, error: createError } = await supabase
        .from("rider_profiles")
        .insert({
          user_id: id,
          full_name: String(metadata.full_name ?? ""),
          whatsapp_mobile: String(metadata.whatsapp_mobile ?? phone),
          verification_status: "unsubmitted",
        })
        .select("*")
        .single();
      if (createError) throw createError;
      setProfile(created as RiderProfile);
    }
  }, [phone]);

  const loadActive = useCallback(async (id: string) => {
    const { data, error: readError } = await supabase
      .from("rider_tasks")
      .select("*")
      .eq("rider_user_id", id)
      .in("status", ["accepted", "picked_up", "in_progress", "review_required"])
      .maybeSingle();
    if (readError) throw readError;
    setActiveTask(data as Task | null);

    if (data) {
      const { data: stops, error: stopError } = await supabase.rpc(
        "rider_task_details",
        { p_task_id: data.id }
      );
      if (stopError) throw stopError;
      setActiveStops((stops ?? []) as unknown as TaskStop[]);
    } else {
      setActiveStops([]);
    }
  }, []);

  const loadHistory = useCallback(async (id: string) => {
    const { data, error: readError } = await supabase
      .from("rider_tasks")
      .select("*")
      .eq("rider_user_id", id)
      .in("status", ["delivered", "returned", "cancelled"])
      .order("accepted_at", { ascending: false });
    if (readError) throw readError;
    setHistory((data ?? []) as Task[]);
  }, []);

  const loadAvailable = useCallback(async () => {
    const { data, error: readError } = await supabase.rpc("rider_available_tasks");
    if (readError) throw readError;
    const tasks = (data ?? []) as AvailableTask[];
    setAvailable(tasks);
  }, []);

  const refreshAll = useCallback(async (id: string) => {
    setError("");
    try {
      await Promise.all([
        loadProfile(id),
        loadActive(id),
        loadHistory(id),
        loadAvailable(),
      ]);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [loadProfile, loadActive, loadHistory, loadAvailable]);

  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    let startY = 0, active = false, dist = 0;
    const onStart = (e: TouchEvent) => {
      const t = e.target as HTMLElement | null;
      if (window.scrollY > 0 || t?.closest?.(".leaflet-container,.m3-dialog,textarea,input,select")) { active = false; return; }
      startY = e.touches[0].clientY; active = true; dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!active) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0) { dist = 0; setPull(0); return; }
      dist = Math.min(dy * 0.5, 90);
      setPull(dist);
    };
    const onEnd = async () => {
      if (!active) return;
      active = false;
      if (dist >= 60 && userId) {
        setRefreshing(true); setPull(48);
        try { await refreshAll(userId); } finally { setRefreshing(false); setPull(0); }
      } else setPull(0);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
    };
  }, [userId, refreshAll]);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const id = data.session?.user.id ?? null;
      setUserId(id);
      if (id) await refreshAll(id);
      setSessionReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const id = session?.user.id ?? null;
      setUserId(id);
      if (id) {
        window.setTimeout(() => {
          if (mounted) void refreshAll(id);
        }, 0);
      } else {
        setProfile(null);
        setActiveTask(null);
        setActiveStops([]);
        setAvailable([]);
        setHistory([]);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [refreshAll]);

  useEffect(() => {
    if (!userId) return;
    const watch = navigator.geolocation?.watchPosition(
      (result) => setPosition([result.coords.latitude, result.coords.longitude]),
      () => setNotice("Location permission is off. Enable it to calculate road routes from your position."),
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 },
    );
    return () => {
      if (watch != null) navigator.geolocation.clearWatch(watch);
    };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel("rider-available-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "delivery_orders" }, () => {
        void loadAvailable();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, loadAvailable]);

  useEffect(() => {
    if (!position || !available.length) return;
    let cancelled = false;
    async function calculate() {
      setRouteError("");
      const sorted: AvailableTask[] = [];
      for (const task of available) {
        if (task.pickup_lat == null || task.pickup_lng == null) {
          sorted.push(task);
          continue;
        }
        try {
          const route = await roadRoute(position!, [task.pickup_lat, task.pickup_lng]);
          let next: AvailableTask = {
            ...task,
            roadKm: route.km,
            roadMinutes: route.minutes,
          };
          if (task.task_type === "batch" && task.orders?.length) {
            const plan = await arrangeBatchStops(
              [task.pickup_lat, task.pickup_lng],
              task.orders,
            );
            next = { ...next, routeOrder: plan.stops };
          }
          sorted.push(next);
        } catch {
          sorted.push(task);
          if (!cancelled) setRouteError("Some road routes could not be calculated. Missing routes are not estimated.");
        }
      }
      if (!cancelled) {
        setAvailable(rankDispatchTasks(sorted));
      }
    }
    void calculate();
    return () => { cancelled = true; };
  }, [position, available.length]);

  async function submitAuth() {
    setError("");
    setNotice("");
    setAuthBusy(true);
    try {
      if (authMode === "register") {
        if (!authName.trim() || !phone.trim()) {
          throw new Error("Enter your full name and WhatsApp mobile number.");
        }
        if (password.length < 8) {
          throw new Error("Password must contain at least 8 characters.");
        }

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: authName.trim(),
              whatsapp_mobile: phone.trim(),
              account_type: "rider",
            },
          },
        });
        if (signUpError) throw signUpError;

        if (data.session) {
          setNotice("Account created. Your rider profile is being prepared.");
        } else {
          setNotice("Account created. Check your email to confirm it, then sign in.");
        }
      } else {
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (loginError) throw loginError;
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setAuthBusy(false);
    }
  }

  async function acceptTask(task: AvailableTask) {
    if (!approved) {
      setError("Your rider account must be approved before accepting a delivery.");
      return;
    }
    if (activeTask) {
      setError("You already have an active task. Complete or resolve it before accepting another.");
      return;
    }

    const confirmed = await dlg.confirm(
      "IMPORTANT: RABTA ORDER ACCEPTANCE RULES\\n\\n" +
      "By accepting this task, you commit to completing it. This applies to the entire order or every delivery in a bulk batch.\\n\\n" +
      "You cannot cancel an accepted task yourself. If an emergency or serious issue prevents you from continuing, you must contact RABTA and request platform review and approval.\\n\\n" +
      "Cancelling, abandoning, or refusing an accepted task without platform approval may result in a ban from RABTA.\\n\\n" +
      "Do you understand and agree to these rules?"
    );

    if (!confirmed) return;

    setBusy(true);
    setError("");
    try {
      let sequence: string[] | null = null;
      let firstOrderId: string;

      if (task.task_type === "single") {
        firstOrderId = task.order_id!;
      } else {
        const stops = task.routeOrder ?? task.orders ?? [];
        if (stops.some((s) => s.delivery_lat == null || s.delivery_lng == null)) {
          throw new Error("Every bulk destination needs a map location before route-ordered acceptance.");
        }
        sequence = stops.map((s) => s.order_id);
        firstOrderId = sequence[0];
      }

      const { error: acceptError } = await supabase.rpc("rider_accept_task", {
        p_order_id: firstOrderId,
        p_order_sequence: sequence,
      });
      if (acceptError) throw acceptError;
      setNotice("Task accepted.");
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function updateTask(action: string, reason = "") {
    if (!activeTask) return;
    setBusy(true);
    setError("");
    try {
      const { error: updateError } = await supabase.rpc("rider_task_action", {
        p_task_id: activeTask.id,
        p_action: action,
        p_reason: reason,
      });
      if (updateError) throw updateError;
      setNotice("Task updated.");
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function pickupStop(stop: TaskStop) {
    if (!activeTask) return;
    setBusy(true);
    setError("");
    try {
      const { error: pickupError } = await supabase.rpc("rider_pickup_stop", {
        p_task_id: activeTask.id,
        p_order_id: stop.order_id,
      });
      if (pickupError) throw pickupError;
      setNotice(`Pickup confirmed for ${stopLabel(stop) || "package"}.`);
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function skipStop(stop: TaskStop) {
    if (!activeTask) return;

    const reasons = [
      "Vendor has no order",
      "Wrong order supplied",
      "Vendor gave incorrect address",
      "Vendor refuses to release order",
      "Vendor is closed",
      "Order already picked up",
      "Vendor mistreatment",
      "Unsafe pickup situation",
      "Vehicle breakdown",
      "Accident/emergency",
      "Other",
    ];

    const picked = await dlg.reason(`Why are you skipping ${stopLabel(stop) || "this package"}?`, reasons);
    if (!picked) return;
    const reason = picked;

    setBusy(true);
    setError("");
    try {
      const { error: skipError } = await supabase.rpc("rider_skip_stop", {
        p_task_id: activeTask.id,
        p_order_id: stop.order_id,
        p_reason: reason,
      });
      if (skipError) throw skipError;
      setNotice(`${stopLabel(stop) || "Package"} skipped: ${reason}`);
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function completeStop(stop: TaskStop) {
    if (!activeTask) return;
    const out = await dlg.stopResult(`Stop ${stop.stop_sequence} · ${stopLabel(stop) || "delivery"}`, stop.order_id);
    if (!out) return;
    const normalized = out.result;
    const note = out.note;
    setBusy(true);
    setError("");
    try {
      const { error: stopError } = await supabase.rpc(normalized === "delivered" ? "rider_complete_stop" : "rider_stop_not_delivered", {
        p_task_id: activeTask.id,
        p_order_id: stop.order_id,
        p_result: normalized,
        p_note: note,
      });
      if (stopError) throw stopError;
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitEmergencyReport() {
    if (!userId) return;
    if (!emergencyDescription.trim()) {
      setError("Briefly describe the emergency so RABTA can respond.");
      return;
    }
    if (emergencyShareLocation && !position) {
      setError("Your current location is unavailable. You can still submit the report without sharing GPS.");
      return;
    }
    setEmergencySubmitting(true);
    setError("");
    try {
      const { data, error: reportError } = await supabase.rpc("rider_report_emergency", {
        p_task_id: activeTask?.id ?? null,
        p_category: emergencyCategory,
        p_description: emergencyDescription.trim(),
        p_latitude: emergencyShareLocation && position ? position[0] : null,
        p_longitude: emergencyShareLocation && position ? position[1] : null,
      });
      if (reportError) throw reportError;
      setNotice(`Emergency report ${data?.report_number ?? ""} sent to RABTA Admin and Customer Care. Call 112 first if anyone is in immediate danger.`);
      setEmergencyOpen(false);
      setEmergencyDescription("");
      setEmergencyShareLocation(false);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setEmergencySubmitting(false);
    }
  }

  async function saveProfile() {
    if (!userId) return;
    setBusy(true);
    setError("");
    try {
      const { error: saveError } = await supabase
        .from("rider_profiles")
        .update({
          full_name: profileForm.full_name.trim(),
          nationality: profileForm.nationality.trim(),
          civil_id_number: profileForm.civil_id_number.trim(),
          whatsapp_mobile: profileForm.whatsapp_mobile.trim(),
          vehicle_type: profileForm.vehicle_type,
          vehicle_registration: profileForm.vehicle_registration.trim(),
        })
        .eq("user_id", userId);
      if (saveError) throw saveError;
      if (profileForm.payout_holder.trim() || profileForm.payout_account.trim() || profileForm.payout_iban.trim()) {
        const { error: payoutSaveError } = await supabase.rpc("rider_save_payout_destination", {
          p_method: profileForm.payout_method,
          p_account_holder_name: profileForm.payout_holder.trim(),
          p_wamd_number: profileForm.payout_method === "WAMD" ? profileForm.payout_account.trim() : null,
          p_bank_name: profileForm.payout_method === "IBAN" ? profileForm.payout_bank.trim() : null,
          p_iban: profileForm.payout_method === "IBAN" ? profileForm.payout_iban.trim() : null,
        });
        if (payoutSaveError) throw payoutSaveError;
      }
      setNotice("Profile saved. Any changed payout destination is pending verification.");
      await loadProfile(userId);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function uploadDocument(
    event: React.ChangeEvent<HTMLInputElement>,
    field: "civil_id_front_path" | "civil_id_back_path" | "profile_photo_path",
  ) {
    const file = event.target.files?.[0];
    if (!file || !userId) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("File must be 5 MB or smaller.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const extension = file.name.split(".").pop() || "jpg";
      const path = `${userId}/${field}-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("rider-private-documents")
        .upload(path, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { error: updateError } = await supabase
        .from("rider_profiles")
        .update({ [field]: path })
        .eq("user_id", userId);
      if (updateError) throw updateError;
      setNotice("Document uploaded.");
      await loadProfile(userId);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function submitVerification() {
    if (!userId || !profile) return;
    if (!profile.civil_id_front_path || !profile.civil_id_back_path) {
      setError("Upload both sides of your Civil ID before submitting.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { error: updateError } = await supabase.rpc(
        "rider_submit_verification"
      );
      if (updateError) throw updateError;
      setNotice("Documents submitted. Administrator approval is still required.");
      await loadProfile(userId);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    const { error: logoutError } = await supabase.auth.signOut();
    if (logoutError) setError(logoutError.message);
  }

  const currentTaskCard = useMemo(() => {
    if (!activeTask) return null;
    return activeTask;
  }, [activeTask]);
void currentTaskCard;

  if (!sessionReady) {
    return <div className="rider-loading">Loading RABTA Rider…</div>;
  }

  if (!userId) {
    return (
      <main className={`rider-app ${portalInfo ? "rider-info-open" : ""}${darkMode ? " dark-mode" : ""}`} dir={language === "ar" ? "rtl" : "ltr"}>
        <header className="rider-header">
          {portalInfo && <M3Button className="rider-back-icon" type="button" aria-label="Back to Rider Portal" onClick={() => goBackInfo()}>←</M3Button>}
          <a className="rider-brand" href="/"><img className="rider-brand-icon" src="/icons/rabta-master.svg" alt="" />RABTA <span>RIDER</span></a>
          <div className="rider-header-tools"><M3Button className="rider-theme-btn rider-theme-btn--left" type="button" aria-label="Switch light or dark mode" onClick={() => setDarkMode(!darkMode)}>{darkMode ? "☀" : "☾"}</M3Button></div>

                </header>
        
        {portalInfo && (
          <section className="rider-portal-info">
            {(() => {
              const content = getPortalInfoContent(portalInfo!, language);
              return (
                <>
                  <span className="rider-eyebrow">RABTA DELIVERY NETWORK</span>
                  <h1>{content.title}</h1>
                  <p>{content.intro}</p>
                  {content.sections.map((item, index) => (
                    <div className="rider-info-block" key={`${portalInfo}-${index}`}>
                      <h2>{item.heading}</h2>
                      <p>{item.body}</p>
                    </div>
                  ))}
                  {content.notice && <div className="rider-info-notice">{content.notice}</div>}
                  {content.updated && <small>{content.updated}</small>}
                </>
              );
            })()}
          </section>
        )}
        <section className="rider-auth-card">
          <div className="rider-eyebrow">RABTA DELIVERY NETWORK</div>
          <h1>{authMode === "register" ? "Create rider account" : "Welcome back"}</h1>
          <p className="rider-muted">
            Sign in or register with your email address and password.
          </p>
          {authMode === "register" && (
            <label>Full name as shown on Civil ID
              <input value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Full name" autoComplete="name" />
            </label>
          )}
          <label>Email address
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          </label>
          {authMode === "register" && (
            <label>WhatsApp mobile number
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+965..." inputMode="tel" />
            </label>
          )}
          <label>Password
            <M3PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete={authMode === "register" ? "new-password" : "current-password"} />
          </label>
          {error && <div className="rider-alert error">{error}</div>}
          {notice && <div className="rider-alert success">{notice}</div>}
          <section className="rider-panel" aria-label="Emergency support">
            <div className="rider-panel-heading"><h2>Emergency support</h2><M3Button type="button" className="danger" onClick={()=>setEmergencyOpen(true)}>Report emergency</M3Button></div>
            <p>If you are in immediate danger or someone needs urgent medical help, call Kuwait emergency services on <a href="tel:112">112</a> first. This RABTA report alerts the platform and does not replace emergency services.</p>
          </section>
          {emergencyOpen&&<section className="rider-panel" role="dialog" aria-modal="true" aria-labelledby="rider-emergency-title">
            <div className="rider-panel-heading"><h2 id="rider-emergency-title">Report an emergency</h2><M3Button type="button" className="rider-secondary" onClick={()=>setEmergencyOpen(false)}>Close</M3Button></div>
            <p className="rider-muted">You can report an emergency whether or not you currently have an accepted task. The task stage is attached by RABTA when available.</p>
            <label>Emergency type<select value={emergencyCategory} onChange={e=>setEmergencyCategory(e.target.value)}><option value="accident">Accident</option><option value="medical">Medical emergency</option><option value="threat">Threat or violence</option><option value="unsafe_location">Unsafe location</option><option value="vehicle_breakdown">Vehicle breakdown</option><option value="other">Other urgent situation</option></select></label>
            <label>What happened?<textarea value={emergencyDescription} onChange={e=>setEmergencyDescription(e.target.value)} maxLength={1000} rows={3} placeholder="Briefly describe what happened and what help is needed." required /></label>
            <label><input type="checkbox" checked={emergencyShareLocation} onChange={e=>setEmergencyShareLocation(e.target.checked)} /> Share my current GPS location with RABTA for this report only</label>
            {emergencyShareLocation&&!position&&<p className="rider-alert error">Current location is unavailable. You may submit without GPS.</p>}
            <div className="rider-panel-heading"><a href="tel:112">Call emergency services · 112</a><M3Button type="button" className="danger" disabled={emergencySubmitting||!emergencyDescription.trim()} onClick={()=>void submitEmergencyReport()}>{emergencySubmitting?"Sending report…":"Send emergency report"}</M3Button></div>
          </section>}
          <M3Button className="rider-primary" disabled={authBusy} onClick={() => void submitAuth()}>
            {authBusy ? "Please wait…" : authMode === "register" ? "Create account" : "Sign in"}
          </M3Button>
          <M3Button className="rider-link" onClick={() => {
            setError("");
            setNotice("");
            setAuthMode(authMode === "login" ? "register" : "login");
          }}>
            {authMode === "login" ? "New rider? Create an account" : "Already registered? Sign in"}
          </M3Button>
          <p className="rider-small">
            WhatsApp is saved as your contact number. Civil ID verification and rider approval are completed separately inside the rider portal.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className={`rider-app ${portalInfo ? "rider-info-open" : ""}${darkMode ? " dark-mode" : ""}`} dir={language === "ar" ? "rtl" : "ltr"}>
      {dlg.node}
      <div className="rptr" aria-hidden="true" style={{ height: pull }}>{pull > 0 ? (refreshing ? "Refreshing\u2026" : pull >= 60 ? "Release to refresh" : "Pull to refresh") : null}</div>
      <RiderTabs page={page} onPick={(id: string) => setPage(id as Page)} />
      <header className="rider-header">
        {portalInfo && <M3Button className="rider-back-icon" type="button" aria-label="Back to Rider Portal" onClick={() => setPortalInfo(null)}>←</M3Button>}
        <a className="rider-brand" href="/"><img className="rider-brand-icon" src="/icons/rabta-master.svg" alt="" />RABTA <span>RIDER</span></a>
          <div className="rider-header-tools"><M3Button className="rider-theme-btn rider-theme-btn--left" type="button" aria-label="Switch light or dark mode" onClick={() => setDarkMode(!darkMode)}>{darkMode ? "☀" : "☾"}</M3Button></div>
              </header>
      
        {portalInfo && (
          <section className="rider-portal-info">

            <span className="rider-eyebrow">RABTA DELIVERY NETWORK</span>
            <h1>{portalInfo === "about" ? "About RABTA for Riders" : portalInfo === "how" ? "How the Rider Platform Works" : portalInfo === "contact" ? "Contact RABTA" : "Policies & Transparency"}</h1>
            <p>{portalInfo === "about"
              ? "RABTA connects independent delivery riders with businesses that need delivery services. The rider portal helps riders review and manage delivery tasks."
              : portalInfo === "how"
                ? "Eligible riders can review available tasks, choose a delivery opportunity, collect the correct package, follow the delivery details and record the handover. Identity verification and approval are required before accepting deliveries."
                : portalInfo === "contact"
                  ? "For account, task or payout enquiries, use the RABTA support contact published in the app and official channels when service launches."
                  : "RABTA will publish its full rider service terms, task and payout rules, privacy information, cancellation rules and complaint process before launch."}</p>
            <M3Button type="button" onClick={() => { setPortalInfo("policies"); setMenuOpen(false); }}>Policies &amp; Transparency</M3Button>
          </section>
        )}

      <div className="rider-layout">
        <aside className="rider-sidebar">
          <div className="rider-side-title">RIDER PORTAL</div>
          {([
            ["home", "⌂", "Home"],
            ["history", "◷", "History"], ["payouts", "¤", "Earnings"],
            ["profile", "◎", "Profile"],
            ["support", "?", "Help & support"],
          ] as [Page, string, string][]).map(([key, icon, label]) => (
            <M3Button
              key={key}
              className={`rider-nav ${page === key ? "active" : ""}`}
              onClick={() => { setPage(key); setError(""); }}
            >
              <span>{icon}</span>{label}
            </M3Button>
          ))}
          <div className="rider-sidebar-foot">
            <div className="rider-status-label">ACCOUNT STATUS</div>
            <strong className={`rider-status ${approved ? "approved" : "pending"}`}>
              {profile?.verification_status ?? "Loading"}
            </strong>
          </div>
        </aside>

        <section className="rider-content">
          
          {error && <div className="rider-alert error">{error}</div>}
          {notice && <div className="rider-alert success">{notice}</div>}

          {page === "home" && (
        <RiderJobsScreen tasks={available} activeTask={activeTask} activeStops={activeStops} approved={approved} position={position}
          onAccept={(t: any) => acceptTask(t)} onPickup={(x: any) => pickupStop(x)} onSkip={(x: any) => skipStop(x)} onComplete={(x: any) => completeStop(x)}
          onUpdateTask={(a: any, r?: any) => updateTask(a, r)} confirm={dlg.confirm} ask={dlg.reason}
          renderMap={(t: any, stops: any[]) => (t.pickup_lat != null && t.pickup_lng != null) ? <RiderMap task={t.task_type === "single" ? t : { ...t, orders: stops }} position={position} /> : null}
          onOpenAccount={() => setPage("profile")} />
      )}

          {page === "history" && <RiderHistoryScreen history={history} />}

          {page === "payouts" && <RiderBackBar title="Earnings" onBack={() => setPage("profile")} />}
      {page === "payouts" && <><RiderEarnings /><RiderPayouts /></>}
      {page === "profile" && (acctEdit ? (<><RiderBackBar title="Profile and documents" onBack={() => setAcctEdit(false)} />{(<>

            <>
              <div className="rider-page-heading"><div><div className="rider-eyebrow">YOUR ACCOUNT</div><h1>Rider profile</h1><p className="rider-muted">Keep your identity and vehicle details up to date.</p></div></div>
              <section className="rider-panel">
                <div className="rider-panel-heading"><h2>Verification status</h2><span className={`rider-pill ${approved ? "approved" : ""}`}>{profile?.verification_status ?? "Loading"}</span></div>
                <p className="rider-muted">Only RABTA administrators can approve your account.</p>
                <div className="rider-form-grid">
                  <label>Full name (Civil ID)<input value={profileForm.full_name} onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })} /></label>
                  <label>Nationality<input value={profileForm.nationality} onChange={(e) => setProfileForm({ ...profileForm, nationality: e.target.value })} /></label>
                  <label>Civil ID number<input value={profileForm.civil_id_number} onChange={(e) => setProfileForm({ ...profileForm, civil_id_number: e.target.value })} /></label>
                  <label>WhatsApp mobile<input value={profileForm.whatsapp_mobile} onChange={(e) => setProfileForm({ ...profileForm, whatsapp_mobile: e.target.value })} /></label>
                  <label>Vehicle type
                    <select value={profileForm.vehicle_type} onChange={(e) => setProfileForm({ ...profileForm, vehicle_type: e.target.value })}>
                      <option value="">Select vehicle</option><option>Bike</option><option>Car</option>
                    </select>
                  </label>
                  <label>Vehicle registration<input value={profileForm.vehicle_registration} onChange={(e) => setProfileForm({ ...profileForm, vehicle_registration: e.target.value })} /></label>
                  <label>Payout method
                    <select value={profileForm.payout_method} onChange={(e) => setProfileForm({ ...profileForm, payout_method: e.target.value })}>
                      <option>WAMD</option><option>IBAN</option>
                    </select>
                  </label>
                  <label>Account holder name<input value={profileForm.payout_holder} onChange={(e) => setProfileForm({ ...profileForm, payout_holder: e.target.value })} /></label>
                  {profileForm.payout_method === "WAMD" ? <label>WAMD mobile number<input value={profileForm.payout_account} onChange={(e) => setProfileForm({ ...profileForm, payout_account: e.target.value })} /></label> : <>
                    <label>Bank name<input value={profileForm.payout_bank} onChange={(e) => setProfileForm({ ...profileForm, payout_bank: e.target.value })} /></label>
                    <label>IBAN<input value={profileForm.payout_iban} onChange={(e) => setProfileForm({ ...profileForm, payout_iban: e.target.value })} /></label>
                  </>}
                  <p className="rider-small">Payout destination status: {profileForm.payout_status}. Changing these details requires RABTA verification before payouts.</p>
                </div>
                <M3Button className="rider-primary" disabled={busy} onClick={() => void saveProfile()}>Save profile</M3Button>
              </section>
              <section className="rider-panel">
                <h2>Documents</h2>
                <p className="rider-muted">Upload clear images. Keep your Civil ID details accurate.</p>
                <div className="rider-upload-grid">
                  <label>Profile photo<input type="file" accept="image/*" onChange={(e) => void uploadDocument(e, "profile_photo_path")} /></label>
                  <label>Civil ID front<input type="file" accept="image/*" onChange={(e) => void uploadDocument(e, "civil_id_front_path")} /></label>
                  <label>Civil ID back<input type="file" accept="image/*" onChange={(e) => void uploadDocument(e, "civil_id_back_path")} /></label>
                </div>
                <p className="rider-small">
                  Uploads require the private rider document storage bucket and its access policies to be configured in Supabase.
                </p>
                <M3Button className="rider-primary" disabled={busy || !profile?.civil_id_front_path || !profile?.civil_id_back_path || profile?.verification_status === "approved"} onClick={() => void submitVerification()}>
                  Submit documents for approval
                </M3Button>
              </section>
              <section className="rider-panel">
                <h2>Account</h2>
                <p className="rider-muted">For account deletion, contact RABTA support so active tasks and records can be reviewed safely.</p>
                <div className="rider-account-preference"><span>Language</span><LanguageToggle language={language} onChange={setLanguage} /></div>
                <M3Button className="rider-danger" onClick={() => void logout()}>Log out</M3Button>
              </section>
            </>
          </>)}</>) : (<RiderAccountScreen profile={profile} onEdit={() => setAcctEdit(true)} onEarnings={() => setPage("payouts")} onLogout={() => void logout()} language={language} onLanguageChange={setLanguage} />))}

          {page === "support" && <RiderHelpScreen onInfo={(k: any) => setPortalInfo(k)} language={language} />}
        </section>
      </div>
      <footer className="rider-footer">RABTA · Rider Portal · Kuwait</footer>
    </main>
  );
}

void money;
