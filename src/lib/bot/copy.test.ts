import { describe, expect, it } from "vitest";
import { COPY } from "./copy";
import {
  parseCodigoVinculacion,
  parseDni,
  parseEmail,
  parseFechaNacimiento,
  parseNombreCompleto,
  parseNumeroTramite,
  parseTelefono,
  parseTexto,
  type Result,
} from "./validators";

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}

// Los mensajes de error de los validadores no se exportan: se alcanzan con entradas inválidas.
const errores = (rs: Result<unknown>[]) => rs.flatMap((r) => (r.ok ? [] : [r.error]));
const validatorErrors = errores([
  parseNombreCompleto("x"),
  parseNombreCompleto("Juan3 Pérez"),
  parseNombreCompleto("A ".repeat(100)),
  parseFechaNacimiento("basura"),
  parseDni("x"),
  parseEmail("x"),
  parseTelefono("x"),
  parseCodigoVinculacion("x"),
  parseNumeroTramite("x"),
  parseTexto("", 10, "dato"),
]);

const prohibidos: [string, RegExp][] = [
  ["6+ dígitos seguidos", /\d{6,}/],
  ["matrícula MN", /MN \d/],
  ["dirección de ejemplo", /Corrientes|piso/],
  ["teléfono", /\d{2}[ -]?\d{4}[ -]?\d{4}/],
];

describe("guardia contra ejemplos personales", () => {
  const todos = [...strings(COPY), ...validatorErrors];
  it("alcanza textos de COPY y de los validadores", () => {
    expect(todos.length).toBeGreaterThan(50);
    expect(validatorErrors.length).toBeGreaterThanOrEqual(6);
  });
  for (const [nombre, re] of prohibidos) {
    it(`ningún texto contiene ${nombre}`, () => {
      expect(todos.filter((s) => re.test(s))).toEqual([]);
    });
  }
  it("conserva los formatos genéricos permitidos", () => {
    expect(COPY.asoc.prompts.a_nacimiento).toContain("DD/MM/AAAA");
    expect(validatorErrors.some((e) => e.includes("DD/MM/AAAA"))).toBe(true);
    expect(COPY.asoc.prompts.a_email).toContain("nombre@ejemplo.com");
    expect(COPY.turno.prompts.t_email).toContain("nombre@ejemplo.com");
  });
  it("el domicilio se pide sin ejemplo", () => {
    expect(COPY.asoc.prompts.a_domicilio).toBe("Por favor, indicanos tu *domicilio* 🏠");
  });
});
