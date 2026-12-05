import { useId, type ReactNode } from "react";

export function PreferenceRow({
  label,
  description,
  badge,
  name,
  role,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: ReactNode;
  badge?: ReactNode;
  name?: string;
  role?: "switch";
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <label className="ai-preference">
      <span className="ai-preference-copy">
        <span className="ai-preference-label">
          <span id={`${id}-label`}>{label}</span>
          {badge}
        </span>
        {description && (
          <span id={`${id}-description`} className="ai-preference-description">
            {description}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role={role}
        name={name}
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}
