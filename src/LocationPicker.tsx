import { useEffect, useState } from "react";
import {
  MapContainer,
  TileLayer,
  useMap,
  useMapEvents,
  CircleMarker,
  Popup,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";

type LocationPickerProps = {
  initialLat?: number | null;
  initialLng?: number | null;
  onSelect: (lat: number, lng: number) => void;
};

function MapUpdater({ position }: { position: [number, number] }) {
  const map = useMap();

  useEffect(() => {
    map.setView(position, map.getZoom());
  }, [map, position]);

  return null;
}

function MapClick({
  position,
  onSelect,
}: {
  position: [number, number];
  onSelect: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(event) {
      onSelect(event.latlng.lat, event.latlng.lng);
    },
  });

  return (
    <CircleMarker
      center={position}
      radius={9}
      pathOptions={{
        color: "#ffffff",
        weight: 3,
        fillColor: "#16834a",
        fillOpacity: 1,
      }}
    >
      <Popup>Selected location</Popup>
    </CircleMarker>
  );
}

export default function LocationPicker({
  initialLat,
  initialLng,
  onSelect,
}: LocationPickerProps) {
  const [position, setPosition] = useState<[number, number]>([
    initialLat ?? 29.3759,
    initialLng ?? 47.9774,
  ]);

  useEffect(() => {
    if (initialLat != null && initialLng != null) {
      setPosition([initialLat, initialLng]);
    }
  }, [initialLat, initialLng]);

  function selectLocation(lat: number, lng: number) {
    setPosition([lat, lng]);
    onSelect(lat, lng);
  }

  return (
    <div className="rabta-map-picker">
      <p>Tap the map to select the exact location.</p>

      <MapContainer
        center={position}
        zoom={12}
        scrollWheelZoom={true}
        style={{ height: "320px", width: "100%", borderRadius: "12px" }}
      >
        <MapUpdater position={position} />

        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapClick position={position} onSelect={selectLocation} />
      </MapContainer>

      <small>
        Latitude: {position[0].toFixed(6)} | Longitude: {position[1].toFixed(6)}
      </small>
    </div>
  );
}
