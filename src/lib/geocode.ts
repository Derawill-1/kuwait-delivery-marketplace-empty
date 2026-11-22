export type ParsedAddress = { area: string; block: string; street: string; building: string };
type Raw = Record<string, string | undefined>;

export function parseAddress(address: Raw | undefined, displayName = ''): ParsedAddress {
  const a = address || {};
  const text = [displayName, a.road, a.neighbourhood, a.quarter, a.suburb, a.city_district].filter(Boolean).join(', ');
  const block = /\b(?:block|blk)\.?\s*(\d+[A-Za-z]?)/i.exec(text)?.[1] || '';
  const road = (a.road || '').trim();
  const street =
    /\b(?:street|st\.?)\s*(\d+)/i.exec(road)?.[1] ||
    /\b(\d+)(?:st|nd|rd|th)?\s*street/i.exec(road)?.[1] ||
    (/^\d+$/.test(road) ? road : road.replace(/^street\s*/i, ''));
  const area = a.suburb || a.neighbourhood || a.city_district || a.quarter || a.city || a.town || a.village || '';
  return { area, block, street, building: a.house_number || '' };
}

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<ParsedAddress | null> {
  try {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lng), format: 'jsonv2', addressdetails: '1', 'accept-language': 'en', zoom: '18' });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, { signal });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || data.error) return null;
    return parseAddress(data.address, data.display_name);
  } catch {
    return null;
  }
}
