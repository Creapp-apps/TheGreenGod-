import type { CaseStatus } from "@/lib/expedientes/types";

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  nuevo: "Nuevo",
  datos_mi_argentina: "Datos Mi Argentina",
  vinculacion: "Vinculación",
  consulta: "Consulta",
  cargado: "Cargado",
  consentimiento: "Esperando aceptación del paciente",
  en_evaluacion: "En evaluación",
  aprobado: "Aprobado",
  vencido: "Vencido",
  rechazado: "Rechazado",
};

export function formatCaseDate(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}
