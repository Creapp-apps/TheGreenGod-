import { describe, expect, it } from "vitest";
import { COPY } from "@/lib/bot/copy";
import { buildResume, hasDraftData, pasosFaltantes } from "./retomar";

const base = {
  nombre: "Ana", apellido: "Gómez", fecha_nacimiento: "1990-01-01", edad: "36", dni: "12345678", email: "a@b.com", telefono: "1167497341",
};

describe("pasosFaltantes", () => {
  const ids = (d: Record<string, string>, ch: string) => pasosFaltantes(d, ch).map((s) => s.state);
  it("lista lo que falta, en orden (en tu caso: del código de vinculación en adelante)", () => {
    expect(ids(base, "instagram")).toEqual(["a_codigo", "a_tramite", "a_domicilio", "a_localidad", "a_provincia", "a_diagnostico"]);
  });
  it("sin nada cargado, o con nombre sin apellido, falta el nombre", () => {
    expect(ids({}, "instagram")[0]).toBe("a_nombre");
    expect(ids({ nombre: "Ana" }, "instagram")[0]).toBe("a_nombre");
  });
  it("en WhatsApp no pide el teléfono (sale del wa_id)", () => {
    const { telefono: _t, ...sinTel } = base;
    expect(ids(sinTel, "whatsapp")).not.toContain("a_telefono");
    expect(ids(sinTel, "instagram")).toContain("a_telefono");
  });
  it("un valor vacío o con solo espacios cuenta como faltante", () => {
    expect(ids({ ...base, dni: "  " }, "instagram")).toContain("a_dni");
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
  it("un solo mensaje: «Bueno, retomando…» + la lista con SOLO lo que falta; la sesión recuerda qué pasos faltan", () => {
    const r = buildResume(base, "instagram", NOW);
    expect(r.state).toBe("a_datos");
    expect(r.messages).toHaveLength(1);
    const body = r.messages[0].body;
    expect(body.startsWith(COPY.asoc.retomando)).toBe(true);
    expect(body).toContain("Código de vinculación REPROCANN (13 caracteres): ");
    expect(body).toContain("Diagnóstico o motivo de consulta: ");
    expect(body).not.toContain("DNI");
    expect(body).not.toContain("Médico"); // los asigna el equipo
    expect(JSON.parse(r.session)).toEqual({
      state: "a_datos", retries: 0, consent: true, touchedAt: NOW,
      answers: { flujo: "asociacion", faltan: "a_codigo,a_tramite,a_domicilio,a_localidad,a_provincia,a_diagnostico" },
    });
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
