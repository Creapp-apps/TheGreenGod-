import { CASE_STATUSES, type CaseStatus } from "@/lib/expedientes/types";
import { cn } from "@/lib/utils";
import { CASE_STATUS_LABEL } from "./labels";

export function CaseTimeline({ current }: { current: CaseStatus }) {
  const terminal = current === "vencido" || current === "rechazado";
  // vencido pasó por aprobado; de rechazado no sabemos hasta dónde llegó.
  const idx = terminal
    ? current === "vencido"
      ? CASE_STATUSES.indexOf("aprobado") + 1
      : -1
    : CASE_STATUSES.indexOf(current);
  return (
    <ol className="flex flex-wrap gap-2">
      {CASE_STATUSES.map((s, i) => {
        const isCurrent = s === current;
        const done = i < idx && s !== "vencido" && s !== "rechazado";
        return (
          <li
            key={s}
            aria-current={isCurrent ? "step" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              isCurrent
                ? "border-neutral-900 bg-neutral-900 font-medium text-white"
                : done
                  ? "border-green-200 bg-green-50 text-green-700"
                  : "border-neutral-200 text-neutral-400",
            )}
          >
            {CASE_STATUS_LABEL[s]}
          </li>
        );
      })}
    </ol>
  );
}
