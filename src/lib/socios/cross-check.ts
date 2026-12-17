// Cruce de datos del legajo: compara lo que cargó el equipo con lo que se leyó de cada documento (credencial, consentimiento)
// y detecta incongruencias dentro del propio legajo. No bloquea nada: avisa para que una persona verifique y, si fue un error de
// lectura, lo corrija. Puro y testeable.

export type DocSource = "dni" | "credencial" | "consentimiento";
export const SOURCE_LABEL: Record<DocSource | "legajo", string> = { legajo: "Legajo", dni: "DNI", credencial: "Credencial REPROCANN", consentimiento: "Consentimiento" };

/** Datos que un documento permite contrastar. */
export type Observed = Partial<Record<"nombre" | "apellido" | "nombres" | "nacimiento" | "sexo" | "nacionalidad" | "dni" | "calle" | "altura" | "localidad" | "provincia" | "cp" | "tramite" | "emision" | "vencimiento" | "plantas" | "modalidad" | "medico" | "matricula", string>>;
/** Lo que se leyó de un documento y los avisos propios de esa lectura (calidad de la foto, dudas, incongruencias dentro del mismo documento). */
export type DocObservation = { datos: Observed; alertas?: Conflict[] };
export type Observations = Partial<Record<DocSource, DocObservation>>;

export type FormSnapshot = {
  first_name?: string | null;
  last_name?: string | null;
  dni?: string | null;
  birth_date?: string | null;
  province?: string | null;
  legajo?: Partial<Record<string, string | undefined>>;
};

export type ConflictValue = { source: DocSource | "legajo"; label: string; value: string; /** Valor tal cual, para aplicarlo al formulario. */ raw?: string; /** Ruta del campo del formulario donde aplicar este valor (si se puede). */ apply?: string };
export type Conflict = {
  id: string;
  field: string;
  label: string;
  /** «info»: no es una incongruencia, solo una nota (p. ej. domicilio real distinto del de cultivo). */
  severity: "alerta" | "duda" | "info";
  message: string;
  values: ConflictValue[];
  /** Paso del formulario donde se corrige. */
  step: "personales" | "domicilio" | "reprocann" | "clinica";
};

const norm = (s?: string | null) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const words = (s?: string | null) => norm(s).split(" ").filter((w) => w.length > 2);
const digits = (s?: string | null) => (s ?? "").replace(/\D/g, "");
const has = (s?: string | null): s is string => Boolean(s && s.trim());

type Cmp = "igual" | "parcial" | "distinto";
const cmpName = (a: string, b: string): Cmp => {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (A.size === 0 || B.size === 0) return "igual";
  const common = [...A].filter((w) => B.has(w)).length;
  if (common === A.size && common === B.size) return "igual";
  return common >= Math.min(2, A.size, B.size) || (common >= 1 && (common === A.size || common === B.size)) ? "parcial" : "distinto";
};
const cmpDigits = (a: string, b: string): Cmp => (digits(a) === digits(b) ? "igual" : "distinto");
const cmpText = (a: string, b: string): Cmp => (norm(a) === norm(b) ? "igual" : "distinto");
const cmpLoose = (a: string, b: string): Cmp => {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (A.size === 0 || B.size === 0) return "igual";
  return [...A].some((w) => B.has(w)) ? "igual" : "distinto";
};
/** Una calle puede figurar como «Cabildo» o «Av. Cabildo»: alcanza con que una contenga a la otra. */
const cmpStreet = (a: string, b: string): Cmp => {
  const A = norm(a);
  const B = norm(b);
  return A === B || A.includes(B) || B.includes(A) ? "igual" : "distinto";
};

