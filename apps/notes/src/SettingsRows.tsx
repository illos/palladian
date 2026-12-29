import { useEffect, useState, type ReactNode } from "react";

/** The rows every Settings tab is made of, as in Deltos. */

export function SettingsSection({
  title,
  label = title,
  className,
  children,
}: {
  title?: string;
  /** Its name when it has no title of its own. */
  label?: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={["settings-section", className].filter(Boolean).join(" ")}
      aria-label={label}
    >
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

/** A name on the left, its value or its button on the right. */
export function SettingsRow({
  as: Tag = "div",
  label,
  meta,
  children,
}: {
  as?: "div" | "li";
  label: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Tag className="settings-row">
      <span className="settings-row-main">
        <span className="settings-row-label">{label}</span>
        {meta && <span className="settings-row-meta">{meta}</span>}
      </span>
      {children}
    </Tag>
  );
}

/** A whole row to press. */
export function SettingsRowButton({
  label,
  danger = false,
  disabled = false,
  onClick,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="settings-row"
      disabled={disabled}
      onClick={onClick}
    >
      <span
        className={
          danger ? "settings-row-label danger-text" : "settings-row-label"
        }
      >
        {label}
      </span>
      <Chevron />
    </button>
  );
}

export function SettingsSwitch({
  label,
  meta,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  meta?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="settings-row">
      <span className="settings-row-main">
        <span className="settings-row-label">{label}</span>
        {meta && <span className="settings-hint">{meta}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="settings-switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** A choice: the row shows what is chosen, and pressing it opens the list. */
/**
 * A choice shows as it was made while the server saves it, and goes back if it
 * was refused. `busy` is set by the change itself.
 */
export function useChosen<T>(value: T, busy: boolean) {
  const [chosen, setChosen] = useState<{ value: T } | null>(null);
  useEffect(() => {
    if (!busy) setChosen(null);
  }, [busy, chosen]);
  return [
    busy && chosen ? chosen.value : value,
    (next: T) => setChosen({ value: next }),
  ] as const;
}

export function SettingsSelect({
  label,
  name = label,
  value: saved,
  options,
  disabled,
  onChange,
}: {
  label: string;
  /** What it is called when the row's label is not enough. */
  name?: string;
  value: string;
  options: readonly { value: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [value, choose] = useChosen(saved, disabled);
  const chosen = options.find((option) => option.value === value);
  return (
    <div className="settings-row settings-select">
      <span className="settings-row-label">{label}</span>
      <span className="settings-row-value" aria-hidden="true">
        {chosen?.label ?? "Choose"}
      </span>
      <Chevron />
      <select
        aria-label={name}
        value={chosen ? value : ""}
        disabled={disabled}
        onChange={(event) => {
          choose(event.target.value);
          onChange(event.target.value);
        }}
      >
        {!chosen && (
          <option value="" disabled>
            Choose
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function Chevron() {
  return (
    <span className="settings-row-chevron" aria-hidden="true">
      ›
    </span>
  );
}
