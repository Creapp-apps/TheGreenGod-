// Carga de datos de la asociación en UN solo mensaje: la persona copia una lista «Campo: valor» y la completa.
// Acá se arma esa lista y se lee la respuesta SIN IA (por reglas); cada valor pasa por el mismo validador de siempre.
// Lo que la lectura por reglas no entiende (texto libre) lo puede ordenar el extractor con IA (`datos-extractor.ts`),
// pero su salida vuelve a entrar acá como «Campo: valor» y se valida igual: el modelo nunca decide qué es válido.
import type { AsocStep, AsocTextStepId } from "./flow";

/** Cómo se muestra cada dato en la lista que copia la persona. */
export const LISTA_ROTULOS: Partial<Record<AsocTextStepId, string>> = {
  a_nombre: "Nombre y apellido",
  a_nacimiento: "Fecha de nacimiento (DD/MM/AAAA)",
  a_dni: "DNI (solo números)",
  a_email: "Email",
  a_telefono: "Teléfono (con código de área, solo números)",
  a_codigo: "Código de vinculación REPROCANN (13 caracteres)",
  a_tramite: "N° de trámite (6 dígitos)",
  a_domicilio: "Domicilio",
  a_localidad: "Localidad",
  a_provincia: "Provincia",
  a_medico: "Médico/a tratante",
  a_matricula: "Matrícula del médico/a",
  a_diagnostico: "Diagnóstico o motivo de consulta",
};

/** Nombre corto del dato (para «Anoté: …» y los errores). */
export const NOMBRE_CORTO: Partial<Record<AsocTextStepId, string>> = {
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
  a_matricula: "Matrícula",
  a_diagnostico: "Diagnóstico",
};

// Rótulos que la persona puede escribir (normalizados abajo: sin tildes, minúsculas, sin paréntesis ni signos).
const ALIAS: Partial<Record<AsocTextStepId, string[]>> = {
  a_nombre: ["nombre y apellido", "nombre completo", "apellido y nombre", "nombre"],
  a_nacimiento: ["fecha de nacimiento", "fecha nacimiento", "fecha de nac", "nacimiento"],
  a_dni: ["dni", "documento", "documento de identidad", "numero de dni"],
  a_email: ["email", "e mail", "mail", "correo", "correo electronico"],
  a_telefono: ["telefono", "tel", "celular", "whatsapp", "numero de telefono"],
  a_codigo: ["codigo de vinculacion reprocann", "codigo de vinculacion", "codigo vinculacion", "codigo", "vinculacion"],
  a_tramite: ["n de tramite", "nro de tramite", "numero de tramite", "n tramite", "nro tramite", "tramite"],
  a_domicilio: ["domicilio", "direccion"],
  a_localidad: ["localidad", "ciudad"],
  a_provincia: ["provincia"],
  a_medico: ["medico a tratante", "medico tratante", "medica tratante", "medico", "medica", "doctor", "doctora"],
  a_matricula: ["matricula del medico a", "matricula del medico", "matricula"],
  a_diagnostico: ["diagnostico o motivo de consulta", "diagnostico", "motivo de consulta", "motivo", "patologia"],
};

/** Minúsculas, sin tildes, sin lo que va entre paréntesis y sin signos: «N° de trámite (6 dígitos)» -> «n de tramite». */
export function normRotulo(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Paso al que corresponde un rótulo escrito por la persona (sin caché de módulo: son ~40 comparaciones). */
function pasoDeRotulo(rotulo: string): AsocTextStepId | undefined {
  const r = normRotulo(rotulo);
  for (const [paso, nombres] of Object.entries(ALIAS) as [AsocTextStepId, string[]][]) {
    if (nombres.some((n) => normRotulo(n) === r)) return paso;
  }
  return undefined;
}

/** Texto de la lista a completar (una línea por dato). */
export const plantilla = (steps: AsocStep[]): string => steps.map((s) => `${LISTA_ROTULOS[s.state] ?? s.state}: `).join("\n");

export type ListaLeida = {
  /** paso -> campos del borrador (ya validados). */
  ok: Partial<Record<AsocTextStepId, Record<string, string>>>;
  /** paso -> mensaje del validador. */
  errores: Partial<Record<AsocTextStepId, string>>;
  /** Cuántos datos distintos se reconocieron (válidos o no). 0 = no se entendió nada. */
  reconocidos: number;
};

/** Saca viñetas, numeración y negritas de WhatsApp/Instagram del comienzo/alrededor de la línea. */
const limpiarLinea = (l: string) => l.replace(/[*_~]/g, "").replace(/^\s*(?:[-•·–]|\d{1,2}\s*[.)])\s*/, "").trim();

