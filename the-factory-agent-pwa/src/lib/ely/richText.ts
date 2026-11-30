/**
 * ELY reply typography. The model sometimes answers in Markdown; people
 * should see bold, italics and lists, never the raw "**", "_" or "- " marks,
 * and no dash separators. Kept identical in the web dashboard (lib/ely/rich-text.ts).
 */

export type ElyInline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "boldItalic"; text: string }
  | { kind: "underline"; text: string };

export type ElyBlock =
  | { type: "paragraph"; lines: ElyInline[][] }
  | { type: "heading"; inline: ElyInline[] }
  | { type: "bullets"; items: ElyInline[][] }
  | { type: "numbered"; start: number; items: ElyInline[][] };

const INLINE = new RegExp(
  [
    "<u>(.+?)</u>", // 1 underline
    "\\*\\*\\*(.+?)\\*\\*\\*", // 2 bold italic
    "\\*\\*(.+?)\\*\\*", // 3 bold
    "__(.+?)__", // 4 bold
    "(?<![\\w*])\\*(?![\\s*])(.+?)(?<![\\s*])\\*(?![\\w*])", // 5 italic
    "(?<![\\w_])_(?![\\s_])(.+?)(?<![\\s_])_(?![\\w_])", // 6 italic (not snake_case)
    "`([^`]+)`", // 7 code: shown as plain text
    "\\[([^\\]]+)\\]\\((?:[^)]+)\\)", // 8 link: keep the label
  ].join("|"),
  "g",
);

/** Dash separators read as machine-written: " — " / " – " become a comma. */
function tidy(text: string): string {
  return text
    .replace(/\s+[—–]\s+/g, ", ")
    .replace(/\*\*|__/g, "")
    .replace(/[ \t]{2,}/g, " ");
}

export function parseElyInline(source: string): ElyInline[] {
  const out: ElyInline[] = [];
  const push = (kind: ElyInline["kind"], raw: string) => {
    const text = kind === "text" ? tidy(raw) : tidy(raw).trim();
    if (text === "") return;
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === "text") last.text += text;
    else out.push({ kind, text } as ElyInline);
  };
  let at = 0;
  for (const m of source.matchAll(INLINE)) {
    const index = m.index ?? 0;
    if (index > at) push("text", source.slice(at, index));
    if (m[1] !== undefined) push("underline", m[1]);
    else if (m[2] !== undefined) push("boldItalic", m[2]);
    else if (m[3] !== undefined || m[4] !== undefined) push("bold", (m[3] ?? m[4]) as string);
    else if (m[5] !== undefined || m[6] !== undefined) push("italic", (m[5] ?? m[6]) as string);
    else push("text", (m[7] ?? m[8] ?? "") as string);
    at = index + m[0].length;
  }
  if (at < source.length) push("text", source.slice(at));
  return out;
}

const BULLET = /^\s*(?:[-*•‣◦])\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

export function parseElyText(text: string): ElyBlock[] {
  const blocks: ElyBlock[] = [];
  const lines = (text ?? "").replace(/\r\n?/g, "\n").split("\n");
  let paragraph: ElyInline[][] = [];

  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", lines: paragraph });
    paragraph = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.trim() === "" || RULE.test(line)) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: "heading", inline: parseElyInline(heading[1]) });
    } else if (bullet) {
      flush();
      const last = blocks[blocks.length - 1];
      const item = parseElyInline(bullet[1]);
      if (last?.type === "bullets") last.items.push(item);
      else blocks.push({ type: "bullets", items: [item] });
    } else if (numbered) {
      flush();
      const last = blocks[blocks.length - 1];
      const item = parseElyInline(numbered[2]);
      if (last?.type === "numbered") last.items.push(item);
      else blocks.push({ type: "numbered", start: Number(numbered[1]) || 1, items: [item] });
    } else {
      paragraph.push(parseElyInline(line.trim()));
    }
  }
  flush();
  return blocks;
}

/** Plain text for copy and previews: no Markdown marks, lists as "•". */
export function elyPlainText(text: string): string {
  const inline = (parts: ElyInline[]) => parts.map((p) => p.text).join("");
  return parseElyText(text)
    .map((b) => {
      if (b.type === "paragraph") return b.lines.map(inline).join("\n");
      if (b.type === "heading") return inline(b.inline);
      if (b.type === "bullets") return b.items.map((i) => `• ${inline(i)}`).join("\n");
      return b.items.map((i, n) => `${b.start + n}. ${inline(i)}`).join("\n");
    })
    .join("\n\n");
}
