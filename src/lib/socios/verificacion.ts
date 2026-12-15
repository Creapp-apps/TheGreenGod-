import { LEGAJO_MAX_CHARS } from "@/lib/socios/legajo";
import type { Conflict } from "@/lib/socios/cross-check";

// Resultado de la verificación cruzada que queda en el legajo (clave `verificacion`, texto JSON): qué dato dio duda,
// si una persona lo dio por verificado, quién y cuándo. Los avisos pendientes quedan a la vista hasta que alguien los revise.

export type VerifItem = {
  /** Dato en duda. */
  c: string;
  /** Qué pasó. */
  m: string;
  /** Valores de cada fuente. */
  v?: string;
  s: "alerta" | "duda";
  e: "verificado" | "pendiente";
  /** Quién lo verificó (lo pone el servidor) y cuándo (ISO). */
  p?: string;
  t?: string;
};

export type Ack = { id: string; at: string };

export function buildVerificacion(all: Conflict[], acks: Ack[]): string {
  const items: VerifItem[] = all.filter((c) => c.severity !== "info").map((c) => {
    const ack = acks.find((a) => a.id === c.id);
    const it: VerifItem = { c: c.label, m: c.message.slice(0, 220), v: c.values.map((x) => `${x.label}: ${x.value}`).join(" · ").slice(0, 220), s: c.severity as "alerta" | "duda", e: ack ? "verificado" : "pendiente" };
    if (ack) it.t = ack.at;
    return it;
  });
  // Los pendientes primero; si no entra en el límite, se achica el detalle y después se descartan los verificados.
  items.sort((a, b) => (a.e === b.e ? 0 : a.e === "pendiente" ? -1 : 1));
  let out = JSON.stringify(items);
  if (out.length > LEGAJO_MAX_CHARS) out = JSON.stringify(items.map(({ v: _v, ...rest }) => rest));
  while (out.length > LEGAJO_MAX_CHARS && items.length) {
    items.pop();
    out = JSON.stringify(items.map(({ v: _v, ...rest }) => rest));
  }
  return items.length ? out : "";
}

export function parseVerificacion(s?: string | null): VerifItem[] {
  if (!s) return [];
  try {
    const a = JSON.parse(s);
    if (!Array.isArray(a)) return [];
    return a
      .filter((x) => x && typeof x.c === "string" && typeof x.m === "string" && (x.e === "verificado" || x.e === "pendiente"))
      .map((x) => ({ c: x.c.slice(0, 80), m: x.m.slice(0, 240), v: typeof x.v === "string" ? x.v.slice(0, 240) : undefined, s: x.s === "alerta" ? "alerta" : "duda", e: x.e, p: typeof x.p === "string" ? x.p.slice(0, 80) : undefined, t: typeof x.t === "string" ? x.t.slice(0, 30) : undefined }) as VerifItem);
  } catch {
    return [];
  }
}

/** El servidor deja constancia de quién verificó: lo que el cliente mande como `p` se ignora. */
export function stampVerificacion(s: string | undefined, by: string): string | undefined {
  if (!s) return s;
  const items = parseVerificacion(s).map((i) => (i.e === "verificado" ? { ...i, p: by.slice(0, 80) } : { ...i, p: undefined, t: undefined }));
  return items.length ? JSON.stringify(items) : undefined;
}
