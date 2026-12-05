// Validación y mensajes compartidos de las acciones del panel de plataforma (puro: sin Next ni base).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const INVALID_TENANT = "La ONG indicada no es válida.";
export const GENERIC_ERROR = "No se pudo completar la acción. Probá de nuevo.";
export const MIN_REASON = 10;

/** UUID en minúsculas, o null si no lo es. */
export function parseTenantId(v: unknown): string | null {
  return typeof v === "string" && UUID.test(v.trim()) ? v.trim().toLowerCase() : null;
}

export const text = (f: FormData, k: string): string => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/** Tope numérico del formulario: vacío = sin tope (null); entero entre 0 y 2147483647 (int4 de la base); cualquier otra cosa = NaN. */
export function capOf(raw: string): number | null {
  if (raw === "") return null;
  return /^\d{1,12}$/.test(raw) && Number(raw) <= 2_147_483_647 ? Number(raw) : Number.NaN;
}

const BY_CODE: Record<string, string> = {
  tenant_not_found: "No se encontró la ONG.",
  platform_tenant: "Esa ONG no se puede administrar desde acá.",
  reason_required: "El motivo es obligatorio.",
  plan_not_found: "El plan no existe o está inactivo.",
  plan_invalid: "El plan no es válido: revisá el nombre y los topes.",
  limits_invalid: "Los topes no son válidos: usá números enteros o dejalos vacíos.",
  tenant_not_operable: "La ONG está cancelada: ya no admite cambios de plan ni de topes.",
  forbidden: "No tenés permiso para esta acción.",
};

/** Mensaje es-AR para mostrar. Los errores con mensaje listo (alta, exportación) pasan tal cual; el resto no filtra detalles. */
export function actionError(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "ProvisionError" || e.name === "ExportError" || e.name === "SupportError") return e.message;
    if (BY_CODE[e.message]) return BY_CODE[e.message];
    if (e.message.startsWith("set_tenant_status")) return "No se pudo cambiar el estado: la transición no está permitida.";
  }
  return GENERIC_ERROR;
}
