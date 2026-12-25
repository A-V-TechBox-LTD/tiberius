// Compact 2–3 way choice. `full`: as wide as what it is in, its options sharing the width.
export function Segmented<T extends string>({ value, options, onChange, disabled, full }: {
  value: T;
  options: { value: T; label: React.ReactNode }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  full?: boolean;
}) {
  return (
    <div className={`ui-tabs ${full ? "flex" : "inline-flex"} rounded-lg border border-edge bg-muted/40 p-0.5`}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          data-state={value === o.value ? "active" : "inactive"}
          className={`ui-tab rounded-md ${full ? "min-w-0 flex-1 px-1" : "px-3"} py-1 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${value === o.value ? "bg-background shadow-sm font-medium ring-1 ring-inset ring-highlight" : "text-muted-foreground hover:text-foreground"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
