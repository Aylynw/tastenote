// Frontmatter of a card's md: parse and write. No imports, so the MCP server can load it too.

type Kind = "Video" | "Image" | "PSD" | "AI" | "Link";

export type Front = {
  kind?: Kind;
  verdict?: "like" | "dislike";
  reason?: string;
  source?: string;
  added?: string;
  /**
   * Frontmatter lines the app does not apply, verbatim and in order: other keys (`tags: [a, b]`),
   * nested or multi-line entries, and known keys whose value it cannot read (`verdict: Like`).
   * A `reason`/`source` block scalar the app reads is applied and also kept here as written.
   */
  extra?: string[];
};

export const FRONT_KEYS = ["kind", "verdict", "reason", "source", "added"] as const;
const KINDS: Kind[] = ["Video", "Image", "PSD", "AI", "Link"];

// ---------- md ----------

/**
 * Known keys first, as JSON strings, then the extra lines. An extra entry for a key written here
 * (e.g. `verdict: Like` the user has since replaced in the app) is left out, so no key appears
 * twice. A readable `reason`/`source` block stays where it is: as written while its value is
 * unchanged, else one JSON line in its place (dropped when the value is cleared).
 */
export function stringifyMd(front: Front, body: string): string {
  const extra = front.extra ?? [];
  // Keys held as a block scalar the app can read are written where the block is, not up here.
  const inBlock = new Set<string>();
  for (let i = 0; i < extra.length; i = entryEnd(extra, i)) {
    const b = readBlock(extra.slice(i, entryEnd(extra, i)));
    if (b) inBlock.add(b.key);
  }
  let head = "";
  const written = new Set<string>();
  for (const k of FRONT_KEYS) {
    const v = front[k];
    if (!v) continue;
    written.add(k);
    if (!inBlock.has(k)) head += keyLines(k, v);
  }
  for (let i = 0; i < extra.length; ) {
    const end = entryEnd(extra, i);
    const entry = extra.slice(i, end);
    const b = readBlock(entry);
    if (b) {
      // Same value: the block as written. Changed: one line in its place. Cleared: gone.
      const v = front[b.key];
      if (v === b.value) for (const line of entry) head += `${line}\n`;
      else if (v) head += keyLines(b.key, v);
    } else {
      const key = knownKeyOf(extra[i]);
      if (key === null || !written.has(key)) for (const line of entry) head += `${line}\n`;
    }
    i = end;
  }
  return `---\n${head}---\n${body}`;
}

/**
 * One known key as written by the app: a JSON line, or for a multi-line `reason`/`source` a `|-`
 * block when the block reads back as exactly the same value (else the JSON line).
 */
function keyLines(key: string, v: string): string {
  if ((key === "reason" || key === "source") && v.includes("\n") && !v.includes("\r")) {
    const lines = v.split("\n");
    if (!/^[ \t]/.test(lines[0]) && !lines.some((l) => /[ \t]$/.test(l))) {
      const entry = [`${key}: |-`, ...lines.map((l) => (l === "" ? "" : `  ${l}`))];
      const b = readBlock(entry);
      if (b && b.key === key && b.value === v) return entry.map((l) => `${l}\n`).join("");
    }
  }
  return `${key}: ${JSON.stringify(v)}\n`;
}

// Each "---" must be a line of its own (trailing spaces allowed).
const FRONT_RE = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
const BOM = "\uFEFF";
/** A known key at column 0; an indented one belongs to the entry above it. */
const KNOWN_LINE = /^(kind|verdict|reason|source|added)[ \t]*:(?:[ \t]+(.*))?$/;

export const knownKeyOf = (line: string): (typeof FRONT_KEYS)[number] | null =>
  (/^(kind|verdict|reason|source|added)[ \t]*:/.exec(line)?.[1] as (typeof FRONT_KEYS)[number] | undefined) ?? null;

/** Lines that continue the entry above: indented lines and "- " items (YAML allows those at column 0). */
const continues = (line: string) => (/^[ \t]/.test(line) && line.trim() !== "") || /^-([ \t]|$)/.test(line);

/** Index just past the entry that starts at `i`: its continuation lines and blank lines between them. */
function entryEnd(lines: string[], i: number): number {
  let end = i + 1;
  for (let j = i + 1; j < lines.length; j++) {
    if (continues(lines[j])) end = j + 1;
    else if (lines[j].trim() !== "") break;
  }
  return end;
}

