import { useEffect, useMemo, useState } from "react";
import "./RiderSplash.css";

type Role = "rider" | "vendor" | "admin";
const KEY = "rabta-splash-";

export default function RiderSplash({ role = "rider" }: { role?: Role }) {
  const reduced = useMemo(() => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  const dark = useMemo(() => {
    try {
      const saved = localStorage.getItem("rabta-theme");
      if (saved === "dark" || saved === "light") return saved === "dark";
    } catch { /* storage may be blocked */ }
    return !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  }, []);
  const [phase, setPhase] = useState<"in" | "out" | "gone">(() => {
    try {
      if (new URLSearchParams(window.location.search).has("splash")) return "in";
      return sessionStorage.getItem(KEY + role) ? "gone" : "in";
    } catch { return "in"; }
  });
  const labels = {
    rider: { name: "RIDER", line: "Pick up. Deliver. Get paid.", ar: "استلم. وصّل. اكسب." },
    vendor: { name: "VENDOR", line: "Create. Dispatch. Grow.", ar: "أنشئ الطلبات. أرسلها. انمُ." },
    admin: { name: "ADMIN", line: "Connect. Monitor. Improve.", ar: "اربط. راقب. طوّر." },
  }[role];

  useEffect(() => {
    if (phase !== "in") return;
    try { sessionStorage.setItem(KEY + role, "1"); } catch { /* ignore */ }
    const t = window.setTimeout(() => setPhase("out"), reduced ? 900 : 2200);
    return () => window.clearTimeout(t);
  }, [phase, reduced, role]);

  useEffect(() => {
    if (phase !== "out") return;
    const t = window.setTimeout(() => setPhase("gone"), 320);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;
  const cls = "rsplash rsplash--" + role + (dark ? " is-dark" : "") + (phase === "out" ? " is-out" : "");
  return (
    <div className={cls} role="status" aria-label={`RABTA ${labels.name}`} onClick={() => setPhase("out")}>
      <div className="rsplash__inner">
        {role === "rider" ? (
          <svg className="rsplash__scene" viewBox="0 0 240 110" aria-hidden="true" focusable="false">
            <path className="rsplash__route" pathLength="100" d="M28 84 C 70 84, 66 26, 120 38 S 186 78, 212 40" />
            <circle className="rsplash__from" cx="28" cy="84" r="7" />
            <g className="rsplash__to" transform="translate(212 28)"><path d="M0-16c-6 0-10 4.4-10 10 0 7.5 10 18 10 18s10-10.5 10-18c0-5.6-4-10-10-10z" /><circle cy="-6" r="3.6" className="rsplash__to-dot" /></g>
            <circle className="rsplash__rider" r="5.5" cx={reduced ? 212 : 0} cy={reduced ? 40 : 0}>
              {!reduced && <animateMotion dur="1.5s" begin="0.35s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1" path="M28 84 C 70 84, 66 26, 120 38 S 186 78, 212 40" />}
            </circle>
          </svg>
        ) : role === "vendor" ? (
          <svg className="rsplash__scene" viewBox="0 0 240 110" aria-hidden="true" focusable="false">
            <path className="rsplash__route" pathLength="100" d="M36 78 H204" />
            <path className="rsplash__from" d="M24 78V42l20-15 20 15v36z" />
            <path className="rsplash__to" d="M178 48h30v30h-30z" />
            <rect className="rsplash__package" x="0" y="0" width="14" height="14" rx="3" fill="var(--s-accent)">
              {!reduced && <animateMotion dur="1.6s" begin=".25s" fill="freeze" path="M36 58 H184" />}
            </rect>
          </svg>
        ) : (
          <svg className="rsplash__scene" viewBox="0 0 240 110" aria-hidden="true" focusable="false">
            <path className="rsplash__route" pathLength="100" d="M44 56L120 24L196 56L120 88Z M44 56L196 56 M120 24V88" />
            <circle className="rsplash__from rsplash__node" cx="44" cy="56" r="9" />
            <circle className="rsplash__to rsplash__node" cx="120" cy="24" r="9" />
            <circle className="rsplash__from rsplash__node" cx="196" cy="56" r="9" />
            <circle className="rsplash__to rsplash__node" cx="120" cy="88" r="9" />
            <circle className="rsplash__rider rsplash__node" cx="120" cy="56" r="7" />
          </svg>
        )}
        <div className="rsplash__brand">
          <img className="rsplash__icon" src={`/icons/rabta-${role}-192.png`} alt="" />
          <span className="rsplash__name">RABTA</span>
          <span className="rsplash__tag">{labels.name}</span>
        </div>
        <p className="rsplash__line">{labels.line}</p>
        <p className="rsplash__line rsplash__line--ar" lang="ar" dir="rtl">{labels.ar}</p>
      </div>
    </div>
  );
}
