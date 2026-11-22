export type RoutePoint = { lat: number; lng: number };
export type RouteResult = { km: number; minutes: number };

// Route provider. Swap this one function for a traffic-aware provider at go-live.
const cache = new Map<string, RouteResult>();

export async function getRoute(a: RoutePoint, b: RoutePoint): Promise<RouteResult> {
  const key = `${a.lat.toFixed(5)},${a.lng.toFixed(5)};${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('The route service is not available right now. Please try again.');
  const data = await res.json();
  const r = data?.routes?.[0];
  if (data?.code !== 'Ok' || !r) throw new Error('No road route was found between these locations.');
  const km = r.distance / 1000;
  const out = { km, minutes: Math.max(r.duration / 60, km * 0.8, 1) };
  cache.set(key, out);
  return out;
}
