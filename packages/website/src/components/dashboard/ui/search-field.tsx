import { Search, X } from "lucide-react";
import type { InputHTMLAttributes, Ref } from "react";

export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  inputRef,
  submit = false,
  clearLabel = false,
  clearActionName = `Clear ${label.toLowerCase()}`,
  className = "",
  ...inputProps
}: Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "className"
> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputRef?: Ref<HTMLInputElement>;
  submit?: boolean;
  clearLabel?: boolean;
  clearActionName?: string;
  className?: string;
}) {
  return (
    <div className={`app-search ${className}`}>
      <Search size={17} aria-hidden="true" />
      <input
        name="query"
        autoComplete="off"
        {...inputProps}
        ref={inputRef}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={inputProps.maxLength ?? 1000}
      />
      <button
        type="button"
        className={clearLabel ? "app-search-clear-label" : "app-icon"}
        aria-label={clearActionName}
        title={clearActionName}
        style={{ visibility: value ? "visible" : "hidden" }}
        disabled={!value}
        onClick={(event) => {
          event.currentTarget.parentElement?.querySelector("input")?.focus();
          onChange("");
        }}
      >
        {clearLabel ? "Clear" : <X size={15} aria-hidden="true" />}
      </button>
      {submit && <button type="submit">Search</button>}
    </div>
  );
}
