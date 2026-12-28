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
  a_domicilio: "Domicilio",
  a_localidad: "Localidad",
  a_provincia: "Provincia",
};

/** Nombre corto del dato (para «Anoté: …» y los errores). */
export const NOMBRE_CORTO: Partial<Record<AsocTextStepId, string>> = {
  a_nombre: "Nombre y apellido",
  a_nacimiento: "Fecha de nacimiento",
  a_dni: "DNI",
  a_email: "Email",
  a_telefono: "Teléfono",
  a_codigo: "Código de vinculación",
  a_domicilio: "Domicilio",
  a_localidad: "Localidad",
  a_provincia: "Provincia",
};

// Rótulos que la persona puede escribir (normalizados abajo: sin tildes, minúsculas, sin paréntesis ni signos).
const ALIAS: Partial<Record<AsocTextStepId, string[]>> = {
  a_nombre: ["nombre y apellido", "nombre completo", "apellido y nombre", "nombre"],
  a_nacimiento: ["fecha de nacimiento", "fecha nacimiento", "fecha de nac", "nacimiento"],
  a_dni: ["dni", "documento", "documento de identidad", "numero de dni"],
  a_email: ["email", "e mail", "mail", "correo", "correo electronico"],
  a_telefono: ["telefono", "tel", "celular", "whatsapp", "numero de telefono"],
  a_codigo: ["codigo de vinculacion reprocann", "codigo de vinculacion", "codigo vinculacion", "codigo", "vinculacion"],
  a_domicilio: ["domicilio", "direccion"],
  a_localidad: ["localidad", "ciudad"],
  a_provincia: ["provincia"],
};

/** Minúsculas, sin tildes, sin lo que va entre paréntesis y sin signos: «Código de vinculación (13 caracteres)» -> «codigo de vinculacion». */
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

/** Instrucciones que la plantilla trae entre paréntesis: no son un dato («DD/MM/AAAA», «solo números», «13 caracteres»). */
const INSTRUCCION = /caracteres|solo numeros|dd\s*\/\s*mm|codigo de area|aaaa/i;

/** Dato escrito DENTRO del paréntesis del rótulo («Fecha de nacimiento (03/07/2007):»): la persona pisó la instrucción con su dato. */
function valorEnParentesis(rotulo: string): string {
  for (const m of rotulo.matchAll(/\(([^)]*)\)/g)) {
    const t = m[1].trim();
    if (/\d/.test(t) && !INSTRUCCION.test(normRotulo(t))) return t;
  }
  return "";
}

/** Alias ordenados de más largo a más corto (para que «nombre y apellido» gane a «nombre»), ya normalizados. */
const ALIAS_LARGOS: [AsocTextStepId, string, number][] = (Object.entries(ALIAS) as [AsocTextStepId, string[]][])
  .flatMap(([paso, nombres]) => nombres.map((n) => [paso, normRotulo(n), normRotulo(n).split(" ").length] as [AsocTextStepId, string, number]))
  .sort((a, b) => b[1].length - a[1].length);

/** Línea sin «:» que empieza con un rótulo («DNI 47797611», «Teléfono 2302 576416»): paso + valor. */
function rotuloSinDosPuntos(linea: string): { paso: AsocTextStepId; valor: string } | null {
  const paren = valorEnParentesis(linea);
  const sinParen = linea.replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
  const palabras = sinParen.split(" ");
  const norm = normRotulo(sinParen);
  for (const [paso, alias, k] of ALIAS_LARGOS) {
    if (norm === alias) return { paso, valor: paren };
    if (norm.startsWith(alias + " ")) {
      const valor = palabras.slice(k).join(" ").trim() || paren;
      return { paso, valor };
    }
  }
  return null;
}

/** Separa `Rótulo: valor` por líneas. Una línea sin rótulo continúa el diagnóstico (se escribe largo); un rótulo desconocido corta la continuación. */
function porRotulos(text: string, steps: AsocStep[]): { valores: Map<AsocTextStepId, string>; rotulos: number; sueltas: string[] } {
  const validos = new Set(steps.map((s) => s.state));
  const out = new Map<AsocTextStepId, string>();
  const sueltas: string[] = []; // líneas sin rótulo: la lectura por forma del dato las mira después
  let rotulos = 0; // rótulos reconocidos, aunque vengan sin valor (la plantilla devuelta sin completar)
  for (const cruda of text.split(/\r?\n/)) {
    const l = limpiarLinea(cruda);
    if (!l) continue;
    const m = /^([^:=]{2,60}?)\s*[:=]\s*(.*)$/.exec(l);
    if (m) {
      const paso = pasoDeRotulo(m[1]);
      if (paso && validos.has(paso)) {
        rotulos++;
        const v = m[2].trim() || valorEnParentesis(m[1]);
        if (v) out.set(paso, v);
        continue;
      }
      continue; // rótulo ajeno («Obra social: …»)
    }
    const sd = rotuloSinDosPuntos(l);
    if (sd && validos.has(sd.paso)) {
      rotulos++;
      if (sd.valor) out.set(sd.paso, sd.valor);
      continue;
    }
    sueltas.push(l);
  }
  return { valores: out, rotulos, sueltas };
}

/**
 * Lectura por la FORMA del dato, para lo que la persona escribió sin rótulo y que todavía falta: una fecha dd/mm/aaaa,
 * un email, 7-8 dígitos (DNI), 10-13 dígitos (teléfono), 13 letras/números mezclados (código). Cada valor igual pasa por su validador.
 */
const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

