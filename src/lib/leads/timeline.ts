import { statusLabel } from "./labels";

export type TimelineEvent = {
  kind: string;
  data: Record<string, unknown> | null;
};

/** Texto es-AR de una entrada de lead_events. `userNames`: id -> nombre. */
export function describeEvent(
  ev: TimelineEvent,
  userNames: Record<string, string | null> = {},
): { title: string; body?: string } {
  const d = ev.data ?? {};
  if (ev.kind === "status") {
    const from = typeof d.from === "string" ? statusLabel(d.from) : null;
    const to = typeof d.to === "string" ? statusLabel(d.to) : "?";
    return { title: from ? `Estado: ${from} a ${to}` : `Estado: ${to}` };
  }
  if (ev.kind === "asignacion") {
    const id = typeof d.assigned_to === "string" ? d.assigned_to : null;
    if (!id) return { title: "Se quitó la asignación" };
    return { title: `Asignado a ${userNames[id] || "otro usuario"}` };
  }
  if (ev.kind === "nota") {
    return { title: "Nota", body: typeof d.text === "string" ? d.text : "" };
  }
  return { title: ev.kind };
}
