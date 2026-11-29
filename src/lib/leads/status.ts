export const LEAD_STATUSES = [
  "nuevo",
  "calificando",
  "calificado",
  "handoff",
  "en_seguimiento",
  "fuera",
  "socio",
] as const;

/** Estados que maneja el bot; un humano no los puede fijar a mano. */
export const BOT_MANAGED_STATES = ["calificando", "handoff"] as const;

export function canSetLeadStatus(
  _from: string,
  to: string,
  opts: { converted: boolean },
): boolean {
  if (opts.converted) return false;
  if (!(LEAD_STATUSES as readonly string[]).includes(to)) return false;
  if (to === "socio") return false;
  if ((BOT_MANAGED_STATES as readonly string[]).includes(to)) return false;
  return true;
}
