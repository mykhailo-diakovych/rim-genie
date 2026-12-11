import { Select, SelectOption, SelectPopup, SelectTrigger } from "@/components/ui/select";

export function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger className={className} aria-label={label}>
        <span className="truncate">{options[value]}</span>
      </SelectTrigger>
      <SelectPopup>
        {(Object.entries(options) as [T, string][]).map(([key, text]) => (
          <SelectOption key={key} value={key}>
            {text}
          </SelectOption>
        ))}
      </SelectPopup>
    </Select>
  );
}

export const tableHeadCell = "border-l border-field-line px-2 py-2 font-normal last:border-r";
export const tableCell = "border-l border-field-line px-2 py-2 last:border-r";
