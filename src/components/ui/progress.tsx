import { cn } from "@/lib/utils";

/** Barra de progreso accesible (sin dependencias). `value` de 0 a 100. */
export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-neutral-200", className)}
    >
      <div className="h-full rounded-full bg-neutral-900 transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${v}%` }} />
    </div>
  );
}
