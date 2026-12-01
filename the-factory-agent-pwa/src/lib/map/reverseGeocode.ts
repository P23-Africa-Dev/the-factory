import { getMapboxPublicToken } from '@/lib/map/public-env';
import { env } from '@/constants/env';

type Feature = {
  properties?: { full_address?: string; name?: string };
  place_name?: string;
  geometry?: { coordinates?: [number, number] };
};

function metersBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** First feature's text; with `near`, only when that feature is within `maxMeters`. */
async function first(url: string, near?: { lat: number; lng: number; maxMeters: number }): Promise<string | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const data = (await response.json()) as { features?: Feature[] };
  const f = data.features?.[0];
  const c = f?.geometry?.coordinates;
  if (near && c && metersBetween(near.lat, near.lng, c[1], c[0]) > near.maxMeters) return null;
  const text = f?.properties?.full_address || f?.place_name || f?.properties?.name;
  return text && text.trim() ? text.trim() : null;
}

/**
 * Reverse-geocode a coordinate pair into the address of that spot via Mapbox:
 * a house address when Mapbox has one, else the street. Never "the nearest
 * named thing", which can be a business hundreds of metres away.
 * Returns null on any failure (offline, no token, no match).
 */
export async function reverseGeocode(lng: number, lat: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const token = getMapboxPublicToken() || env.MAPBOX_TOKEN;
  if (!token) return null;

  const base = `https://api.mapbox.com/search/geocode/v6/reverse?longitude=${lng}&latitude=${lat}&access_token=${token}`;
  try {
    return (
      (await first(`${base}&types=address`, { lat, lng, maxMeters: 60 })) ??
      (await first(`${base}&types=street`)) ??
      (await first(`${base}&types=neighborhood`)) ??
      (await first(`${base}&types=place`))
    );
  } catch {
    return null;
  }
}
