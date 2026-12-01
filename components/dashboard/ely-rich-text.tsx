"use client";

import React, { useMemo } from "react";
import { parseElyText, type ElyInline } from "@/lib/ely/rich-text";

function Inline({ parts }: { parts: ElyInline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        if (p.kind === "bold") return <strong key={i} className="font-semibold text-white">{p.text}</strong>;
        if (p.kind === "italic") return <em key={i} className="italic">{p.text}</em>;
        if (p.kind === "boldItalic") return <strong key={i} className="font-semibold italic text-white">{p.text}</strong>;
        if (p.kind === "underline") return <u key={i} className="font-semibold underline underline-offset-2">{p.text}</u>;
        return <React.Fragment key={i}>{p.text}</React.Fragment>;
      })}
    </>
  );
}

/** ELY's reply with real bold, italics, headings and lists (no raw Markdown). */
export function ElyRichText({ text, className = "" }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseElyText(text), [text]);
  return (
    <div className={`space-y-2.5 break-words ${className}`}>
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          return (
            <p key={i} className="pt-1 text-[13.5px] font-semibold text-white">
              <Inline parts={b.inline} />
            </p>
          );
        }
        if (b.type === "bullets") {
          return (
            <ul key={i} className="space-y-1.5">
              {b.items.map((item, j) => (
                <li key={j} className="flex gap-2.5">
                  <span aria-hidden className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60" />
                  <span className="min-w-0 flex-1"><Inline parts={item} /></span>
                </li>
              ))}
            </ul>
          );
        }
        if (b.type === "numbered") {
          return (
            <ol key={i} className="space-y-1.5">
              {b.items.map((item, j) => (
                <li key={j} className="flex gap-2">
                  <span className="min-w-[1.25rem] shrink-0 font-semibold tabular-nums opacity-80">{b.start + j}.</span>
                  <span className="min-w-0 flex-1"><Inline parts={item} /></span>
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={i}>
            {b.lines.map((line, j) => (
              <React.Fragment key={j}>
                {j > 0 && <br />}
                <Inline parts={line} />
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
