/** Portable names use authored content, never stale enrichment or internal IDs. */
function authoredTitle(content: string) {
  const first = content.trim().split(/\r?\n/)[0] ?? "";
  return first
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/\s+#+\s*$/, "")
    .trim();
}

export function noteExportTitle(content: string) {
  return authoredTitle(content) || "Untitled note";
}

// Frozen portable-name compatibility, not the displayed empty-title label.
// Existing authored “Untitled note” exports keep their historical filename too.
const legacyExportNames = new Map([["Untitled note", "untitled-note"]]);

export function noteExportFilename(content: string, extension: "md" | "pdf") {
  let name = authoredTitle(content)
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .replace(/(?:\.(?:md|pdf))+$/i, "");
  const characters = Array.from(name).slice(0, 80);
  const encoder = new TextEncoder();
  while (encoder.encode(characters.join("")).length > 180) characters.pop();
  name = characters.join("").replace(/[. ]+$/g, "");
  name = legacyExportNames.get(name) ?? name;
  if (!name || /^[-. ]+$/.test(name)) name = "untitled-note";
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name))
    name = `note-${name}`;
  return `${name}.${extension}`;
}

/** Keep the URL alive long enough for WebKit to consume an initiated download. */
export function downloadNote(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
