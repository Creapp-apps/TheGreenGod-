import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { crossWarnings, fillFromObserved, summarize, type LeadSnapshot } from "./doc-analysis";

const lead: LeadSnapshot = { dni: null, nombre: "Gabriela Galarza Puig", fecha_nacimiento: null, domicilio: "Guido Spano 1413", localidad: null, provincia: null, medico_tratante: null, medico_matricula: null, diagnostico: null };

describe("fillFromObserved", () => {
  it("completa solo lo vacío y nunca pisa lo cargado", () => {
    const p = fillFromObserved({ dni: "23.902.712", nacimiento: "30/04/1974", calle: "Otra", altura: "1", localidad: "San Miguel", provincia: "Buenos Aires", medico: "Dr. Pérez", matricula: "123" }, lead, "Epilepsia");
    expect(p).toEqual({ dni: "23902712", fecha_nacimiento: "1974-04-30", localidad: "San Miguel", provincia: "Buenos Aires", medico_tratante: "Dr. Pérez", medico_matricula: "123", diagnostico: "Epilepsia" });
    expect(p.domicilio).toBeUndefined();
  });
});

describe("crossWarnings / summarize", () => {
  it("avisa DNI o nombre distintos", () => {
    expect(crossWarnings({ dni: "11111111" }, { ...lead, dni: "23902712" })[0]).toMatch(/no coincide/);
    expect(crossWarnings({ nombre: "Juan Rodriguez" }, lead)[0]).toMatch(/nombre/);
    expect(crossWarnings({ nombre: "Galarza Puig Gabriela", dni: "23902712" }, { ...lead, dni: "23902712" })).toEqual([]);
  });
  it("traduce el resultado del lector", () => {
    expect(summarize({ ok: true }, []).estado).toBe("ok");
    expect(summarize({ ok: true }, ["x"]).estado).toBe("aviso");
    expect(summarize({ ok: false, error: "no_es_dni" }, []).estado).toBe("no_corresponde");
    expect(summarize({ ok: false, error: "no_legible" }, []).estado).toBe("aviso");
    expect(summarize({ ok: false, error: "sin_ia" }, []).estado).toBe("sin_revisar");
  });
});
