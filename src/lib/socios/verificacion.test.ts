import { describe, expect, it } from "vitest";
import { buildVerificacion, parseVerificacion, stampVerificacion } from "./verificacion";

const c = (id: string, label: string) => ({ id, field: "dni", label, severity: "alerta" as const, message: "no coincide", step: "personales" as const, values: [{ source: "legajo" as const, label: "Legajo", value: "1" }, { source: "dni" as const, label: "DNI", value: "2" }] });

describe("verificación guardada", () => {
  it("construye pendientes y verificados; el servidor sella quién", () => {
    const s = buildVerificacion([c("a", "DNI"), c("b", "Nombre")], [{ id: "b", at: "2026-12-15T12:00:00Z" }]);
    const items = parseVerificacion(s);
    expect(items.map((i) => [i.c, i.e])).toEqual([["DNI", "pendiente"], ["Nombre", "verificado"]]);
    const stamped = parseVerificacion(stampVerificacion(s, "Seba"));
    expect(stamped[1]).toMatchObject({ e: "verificado", p: "Seba", t: "2026-12-15T12:00:00Z" });
    expect(stamped[0].p).toBeUndefined();
  });
  it("ignora el «quién» que mande el cliente", () => {
    const forged = JSON.stringify([{ c: "DNI", m: "x", s: "alerta", e: "verificado", p: "Otro", t: "2026-01-01" }]);
    expect(parseVerificacion(stampVerificacion(forged, "Seba"))[0].p).toBe("Seba");
  });
  it("texto roto: vacío", () => {
    expect(parseVerificacion("{no")).toEqual([]);
    expect(buildVerificacion([], [])).toBe("");
  });
});
