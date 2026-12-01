import { parseAddress } from './lib/geocode';
import { M3Button } from './components/ui/M3Components';
import { useEffect, useState } from "react";

export type AddressValue = {
  area: string;
  block: string;
  street: string;
  building: string;
  instructions: string;
};

type Suggestion = {
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    suburb?: string;
    neighbourhood?: string;
    city_district?: string;
    city?: string;
    town?: string;
    village?: string;
  };
};

type Props = {
  value: AddressValue | null | undefined;
  onChange: (value: AddressValue) => void;
  onLocationSelect?: (lat: number, lng: number) => void;
  heading?: string;
};

export default function AddressFields({
  value,
  onChange,
  onLocationSelect,
  heading = "Address details",
}: Props) {
  // Database-backed address fields can be null even when the form expects strings.
  // Normalize once so rendering and edits never call string methods on null.
  const safeValue: AddressValue = {
    area: value?.area ?? "",
    block: value?.block ?? "",
    street: value?.street ?? "",
    building: value?.building ?? "",
    instructions: value?.instructions ?? "",
  };
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const fullAddress = [
    safeValue.building.trim() ? `House ${safeValue.building.trim()}` : "",
    safeValue.street.trim() ? `Street ${safeValue.street.trim()}` : "",
    safeValue.block.trim() ? `Block ${safeValue.block.trim()}` : "",
    safeValue.area.trim(),
    "Kuwait",
  ]
    .filter(Boolean)
    .join(", ");

  useEffect(() => {
    if (!showSuggestions || safeValue.area.trim().length < 3) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setSearching(true);

      try {
        const params = new URLSearchParams({
          q: fullAddress,
          format: "jsonv2",
          addressdetails: "1",
          countrycodes: "kw",
          limit: "5",
          "accept-language": "en",
        });

        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?${params.toString()}`,
          { signal: controller.signal }
        );

        if (!response.ok) throw new Error("Address search unavailable");

        const results = (await response.json()) as Suggestion[];
        setSuggestions(results);
      } catch (error) {
        if (error instanceof Error && error.name !== "AbortError") {
          setSuggestions([]);
        }
      } finally {
        setSearching(false);
      }
    }, 1200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    fullAddress,
    showSuggestions,
    safeValue.area,
  ]);

  function update(field: keyof AddressValue, text: string) {
    onChange({ ...safeValue, [field]: text });
    setShowSuggestions(true);
  }

  function chooseSuggestion(item: Suggestion) {
    const parsed = parseAddress(item.address as Record<string, string | undefined>, item.display_name);
    onChange({
      ...safeValue,
      area: parsed.area || safeValue.area,
      block: parsed.block || safeValue.block,
      street: parsed.street || safeValue.street,
      building: parsed.building || safeValue.building,
    });
    setSuggestions([]);
    setShowSuggestions(false);
    onLocationSelect?.(Number(item.lat), Number(item.lon));
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "12px",
    border: "1px solid #d5ddd8",
    borderRadius: "9px",
    fontSize: "15px",
    background: "#fff",
    color: "#14262A",
  };

  const labelStyle: React.CSSProperties = {
    display: "block",
    marginBottom: "7px",
    fontWeight: 600,
    fontSize: "14px",
  };

  return (
    <div style={{ marginBottom: "18px" }}>
      <h3 style={{ fontSize: "16px", marginBottom: "15px" }}>{heading}</h3>

      <div style={{ position: "relative", marginBottom: "13px" }}>
        <label style={labelStyle}>Area</label>
        <input
          style={inputStyle}
          value={safeValue.area}
          onChange={(e) => update("area", e.target.value)}
          onFocus={() => {
            if (safeValue.area.trim().length >= 3) {
              setShowSuggestions(true);
            }
          }}
          placeholder="Start typing an area in Kuwait"
          autoComplete="off"
          required
        />

        {searching && (
          <small style={{ display: "block", marginTop: "5px" }}>
            Searching full address...
          </small>
        )}

        {showSuggestions && suggestions.length > 0 && (
          <div
            style={{
              position: "absolute",
              top: "100%",
              left: 0,
              right: 0,
              zIndex: 1000,
              background: "#fff",
              border: "1px solid #d5ddd8",
              borderRadius: "9px",
              boxShadow: "0 5px 15px rgba(0,0,0,0.12)",
              maxHeight: "220px",
              overflowY: "auto",
            }}
          >
            {suggestions.map((item, index) => (
              <M3Button
                type="button"
                key={`${item.lat}-${item.lon}-${index}`}
                onClick={() => chooseSuggestion(item)}
                style={{
                  display: "block",
                  width: "100%",
                  padding: "11px",
                  border: 0,
                  borderBottom: "1px solid #edf0ed",
                  background: "#fff",
                  color: "#14262A",
                  textAlign: "left",
                  fontSize: "13px",
                }}
              >
                {item.display_name}
              </M3Button>
            ))}
          </div>
        )}

        {showSuggestions &&
          !searching &&
          safeValue.area.trim().length >= 3 &&
          suggestions.length === 0 && (
            <small style={{ display: "block", marginTop: "5px" }}>
              No matching location found. You can still select the location manually on the map.
            </small>
          )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
        <div>
          <label style={labelStyle}>Block</label>
          <input
            style={inputStyle}
            value={safeValue.block}
            onChange={(e) => update("block", e.target.value)}
            placeholder="Block number"
            required
          />
        </div>

        <div>
          <label style={labelStyle}>Street</label>
          <input
            style={inputStyle}
            value={safeValue.street}
            onChange={(e) => update("street", e.target.value)}
            placeholder="Street number/name"
            required
          />
        </div>
      </div>

      <div style={{ marginTop: "13px" }}>
        <label style={labelStyle}>House / Building number</label>
        <input
          style={inputStyle}
          value={safeValue.building}
          onChange={(e) => update("building", e.target.value)}
          placeholder="House or building number"
          required
        />
      </div>

      <div style={{ marginTop: "13px" }}>
        <label style={labelStyle}>Special instructions</label>
        <textarea
          style={{ ...inputStyle, minHeight: "75px", resize: "vertical" }}
          value={safeValue.instructions}
          onChange={(e) => update("instructions", e.target.value)}
          placeholder="Apartment, floor, entrance, landmark or other directions (optional)"
          rows={3}
        />
      </div>

      <small style={{ display: "block", marginTop: "8px", color: "#68756d" }}>
        Suggestions use the full address where available. Check the result and adjust the pin on the map if necessary.
      </small>
    </div>
  );
}