type Rule = { field: keyof Observed; label: string; step: Conflict["step"]; form: (f: FormSnapshot) => string | undefined; apply?: string; cmp: (a: string, b: string) => Cmp; severity: "alerta" | "duda" };
const L = (f: FormSnapshot, k: string) => f.legajo?.[k];
const RULES: Rule[] = [
  { field: "nombre", label: "Nombre y apellido", step: "personales", form: (f) => [f.first_name, f.last_name].filter(has).join(" "), cmp: cmpName, severity: "alerta" },
  { field: "dni", label: "DNI", step: "personales", form: (f) => f.dni ?? undefined, apply: "dni", cmp: cmpDigits, severity: "alerta" },
  { field: "nacimiento", label: "Fecha de nacimiento", step: "personales", form: (f) => f.birth_date ?? undefined, apply: "birth_date", cmp: cmpText, severity: "alerta" },
  { field: "sexo", label: "Sexo", step: "personales", form: (f) => L(f, "sexo"), apply: "legajo.sexo", cmp: cmpText, severity: "alerta" },
  { field: "nacionalidad", label: "Nacionalidad", step: "personales", form: (f) => L(f, "nacionalidad"), apply: "legajo.nacionalidad", cmp: cmpLoose, severity: "duda" },
  { field: "tramite", label: "N° de trámite", step: "reprocann", form: (f) => L(f, "tramite"), apply: "legajo.tramite", cmp: cmpText, severity: "alerta" },
  { field: "emision", label: "Fecha de emisión", step: "reprocann", form: (f) => L(f, "emision"), apply: "legajo.emision", cmp: cmpText, severity: "alerta" },
  { field: "vencimiento", label: "Fecha de vencimiento", step: "reprocann", form: (f) => L(f, "vencimiento"), apply: "legajo.vencimiento", cmp: cmpText, severity: "alerta" },
  { field: "plantas", label: "Plantas autorizadas", step: "reprocann", form: (f) => L(f, "plantas_cantidad"), apply: "legajo.plantas_cantidad", cmp: cmpDigits, severity: "alerta" },
  { field: "modalidad", label: "Modalidad", step: "reprocann", form: (f) => L(f, "modalidad"), apply: "legajo.modalidad", cmp: cmpText, severity: "alerta" },
  { field: "medico", label: "Médico tratante", step: "clinica", form: (f) => L(f, "medico"), apply: "legajo.medico", cmp: cmpName, severity: "duda" },
  { field: "matricula", label: "Matrícula", step: "clinica", form: (f) => L(f, "matricula"), apply: "legajo.matricula", cmp: cmpDigits, severity: "alerta" },
];

const SHOW: Record<string, (v: string) => string> = {
  nacimiento: isoToDmy,
  sexo: (v) => ({ M: "Masculino", F: "Femenino", X: "No binario / X" })[v] ?? v,
  emision: isoToDmy,
  vencimiento: isoToDmy,
  modalidad: (v) => (v === "autocultivo" ? "Autocultivo" : v === "cultivo_solidario" ? "Cultivo solidario (ONG)" : v),
};
function isoToDmy(v: string) {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}
const show = (field: string, v: string) => (SHOW[field] ?? ((x: string) => x))(v);


