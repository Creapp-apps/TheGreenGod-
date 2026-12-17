import { describe, expect, it } from "vitest";
import { DEFAULT_PLANS, type Plan } from "@/lib/paciente/plans";
import { planesCosto, planesCuota } from "./planes-faq";

const plan = (nombre: string, gramos: number, cuota: number | null): Plan => ({ ...DEFAULT_PLANS[0], slug: nombre.toLowerCase(), nombre, gramos, cuota });
const planes = [plan("Semilla", 10, 120000), plan("Esqueje", 20, 220000), plan("Sin cuota", 5, null)];

describe("planesCuota: cómo funciona la membresía", () => {
  it("lista cada plan ofrecido con sus gramos y su cuota, y explica cómo funciona", () => {
    const t = (planesCuota(planes) ?? []).join("\n\n");
    expect(t).toContain("Semilla");
    expect(t).toContain("10 g");
    expect(t).toContain("$120.000");
    expect(t).toContain("Esqueje");
    expect(t).toContain("$220.000");
    expect(t).toMatch(/por adelantado/i);
    expect(t).toMatch(/primera vez/i);
  });
  it("no ofrece los planes sin cuota", () => {
    expect((planesCuota(planes) ?? []).join(" ")).not.toContain("Sin cuota");
  });
  it("sin planes ofrecidos: undefined (el bot usa el texto de siempre)", () => {
    expect(planesCuota([plan("X", 10, null)])).toBeUndefined();
    expect(planesCuota([])).toBeUndefined();
  });
});

describe("planesCosto: línea para «¿cuánto cuesta?»", () => {
  it("resume desde cuánto es la membresía mensual", () => {
    expect(planesCosto(planes)).toBe("• Membresía mensual: desde $120.000 (2 planes)");
    expect(planesCosto([plan("Solo", 10, 90000)])).toBe("• Membresía mensual: $90.000");
  });
  it("sin planes ofrecidos: undefined", () => {
    expect(planesCosto([])).toBeUndefined();
  });
});
