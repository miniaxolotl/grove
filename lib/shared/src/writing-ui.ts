/** Plain-text labels shared by the two writing review surfaces. */
export function visibleCorrectionCount(rule: string, replacements: string[]) {
  return rule !== "spelling" &&
    replacements.length >= 2 &&
    replacements.slice(0, 2).every((text) => text.trim() && text.length <= 16)
    ? 2
    : 1;
}

export function writingReplacementText(original: string, replacement: string) {
  if (!replacement) return "Remove";
  if (!replacement.trim())
    return original.length === 0
      ? replacement.length === 1
        ? "Add a space"
        : `Add ${replacement.length} spaces`
      : replacement.length === 1
        ? "Use one space"
        : `Use ${replacement.length} spaces`;
  if (replacement.endsWith(" ") && !original.endsWith(" "))
    return `Add a space after “${replacement.trimEnd()}”`;
  if (replacement.startsWith(" ") && !original.startsWith(" "))
    return `Add a space before “${replacement.trimStart()}”`;
  return replacement;
}

export function writingIssueText(original: string) {
  return original.trim()
    ? original
    : original.length
      ? original.length > 1
        ? "[extra spaces]"
        : "[space]"
      : "[missing space]";
}

type Bounds = { left: number; top: number; right: number; bottom: number };

/** Place beside the source, never clamping a card on top of its selected line. */
export function placeWritingOverlay(
  anchor: Bounds,
  viewport: Bounds,
  size: { width: number; height: number },
) {
  const gap = 8;
  const margin = 12;
  if (
    anchor.top < viewport.top ||
    anchor.bottom > viewport.bottom ||
    anchor.right < viewport.left ||
    anchor.left > viewport.right ||
    size.width > viewport.right - viewport.left - margin * 2
  )
    return null;
  const below = viewport.bottom - margin - anchor.bottom - gap;
  const above = anchor.top - viewport.top - margin - gap;
  const height = Math.min(size.height, 420);
  const useBelow = below >= height || (above < height && below >= above);
  const available = useBelow ? below : above;
  if (available < Math.min(height, 80)) return null;
  return {
    left: Math.max(
      viewport.left + margin,
      Math.min(anchor.left, viewport.right - margin - size.width),
    ),
    top: useBelow
      ? anchor.bottom + gap
      : anchor.top - Math.min(height, available) - gap,
    maxHeight: Math.min(420, available),
  };
}
