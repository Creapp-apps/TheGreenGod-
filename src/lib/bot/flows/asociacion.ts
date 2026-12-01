import { COPY } from "../copy";
import type { OutMessage } from "../out-message";

const val = (v: string | undefined) => (v && v.trim() ? v : "—");

/** Formatea ISO (AAAA-MM-DD) como DD/MM/AAAA; si no es ISO lo deja tal cual. */
function fechaAr(v: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : val(v);
}

/** Mensaje de resumen de la asociación. Nunca incluye el diagnóstico. */
export function buildResumen(data: Record<string, string>): OutMessage {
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
