"use client";

import { useState } from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type SelectOption = { value: string; label: string };

type Props = {
  /** Controlado. Si se omite, el componente guarda su propio estado (usar con defaultValue). */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Genera un <input type="hidden"> para que funcione dentro de <form> nativos (GET/POST). */
  name?: string;
  options: SelectOption[];
  /** Texto cuando el valor es "" o no está en las opciones. */
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  className?: string;
  size?: "sm" | "md";
};

// Base UI no admite value="" como ítem: usamos un sentinel interno.
const EMPTY = "__empty__";
const toInternal = (v: string) => (v === "" ? EMPTY : v);
const fromInternal = (v: string) => (v === EMPTY ? "" : v);

// Dropdown con la estética del panel (reemplaza al <select> nativo del navegador).
export function Select({
  value,
  defaultValue = "",
  onChange,
  name,
  options,
  placeholder = "Seleccionar",
  disabled,
  id,
  "aria-label": ariaLabel,
  className,
  size = "md",
}: Props) {
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const items = options.map((o) => ({ value: toInternal(o.value), label: o.label }));
  const selected = options.find((o) => o.value === current);

  return (
    <BaseSelect.Root
      value={toInternal(current)}
      items={items}
      disabled={disabled}
      onValueChange={(v) => {
        const next = fromInternal(String(v ?? ""));
        setInner(next);
        onChange?.(next);
      }}
    >
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <BaseSelect.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md border border-neutral-300 bg-white text-left outline-none transition-[border-color,box-shadow]",
          "hover:border-neutral-400 focus-visible:border-neutral-900 focus-visible:ring-3 focus-visible:ring-neutral-900/10",
          "data-[popup-open]:border-neutral-900 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
          size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm",
          "max-md:min-h-[50px] max-md:rounded-xl max-md:border-pub-line max-md:bg-pub-mist max-md:px-4 max-md:text-base max-md:font-medium",
          className,
        )}
      >
        <span className={cn("truncate", !selected && "text-neutral-500")}>
          {selected ? selected.label : placeholder}
        </span>
        <BaseSelect.Icon className="text-neutral-500 transition-transform data-[popup-open]:rotate-180">
          <ChevronDown className="size-4" aria-hidden />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <BaseSelect.Portal>
        <BaseSelect.Positioner
          sideOffset={6}
          alignItemWithTrigger={false}
          className="z-[70] outline-none"
        >
          <BaseSelect.Popup
            className={cn(
              "admin-theme max-h-[min(18rem,var(--available-height))] min-w-[var(--anchor-width)] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-1 shadow-[0_12px_32px_-12px_color-mix(in_srgb,var(--color-pub-green-800)_35%,transparent)] outline-none",
              "origin-[var(--transform-origin)] transition-[opacity,transform] duration-150",
              "data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0",
            )}
          >
            <BaseSelect.List>
              {items.map((o) => (
                <BaseSelect.Item
                  key={o.value}
                  value={o.value}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md py-1.5 pr-2 pl-2 text-sm text-neutral-950 outline-none select-none",
                    "data-[highlighted]:bg-neutral-100 data-[selected]:font-medium",
                  )}
                >
                  <span className="flex size-4 shrink-0 items-center justify-center">
                    <BaseSelect.ItemIndicator>
                      <Check className="size-4 text-neutral-900" aria-hidden />
                    </BaseSelect.ItemIndicator>
                  </span>
                  <BaseSelect.ItemText className="truncate">{o.label}</BaseSelect.ItemText>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
