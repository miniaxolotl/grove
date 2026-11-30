export type ViewerZoom = "fit" | number;

/** Shared by document pages and images; the browser handles keyboard selection. */
export function ViewerZoomControl({
  value,
  change,
}: {
  value: ViewerZoom;
  change: (zoom: ViewerZoom) => void;
}) {
  return (
    <label className="file-viewer-zoom">
      <span className="sr-only">Zoom</span>
      <select
        value={value}
        onChange={(event) =>
          change(
            event.target.value === "fit" ? "fit" : Number(event.target.value),
          )
        }
      >
        <option value="fit">Fit width</option>
        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((zoom) => (
          <option key={zoom} value={zoom}>
            {zoom * 100}%
          </option>
        ))}
      </select>
    </label>
  );
}
