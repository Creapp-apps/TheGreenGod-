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

/** Recorta un valor para mostrarlo (el borrador guardado no cambia). */
const clip = (v: string | undefined, max: number) => {
  const x = val(v);
  return x.length > max ? `${x.slice(0, max - 1)}…` : x;
};

/** Formatea ISO (AAAA-MM-DD) como DD/MM/AAAA; si no es ISO lo deja tal cual. */
function fechaAr(v: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : val(v);
}

/** Mensaje de resumen de la asociación. Nunca incluye el diagnóstico. */
export function buildResumen(data: Record<string, string>, channel: string): OutMessage {
  const lines = [
    COPY.asoc.resumen.titulo,
    "",
    `👤 Nombre y apellido: ${clip(`${val(data.nombre)} ${val(data.apellido)}`, 40)}`,
    `🪪 DNI: ${clip(data.dni, 20)}`,
    `🎂 Fecha de nacimiento: ${fechaAr(data.fecha_nacimiento)}`,
    `📧 Email: ${clip(data.email, 50)}`,
    `🔑 Código de vinculación: ${clip(data.codigo_vinculacion, 20)}`,
    `📄 N.º de trámite: ${clip(data.numero_tramite, 20)}`,
    `🏠 Domicilio: ${clip(data.domicilio, 40)}, ${clip(data.localidad, 40)}, ${clip(data.provincia, 40)}`,
    `🩺 Médico/a: ${clip(data.medico_tratante, 40)}`,
    `🏥 Matrícula: ${clip(data.medico_matricula, 40)}`,
    // En WhatsApp el teléfono es el wa_id; en otros canales el paciente lo carga y puede corregirlo.
    ...(channel !== "whatsapp" ? [`📞 Teléfono: ${clip(data.telefono, 30)}`] : []),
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
