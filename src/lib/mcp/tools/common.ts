import { z } from "zod";
import { patientContactIds } from "@/lib/auth/patients";
import { scopeDoctorId } from "@/lib/auth/scope";
import { ToolDenied, type ToolCtx } from "../registry";

export const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "fecha en formato AAAA-MM-DD");
export const LIMITE = z.number().int().min(1).max(50).optional();
const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 92;

/** Rango de fechas AAAA-MM-DD, de hasta 92 días. */
export const rangeShape = { desde: ISO_DATE, hasta: ISO_DATE };
export const rangeCheck = (v: { desde: string; hasta: string }) => {
  const d = Date.parse(`${v.desde}T00:00:00Z`);
  const h = Date.parse(`${v.hasta}T00:00:00Z`);
  return Number.isFinite(d) && Number.isFinite(h) && h >= d && (h - d) / DAY <= MAX_RANGE_DAYS;
};
export const RANGE_MESSAGE = `El rango tiene que ser de hasta ${MAX_RANGE_DAYS} días, con «desde» antes de «hasta».`;

/** Minúsculas y sin tildes, para buscar sin importar cómo se escribió. */
export const norm = (s: unknown): string =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
export const matches = (q: string | undefined, ...fields: unknown[]): boolean => {
  if (!q?.trim()) return true;
  const n = norm(q.trim());
  return fields.some((f) => norm(f).includes(n));
};

/**
 * Qué contactos (pacientes) puede ver la persona dentro de un área: `null` = todos; un conjunto = solo los de su ficha.
 * Sin alcance (médico sin ficha vinculada, sin permiso o cuenta inactiva) → ToolDenied, nunca «todos».
 */
export async function contactScope(ctx: ToolCtx, area: "socios" | "turnos" | "expedientes"): Promise<Set<string> | null> {
  const scope = scopeDoctorId(ctx.principal.profile, area);
  if (scope === null) throw new ToolDenied();
  return scope === "all" ? null : patientContactIds(ctx.db, scope);
}

/** Id de médico al que se limita la persona en un área: `null` = todos; sin alcance → ToolDenied. */
export function doctorScope(ctx: ToolCtx, area: "turnos" | "expedientes"): string | null {
  const scope = scopeDoctorId(ctx.principal.profile, area);
  if (scope === null) throw new ToolDenied();
  return scope === "all" ? null : scope;
}

export const fullName = (r: { first_name?: string | null; last_name?: string | null }) => [r.first_name, r.last_name].filter(Boolean).join(" ").trim();