/** Separa `Rótulo: valor` por líneas. Una línea sin rótulo continúa el diagnóstico (se escribe largo); un rótulo desconocido corta la continuación. */
function porRotulos(text: string, steps: AsocStep[]): { valores: Map<AsocTextStepId, string>; rotulos: number } {
  const validos = new Set(steps.map((s) => s.state));
  const out = new Map<AsocTextStepId, string>();
  let actual: AsocTextStepId | null = null;
  let rotulos = 0; // rótulos reconocidos, aunque vengan sin valor (la plantilla devuelta sin completar)
  for (const cruda of text.split(/\r?\n/)) {
    const l = limpiarLinea(cruda);
    if (!l) continue;
    const m = /^([^:=]{2,60}?)\s*[:=]\s*(.*)$/.exec(l);
    if (m) {
      const paso = pasoDeRotulo(m[1]);
      if (paso && validos.has(paso)) {
        actual = paso;
        rotulos++;
        const v = m[2].trim();
        if (v) out.set(paso, v);
        continue;
      }
      actual = null; // rótulo ajeno («Obra social: …»): no se pega a lo anterior
      continue;
    }
    if (actual === "a_diagnostico") out.set(actual, `${out.get(actual) ?? ""} ${l}`.trim());
  }
  return { valores: out, rotulos };
}

/**
 * Lee la respuesta. `pendientes`: pasos que todavía faltan (los demás ya están en el borrador, pero si la persona los
 * reescribe se aceptan igual). Sin rótulos: un solo pendiente -> todo el texto es ese dato; tantas líneas como pendientes -> en orden.
 */
export function parseLista(text: string, steps: AsocStep[], pendientes: AsocStep[]): ListaLeida {
  const leido = porRotulos(text, steps);
  let valores = leido.valores;
  // Sin ningún rótulo (ni vacío): un dato suelto o líneas en orden. Con la plantilla devuelta sin completar no se adivina.
  if (leido.rotulos === 0) {
    const lineas = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (pendientes.length === 1 && text.trim()) valores = new Map([[pendientes[0].state, text.trim()]]);
    // En el orden de la lista. Si falta solo el último (típico: el diagnóstico, que se puede dejar en blanco), los demás se leen igual;
    // cada valor igual pasa por su validador y lo dudoso se pregunta en el resumen.
    else if (pendientes.length > 1 && (lineas.length === pendientes.length || (lineas.length >= 4 && lineas.length === pendientes.length - 1)))
      valores = new Map(lineas.map((l, i) => [pendientes[i].state, l]));
  }
  const ok: ListaLeida["ok"] = {};
  const errores: ListaLeida["errores"] = {};
  for (const step of steps) {
    const v = valores.get(step.state);
    if (v === undefined) continue;
    const r = step.parse(v);
    if (r.ok) ok[step.state] = r.value;
    else errores[step.state] = r.error;
  }
  return { ok, errores, reconocidos: valores.size };
}

/** ¿El texto trae al menos un `Rótulo: valor` reconocible? (si no, puede ser texto libre para el extractor, o una pregunta) */
export const tieneRotulos = (text: string, steps: AsocStep[]): boolean => porRotulos(text, steps).rotulos > 0;

/** Pasa lo que ordenó el extractor al mismo formato `Rótulo: valor` que escribiría la persona. */
export const aTextoConRotulos = (campos: Partial<Record<AsocTextStepId, string>>): string =>
  Object.entries(campos)
    .filter(([, v]) => typeof v === "string" && v.trim() !== "")
    .map(([k, v]) => `${LISTA_ROTULOS[k as AsocTextStepId] ?? k}: ${v!.trim()}`)
    .join("\n");
