import { COPY } from "../copy";
import type { BotStateId } from "../flow.types";
import type { OutMessage } from "../out-message";

/** Datos que se pueden corregir desde el resumen y los pasos que se vuelven a preguntar (`telefono` solo se ofrece fuera de WhatsApp). */
export const CORRECCION_GRUPOS: { id: string; titulo: string; pasos: BotStateId[]; soloSinWhatsapp?: boolean }[] = [
  { id: "nombre", titulo: COPY.asoc.corregir.grupos.nombre, pasos: ["a_nombre", "a_apellido"] },
  { id: "nacimiento", titulo: COPY.asoc.corregir.grupos.nacimiento, pasos: ["a_nacimiento"] },
  { id: "dni", titulo: COPY.asoc.corregir.grupos.dni, pasos: ["a_dni"] },
  { id: "email", titulo: COPY.asoc.corregir.grupos.email, pasos: ["a_email"] },
  { id: "codigo", titulo: COPY.asoc.corregir.grupos.codigo, pasos: ["a_codigo", "a_tramite"] },
  { id: "domicilio", titulo: COPY.asoc.corregir.grupos.domicilio, pasos: ["a_domicilio", "a_localidad", "a_provincia"] },
  { id: "medico", titulo: COPY.asoc.corregir.grupos.medico, pasos: ["a_medico", "a_matricula"] },
  { id: "diagnostico", titulo: COPY.asoc.corregir.grupos.diagnostico, pasos: ["a_diagnostico"] },
  // En WhatsApp el teléfono es el wa_id: solo se corrige en canales donde se pregunta.
  { id: "telefono", titulo: COPY.asoc.corregir.grupos.telefono, pasos: ["a_telefono"], soloSinWhatsapp: true },
];

/** Grupos corregibles en el canal (en WhatsApp no está el teléfono). */
export const gruposFor = (channel: string) =>
  CORRECCION_GRUPOS.filter((g) => !g.soloSinWhatsapp || channel !== "whatsapp");

export const GRUPO_PREFIX = "grupo:";
export const VOLVER_RESUMEN = "volver_resumen";

/** Lista «¿Qué dato querés corregir?». */
export const corregirMessage = (channel: string): OutMessage => ({
  body: COPY.asoc.corregir.body,
  list: {
    cta: COPY.asoc.corregir.cta,
    rows: [
      ...gruposFor(channel).map((g) => ({ id: `${GRUPO_PREFIX}${g.id}`, title: g.titulo })),
      { id: VOLVER_RESUMEN, title: COPY.asoc.corregir.volver },
    ],
  },
});

const val = (v: string | undefined) => (v && v.trim() ? v : "—");

/** Formatea ISO (AAAA-MM-DD) como DD/MM/AAAA; si no es ISO lo deja tal cual. */
function fechaAr(v: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : val(v);
}

/** Mensaje de resumen de la asociación. Nunca incluye el diagnóstico. */
export function buildResumen(data: Record<string, string>, channel = "whatsapp"): OutMessage {
  const lines = [
    COPY.asoc.resumen.titulo,
    "",
    `👤 Nombre y apellido: ${val(data.nombre)} ${val(data.apellido)}`,
    `🪪 DNI: ${val(data.dni)}`,
    `🎂 Fecha de nacimiento: ${fechaAr(data.fecha_nacimiento)}`,
    `📧 Email: ${val(data.email)}`,
    `🔑 Código de vinculación: ${val(data.codigo_vinculacion)}`,
    `📄 N.º de trámite: ${val(data.numero_tramite)}`,
    `🏠 Domicilio: ${val(data.domicilio)}, ${val(data.localidad)}, ${val(data.provincia)}`,
    `🩺 Médico/a: ${val(data.medico_tratante)}`,
    `🏥 Matrícula: ${val(data.medico_matricula)}`,
    // En WhatsApp el teléfono es el wa_id; en otros canales el paciente lo carga y puede corregirlo.
    ...(channel !== "whatsapp" ? [`📞 Teléfono: ${val(data.telefono)}`] : []),
    "📋 Diagnóstico: cargado ✔",
    "",
    COPY.asoc.resumen.pie,
  ];
  return {
    body: lines.join("\n"),
    buttons: [
      { id: "confirmar", title: COPY.asoc.resumen.confirmar },
      { id: "corregir", title: COPY.asoc.resumen.corregir },
    ],
  };
}
