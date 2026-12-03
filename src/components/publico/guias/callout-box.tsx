import { AlertTriangle, Lightbulb } from "lucide-react";
import type { Callout } from "@/lib/publico/guias";

export function CalloutBox({ c }: { c: Callout }) {
  const tip = c.kind === "tip";
  const Icon = tip ? Lightbulb : AlertTriangle;
  return (
    <div
      className={
        "mt-4 flex gap-3 rounded-xl border p-4 text-sm leading-relaxed " +
        (tip ? "border-pub-lime/40 bg-pub-lime/10 text-pub-on-night" : "border-amber-400/50 bg-amber-400/10 text-pub-on-night")
      }
    >
      <Icon className={"mt-0.5 size-5 shrink-0 " + (tip ? "text-pub-lime" : "text-amber-300")} aria-hidden="true" />
      <p>
        <strong className={tip ? "text-pub-lime" : "text-amber-300"}>{tip ? "Tip: " : "Importante: "}</strong>
        {c.text}
      </p>
    </div>
  );
}
