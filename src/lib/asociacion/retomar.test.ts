import { describe, expect, it } from "vitest";
import { COPY } from "@/lib/bot/copy";
import { buildResume, hasDraftData, resumeStep } from "./retomar";

const base = {
  nombre: "Ana", apellido: "Gómez", fecha_nacimiento: "1990-01-01", edad: "36", dni: "12345678", email: "a@b.com", telefono: "1167497341",
};

describe("resumeStep", () => {
  it("sigue desde el primer dato que falta (en tu caso: el código de vinculación)", () => {
    expect(resumeStep(base, "instagram")).toBe("a_codigo");
  });
  it("sin nada cargado arranca por el nombre; con solo el nombre sin apellido, también", () => {
    expect(resumeStep({}, "instagram")).toBe("a_nombre");
    expect(resumeStep({ nombre: "Ana" }, "instagram")).toBe("a_nombre");
  });
  it("en WhatsApp no pide el teléfono (sale del wa_id)", () => {
    const { telefono: _t, ...sinTel } = base;
    expect(resumeStep(sinTel, "whatsapp")).toBe("a_codigo");
    expect(resumeStep(sinTel, "instagram")).toBe("a_telefono");
  });
  it("un valor vacío o con solo espacios cuenta como faltante", () => {
    expect(resumeStep({ ...base, dni: "  " }, "instagram")).toBe("a_dni");
  });
  it("con todo completo va al resumen", () => {
    const full = {
      ...base, codigo_vinculacion: "2kWKqXo618302", numero_tramite: "123456", domicilio: "Calle 1", localidad: "X", provincia: "Y",
      medico_tratante: "Dr. Z", medico_matricula: "123", diagnostico: "dolor",
    };
    expect(resumeStep(full, "instagram")).toBe("a_resumen");
  });
});

describe("hasDraftData", () => {
  it("hay algo que retomar solo si se cargó al menos un dato", () => {
    expect(hasDraftData(null)).toBe(false);
    expect(hasDraftData({})).toBe(false);
    expect(hasDraftData({ nombre: " " })).toBe(false);
    expect(hasDraftData({ nombre: "Ana" })).toBe(true);
  });
});

describe("buildResume", () => {
  const NOW = "2026-12-10T20:00:00.000Z";
  it("un solo mensaje: «Bueno, retomando…» + la pregunta pendiente; sesión con consentimiento y flujo asociación", () => {
    const r = buildResume(base, "instagram", NOW);
    expect(r.state).toBe("a_codigo");
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0].body.startsWith(COPY.asoc.retomando)).toBe(true);
    expect(r.messages[0].body).toContain("código de vinculación");
    expect(JSON.parse(r.session)).toEqual({ state: "a_codigo", retries: 0, consent: true, answers: { flujo: "asociacion" }, touchedAt: NOW });
  });
  it("con todo cargado manda el aviso y el resumen con sus botones", () => {
    const full = {
      ...base, codigo_vinculacion: "2kWKqXo618302", numero_tramite: "123456", domicilio: "Calle 1", localidad: "X", provincia: "Y",
      medico_tratante: "Dr. Z", medico_matricula: "123", diagnostico: "dolor",
    };
    const r = buildResume(full, "instagram", NOW);
    expect(r.state).toBe("a_resumen");
    expect(r.messages).toHaveLength(2);
    expect(r.messages[0].body).toBe(COPY.asoc.retomando);
    expect(r.messages[1].buttons?.map((b) => b.id)).toEqual(["confirmar", "corregir"]);
  });
});
