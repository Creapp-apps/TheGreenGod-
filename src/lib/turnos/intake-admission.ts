import type { Intake } from "./intake";

/** Marca que identifica el bloque ya volcado: evita duplicarlo si se importa dos veces. */
export const INTAKE_MARK = "[Ficha previa a la consulta]";

const num = (s?: string) => {
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Texto para las notas de la admisión clínica con los datos de salud de la ficha del turno. Sin datos de contacto ni domicilio. */
export function intakeToAdmissionNotes(intake: Intake): string {
  const v = intake.values;
  const h = num(v.altura);
  const w = num(v.peso);
  const imc = h && w ? (w / (h / 100) ** 2).toFixed(1).replace(".", ",") : null;
  const fecha = new Date(intake.at).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
  const lines = [
    `${INTAKE_MARK} Declarada por la persona al reservar su turno web (${fecha}).`,
    h ? `Altura: ${v.altura} cm` : null,
    w ? `Peso: ${v.peso} kg${imc ? ` (IMC ${imc})` : ""}` : null,
    v.sexo ? `Sexo: ${v.sexo}` : null,
    v.estudios ? `Estudios: ${v.estudios}` : null,
    v.ocupacion ? `Ocupación: ${v.ocupacion}` : null,
    v.obraSocial ? `Cobertura: ${v.obraSocial}` : null,
  ];
  return lines.filter(Boolean).join("\n");
}
