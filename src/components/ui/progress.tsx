import { cn } from "@/lib/utils";

/** Barra de progreso accesible (sin dependencias). `value` de 0 a 100. */
export function Progress({ value, className, label, smooth = false, tone = "light" }: { value: number; className?: string; label?: string; tone?: "light" | "dark"; /** El valor ya viene suavizado: la barra lo sigue sin su propia demora. */ smooth?: boolean }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full", tone === "dark" ? "bg-pub-on-night/10" : "bg-neutral-200", className)}
    >
      <div className={cn("h-full rounded-full transition-[width] ease-out motion-reduce:transition-none", tone === "dark" ? "bg-pub-lime" : "bg-neutral-900", smooth ? "duration-150 ease-linear" : "duration-300")} style={{ width: `${v}%` }} />
    </div>
  );
}
