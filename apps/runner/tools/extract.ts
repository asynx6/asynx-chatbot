/** Runs inside the sandbox: turns an untrusted document into plain text. Usage: extract.mjs <file> */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";

const MAX_TEXT = 150_000;
const MAX_ENTRY = 20 * 1024 * 1024;
const MAX_UNPACKED = 50 * 1024 * 1024;
const MAX_PAGES = 200;

/** Reads selected archive members, refusing archives that expand too far (zip bombs). */
function unzip(data: Uint8Array, wanted: RegExp): Map<string, string> {
  let total = 0;
  const files = unzipSync(data, {
    filter: (file) => {
      if (!wanted.test(file.name)) return false;
      total += file.originalSize;
      if (file.originalSize > MAX_ENTRY || total > MAX_UNPACKED) throw new Error("archive_too_large");
      return true;
    },
  });
  return new Map(Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (value: string) => value.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (all, name: string) => {
  if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? all;
  const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
const textRuns = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "g"))].map((m) => decode(m[1]!)).join("");
const numbered = (files: Map<string, string>) =>
  [...files].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));

function docx(data: Uint8Array): string {
  const xml = unzip(data, /^word\/document\.xml$/).get("word/document.xml");
  if (xml === undefined) throw new Error("invalid_document");
  return xml.split("</w:p>").map((p) => textRuns(p.replace(/<w:tab\/>/g, "<w:t>\t</w:t>"), "w:t")).join("\n").trim();
}

function pptx(data: Uint8Array): string {
  return numbered(unzip(data, /^ppt\/slides\/slide\d+\.xml$/))
    .map(([, xml], i) => `--- Slide ${i + 1} ---\n${xml.split("</a:p>").map((p) => textRuns(p, "a:t")).filter(Boolean).join("\n")}`)
    .join("\n\n");
}

function xlsx(data: Uint8Array): string {
  const files = unzip(data, /^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml)$/);
  const shared = (files.get("xl/sharedStrings.xml")?.split("</si>") ?? []).map((si) => textRuns(si, "t"));
  const names = [...(files.get("xl/workbook.xml") ?? "").matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decode(m[1]!));
  const sheets = numbered(new Map([...files].filter(([name]) => name.startsWith("xl/worksheets/"))));
  return sheets.map(([, xml], i) => {
    const rows = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
      [...row[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attributes, body = ""]) => {
        if (/t="s"/.test(attributes!)) return shared[Number(textRuns(body, "v"))] ?? "";
        return textRuns(body, "v") || textRuns(body, "t");
      }).join("\t"));
    return `--- ${names[i] ?? `Sheet ${i + 1}`} ---\n${rows.join("\n")}`;
  }).join("\n\n");
}

/** Lists members without unpacking them. */
function zip(data: Uint8Array): string {
  const entries: string[] = [];
  unzipSync(data, { filter: (file) => { if (entries.length < 2_000) entries.push(`${file.name}\t${file.originalSize} B`); return false; } });
  return entries.join("\n");
}

async function pdf(data: Uint8Array): Promise<string> {
  const document = await getDocumentProxy(data, { verbosity: 0 });
  if (document.numPages > MAX_PAGES) throw new Error("document_too_long");
  const { text } = await extractText(document, { mergePages: false });
  return text.map((page, i) => `--- Page ${i + 1} ---\n${page.trim()}`).join("\n\n");
}

const parsers: Record<string, (data: Uint8Array) => string | Promise<string>> = { ".pdf": pdf, ".docx": docx, ".pptx": pptx, ".xlsx": xlsx, ".zip": zip };

try {
  const file = process.argv[2]!;
  const parse = parsers[path.extname(file).toLowerCase()];
  if (!parse) throw new Error("unsupported");
  const text = await parse(new Uint8Array(await readFile(file)));
  console.log(JSON.stringify({ text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT }));
} catch {
  console.log(JSON.stringify({ error: "parse_failed" }));
  process.exitCode = 1;
}
