import mapboxgl from 'mapbox-gl';

/** Circle polygon (64 points) of `meters` around a point, for the accuracy ring. */
export function circlePolygon(lng: number, lat: number, meters: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const points: [number, number][] = [];
  const dLat = meters / 111_320;
  const dLng = meters / (111_320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * 2 * Math.PI;
    points.push([lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [points] } };
}

const ACC = 'me-accuracy';

/** False once the map was removed (its style is gone; getSource would throw). */
export function isMapAlive(map: mapboxgl.Map): boolean {
  try {
    return Boolean((map as unknown as { style?: unknown }).style) && map.getStyle() != null;
  } catch {
    return false;
  }
}

/** Shows (or clears with null) a soft blue circle for how precise the fix is. */
export function setAccuracyCircle(map: mapboxgl.Map, at: { lng: number; lat: number; meters: number } | null): void {
  if (!isMapAlive(map) || !map.isStyleLoaded()) return;
  const data: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: at ? [circlePolygon(at.lng, at.lat, Math.max(8, Math.min(at.meters, 500)))] : [],
  };
  const src = map.getSource(ACC) as mapboxgl.GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }
  map.addSource(ACC, { type: 'geojson', data });
  map.addLayer({ id: `${ACC}-fill`, type: 'fill', source: ACC, paint: { 'fill-color': '#3B82F6', 'fill-opacity': 0.14 } });
  map.addLayer({ id: `${ACC}-line`, type: 'line', source: ACC, paint: { 'line-color': '#3B82F6', 'line-width': 1.2, 'line-opacity': 0.5 } });
}

/** Centre on a point, the way "show my location" should feel. */
export function flyToPoint(map: mapboxgl.Map, lng: number, lat: number, zoom = 16): void {
  map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), zoom), pitch: 0, bearing: 0, duration: 800 });
}

// ── A team member's trip drawn on the map (manager) ────────────────────────

const TRIP = 'team-trip';

export interface TripOverlayStop {
  latitude: number;
  longitude: number;
  label: string;
  /** Address + plus code text for the pin popup. */
  detail?: string | null;
}

export interface TripOverlay {
  coordinates: [number, number][];
  stops: TripOverlayStop[];
  /** Still running: the end is "now" (orange) rather than finished (red). */
  running: boolean;
}

function pinEl(color: string, label?: string): HTMLDivElement {
  const el = document.createElement('div');
  const size = label ? 24 : 16;
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:700 11px system-ui;cursor:pointer`;
  if (label) el.textContent = label;
  return el;
}

function escapeText(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/**
 * Draw (or clear with null) a trip: route line, green start, red/orange end,
 * numbered stops with popups; fits the camera to it. Returns a cleanup.
 */
export function showTripOverlay(map: mapboxgl.Map, trip: TripOverlay | null, fit = true): () => void {
  const markers: mapboxgl.Marker[] = [];
  const line: GeoJSON.Feature<GeoJSON.LineString> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: trip?.coordinates ?? [] },
  };
  const apply = () => {
    const src = map.getSource(TRIP) as mapboxgl.GeoJSONSource | undefined;
    if (src) src.setData(line);
    else {
      map.addSource(TRIP, { type: 'geojson', data: line });
      map.addLayer({ id: `${TRIP}-casing`, type: 'line', source: TRIP, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 8, 'line-opacity': 0.9 } });
      map.addLayer({ id: `${TRIP}-line`, type: 'line', source: TRIP, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#EA580C', 'line-width': 5 } });
    }
  };
  if (map.isStyleLoaded()) apply();
  else map.once('load', apply);

  if (trip && trip.coordinates.length > 0) {
    const coords = trip.coordinates;
    markers.push(new mapboxgl.Marker({ element: pinEl('#22C55E') }).setLngLat(coords[0]).addTo(map));
    if (coords.length > 1) {
      markers.push(new mapboxgl.Marker({ element: pinEl(trip.running ? '#F97316' : '#EF4444') }).setLngLat(coords[coords.length - 1]).addTo(map));
    }
    trip.stops.forEach((s, i) => {
      const m = new mapboxgl.Marker({ element: pinEl('#F59E0B', String(i + 1)) }).setLngLat([s.longitude, s.latitude]);
      m.setPopup(
        new mapboxgl.Popup({ offset: 14, closeButton: false }).setHTML(
          `<div style="font:600 12px system-ui;color:#0A1D25">${escapeText(s.label)}</div>${
            s.detail ? `<div style="font:11px system-ui;color:#475569;margin-top:2px">${escapeText(s.detail)}</div>` : ''
          }`,
        ),
      );
      markers.push(m.addTo(map));
    });
    if (fit) {
      const bounds = new mapboxgl.LngLatBounds(coords[0], coords[0]);
      coords.forEach((c) => bounds.extend(c));
      trip.stops.forEach((s) => bounds.extend([s.longitude, s.latitude]));
      map.fitBounds(bounds, { padding: { top: 120, bottom: 340, left: 48, right: 48 }, maxZoom: 16, duration: 700 });
    }
  }

  return () => {
    markers.forEach((m) => m.remove());
    map.off('load', apply);
    // Leaving the page removes the map before this runs: nothing left to clear.
    if (!isMapAlive(map)) return;
    const src = map.getSource(TRIP) as mapboxgl.GeoJSONSource | undefined;
    src?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } });
  };
}