/** El domicilio real (DNI) y el de cultivo (credencial) suelen ser distintos: no es una incongruencia, solo se avisa. */
const addr = (d?: Observed) => (d && has(d.calle) ? { calle: d.calle, altura: d.altura, localidad: d.localidad } : null);
const addrText = (a: { calle: string; altura?: string; localidad?: string }) => [[a.calle, a.altura].filter(has).join(" "), a.localidad].filter(has).join(", ");
function domicilioNote(form: FormSnapshot, obs: Observations): Conflict | null {
  const real = addr(obs.dni?.datos);
  if (!real) return null;
  const cult = addr(obs.credencial?.datos) ?? (has(L(form, "calle")) ? { calle: L(form, "calle")!, altura: L(form, "altura"), localidad: L(form, "localidad") } : null);
  if (!cult) return null;
  const same = cmpStreet(real.calle, cult.calle) === "igual" && (!has(real.altura) || !has(cult.altura) || cmpDigits(real.altura, cult.altura) === "igual");
  if (same) return null;
  return {
    id: `domicilio|${norm(addrText(real))}|${norm(addrText(cult))}`,
    field: "domicilio",
    label: "Domicilio",
    severity: "info",
    message: "Domicilio real distinto del domicilio de cultivo.",
    step: "domicilio",
    values: [
      { source: "dni", label: "Domicilio real (DNI)", value: addrText(real) },
      { source: obs.credencial?.datos && addr(obs.credencial.datos) ? "credencial" : "legajo", label: "Domicilio cultivo REPROCANN", value: addrText(cult) },
    ],
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Todas son fechas AAAA-MM-DD y las distintas entre sí se llevan exactamente un día (el típico 28 por 29). */
function unSoloDia(values: string[]): boolean {
  if (!values.every((v) => ISO.test(v))) return false;
  const dias = [...new Set(values)].map((v) => Date.parse(`${v}T00:00:00Z`) / 864e5).sort((a, b) => a - b);
  return dias.length === 2 && dias[1] - dias[0] === 1;
}

/** Todo lo que no cierra entre el legajo y los documentos leídos, y dentro del propio legajo. */
export function crossCheck(form: FormSnapshot, obs: Observations, today = new Date().toISOString().slice(0, 10)): Conflict[] {
  const out: Conflict[] = [];
  for (const r of RULES) {
    const entries: ConflictValue[] = [];
    const mine = r.form(form);
    if (has(mine)) entries.push({ source: "legajo", label: SOURCE_LABEL.legajo, value: mine });
    for (const src of ["dni", "credencial", "consentimiento"] as const) {
      const d = obs[src]?.datos;
      const v = d?.[r.field];
      if (!has(v)) continue;
      // El nombre del DNI viene separado (apellido / nombres): aplicarlo completa Nombre y Apellido como corresponde.
      const nameApply = r.field === "nombre" && src === "dni" && has(d?.nombres) && has(d?.apellido);
      entries.push({ source: src, label: SOURCE_LABEL[src], value: v, apply: nameApply ? "@nombre" : r.apply, ...(nameApply ? { raw: `${d!.nombres}|${d!.apellido}` } : {}) });
    }
    if (entries.length < 2) continue;
    const ref = entries[0];
    let worst: Cmp = "igual";
    for (const e of entries.slice(1)) {
      const c = r.cmp(ref.value, e.value);
      if (c === "distinto" || (c === "parcial" && worst === "igual")) worst = c;
    }
    if (worst === "igual") continue;
    const sev = worst === "parcial" ? "duda" : r.severity;
    out.push({
      id: `${r.field}|${entries.map((e) => `${e.source}:${norm(e.value)}`).join("|")}`,
      field: r.field,
      label: r.label,
      severity: sev,
      message: worst === "parcial" ? `${r.label}: coincide en parte, puede faltar o sobrar una palabra.` : unSoloDia(entries.map((e) => e.value)) ? `${r.label}: difiere por un solo día, probable error de tipeo. Revisá el documento.` : `${r.label}: no coincide entre las fuentes.`,
      values: entries.map((e) => ({ ...e, raw: e.raw ?? e.value, value: show(r.field, e.value) })),
      step: r.step,
    });
  }
  const dom = domicilioNote(form, obs);
  if (dom) out.push(dom);
  // Coherencia interna del legajo.
  const solo = (id: string, field: string, label: string, severity: Conflict["severity"], message: string, step: Conflict["step"], value: string) =>
    out.push({ id, field, label, severity, message, step, values: [{ source: "legajo", label: SOURCE_LABEL.legajo, value }] });
  const em = L(form, "emision");
  const ve = L(form, "vencimiento");
  if (has(em) && em > today) solo(`em-futura|${em}`, "emision", "Fecha de emisión", "alerta", "La emisión es posterior a hoy.", "reprocann", isoToDmy(em));
  if (has(ve) && ve < today) solo(`ve-pasada|${ve}`, "vencimiento", "Fecha de vencimiento", "alerta", "La credencial figura vencida.", "reprocann", isoToDmy(ve));
  if (has(em) && has(ve)) {
    if (ve <= em) solo(`ve-antes|${em}|${ve}`, "vencimiento", "Fecha de vencimiento", "alerta", "El vencimiento es anterior o igual a la emisión.", "reprocann", isoToDmy(ve));
    else {
      const [y, m, d] = em.split("-").map(Number);
      const exp = `${String(y + 3).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (ve !== exp) solo(`ve-3a|${em}|${ve}`, "vencimiento", "Fecha de vencimiento", "duda", "El vencimiento no cae a 3 años de la emisión, que es lo habitual.", "reprocann", `${isoToDmy(em)} → ${isoToDmy(ve)}`);
    }
  }
  const dni = digits(form.dni);
  if (dni && (dni.length < 7 || dni.length > 8)) solo(`dni-largo|${dni}`, "dni", "DNI", "duda", "El DNI no tiene 7 u 8 dígitos.", "personales", form.dni ?? "");
  if (has(form.birth_date) && /^\d{4}-\d{2}-\d{2}$/.test(form.birth_date)) {
    const age = (Date.parse(today) - Date.parse(form.birth_date)) / (365.25 * 864e5);
    if (age < 18 || age > 100) solo(`edad|${form.birth_date}`, "birth_date", "Fecha de nacimiento", "duda", age < 18 ? "La persona sería menor de 18 años." : "La edad resultante supera los 100 años.", "personales", isoToDmy(form.birth_date));
  }
  for (const src of ["dni", "credencial", "consentimiento"] as const) out.push(...(obs[src]?.alertas ?? []));
  const rank = { alerta: 0, duda: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
