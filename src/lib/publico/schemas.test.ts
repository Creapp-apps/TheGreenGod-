import { describe, expect, it } from "vitest";
import { asociacionDatosSchema, asociacionSchema, asociacionWebDatosSchema, missingConsentDoc } from "./schemas";

const base = {
  nombre: "Ana",
  apellido: "García",
  edad: "34",
  telefono: "1122334455",
  email: "ana@example.com",
  dni: "30111222",
  codigo_vinculacion: "geQaSJR596596",
  domicilio: "Av. Siempreviva 742",
  localidad: "Olivos",
  provincia: "Buenos Aires",
  medico_tratante: "Dra. Prueba",
  medico_matricula: "12345",
  diagnostico: "Dolor crónico",
  consentimiento: true as const,
};

describe("asociacionDatosSchema", () => {
  it("acepta una solicitud completa y coacciona edad a número", () => {
    const res = asociacionDatosSchema.safeParse(base);
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.edad).toBe(34);
  });

  it("rechaza si falta el código de vinculación", () => {
    const { codigo_vinculacion: _omit, ...sinCodigo } = base;
    const res = asociacionDatosSchema.safeParse(sinCodigo);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.some((i) => i.path[0] === "codigo_vinculacion")).toBe(true);
    }
  });

  it("rechaza sin consentimiento", () => {
    const res = asociacionDatosSchema.safeParse({ ...base, consentimiento: false });
    expect(res.success).toBe(false);
  });
});

describe("médico y matrícula", () => {
  it("el chat no los pide (los asigna el equipo): sin ellos el borrador es válido y quedan vacíos", () => {
    const { medico_tratante: _m, medico_matricula: _n, ...sinMedico } = base;
    const res = asociacionDatosSchema.safeParse(sinMedico);
    expect(res.success).toBe(true);
    expect(res.success && res.data.medico_tratante).toBe("");
  });
  it("el consentimiento informado ya no es obligatorio en los datos: se sube (o se envía después) en el paso de documentos", () => {
    const web = { ...base, telefono: "+5491122334455" };
    expect(asociacionWebDatosSchema.safeParse(web).success).toBe(true);
    expect(missingConsentDoc({})).toBe(true);
    expect(missingConsentDoc({ consentimiento_doc: { file: "x", name: "y" } })).toBe(false);
  });
  it("con el consentimiento adjunto no hace falta tipear el tratamiento", () => {
    const web = { ...base, telefono: "+5491122334455", medico_tratante: "", medico_matricula: "", diagnostico: "", consentimiento_doc: { file: "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.pdf", name: "consentimiento.pdf" } };
    const res = asociacionWebDatosSchema.safeParse(web);
    expect(res.success).toBe(true);
    expect(asociacionWebDatosSchema.safeParse({ ...web, consentimiento_doc: { file: "../../x.pdf", name: "x" } }).success).toBe(false);
  });
});

describe("asociacionDatosSchema: datos de la declaración jurada", () => {
  it.each([
    "domicilio",
    "localidad",
    "provincia",
    "diagnostico",
  ] as const)("exige %s", (campo) => {
    const res = asociacionDatosSchema.safeParse({ ...base, [campo]: "   " });
    expect(res.success).toBe(false);
  });
  it("recorta espacios", () => {
    const res = asociacionDatosSchema.safeParse({ ...base, localidad: "  Olivos  " });
    expect(res.success && res.data.localidad).toBe("Olivos");
  });
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

describe("asociacionSchema (con firma)", () => {
  it("acepta datos + firma PNG", () => {
    expect(asociacionSchema.safeParse({ ...base, firma: PNG }).success).toBe(true);
  });
  it("exige la firma", () => {
    expect(asociacionSchema.safeParse(base).success).toBe(false);
  });
  it.each([
    ["no es PNG", "data:image/jpeg;base64,AAAA"],
    ["no es data URL", "https://x.com/firma.png"],
    ["vacía", ""],
  ])("rechaza firma que %s", (_n, firma) => {
    expect(asociacionSchema.safeParse({ ...base, firma }).success).toBe(false);
  });
  it("rechaza firma demasiado grande", () => {
    const big = "data:image/png;base64," + "A".repeat(400_001);
    expect(asociacionSchema.safeParse({ ...base, firma: big }).success).toBe(false);
  });
});