/**
 * Applies a known key written on one line with a value the app can read (`key: "json"`, plain or
 * single-quoted text), and `reason`/`source` block scalars (also kept in `extra`). Everything else (other keys, comments, nested or multi-line entries,
 * values it cannot read or that fail validation) goes to `extra` as written, so a rewrite never
 * changes what the YAML means. A leading BOM is skipped. No frontmatter: all body.
 */
export function parseMd(text: string): { front: Front; body: string } {
  const src = text.startsWith(BOM) ? text.slice(1) : text;
  const m = FRONT_RE.exec(src);
  if (!m) return { front: {}, body: text };
  const front: Front = {};
  const extra: string[] = [];
  const lines = m[1] === undefined ? [] : m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; ) {
    const end = entryEnd(lines, i);
    const entry = lines.slice(i, end);
    if (end === i + 1 && applyLine(front, lines[i])) {
      i = end;
      continue;
    }
    // A readable block scalar is applied and also kept as written, so a rewrite can keep it.
    const b = readBlock(entry);
    if (b) front[b.key] = b.value;
    extra.push(...entry);
    i = end;
  }
  if (extra.length) front.extra = extra;
  return { front, body: src.slice(m[0].length) };
}

const BLOCK_HEAD = /^(reason|source)[ \t]*:[ \t]+([|>])[-+]?[ \t]*$/;

/**
 * The value of a `reason` or `source` block scalar (`|` or `>`, optional chomping, no indentation
 * indicator or comment), or null when the entry is anything else or indented in a way the app does
 * not read. `|` keeps line breaks; `>` folds single breaks into spaces, a blank line into a newline,
 * and keeps the breaks around more-indented lines. The end is trimmed.
 */
function readBlock(entry: string[]): { key: "reason" | "source"; value: string } | null {
  const m = BLOCK_HEAD.exec(entry[0] ?? "");
  if (!m || entry.length < 2) return null;
  const body = entry.slice(1).map((l) => (l.trim() === "" ? "" : l));
  const first = body.find((l) => l !== "");
  const n = first === undefined ? 0 : /^ */.exec(first)![0].length;
  if (n === 0 || /^\t/.test(first!.slice(n))) return null;
  const pad = " ".repeat(n);
  if (body.some((l) => l !== "" && !l.startsWith(pad))) return null;
  const text = body.map((l) => l.slice(n));
  let value: string;
  if (m[2] === "|") {
    value = text.join("\n");
  } else {
    value = "";
    let blanks = 0;
    let started = false;
    let prevMore = false;
    for (const l of text) {
      if (l === "") {
        blanks++;
        continue;
      }
      const more = /^[ \t]/.test(l);
      if (!started) value += "\n".repeat(blanks);
      else if (blanks) value += "\n".repeat(blanks + (more || prevMore ? 1 : 0));
      else value += more || prevMore ? "\n" : " ";
      value += l;
      started = true;
      blanks = 0;
      prevMore = more;
    }
  }
  value = value.trimEnd();
  return value === "" ? null : { key: m[1] as "reason" | "source", value };
}

function applyLine(front: Front, line: string): boolean {
  const m = KNOWN_LINE.exec(line);
  if (!m) return false;
  const v = readValue((m[2] ?? "").trim());
  if (v === null || v === "") return false;
  const key = m[1] as (typeof FRONT_KEYS)[number];
  if (key === "kind") {
    if (!(KINDS as string[]).includes(v)) return false;
    front.kind = v as Kind;
  } else if (key === "verdict") {
    if (v !== "like" && v !== "dislike") return false;
    front.verdict = v;
  } else {
    front[key] = v;
  }
  return true;
}

/** A one-line YAML string value, or null when it is anything the app would not write back the same. */
function readValue(raw: string): string | null {
  if (raw.startsWith('"')) {
    try {
      const v: unknown = JSON.parse(raw);
      return typeof v === "string" ? v : null;
    } catch {
      return null;
    }
  }
  if (raw.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'$/.exec(raw);
    return m ? m[1].split("''").join("'") : null;
  }
  // Block scalars, flow collections, anchors, tags, comments: not plain text.
  if (/^[[\]{},#&*!|>%@`]/.test(raw) || /^[-?:]([ \t]|$)/.test(raw) || /[ \t]#/.test(raw)) return null;
  return raw;
}

