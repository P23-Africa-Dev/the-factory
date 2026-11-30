'use client';

import React from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import { shortPlusCode } from '@/features/field-trip/report/place';

/** After "Show my location": where you are, with "Save this spot". */
export function YouAreHereChip({
  latitude,
  longitude,
  address,
  onSave,
  onClose,
  className = '',
}: {
  latitude: number;
  longitude: number;
  address: string | null;
  onSave: () => void;
  onClose: () => void;
  className?: string;
}) {
  return (
    <div className={`pointer-events-auto flex items-center gap-3 rounded-2xl border border-gray-100 bg-white px-3 py-2 text-[#09232D] shadow-lg ${className}`}>
      <span className="relative flex h-3 w-3 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#3B82F6] opacity-60" />
        <span className="relative inline-flex h-3 w-3 rounded-full border-2 border-white bg-[#3B82F6]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1D7293]">You are here</p>
        <p className="truncate text-xs font-semibold">{address ?? 'Finding the address…'}</p>
        <p className="text-[10px] text-gray-500">Plus code {shortPlusCode(latitude, longitude)}</p>
      </div>
      <button
        type="button"
        onClick={onSave}
        className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#1D7293] px-3 text-xs font-bold text-white active:scale-95"
      >
        <BookmarkPlus size={14} /> Save
      </button>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100">
        <X size={16} />
      </button>
    </div>
  );
}
