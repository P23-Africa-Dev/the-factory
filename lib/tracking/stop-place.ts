/** Where a stop was, beyond the address (served with every field stop). */
export type StopPlace = {
  /** house = street address; street = the street only; area = no street data (plus code). */
  precision?: "house" | "street" | "area" | null;
  /** Precise to ~3 m and understood by Google Maps, e.g. "F587+PFJ". */
  plus_code?: string | null;
  locality?: string | null;
  /** Nearest named place, as a reference point only (never where the person was). */
  landmark?: { name: string; distance_m: number } | null;
  source?: string | null;
};

export function formatPlaceDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(1, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/** "Plus code F587+PFJ · near Redeem Medical Center Annex (500 m)", or null. */
export function stopPlaceLine(address: string | null | undefined, place: StopPlace | null | undefined): string | null {
  if (!place) return null;
  const parts: string[] = [];
  if (place.plus_code && !(address ?? "").includes(place.plus_code)) parts.push(`Plus code ${place.plus_code}`);
  if (place.landmark?.name) parts.push(`near ${place.landmark.name} (${formatPlaceDistance(place.landmark.distance_m)})`);
  return parts.length ? parts.join(" · ") : null;
}

/** Google Maps at the exact recorded spot. */
export function stopMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${Number(latitude).toFixed(6)},${Number(longitude).toFixed(6)}`;
}
