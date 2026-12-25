/** Deterministic helpers for the report: one fact table per entity, date rules, market warnings and cleanup. */
import type { Claim } from "./store.js";

export type DateKey = "cum" | "ex" | "recording" | "payment";
export type DateMap = Partial<Record<DateKey, string>>;

export interface FactRow {
  entity: string;
  facts: string[];
  numbers: string[];
  dates: string[];
  sources: number[];
  warnings: string[];
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, maret: 3,
  apr: 4, april: 4, mei: 5, may: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agustus: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, oktober: 10,
  nov: 11, november: 11, nop: 11, nopember: 11, dec: 12, december: 12, desember: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (year: number, month: number, day: number): string | null => {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
};

interface DateMatch { start: number; end: number; iso: string }

function dateMatches(text: string): DateMatch[] {
  const found: DateMatch[] = [];
  const add = (match: RegExpMatchArray, year: number, month: number, day: number) => {
    const iso = isoOf(year, month, day);
    if (!iso) return;
    const start = match.index ?? 0;
    found.push({ start, end: start + match[0].length, iso });
  };
  for (const m of text.matchAll(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g)) {
    add(m, Number(m[1]), Number(m[2]), Number(m[3]));
  }
  for (const m of text.matchAll(/\b(\d{1,2})\s+(?:de\s+)?([A-Za-z]+)\.?\s+(\d{4})\b/g)) {
    const month = MONTHS[m[2]!.toLowerCase()];
    if (month) add(m, Number(m[3]), month, Number(m[1]));
  }
  for (const m of text.matchAll(/\b([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) {
    const month = MONTHS[m[1]!.toLowerCase()];
    if (month) add(m, Number(m[3]), month, Number(m[2]));
  }
  for (const m of text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = Number(m[3]);
    if (a > 12 && b <= 12) add(m, year, b, a);
    else if (b > 12 && a <= 12) add(m, year, a, b);
    else add(m, year, b, a);
  }
  // Drop overlapping matches, keeping the earliest/longest one.
  found.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: DateMatch[] = [];
  for (const item of found) {
    if (out.some((prev) => item.start < prev.end && item.end > prev.start)) continue;
    out.push(item);
  }
  return out;
}

/** All complete calendar dates in the text as YYYY-MM-DD, in order of appearance. */
export function parseDates(text: string): string[] {
  return [...new Set(dateMatches(text).map((m) => m.iso))];
}

const LABEL = /\b(cum(?:ulative)?|ex|recording|payment)\b(?:\s*[-\s]?\s*date)?/gi;
const labelKey = (value: string): DateKey => {
  const lower = value.toLowerCase();
  if (lower.startsWith("cum")) return "cum";
  if (lower.startsWith("ex")) return "ex";
  if (lower.startsWith("recording")) return "recording";
  return "payment";
};

/** Dividend-related dates paired with their nearest following label (e.g. "cum 10 Jan 2027"). */
export function dateLabels(text: string): DateMap {
  const dates = dateMatches(text);
  const used = new Set<number>();
  const out: DateMap = {};
  for (const label of text.matchAll(LABEL)) {
    const start = label.index ?? 0;
    const end = start + label[0].length;
    // Prefer a date right after the label, within a short window.
    let chosen = dates.find((d) => d.start >= end - 2 && d.start - end <= 60 && !used.has(d.start));
    // Otherwise accept a date just before the label, e.g. "10 Jan 2027 (cum)".
    if (!chosen) chosen = dates.find((d) => d.end <= start + 2 && start - d.end <= 20 && !used.has(d.start));
    if (!chosen) continue;
    used.add(chosen.start);
    const key = labelKey(label[1]!);
    if (!out[key]) out[key] = chosen.iso;
  }
  return out;
}

const fmt = (key: DateKey, iso: string) => `${key} date ${iso}`;

/** Enforces cum < ex <= recording < payment. Returns human-readable violations. */
export function dateOrderProblems(input: string | DateMap): string[] {
  const dates = typeof input === "string" ? dateLabels(input) : input;
  const problems: string[] = [];
  const { cum, ex, recording, payment } = dates;
  if (cum && ex && cum >= ex) problems.push(`${fmt("cum", cum)} must be before ${fmt("ex", ex)}`);
  if (ex && recording && ex > recording) problems.push(`${fmt("ex", ex)} must be on or before ${fmt("recording", recording)}`);
  if (recording && payment && recording >= payment) problems.push(`${fmt("recording", recording)} must be before ${fmt("payment", payment)}`);
  return problems;
}

/** Date rule violations across the claims of each entity. */
export function claimDateProblems(claims: Claim[]): { entity: string; claim: Claim; problems: string[] }[] {
  const byEntity = new Map<string, DateMap>();
  for (const claim of claims) {
    const entity = claim.entity?.trim() || "General";
    const merged = byEntity.get(entity) ?? {};
    for (const [key, value] of Object.entries(dateLabels(claim.claim)) as [DateKey, string][]) {
      if (!merged[key]) merged[key] = value;
    }
    byEntity.set(entity, merged);
  }
  const out: { entity: string; claim: Claim; problems: string[] }[] = [];
  for (const claim of claims) {
    const entity = claim.entity?.trim() || "General";
    const problems = dateOrderProblems(byEntity.get(entity) ?? {});
    if (problems.length) out.push({ entity, claim, problems });
  }
  return out;
}

/** True when a YYYY-MM-DD date is more than 12 months before `now`. */
export function isStaleDate(iso: string, now = new Date().toISOString().slice(0, 10)): boolean {
  const current = new Date(`${now}T00:00:00Z`);
  const cutoff = new Date(Date.UTC(current.getUTCFullYear() - 1, current.getUTCMonth(), current.getUTCDate()));
  return iso < cutoff.toISOString().slice(0, 10);
}

const yieldValues = (text: string): number[] => {
  const values: number[] = [];
  for (const m of text.matchAll(/\b(?:yield|imbal\s+hasil)\b[^.\n%]{0,40}?(\d+(?:[.,]\d+)?)\s*%/gi)) {
    values.push(Number(m[1]!.replace(",", ".")));
  }
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*%\s*(?:yield|imbal\s+hasil)/gi)) {
    values.push(Number(m[1]!.replace(",", ".")));
  }
  return values;
};

function numbersOf(text: string): string[] {
  const dates = dateMatches(text);
  let clean = "";
  let at = 0;
  for (const d of [...dates].sort((a, b) => a.start - b.start)) {
    clean += text.slice(at, d.start) + " ";
    at = d.end;
  }
  clean += text.slice(at);
  const out = new Set<string>();
  for (const m of clean.matchAll(/(?:Rp|US\$|\$|€|£)?\s?\b\d[\d.,]*\s*(?:%|persen|percent|juta|miliar|triliun|billion|million|trillion|ribu|kali|x)?/gi)) {
    const value = m[0].replace(/\s+/g, " ").trim();
    if (value) out.add(value);
  }
  return [...out];
}

/** Groups claims by entity into the single fact table that every report section and the editor share. */
export function buildFactTable(claims: Claim[], now = new Date().toISOString().slice(0, 10)): FactRow[] {
  const rows = new Map<string, FactRow>();
  for (const claim of claims) {
    const entity = claim.entity?.replace(/\s+/g, " ").trim() || "General";
    const key = entity.toLowerCase();
    const row = rows.get(key) ?? { entity, facts: [], numbers: [], dates: [], sources: [], warnings: [] };
    if (!row.facts.includes(claim.claim)) row.facts.push(claim.claim);
    for (const number of numbersOf(claim.claim)) if (!row.numbers.includes(number)) row.numbers.push(number);
    const dates = parseDates(claim.claim);
    for (const date of dates) {
      if (!row.dates.includes(date)) row.dates.push(date);
      if (isStaleDate(date, now)) {
        const warning = `data lebih dari 12 bulan (older than 12 months): ${date}`;
        if (!row.warnings.includes(warning)) row.warnings.push(warning);
      }
    }
    if (yieldValues(claim.claim).some((v) => v > 15)) {
      const warning = "yield di atas 15% (yield above 15%): risiko tinggi / high risk";
      if (!row.warnings.includes(warning)) row.warnings.push(warning);
    }
    if (!row.sources.includes(claim.sourceN)) row.sources.push(claim.sourceN);
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    row.sources.sort((a, b) => a - b);
    row.dates.sort();
  }
  return [...rows.values()];
}

const cell = (values: string[]) => values.join("; ").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

/** Markdown fact table; included verbatim in every writer section and the final editor request. */
export function factTableMarkdown(rows: FactRow[]): string {
  if (!rows.length) return "(no claims)";
  const lines = [
    "| Entity | Numbers | Dates | Sources | Facts | Warnings |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    lines.push(`| ${cell([row.entity])} | ${cell(row.numbers)} | ${cell(row.dates)} | ${cell(row.sources.map((n) => `[${n}]`))} | ${cell(row.facts)} | ${cell(row.warnings)} |`);
  }
  return lines.join("\n");
}

const upperFirst = (word: string, original: string) => (original[0] === original[0]?.toUpperCase() ? word[0]!.toUpperCase() + word.slice(1) : word);

/** Removes process vocabulary that must never reach a reader. */
export function scrubInternalTerms(text: string): string {
  return text
    .replace(/\bKandidat\s+di\s*\[(\d+)\]/gi, (all, n: string) => `${upperFirst("opsi", all)} [${n}]`)
    .replace(/\bkandidat\b/gi, (all) => upperFirst("opsi", all))
    .replace(/\bcandidate\b/gi, (all) => upperFirst("option", all))
    .replace(/\bklaim\b/gi, (all) => upperFirst("temuan", all));
}

/** Drops lines of a "next steps" section that suggest a date already in the past. */
export function dropPastDateSuggestions(text: string, now = new Date().toISOString().slice(0, 10)): string {
  const kept = text.split("\n").filter((line) => !parseDates(line).some((date) => date < now));
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface ReportSection { heading: string; body: string }

/** Splits a Markdown report on level-two headings. */
export function splitReport(markdown: string): { preamble: string; sections: ReportSection[] } {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();
  const matches = [...normalized.matchAll(/^##\s+(.+)$/gm)];
  if (!matches.length) return { preamble: normalized, sections: [] };
  const preamble = normalized.slice(0, matches[0]!.index ?? 0).trim();
  const sections: ReportSection[] = matches.map((m, i) => {
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1]!.index ?? normalized.length : normalized.length;
    return { heading: m[1]!.trim(), body: normalized.slice(start, end).trim() };
  });
  return { preamble, sections };
}

/** Removes duplicate headings and merges their bodies into the first occurrence (and repeated identical paragraphs). */
export function mergeDuplicateHeadings(markdown: string): string {
  const { preamble, sections } = splitReport(markdown);
  const order: string[] = [];
  const map = new Map<string, ReportSection>();
  for (const section of sections) {
    const key = section.heading.toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { heading: section.heading, body: section.body });
      order.push(key);
    } else if (section.body && !existing.body.includes(section.body)) {
      existing.body = `${existing.body}\n\n${section.body}`.trim();
    }
  }
  const blocks = order.map((key) => `## ${map.get(key)!.heading}\n\n${map.get(key)!.body}`);
  return [preamble, ...blocks].filter(Boolean).join("\n\n");
}

/** Adds a visible label to a report when it relies on old market data or a high yield. */
export function annotateMarketWarnings(text: string, question: string, now = new Date().toISOString().slice(0, 10)): string {
  const id = /\b(yang|dan|apa|bagaimana|berapa|mengapa|kenapa|siapa|kapan|atau|tidak|adalah|dengan|untuk|dari)\b/gi.test(question);
  const blocks = text.split(/\n\s*\n/);
  const out: string[] = [];
  for (const block of blocks) {
    out.push(block);
    if (block.trimStart().startsWith("#")) continue;
    const stale = parseDates(block).filter((date) => isStaleDate(date, now));
    const highYield = yieldValues(block).some((v) => v > 15);
    if (id) {
      if (stale.length) out.push(`> Data per ${stale[0]} sudah lebih dari 12 bulan; verifikasi ulang sebelum dipakai.`);
      if (highYield) out.push("> Peringatan: yield di atas 15%; return setinggi ini membawa risiko tinggi dan perlu diverifikasi.");
    } else {
      if (stale.length) out.push(`> Data is dated ${stale[0]}, more than 12 months old; verify before relying on it.`);
      if (highYield) out.push("> Warning: the yield is above 15%; returns this high carry high risk and need verification.");
    }
  }
  return out.join("\n\n");
}
