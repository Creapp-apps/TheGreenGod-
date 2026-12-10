// «Datos del trámite»: lo que la persona ya cargó en el bot (borrador de asociación), en el orden del flujo, y qué falta.
// Sirve para escribirle por privado y pedirle solo lo que falta, o para iniciar un alta manual sin juntar los datos del chat.
import { asocStepsAdmin, type AsocStep } from "@/lib/bot/flow";
import type { BotStateId } from "@/lib/bot/flow.types";

type Draft = Record<string, string | undefined>;

/** `paso`: el paso del bot que carga ese dato (para editarlo con la misma validación). `edit`: valor para precargar el editor. */
export type FilaTramite = { label: string; value: string | null; sensible?: boolean; paso: BotStateId; edit: string };
export type DatosTramite = { filas: FilaTramite[]; completos: number; total: number; texto: string };

const LABELS: Partial<Record<BotStateId, string>> = {
  a_nombre: "Nombre y apellido",
  a_nacimiento: "Fecha de nacimiento",
  a_dni: "DNI",
  a_email: "Email",
  a_telefono: "Teléfono",
  a_codigo: "Código de vinculación",
  a_tramite: "N° de trámite",
  a_domicilio: "Domicilio",
  a_localidad: "Localidad",
  a_provincia: "Provincia",
  a_medico: "Médico/a tratante",
  a_matricula: "Matrícula del médico",
  a_diagnostico: "Diagnóstico",
};

const filled = (v: string | undefined): v is string => typeof v === "string" && v.trim() !== "";

/** 1990-01-31 -> 31/01/1990 (lo que se le pidió escribir a la persona); si no tiene esa forma, se deja como está. */
function fecha(iso: string, edad?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const f = m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  return filled(edad) ? `${f} (${edad} años)` : f;
}

/** Lo que se muestra en el editor: igual a lo que la persona escribiría (fecha como DD/MM/AAAA, sin la edad). */
function editOf(step: AsocStep, d: Draft): string {
  if (step.state === "a_nombre") return [d.nombre, d.apellido].filter(filled).join(" ");
  if (step.state === "a_nacimiento") return filled(d.fecha_nacimiento) ? fecha(d.fecha_nacimiento.trim()) : "";
  return filled(d[step.field]) ? d[step.field]!.trim() : "";
}

function valueOf(step: AsocStep, d: Draft): string | null {
  switch (step.state) {
    case "a_nombre":
      return filled(d.nombre) && filled(d.apellido) ? `${d.nombre.trim()} ${d.apellido.trim()}` : null;
    case "a_nacimiento":
      return filled(d.fecha_nacimiento) ? fecha(d.fecha_nacimiento.trim(), d.edad) : null;
    default:
      return filled(d[step.field]) ? d[step.field]!.trim() : null;
  }
}

export function describeDraft(draft: Draft, channel: string): DatosTramite {
  const filas: FilaTramite[] = asocStepsAdmin(channel).map((st) => ({
    label: LABELS[st.state] ?? st.state,
    value: valueOf(st, draft),
    paso: st.state,
    edit: editOf(st, draft),
    ...(st.state === "a_diagnostico" ? { sensible: true } : {}),
  }));
  // En WhatsApp no se pregunta el teléfono: sale del chat y se guarda igual en el borrador.
  if (channel === "whatsapp" && filled(draft.telefono)) filas.splice(4, 0, { label: LABELS.a_telefono!, value: draft.telefono.trim(), paso: "a_telefono", edit: draft.telefono.trim() });
  const completos = filas.filter((f) => f.value !== null).length;
  const texto = filas.map((f) => `${f.label}: ${f.value ?? "— falta —"}`).join("\n");
  return { filas, completos, total: filas.length, texto };
}
