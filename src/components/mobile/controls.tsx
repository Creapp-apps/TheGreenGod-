"use client";

import { Search } from "lucide-react";
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-m-primary";

/** Botón primario: píldora a todo el ancho, 51 px. `secondary` es el link verde (Forgot your password?). */
export function Button({
  variant = "primary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "w-full text-base font-semibold transition-[background-color,transform] active:scale-[0.99] disabled:opacity-50",
        FOCUS,
        variant === "primary"
          ? "min-h-[51px] rounded-full bg-m-primary px-8 py-4 text-white hover:bg-m-primary-dark"
          : "min-h-11 rounded-full px-4 py-2 text-m-primary hover:text-m-primary-dark",
        className,
      )}
    />
  );
}

const FIELD =
  "h-[50px] w-full rounded-xl border border-m-line bg-m-surface px-4 text-base font-medium text-m-ink placeholder:text-m-subtle";

/** Input de texto de 50 px. Con `type="password"` suma el "Show / Hide" verde del kit. */
export function TextInput({ className, type = "text", ...props }: ComponentProps<"input">) {
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="relative">
      <input
        {...props}
        type={isPassword && shown ? "text" : type}
        className={cn(FIELD, isPassword && "pr-20", FOCUS, className)}
      />
      {isPassword && (
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-pressed={shown}
          className={cn("absolute inset-y-0 right-4 text-base font-medium text-m-primary", FOCUS)}
        >
          {shown ? "Ocultar" : "Mostrar"}
        </button>
      )}
    </div>
  );
}

/** Buscador en píldora. */
export function SearchInput({ className, ...props }: ComponentProps<"input">) {
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-m-subtle" />
      <input
        type="search"
        {...props}
        className={cn(FIELD, "rounded-full pl-11", FOCUS, className)}
      />
    </div>
  );
}

/** Textarea para redactar (pantalla Compose). Sin borde, ocupa todo el alto disponible. */
export function ComposeArea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      {...props}
      className={cn(
        "min-h-40 w-full flex-1 resize-none bg-transparent px-4 py-3 text-base font-medium text-m-ink placeholder:text-m-subtle focus:outline-none",
        className,
      )}
    />
  );
}

/** Checkbox de 16 px con etiqueta de 14 px. */
export function CheckboxOption({
  label,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { label: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-2 text-sm text-m-body", className)}>
      <input
        type="checkbox"
        {...props}
        className="mt-0.5 size-4 shrink-0 appearance-none rounded border border-m-line bg-m-surface checked:border-m-primary checked:bg-m-primary checked:bg-[url('data:image/svg+xml;utf8,<svg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2016%2016%22><path%20d=%22M4%208.5l3%203%205-6%22%20fill=%22none%22%20stroke=%22white%22%20stroke-width=%222%22%20stroke-linecap=%22round%22%20stroke-linejoin=%22round%22/></svg>')] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-m-primary"
      />
      <span>{label}</span>
    </label>
  );
}

/** Fila de opción con radio a la derecha y divisor (pantalla User Options). */
export function RadioRow({
  label,
  checked,
  onChange,
  name,
  value,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: () => void;
  name: string;
  value: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-[60px] cursor-pointer items-center justify-between gap-3 border-b border-m-line text-base font-medium text-m-subtle has-[:checked]:text-m-ink">
      <span>{label}</span>
      <input id={id} type="radio" name={name} value={value} checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        aria-hidden
        className="size-5 rounded-full border border-m-line bg-white peer-checked:border-m-primary peer-checked:bg-m-primary peer-checked:shadow-[inset_0_0_0_5px_white] peer-checked:ring-1 peer-checked:ring-m-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-m-primary"
      />
    </label>
  );
}

/** Tabs segmentados (Posts / Photos): pista gris, pestaña activa blanca con texto verde. */
export function SegmentedTabs({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="grid auto-cols-fr grid-flow-col rounded-full border border-m-line bg-m-surface p-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-10 rounded-full text-base font-semibold transition-colors",
              FOCUS,
              active ? "bg-white text-m-primary shadow-sm" : "text-m-subtle",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
