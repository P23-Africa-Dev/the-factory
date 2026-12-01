/** Where a stop was, beyond the address line (served with every stop). */
export interface StopPlace {
  /** house = street address; street = the street only; area = no street data (plus code). */
  precision?: 'house' | 'street' | 'area' | null;
  /** Precise to ~3 m and understood by Google Maps, e.g. "F587+PFJ". */
  plus_code?: string | null;
  locality?: string | null;
  /** The nearest named place, as a reference point only (never where the person was). */
  landmark?: { name: string; distance_m: number } | null;
  source?: string | null;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(1, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * The line under the address: "Plus code F587+PFJ · near Redeem Medical Center
 * Annex (500 m)". The plus code is left out when the address already is it.
 */
export function placeLine(address: string | null | undefined, place: StopPlace | null | undefined): string | null {
  if (!place) return null;
  const parts: string[] = [];
  if (place.plus_code && !(address ?? '').includes(place.plus_code)) parts.push(`Plus code ${place.plus_code}`);
  if (place.landmark?.name) parts.push(`near ${place.landmark.name} (${formatDistance(place.landmark.distance_m)})`);
  return parts.length ? parts.join(' · ') : null;
}

const OLC = '23456789CFGHJMPQRVWX';

/**
 * Open Location Code ("plus code") for a spot, 11 characters (~3 m), e.g.
 * "6FR5F587+PFJ". Same algorithm as the server (App\Support\PlusCode).
 */
export function plusCode(latitude: number, longitude: number): string {
  const lat = Math.max(-90, Math.min(90, latitude));
  let lng = longitude;
  while (lng < -180) lng += 360;
  while (lng >= 180) lng -= 360;
  let latUnits = Math.floor(Math.round((lat + 90) * 40000 * 1e6) / 1e6);
  const lngUnits = Math.floor(Math.round((lng + 180) * 32000 * 1e6) / 1e6);
  if (lat >= 90) latUnits = 180 * 40000 - 1;
  const grid = OLC[(latUnits % 5) * 4 + (lngUnits % 4)];
  let latPairs = Math.floor(latUnits / 5);
  let lngPairs = Math.floor(lngUnits / 4);
  let pairs = '';
  for (let i = 0; i < 5; i++) {
    pairs = OLC[latPairs % 20] + OLC[lngPairs % 20] + pairs;
    latPairs = Math.floor(latPairs / 20);
    lngPairs = Math.floor(lngPairs / 20);
  }
  return `${pairs.slice(0, 8)}+${pairs.slice(8)}${grid}`;
}

/** Without the area prefix ("F587+PFJ"); shown next to a town name. */
export function shortPlusCode(latitude: number, longitude: number): string {
  return plusCode(latitude, longitude).slice(4);
}

/** Google Maps at the exact recorded spot (used when the server sent none). */
export function mapsUrlFor(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}
