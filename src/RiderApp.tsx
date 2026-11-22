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
const SUPPORT_WHATSAPP = ""; // Add the official RABTA support number later.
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

  const center = position ?? pickup ?? KUWAIT_CENTER;
  const line: LatLngExpression[] = [];
  if (position) line.push(position);
  if (pickup) line.push(pickup);
  points.forEach((s) => {
    line.push([s.delivery_lat!, s.delivery_lng!]);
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
            pathOptions={{ color: "#fff", weight: 3, fillColor: "#1677e8", fillOpacity: 1 }}
          >
            <Popup>Your current location</Popup>
          </CircleMarker>
        )}
        {pickup && (
          <CircleMarker
            center={pickup}
            radius={9}
            pathOptions={{ color: "#fff", weight: 3, fillColor: "#dc3939", fillOpacity: 1 }}
          >
            <Popup>Vendor pickup</Popup>
          </CircleMarker>
        )}
        {points.map((stop, index) => {
          const last = index === points.length - 1;
          const color =
            task.task_type === "single"
              ? "#159447"
              : last ? "#159447" : "#e4a51b";
          return (
            <CircleMarker
              key={stop.order_id}
              center={[stop.delivery_lat!, stop.delivery_lng!]}
              radius={8}
              pathOptions={{
                color: "#fff",
                weight: 3,
                fillColor: color,
                fillOpacity: 1,
              }}
            >
              <Popup>
                {stop.order_number} — {stop.customer_name}
                {task.task_type === "batch" && last ? " (final planned stop)" : ""}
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
        <span><i className="dot blue" /> Rider</span>
        <span><i className="dot red" /> Pickup</span>
        {task.task_type === "batch" && <span><i className="dot yellow" /> Pending stops</span>}
        <span><i className="dot green" /> Destination / final planned stop</span>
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
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [routeError, setRouteError] = useState("");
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
      const { data: stops, error: stopError } = await supabase
        .from("rider_task_orders")
        .select("id, order_id, stop_sequence, stop_status, order:delivery_orders(order_number, customer_name, delivery_address)")
        .eq("task_id", data.id)
        .order("stop_sequence");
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
        sorted.sort((a, b) => (a.roadKm ?? Infinity) - (b.roadKm ?? Infinity));
        setAvailable(sorted);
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

    const confirmed = window.confirm(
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
      setNotice(`Pickup confirmed for ${stop.order?.order_number ?? "package"}.`);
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

    const menu = reasons.map((reason, index) => `${index + 1}. ${reason}`).join("\\n");
    const choice = window.prompt(
      `Why are you skipping ${stop.order?.order_number ?? "this package"}?\\n\\n${menu}\\n\\nEnter a number:`,
    );
    if (choice === null) return;

    const index = Number(choice.trim()) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= reasons.length) {
      setError("Please select a valid skip reason from 1 to 11.");
      return;
    }

    let reason = reasons[index];
    if (reason === "Other") {
      const explanation = window.prompt("Explain the reason for skipping this package:");
      if (!explanation || !explanation.trim()) {
        setError("An explanation is required when selecting Other.");
        return;
      }
      reason = `Other: ${explanation.trim()}`;
    }

    setBusy(true);
    setError("");
    try {
      const { error: skipError } = await supabase.rpc("rider_skip_stop", {
        p_task_id: activeTask.id,
        p_order_id: stop.order_id,
        p_reason: reason,
      });
      if (skipError) throw skipError;
      setNotice(`${stop.order?.order_number ?? "Package"} skipped: ${reason}`);
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function completeStop(stop: TaskStop) {
    if (!activeTask) return;
    const result = window.prompt(
      "Type DELIVERED, FAILED or RETURNED for this stop.",
      "DELIVERED",
    );
    if (!result) return;
    const normalized = result.toLowerCase();
    if (!["delivered", "failed", "returned"].includes(normalized)) {
      setError("Please enter DELIVERED, FAILED or RETURNED.");
      return;
    }
    const note = window.prompt("Optional note for this stop:", "") ?? "";
    setBusy(true);
    setError("");
    try {
      const { error: stopError } = await supabase.rpc("rider_complete_stop", {
        p_task_id: activeTask.id,
        p_order_id: stop.order_id,
        p_result: normalized,
        p_note: note,
      });
      if (stopError) throw stopError;
      setNotice("Stop updated.");
      await refreshAll(userId!);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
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

  if (!sessionReady) {
    return <div className="rider-loading">Loading RABTA Rider…</div>;
  }

  if (!userId) {
    return (
      <main className={`rider-app ${portalInfo ? "rider-info-open" : ""}`} dir={language === "ar" ? "rtl" : "ltr"}>
        <header className="rider-header">
          {portalInfo && <M3Button className="rider-back-icon" type="button" aria-label="Back to Rider Portal" onClick={() => goBackInfo()}>←</M3Button>}
          <a className="rider-brand" href="/">RABTA <span>RIDER</span></a>
          <LanguageToggle language={language} onChange={setLanguage} />

        <M3Button className="rider-menu-toggle" type="button"
            aria-label="Toggle rider navigation" aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? "✕" : "☰"}</M3Button>
        </header>
        {menuOpen && (
          <nav className="rider-site-menu" aria-label="Rider portal navigation">
            <a href="/">Home</a>
            <M3Button type="button" onClick={() => { setPortalInfo("about"); setMenuOpen(false); }}>About RABTA</M3Button>
            <M3Button type="button" onClick={() => { setPortalInfo("how"); setMenuOpen(false); }}>How it works</M3Button>

            <M3Button type="button" onClick={() => { setPortalInfo("contact"); setMenuOpen(false); }}>Contact</M3Button>
            <M3Button type="button" onClick={() => { setPortalInfo("policies"); setMenuOpen(false); }}>Policies &amp; Transparency</M3Button>
          </nav>
        )}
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
    <main className={`rider-app ${portalInfo ? "rider-info-open" : ""}`} dir={language === "ar" ? "rtl" : "ltr"}>
      <header className="rider-header">
        {portalInfo && <M3Button className="rider-back-icon" type="button" aria-label="Back to Rider Portal" onClick={() => setPortalInfo(null)}>←</M3Button>}
        <a className="rider-brand" href="/">RABTA <span>RIDER</span></a>
          <LanguageToggle language={language} onChange={setLanguage} />
        <div className="rider-header-right">
          <span className="rider-online"><i /> Signed in</span>
          <M3Button className="rider-menu-toggle" type="button"
            aria-label="Toggle rider navigation" aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? "✕" : "☰"}</M3Button>
          <M3Button className="rider-logout" onClick={() => void logout()}>Log out</M3Button>
        </div>
      </header>
      {menuOpen && (
          <nav className="rider-site-menu" aria-label="Rider portal navigation">
            <a href="/">Home</a>
            <M3Button type="button" onClick={() => { setPortalInfo("about"); setMenuOpen(false); }}>About RABTA</M3Button>
            <M3Button type="button" onClick={() => { setPortalInfo("how"); setMenuOpen(false); }}>How it works</M3Button>

            <M3Button type="button" onClick={() => { setPortalInfo("contact"); setMenuOpen(false); }}>Contact</M3Button>
            <M3Button type="button" onClick={() => { setPortalInfo("policies"); setMenuOpen(false); }}>Policies &amp; Transparency</M3Button>
          </nav>
        )}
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
          <div className="rider-mobile-nav">
            {(["home", "history", "payouts", "profile", "support"] as Page[]).map((key) => (
              <M3Button key={key} className={page === key ? "active" : ""} onClick={() => setPage(key)}>
                {key === "home" ? "Home" : key === "history" ? "History" : key === "payouts" ? "Earnings" : key === "profile" ? "Profile" : "Support"}
              </M3Button>
            ))}
          </div>

          {error && <div className="rider-alert error">{error}</div>}
          {notice && <div className="rider-alert success">{notice}</div>}

          {page === "home" && (
            <>
              <div className="rider-page-heading">
                <div>
                  <div className="rider-eyebrow">RIDER DASHBOARD</div>
                  <h1>Available deliveries</h1>
                  <p className="rider-muted">Browse available single deliveries and bulk batches.</p>
                </div>
                <M3Button className="rider-outline" onClick={() => void refreshAll(userId)}>Refresh</M3Button>
              </div>

              {!approved && (
                <div className="rider-verification-banner">
                  <strong>Verification required</strong>
                  <p>You can browse available deliveries, but you cannot accept a task until RABTA approves your documents.</p>
                  <M3Button className="rider-primary small" onClick={() => setPage("profile")}>Complete verification</M3Button>
                </div>
              )}

              {currentTaskCard && (
                <section className="rider-panel rider-active-panel">
                  <div className="rider-panel-heading">
                    <div><div className="rider-eyebrow">YOUR ACTIVE TASK</div><h2>{activeTask?.task_type === "batch" ? "Bulk batch" : "Single delivery"}</h2></div>
                    <span className="rider-pill">{activeTask?.status.replace("_", " ")}</span>
                  </div>
                  <p className="rider-muted">Accepted {formatDate(activeTask?.accepted_at)}</p>
                  {activeStops.map((stop) => (
                    <div className="rider-stop-row" key={stop.id}>
                      <div>
                        <strong>{stop.order?.order_number ?? "Delivery"}</strong>
                        <span>{stop.order?.customer_name ?? "Customer"} · {stop.order?.delivery_address ?? ""}</span>
                        <small>Stop {stop.stop_sequence} · {stop.stop_status}</small>
                      </div>
                      {activeTask?.status === "accepted" && stop.stop_status === "pending" && (
                        <div className="rider-action-row">
                          <M3Button className="rider-primary small" disabled={busy} onClick={() => void pickupStop(stop)}>Confirm pickup</M3Button>
                          <M3Button className="rider-danger small" disabled={busy} onClick={() => void skipStop(stop)}>Skip package</M3Button>
                        </div>
                      )}
                      {["picked_up", "in_progress"].includes(activeTask?.status ?? "") && stop.stop_status === "picked_up" && (
                        <M3Button className="rider-outline small" disabled={busy} onClick={() => void completeStop(stop)}>Update stop</M3Button>
                      )}
                    </div>
                  ))}
                  <div className="rider-action-row">

                    {activeTask?.status === "picked_up" && (
                      <M3Button className="rider-primary" disabled={busy} onClick={() => void updateTask("start_delivery")}>Start delivery</M3Button>
                    )}
                    {activeTask?.status === "in_progress" && (
                      <M3Button className="rider-danger" disabled={busy} onClick={() => {
                        const reason = window.prompt("Explain why this task must be returned. Administrator review may be required.");
                        if (reason) void updateTask("request_reassignment", reason);
                      }}>Request return</M3Button>
                    )}
                  </div>
                </section>
              )}

              {routeError && <div className="rider-alert warning">{routeError}</div>}
              <div className="rider-results-heading">
                <h2>Available now</h2>
                <span>{available.length} tasks</span>
              </div>
              {available.length === 0 ? (
                <div className="rider-empty">
                  <div className="rider-empty-icon">⌁</div>
                  <h3>No available deliveries right now</h3>
                  <p>New vendor orders will appear here when available.</p>
                </div>
              ) : (
                <div className="rider-task-list">
                  {available.map((task) => {
                    const stops = task.routeOrder ?? task.orders ?? [];
                    const orderCount = task.task_type === "batch" ? stops.length : 1;
                    const hasCoordinates = task.pickup_lat != null && task.pickup_lng != null;
                    const mapTask = task.task_type === "single" ? task : { ...task, orders: stops };
                    return (
                      <article className="rider-task-card" key={`${task.task_type}-${task.task_key}`}>
                        <div className="rider-task-top">
                          <div>
                            <span className="rider-task-type">{task.task_type === "batch" ? "BULK BATCH" : "SINGLE DELIVERY"}</span>
                            <h3>{task.batch_number ?? task.order_number}</h3>
                            <p>{orderCount} {orderCount === 1 ? "delivery" : "deliveries"}</p>
                          </div>
                          <div className="rider-fee">
                            <strong>{money(task.service_fee ?? stops.reduce((sum, s) => sum + (s.service_fee ?? 0), 0))}</strong>
                            <small>RABTA service amount</small>
                          </div>
                        </div>
                        <div className="rider-route-summary">
                          <div><span className="route-pin pickup" /> <section><small>PICKUP</small><strong>{task.pickup_address}</strong></section></div>
                          {task.task_type === "single" ? (
                            <div><span className="route-pin destination" /><section><small>DESTINATION</small><strong>{task.delivery_address}</strong></section></div>
                          ) : stops.map((stop, index) => (
                            <div key={stop.order_id}>
                              <span className={`route-pin ${index === stops.length - 1 ? "destination" : "pending"}`} />
                              <section><small>STOP {index + 1} · {stop.order_number}</small><strong>{stop.delivery_address}</strong></section>
                            </div>
                          ))}
                        </div>
                        {hasCoordinates ? (
                          <RiderMap task={mapTask} position={position} />
                        ) : (
                          <div className="rider-map-missing">Pickup coordinates are not available for this task.</div>
                        )}
                        <div className="rider-metrics">
                          <div><small>Rider to pickup</small><strong>{task.roadKm != null ? `${task.roadKm.toFixed(1)} km` : "Route unavailable"}</strong></div>
                          <div><small>Pickup travel ETA</small><strong>{task.roadMinutes != null ? `${Math.round(task.roadMinutes)} min` : "—"}</strong></div>

                        </div>
                        {task.task_type === "batch" && (
                          <p className="rider-route-note">
                            Planned stop order is based on road-route distance. Confirm the route before accepting.
                          </p>
                        )}
                        <M3Button
                          className="rider-primary full"
                          disabled={busy || !approved || !!activeTask || (task.task_type === "batch" && stops.length < 2)}
                          onClick={() => void acceptTask(task)}
                        >
                          {!approved ? "Approval required" : activeTask ? "Complete active task first" : "Accept task"}
                        </M3Button>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {page === "history" && (
            <>
              <div className="rider-page-heading">
                <div><div className="rider-eyebrow">YOUR RECORD</div><h1>Task history</h1><p className="rider-muted">History is grouped by the Kuwait date you accepted each task.</p></div>
                <M3Button className="rider-outline" onClick={() => userId && void loadHistory(userId)}>Refresh</M3Button>
              </div>
              {history.length === 0 ? (
                <div className="rider-empty"><h3>No completed or resolved tasks yet</h3><p>Your task history will appear here.</p></div>
              ) : (
                <div className="rider-panel">
                  {Object.entries(
                    history.reduce<Record<string, Task[]>>((groups, task) => {
                      const date = task.history_date || task.accepted_at.slice(0, 10);
                      if (!groups[date]) groups[date] = [];
                      groups[date].push(task);
                      return groups;
                    }, {})
                  ).map(([date, tasks]) => (
                    <section className="rider-history-day" key={date}>
                      <h3 className="rider-history-date-heading">
                        {new Date(`${date}T12:00:00+03:00`).toLocaleDateString("en-GB", {
                          timeZone: "Asia/Kuwait",
                          weekday: "long",
                          day: "numeric",
                          month: "long",
                          year: "numeric"
                        })}
                      </h3>
                      {tasks.map((task) => (
                        <div className="rider-history-row" key={task.id}>
                          <div>
                            <strong>{task.task_type === "batch" ? "Bulk batch" : "Single delivery"}</strong>
                            <small>Accepted: {formatDate(task.accepted_at)}</small>
                            {task.picked_up_at && <small>Picked up: {formatDate(task.picked_up_at)}</small>}
                            {task.delivered_at && <small>Delivered: {formatDate(task.delivered_at)}</small>}
                            {task.returned_at && <small>Returned: {formatDate(task.returned_at)}</small>}
                            {task.cancelled_at && <small>Cancelled: {formatDate(task.cancelled_at)}</small>}
                          </div>
                          <span className={`rider-pill ${task.status}`}>{task.status.replace("_", " ")}</span>
                        </div>
                      ))}
                    </section>
                  ))}
                </div>
              )}
              <p className="rider-small">Customer phone numbers and private customer details are not displayed in history.</p>
            </>
          )}

          {page === "payouts" && <RiderPayouts />}
      {page === "profile" && (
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
                <M3Button className="rider-danger" onClick={() => void logout()}>Log out</M3Button>
              </section>
            </>
          )}

          {page === "support" && (
            <>
              <div className="rider-page-heading"><div><div className="rider-eyebrow">WE ARE HERE TO HELP</div><h1>Help & support</h1><p className="rider-muted">Guidance for common rider tasks.</p></div></div>
              {[
                ["Registration and verification","Register with your mobile number, verify your OTP, complete your profile and upload both sides of your Civil ID. You cannot accept deliveries until approved."],
                ["Accepting a delivery","Review the pickup, destinations, route and service amount before accepting. Acceptance commits you to the entire single order or bulk batch. You cannot cancel an accepted task yourself. Any emergency cancellation or return request must go through RABTA platform review and approval. Unauthorized cancellation or abandonment may result in a platform ban. You may have only one active task at a time."],
                ["Bulk deliveries","A bulk batch is one task with several delivery stops. Follow the displayed stop order and update each stop after its outcome."],
                ["Failed delivery or return","Record the actual outcome and contact RABTA support with the task details. Returns and reassignment may require administrator review."],
                ["Complaints and disputes","Keep relevant order numbers and explain the issue clearly. Do not share customer information publicly."],
              ].map(([title, body]) => (
                <details className="rider-help-item" key={title}>
                  <summary>{title}</summary><p>{body}</p>
                </details>
              ))}
              <section className="rider-panel">
                <h2>Contact RABTA</h2>
                <p className="rider-muted">The official support WhatsApp number will be connected here when supplied.</p>
                {SUPPORT_WHATSAPP ? (
                  <a className="rider-primary support-link" href={`https://wa.me/${SUPPORT_WHATSAPP}`} target="_blank" rel="noreferrer">Message RABTA support on WhatsApp</a>
                ) : (
                  <M3Button className="rider-outline" disabled>WhatsApp support not configured yet</M3Button>
                )}
              </section>
            </>
          )}
        </section>
      </div>
      <footer className="rider-footer">RABTA · Rider Portal · Kuwait</footer>
    </main>
  );
}
