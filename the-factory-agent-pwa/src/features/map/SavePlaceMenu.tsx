'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { Crosshair, Loader2, LocateFixed, Search, X } from 'lucide-react';
import { useClientMounted } from '@/lib/use-client-mounted';
import { SwipeableSheet } from '@/components/shared/SwipeableSheet';

export type SavePlaceChoice = 'current' | 'pick' | 'search';

/**
 * "+" on the map: three clear ways to save a place, instead of a hidden
 * "tap the map to drop a pin" mode.
 */
export function SavePlaceMenu({
  open,
  locating,
  onChoose,
  onClose,
}: {
  open: boolean;
  /** "My current location" is finding the person. */
  locating?: boolean;
  onChoose: (choice: SavePlaceChoice) => void;
  onClose: () => void;
}) {
  const mounted = useClientMounted();
  if (!open || !mounted) return null;

  const items: Array<{ key: SavePlaceChoice; icon: React.ReactNode; title: string; hint: string }> = [
    {
      key: 'current',
      icon: locating ? <Loader2 size={18} className="animate-spin" /> : <LocateFixed size={18} />,
      title: 'My current location',
      hint: 'Uses your GPS (turns location on if needed)',
    },
    { key: 'pick', icon: <Crosshair size={18} />, title: 'Pick a spot on the map', hint: 'Move the map under the pin' },
    { key: 'search', icon: <Search size={18} />, title: 'Search an address', hint: 'Type a street, building or business' },
  ];

  return createPortal(
    <div className="fixed inset-0 z-[60000] flex items-end justify-center font-sans" role="dialog" aria-modal="true" aria-label="Save a place">
      <div className="absolute inset-0 bg-[#051014]/60" onClick={onClose} />
      <SwipeableSheet onClose={onClose} className="relative z-10 w-full max-w-md rounded-t-3xl border-t border-white/10 bg-[#0B3343] pb-[calc(env(safe-area-inset-bottom,0px)+16px)] text-white shadow-2xl">
        <div className="w-9 h-1 rounded-full bg-white/20 mx-auto mt-3" />
        <div className="flex items-center justify-between px-5 pb-2 pt-5">
          <h3 className="text-lg font-bold">Save a place</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full text-white/70 active:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <div className="flex flex-col px-3">
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              disabled={it.key === 'current' && locating}
              onClick={() => onChoose(it.key)}
              className="flex min-h-16 items-center gap-3 rounded-2xl px-3 py-2 text-left active:bg-white/5 disabled:opacity-70"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#75ADAF]/20 text-[#75ADAF]">{it.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{it.title}</span>
                <span className="block text-xs text-white/55">{it.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </SwipeableSheet>
    </div>,
    document.body,
  );
}
