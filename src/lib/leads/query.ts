const KEYS = ["channel", "status", "classification", "assigned", "q"] as const;

/** Aplica `patch` a los params actuales; vacío/undefined borra la clave. Cualquier cambio de filtro resetea page. */
export function buildLeadsQuery(
  current: Record<string, string | undefined>,
  patch: Record<string, string | undefined>,
): string {
  const next: Record<string, string | undefined> = { ...current, ...patch };
  if (!("page" in patch)) delete next.page;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(next)) {
    if (!v || (k === "page" && v === "1")) continue;
    sp.set(k, v);
  }
  return sp.toString();
}

export function activeFilterKeys(
  current: Record<string, string | undefined>,
): string[] {
  return KEYS.filter((k) => !!current[k]);
}

const RTF = new Intl.RelativeTimeFormat("es-AR", { numeric: "auto" });

export function relativeTime(iso: string, now: number = Date.now()): string {
  const diff = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return "ahora";
  if (abs < 3600) return RTF.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return RTF.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return RTF.format(Math.round(diff / 86400), "day");
  if (abs < 86400 * 365) return RTF.format(Math.round(diff / (86400 * 30)), "month");
  return RTF.format(Math.round(diff / (86400 * 365)), "year");
}
