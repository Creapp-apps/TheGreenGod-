// Legajo del socio (members.legajo, migración 0080): ficha de alta de la ONG. Todo texto, todo opcional: se carga de a poco.
import type { MemberFile } from "./member-extras";

export const LEGAJO_MAX_CHARS = 4000;

/** Campos del legajo (planos, en el orden de la ficha). La clave es también el nombre del input del formulario. */
export const LEGAJO_KEYS = [
  "numero", "sexo", "nacionalidad",
  "emergencia_nombre", "emergencia_telefono", "emergencia_vinculo",
  "calle", "altura", "piso", "depto", "barrio", "localidad", "cp", "cultivo_domicilio",
  "tramite", "modalidad", "emision", "vencimiento", "plantas_cantidad", "plantas_estado", "flores_g", "aceite_frascos", "aceite_ml", "medico", "matricula",
  "consent_prof_fecha", "consent_prof_hora", "consent_pac_fecha", "consent_pac_hora",
  "resumen", "diagnostico", "sintomas", "tratamiento", "justificacion", "producto",
] as const;
export type LegajoKey = (typeof LEGAJO_KEYS)[number];
export type Legajo = Partial<Record<LegajoKey, string>>;

export const SEXO_OPTIONS = [
  { value: "", label: "Sin definir" },
  { value: "F", label: "Femenino" },
  { value: "M", label: "Masculino" },
  { value: "X", label: "No binario / X" },
];
export const MODALIDAD_OPTIONS = [
  { value: "", label: "Sin definir" },
  { value: "autocultivo", label: "Autocultivo" },
  { value: "cultivo_solidario", label: "Cultivo solidario (ONG)" },
];
const MODALIDAD_LABEL: Record<string, string> = { autocultivo: "Autocultivo", cultivo_solidario: "Cultivo solidario (ONG)" };
const SEXO_LABEL: Record<string, string> = { F: "Femenino", M: "Masculino", X: "No binario / X" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_KEYS: LegajoKey[] = ["emision", "vencimiento", "consent_prof_fecha", "consent_pac_fecha"];
const TIME_KEYS: LegajoKey[] = ["consent_prof_hora", "consent_pac_hora"];

/** Lee el jsonb sin confiar en su forma: solo claves conocidas, texto limpio, fechas y horas válidas. Lo vacío se descarta. */
export function parseLegajo(v: unknown): Legajo {
  const out: Legajo = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  const src = v as Record<string, unknown>;
  for (const k of LEGAJO_KEYS) {
    const raw = src[k];
    if (typeof raw !== "string") continue;
    const t = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, LEGAJO_MAX_CHARS);
    if (!t) continue;
    if (DATE_KEYS.includes(k) && !ISO.test(t)) continue;
    if (TIME_KEYS.includes(k) && !HORA.test(t)) continue;
    if (k === "modalidad" && !MODALIDAD_LABEL[t]) continue;
    if (k === "sexo" && !SEXO_LABEL[t]) continue;
    out[k] = t;
  }
  return out;
}

export const hasLegajoData = (l: Legajo) => Object.keys(l).length > 0;

