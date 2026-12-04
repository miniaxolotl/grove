import { X } from "lucide-react";

export function FilterChip({
  label,
  value,
  onRemove,
}: {
  label: string;
  value: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Clear ${label} filter: ${value}`}
    >
      <span>{value}</span>
      <X size={13} />
    </button>
  );
}
