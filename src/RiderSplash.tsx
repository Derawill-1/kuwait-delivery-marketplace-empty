import { useEffect, useMemo, useState } from "react";
import "./RiderSplash.css";

const KEY = "rabta-rider-splash";
const ROUTE = "M28 84 C 70 84, 66 26, 120 38 S 186 78, 212 40";

export default function RiderSplash() {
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
      return sessionStorage.getItem(KEY) ? "gone" : "in";
    } catch { return "in"; }
  });

  useEffect(() => {
    if (phase !== "in") return;
    try { sessionStorage.setItem(KEY, "1"); } catch { /* ignore */ }
    const t = window.setTimeout(() => setPhase("out"), reduced ? 900 : 2400);
    return () => window.clearTimeout(t);
  }, [phase, reduced]);

  useEffect(() => {
    if (phase !== "out") return;
    const t = window.setTimeout(() => setPhase("gone"), 320);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;
  const cls = "rsplash" + (dark ? " is-dark" : "") + (phase === "out" ? " is-out" : "");
  return (
    <div className={cls} role="status" aria-label="RABTA Rider" onClick={() => setPhase("out")}>
      <div className="rsplash__inner">
        <svg className="rsplash__scene" viewBox="0 0 240 110" aria-hidden="true" focusable="false">
          <path className="rsplash__route" pathLength="100" d={ROUTE} />
          <circle className="rsplash__from" cx="28" cy="84" r="7" />
          <g className="rsplash__to" transform="translate(212 28)">
            <path d="M0-16c-6 0-10 4.4-10 10 0 7.5 10 18 10 18s10-10.5 10-18c0-5.6-4-10-10-10z" />
            <circle cy="-6" r="3.6" className="rsplash__to-dot" />
          </g>
          <circle className="rsplash__rider" r="5.5" cx={reduced ? 212 : 0} cy={reduced ? 40 : 0}>
            {!reduced && <animateMotion dur="1.5s" begin="0.35s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1" path={ROUTE} />}
          </circle>
        </svg>
        <div className="rsplash__brand"><span className="rsplash__name">RABTA</span><span className="rsplash__tag">RIDER</span></div>
        <p className="rsplash__line">Pick up. Deliver. Get paid.</p>
        <p className="rsplash__line rsplash__line--ar" lang="ar" dir="rtl">استلم. وصّل. اكسب.</p>
      </div>
    </div>
  );
}