/** «25 de junio de 1985» → «25/06/1985» (null si no es una fecha escrita con el mes en palabras). */
function fechaEnPalabras(t: string): string | null {
  const m = /^(\d{1,2})\s+de\s+(\p{L}+)\s+(?:de|del)?\s*(\d{4})$/iu.exec(t.trim());
  if (!m) return null;
  const mes = MESES[m[2].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")];
  return mes ? `${m[1]}/${String(mes).padStart(2, "0")}/${m[3]}` : null;
}

export function porForma(lineas: string[], pendientes: AsocStep[], ya: Map<AsocTextStepId, string>): Map<AsocTextStepId, string> {
  const falta = new Set(pendientes.map((s) => s.state).filter((p) => !ya.has(p)));
  const out = new Map<AsocTextStepId, string>();
  for (const l of lineas) {
    const t = fechaEnPalabras(l) ?? l.trim();
    const dig = t.replace(/[\s.\-+()]/g, "");
    let paso: AsocTextStepId | null = null;
    if (/^\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{2,4}$/.test(t)) paso = "a_nacimiento";
    else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) paso = "a_email";
    else if (/^[\d\s.\-+()]+$/.test(t) && /^\d{7,8}$/.test(dig) && !/[+\-()]/.test(t)) paso = "a_dni";
    else if (/^[\d\s.\-+()]+$/.test(t) && /^\d{9,13}$/.test(dig)) paso = "a_telefono";
    else if (/^[A-Za-z0-9]{13}$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) paso = "a_codigo";
    if (paso && falta.has(paso) && !out.has(paso)) out.set(paso, paso === "a_telefono" || paso === "a_dni" ? dig : t);
  }
  return out;
}

/**
 * Líneas que quedaron sin leer en una carga de VARIOS mensajes/líneas: un nombre (2+ palabras sin números), un domicilio
 * (letras y números) y, por orden, localidad y provincia. Solo con 2+ líneas (un mensaje suelto puede ser una pregunta) y sin
 * signos de pregunta. Cada valor igual pasa por su validador.
 */
function porContenido(lineas: string[], pendientes: AsocStep[], ya: Map<AsocTextStepId, string>, total: number): Map<AsocTextStepId, string> {
  const out = new Map<AsocTextStepId, string>();
  if (total < 2) return out;
  const libre = (p: AsocTextStepId) => pendientes.some((s) => s.state === p) && !ya.has(p) && !out.has(p);
  for (const l of lineas) {
    const t = l.trim();
    if (!t || /[?¿]/.test(t)) continue;
    const soloLetras = /^[\p{L}][\p{L}\s.'’-]*$/u.test(t);
    const palabras = t.split(/\s+/).length;
    if (soloLetras && palabras >= 2 && palabras <= 5 && libre("a_nombre")) out.set("a_nombre", t);
    else if (soloLetras && palabras <= 4 && libre("a_localidad")) out.set("a_localidad", t);
    else if (soloLetras && palabras <= 4 && libre("a_provincia")) out.set("a_provincia", t);
    else if (!soloLetras && /\p{L}/u.test(t) && /\d/.test(t) && !/@/.test(t) && libre("a_domicilio")) out.set("a_domicilio", t);
  }
  return out;
}

/**
 * Lee la respuesta. `pendientes`: pasos que todavía faltan (los demás ya están en el borrador, pero si la persona los
 * reescribe se aceptan igual). Sin rótulos: un solo pendiente -> todo el texto es ese dato; tantas líneas como pendientes -> en orden.
 */
export function parseLista(text: string, steps: AsocStep[], pendientes: AsocStep[]): ListaLeida {
  const leido = porRotulos(text, steps);
  let valores = leido.valores;
  // Con algún rótulo: lo que quedó suelto («47797611» solo en una línea) se lee por su forma si todavía falta.
  if (leido.rotulos > 0 && leido.sueltas.length) {
    const extra = porForma(leido.sueltas, pendientes, valores);
    if (extra.size) valores = new Map([...valores, ...extra]);
  }
  const restantes = (lineas: string[], v: Map<AsocTextStepId, string>) =>
    lineas.filter((l) => !Array.from(v.values()).some((x) => x === l.trim() || x === l.trim().replace(/[\s.\-+()]/g, "")) && fechaEnPalabras(l) === null);
  if (leido.rotulos > 0 && leido.sueltas.length >= 2) {
    const extra = porContenido(restantes(leido.sueltas, valores), pendientes, valores, leido.sueltas.length);
    if (extra.size) valores = new Map([...valores, ...extra]);
  }
  // Sin ningún rótulo (ni vacío): un dato suelto o líneas en orden. Con la plantilla devuelta sin completar no se adivina.
  if (leido.rotulos === 0) {
    const lineas = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (pendientes.length === 1 && text.trim()) valores = new Map([[pendientes[0].state, text.trim()]]);
    // En el orden de la lista. Si falta solo el último (típico: el diagnóstico, que se puede dejar en blanco), los demás se leen igual;
    // cada valor igual pasa por su validador y lo dudoso se pregunta en el resumen.
    else if (pendientes.length > 1 && (lineas.length === pendientes.length || (lineas.length >= 4 && lineas.length === pendientes.length - 1)))
      valores = new Map(lineas.map((l, i) => [pendientes[i].state, l]));
    // Datos sueltos sin rótulo y fuera de orden («47797611» / «2302576416» / «03/07/2007»): se leen por su forma.
    if (valores.size === 0) {
      valores = porForma(lineas, pendientes, new Map());
      const extra = porContenido(restantes(lineas, valores), pendientes, valores, lineas.length);
      if (extra.size) valores = new Map([...valores, ...extra]);
    }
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
