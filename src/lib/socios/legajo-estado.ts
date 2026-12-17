// Requisitos para dar por completo un legajo antes del alta (spec 2026-12-14-incorporacion-legajo-previo). Lógica pura.
import type { Legajo } from "./legajo";
import type { MemberFile } from "./member-extras";

export type LegajoRequisito = { key: string; label: string; ok: boolean };

export type LegajoRequisitosInput = {
  legajo: Legajo;
  files: Pick<MemberFile, "kind">[];
  member: { dni: string | null; first_name: string; last_name: string; birth_date: string | null; address: string | null };
  djFirmada: boolean;
  /** Dirección de cultivo de la ONG: si la credencial leída ya la trae, el cultivo está actualizado aunque el paciente no lo haya declarado. */
  cultivoOng?: string | null;
};

const normDir = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** ¿El domicilio de cultivo de la credencial es el de la ONG? Compara calle y número (lo anterior a la primera coma). */
export function cultivoEnOng(domicilio: string | null | undefined, ong: string | null | undefined): boolean {
  if (!domicilio?.trim() || !ong?.trim()) return false;
  const base = normDir(ong.split(",")[0]);
  const d = normDir(domicilio);
  return base !== "" && (d === base || d.startsWith(`${base} `));
}

const filled = (v: string | null | undefined) => !!v && v.trim() !== "";

/** Qué tiene y qué le falta al legajo: DNI frente y dorso, datos personales, domicilio, DJ firmada, consentimiento REPROCANN, médico y matrícula. */
export function legajoRequisitos(i: LegajoRequisitosInput): { items: LegajoRequisito[]; done: number; total: number } {
  const has = (kind: string) => i.files.some((f) => f.kind === kind);
  const m = i.member;
  const items: LegajoRequisito[] = [
    { key: "dni_frente", label: "DNI (frente)", ok: has("dni_frente") },
    { key: "dni_dorso", label: "DNI (dorso)", ok: has("dni_dorso") },
    { key: "datos", label: "Datos personales", ok: filled(m.first_name) && filled(m.last_name) && filled(m.dni) && filled(m.birth_date) },
    { key: "domicilio", label: "Domicilio", ok: filled(m.address) || filled(i.legajo.calle) },
    { key: "dj", label: "Declaración jurada firmada", ok: i.djFirmada },
    { key: "consent_reprocann", label: "Consentimiento REPROCANN", ok: has("consent_reprocann") },
    { key: "cultivo", label: "Cultivo actualizado a la ONG en REPROCANN", ok: filled(i.legajo.cultivo_confirmado) || cultivoEnOng(i.legajo.cultivo_domicilio, i.cultivoOng) },
    { key: "medico", label: "Médico y matrícula", ok: filled(i.legajo.medico) && filled(i.legajo.matricula) },
  ];
  return { items, done: items.filter((x) => x.ok).length, total: items.length };
}
