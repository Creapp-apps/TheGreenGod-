import { describe, expect, it } from "vitest";
import { NAV, HEADER_CTA } from "./nav-items";

describe("nav pública", () => {
  it("no incluye la ruta retirada /tramitar-reprocann", () => {
    expect(NAV.some((i) => i.href === "/tramitar-reprocann")).toBe(false);
  });

  it("el CTA del header lleva a /asociarme", () => {
    expect(HEADER_CTA.href).toBe("/asociarme");
    expect(HEADER_CTA.label).toBe("Asociarme");
  });

  it("reemplaza El club por Guías", () => {
    expect(NAV.some((i) => i.label === "El club")).toBe(false);
    expect(NAV.some((i) => i.href === "/guias" && i.label === "Guías")).toBe(true);
  });

  it("tiene 3 opciones a la izquierda y 2 a la derecha (+ CTA) para que la barra quede simétrica", () => {
    expect(NAV.map((i) => i.label)).toEqual(["Inicio", "Guías", "Catálogo", "Turnos", "Contacto"]);
    expect(Math.ceil(NAV.length / 2)).toBe(3);
  });

  it("mantiene Inicio y Turnos", () => {
    expect(NAV.some((i) => i.href === "/")).toBe(true);
    expect(NAV.some((i) => i.href === "/turnos")).toBe(true);
  });
});
