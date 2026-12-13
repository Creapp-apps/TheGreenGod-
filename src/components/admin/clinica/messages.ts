const MESSAGES: Record<string, string> = {
  sin_intake: "Este socio no tiene una ficha de turno para importar.",
  no_encontrado: "No encontramos ese registro o no está entre tus pacientes.",
  cbu_o_alias: "Cargá al menos el CBU (22 dígitos) o el alias para que el paciente pueda transferir.",
  foto_invalida: "La foto no es válida. Elegí otra imagen.",
  foto_muy_grande: "La foto pesa demasiado. Elegí una más liviana.",
  error_foto: "No pudimos guardar la foto. Probá de nuevo.",
  datos_invalidos: "Revisá los datos: hay campos incompletos o fuera de rango.",
  sin_firma: "Cargá tu firma profesional para poder emitir evoluciones y documentos.",
  sin_ficha: "Esta sección es para usuarios con rol Médico. Pedile a la presidencia que te asigne ese rol.",
  plantilla_invalida: "La plantilla elegida ya no está disponible.",
  campos_obligatorios: "Completá los campos obligatorios de la plantilla.",
  archivo_invalido: "El archivo no es válido.",
  archivo_grande: "El archivo supera los 10 MB.",
  tipo_no_permitido: "Solo se permiten PDF e imágenes (JPG, PNG, WebP).",
  demasiados_adjuntos: "Llegaste al máximo de 10 adjuntos por evolución.",
  error_subir: "No pudimos subir el archivo. Probá de nuevo.",
  error_guardar: "No pudimos guardar. Probá de nuevo.",
  error_url: "No pudimos abrir el archivo. Probá de nuevo.",
  firma_invalida: "La firma no es válida. Dibujala de nuevo.",
  body_requerido: "Un modelo de documento necesita su texto.",
  opciones_requeridas: "Los campos de opciones necesitan al menos 2 opciones.",
};

export function clinicaError(code: string | undefined): string {
  return MESSAGES[code ?? ""] ?? "No pudimos completar la acción. Probá de nuevo.";
}

export const inputCls =
  "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10 disabled:opacity-50";
export const labelCls = "mb-1 block text-xs font-medium text-neutral-600";
export const primaryBtn =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50";
export const ghostBtn =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50";

export const fmtDay = (ymd: string | null | undefined): string => {
  if (!ymd) return "—";
  const [y, m, d] = ymd.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const dtFmt = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
/** «13/12/2026, 10:24 h» (hora de Argentina). Para mostrar cuándo se escribió algo. */
export const fmtDateTime = (iso: string | null | undefined): string => (iso ? `${dtFmt.format(new Date(iso))} h` : "—");