/** `iso` + n años (29/02 pasa a 28/02 si el año destino no es bisiesto). */
export function addYears(iso: string, years: number): string | null {
  if (!ISO.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const ty = y + years;
  const leap = (ty % 4 === 0 && ty % 100 !== 0) || ty % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return `${String(ty).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
/** La autorización REPROCANN dura 3 años desde la emisión. */
export const REPROCANN_YEARS = 3;

/** «Calle 123, Piso 4, Dpto B, Localidad», o null si no se cargó la calle (se conserva el domicilio de texto libre). */
export function composeAddress(l: Legajo): string | null {
  if (!l.calle) return null;
  const parts = [[l.calle, l.altura].filter(Boolean).join(" "), l.piso && `Piso ${l.piso}`, l.depto && `Dpto ${l.depto}`, l.barrio, l.localidad].filter(Boolean);
  return parts.join(", ");
}

// ------------------------------------------------------------------ documentos del legajo

export const LEGAJO_DOCS = [
  { kind: "dni_frente", label: "DNI (frente)" },
  { kind: "dni_dorso", label: "DNI (dorso)" },
  { kind: "credencial", label: "Credencial REPROCANN (captura / QR)" },
  { kind: "consent_reprocann", label: "Consentimiento REPROCANN firmado" },
  { kind: "consent_ley25326", label: "Consentimiento Ley 25.326 (datos personales)" },
] as const;
export type LegajoDocKind = (typeof LEGAJO_DOCS)[number]["kind"];
export const isDocKind = (v: unknown): v is LegajoDocKind => LEGAJO_DOCS.some((d) => d.kind === v);

/** «Control del legajo»: cada documento esperado, agregado o faltante (se calcula con los archivos subidos). */
export function legajoChecklist(files: Pick<MemberFile, "kind">[]) {
  return LEGAJO_DOCS.map((d) => ({ kind: d.kind, label: d.label, done: files.some((f) => f.kind === d.kind) }));
}

// ------------------------------------------------------------------ secciones (ficha y PDF)

export type LegajoMemberData = {
  first_name: string;
  last_name: string;
  dni: string;
  birth_date: string | null;
  joined_at: string | null;
  address: string | null;
  province: string | null;
  phone: string | null;
  email: string | null;
};
export type LegajoSection = { titulo: string; filas: { label: string; value: string | null }[] };

export function fmtIso(iso: string | null | undefined): string | null {
  if (!iso || !ISO.test(iso.slice(0, 10))) return null;
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
const dateTime = (f?: string, h?: string) => (fmtIso(f) ? `${fmtIso(f)}${h ? `, ${h} h` : ""}` : null);
const v = (s?: string) => (s && s.trim() ? s : null);

/** Secciones del legajo en el orden del modelo en papel. Lo que falta sale con value null (el PDF lo muestra como «—»). */
export function legajoSections(m: LegajoMemberData, l: Legajo): LegajoSection[] {
  const plantas = [l.plantas_cantidad, l.plantas_estado].filter(Boolean).join(" · ");
  const aceite = [l.aceite_frascos && `${l.aceite_frascos} frasco(s)`, l.aceite_ml && `${l.aceite_ml} ml`].filter(Boolean).join(" · ");
  return [
    {
      titulo: "Datos del paciente",
      filas: [
        { label: "Apellido y nombre", value: `${m.last_name}, ${m.first_name}` },
        { label: "DNI", value: v(m.dni) },
        { label: "Fecha de nacimiento", value: fmtIso(m.birth_date) },
        { label: "Sexo", value: l.sexo ? SEXO_LABEL[l.sexo] ?? null : null },
        { label: "Nacionalidad", value: v(l.nacionalidad) },
        { label: "Teléfono", value: v(m.phone ?? undefined) },
        { label: "Email", value: v(m.email ?? undefined) },
      ],
    },
    {
      titulo: "Domicilio",
      filas: [
        { label: "Domicilio real", value: v(composeAddress(l) ?? m.address ?? undefined) },
        { label: "Código postal", value: v(l.cp) },
        { label: "Provincia", value: v(m.province ?? undefined) },
        { label: "Lugar de cultivo", value: v(l.cultivo_domicilio) ?? "Mismo que el domicilio" },
      ],
    },
    {
      titulo: "Contacto de emergencia",
      filas: [
        { label: "Nombre", value: v(l.emergencia_nombre) },
        { label: "Teléfono", value: v(l.emergencia_telefono) },
        { label: "Vínculo", value: v(l.emergencia_vinculo) },
      ],
    },
    {
      titulo: "Autorización REPROCANN",
      filas: [
        { label: "N° de trámite", value: v(l.tramite) },
        { label: "Modalidad", value: l.modalidad ? MODALIDAD_LABEL[l.modalidad] ?? null : null },
        { label: "Emisión", value: fmtIso(l.emision) },
        { label: "Vencimiento", value: fmtIso(l.vencimiento) },
        { label: "Plantas autorizadas", value: v(plantas) },
        { label: "Flores secas (transporte)", value: l.flores_g ? `${l.flores_g} g` : null },
        { label: "Aceite (transporte)", value: v(aceite) },
        { label: "Médico tratante", value: v([l.medico, l.matricula && `Mat. ${l.matricula}`].filter(Boolean).join(" · ")) },
        { label: "Consentimiento (profesional)", value: dateTime(l.consent_prof_fecha, l.consent_prof_hora) },
        { label: "Consentimiento (paciente)", value: dateTime(l.consent_pac_fecha, l.consent_pac_hora) },
      ],
    },
    {
      titulo: "Información clínica",
      filas: [
        { label: "Historia clínica (resumen)", value: v(l.resumen) },
        { label: "Diagnóstico", value: v(l.diagnostico) },
        { label: "Síntomas", value: v(l.sintomas) },
        { label: "Tratamiento indicado", value: v(l.tratamiento) },
        { label: "Justificación del esquema", value: v(l.justificacion) },
        { label: "Producto indicado", value: v(l.producto) },
      ],
    },
    {
      titulo: "Alta en la asociación",
      filas: [
        { label: "N° de legajo", value: v(l.numero) },
        { label: "Fecha de alta", value: fmtIso(m.joined_at) },
      ],
    },
  ];
}
