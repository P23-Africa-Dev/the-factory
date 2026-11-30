"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export interface LabelSliderItem {
  slug: string;
  name: string;
  color?: string;
}

interface CrmLabelSliderProps {
  labels: LabelSliderItem[];
  selectedLabel: string;
  onSelect: (labelSlug: string) => void;
}

export function CrmLabelSlider({
  labels,
  selectedLabel,
  onSelect,
}: CrmLabelSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    updateScrollState();

    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => observer.disconnect();
  }, [labels.length, updateScrollState]);

  const scrollByStep = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(180, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  return (
    <div className="flex items-center gap-1.5 min-w-0 flex-1">
      <button
        type="button"
        onClick={() => scrollByStep(-1)}
        disabled={!canScrollLeft}
        aria-label="Scroll labels left"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-[#09232D] shadow-xs transition-all hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
      >
        <ChevronLeft size={14} />
      </button>

      <div
        ref={trackRef}
        onScroll={updateScrollState}
        role="tablist"
        aria-label="Filter by label"
        className="flex items-center gap-1.5 overflow-x-auto min-w-0 flex-1 py-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedLabel === "all"}
          onClick={() => onSelect("all")}
          className={`px-3.5 py-1.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
            selectedLabel === "all"
              ? "bg-[#09232D] text-white shadow-xs"
              : "bg-[#F4F7F9] text-gray-600 border border-gray-200/80 hover:bg-gray-100 hover:text-[#0B1215]"
          }`}
        >
          All Labels
        </button>

        {labels.map((label) => {
          const isActive = selectedLabel === label.slug;
          return (
            <button
              key={label.slug}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(label.slug)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                isActive
                  ? "bg-[#09232D] text-white shadow-xs"
                  : "bg-[#F4F7F9] text-gray-600 border border-gray-200/80 hover:bg-gray-100 hover:text-[#0B1215]"
              }`}
            >
              {label.color && (
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: label.color }}
                  aria-hidden="true"
                />
              )}
              <span>{label.name}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => scrollByStep(1)}
        disabled={!canScrollRight}
        aria-label="Scroll labels right"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-[#09232D] shadow-xs transition-all hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  );
}
