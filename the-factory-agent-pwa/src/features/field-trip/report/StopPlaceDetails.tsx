'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import { mapsUrlFor, placeLine, type StopPlace } from './place';

/**
 * Under a stop's address: plus code and nearest landmark, and a link that opens
 * the exact spot in Google Maps (the Maps app on phones).
 */
export function StopPlaceDetails({
  address,
  place,
  latitude,
  longitude,
  mapsUrl,
  compact,
}: {
  address: string | null | undefined;
  place: StopPlace | null | undefined;
  latitude: number;
  longitude: number;
  mapsUrl?: string | null;
  /** Small text only (cards); the link is still shown. */
  compact?: boolean;
}) {
  const line = placeLine(address, place);
  const href = mapsUrl || mapsUrlFor(latitude, longitude);
  return (
    <div className={compact ? 'mt-0.5' : 'mt-1'}>
      {line && <p className={`${compact ? 'text-[10px]' : 'text-[11px]'} leading-snug text-white/55`}>{line}</p>}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex min-h-8 items-center gap-1 ${compact ? 'text-[11px]' : 'text-[12px]'} font-medium text-[#44AFCD]`}
      >
        <ExternalLink size={compact ? 11 : 12} /> Open in Google Maps
      </a>
    </div>
  );
}
