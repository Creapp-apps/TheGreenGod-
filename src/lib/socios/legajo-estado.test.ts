import { describe, expect, test } from "vitest";
import { cultivoEnOng, legajoRequisitos } from "./legajo-estado";
import { cultivoActualizado, legajoSections, parseLegajo } from "./legajo";

const f = (kind: string) => ({ id: kind, name: kind, path: kind, mime: "image/png", size: 1, by: null, at: "2026-12-14T00:00:00Z", kind });
const member = { dni: "23902712", first_name: "Gabriela", last_name: "Galarza", birth_date: "1974-01-01", address: "Guido Spano 1413" };
const full = {
  legajo: { medico: "Dra. Pérez", matricula: "123", cultivo_confirmado: "2026-12-15T10:00:00.000Z" },
  files: [f("dni_frente"), f("dni_dorso"), f("consent_reprocann")],
  member,
  djFirmada: true,
  solicitudFirmada: true,
};

describe("legajoRequisitos", () => {
  test("legajo completo: done === total", () => {
    const r = legajoRequisitos(full);
    expect(r.done).toBe(r.total);
    expect(r.items.every((i) => i.ok)).toBe(true);
  });
  test("vacío: ningún requisito cumplido", () => {
    const r = legajoRequisitos({ legajo: {}, files: [], member: { dni: null, first_name: "", last_name: "", birth_date: null, address: null }, djFirmada: false, solicitudFirmada: false });
    expect(r.done).toBe(0);
    expect(r.total).toBe(9);
  });
  test("solo falta el dorso del DNI", () => {
    const r = legajoRequisitos({ ...full, files: [f("dni_frente"), f("consent_reprocann")] });
    expect(r.items.filter((i) => !i.ok).map((i) => i.key)).toEqual(["dni_dorso"]);
  });
  test("sin declaración jurada firmada", () => {
    const r = legajoRequisitos({ ...full, djFirmada: false });
    expect(r.items.find((i) => i.key === "dj")?.ok).toBe(false);
  });
  test("sin la solicitud de membresía firmada, es lo único que falta", () => {
    const r = legajoRequisitos({ ...full, solicitudFirmada: false });
    expect(r.items.filter((i) => !i.ok).map((i) => [i.key, i.label])).toEqual([["solicitud", "Solicitud de membresía firmada"]]);
    expect(r.done).toBe(r.total - 1);
  });
  test("médico sin matrícula no cumple", () => {
    const r = legajoRequisitos({ ...full, legajo: { medico: "Dra. Pérez" } });
    expect(r.items.find((i) => i.key === "medico")?.ok).toBe(false);
  });

  test("cultivo: sin declaración del paciente pero con la dirección de la ONG en la credencial, se da por cumplido", () => {
    const sin = { ...full, legajo: { medico: "Dra. Pérez", matricula: "123", cultivo_domicilio: "Plutarco 5588, Moreno, La Perlita" } };
    expect(legajoRequisitos(sin).items.find((i) => i.key === "cultivo")?.ok).toBe(false);
    expect(legajoRequisitos({ ...sin, cultivoOng: "Plutarco 5588, Moreno, La Perlita" }).items.find((i) => i.key === "cultivo")?.ok).toBe(true);
    expect(legajoRequisitos({ ...sin, cultivoOng: "Otra calle 123, Moreno" }).items.find((i) => i.key === "cultivo")?.ok).toBe(false);
  });
});

describe("cultivoEnOng", () => {
  test("compara calle y número sin importar mayúsculas, tildes ni lo que sigue a la coma", () => {
    expect(cultivoEnOng("PLUTARCO 5588", "Plutarco 5588, Moreno, La Perlita")).toBe(true);
    expect(cultivoEnOng("Plutarco 5588, Moreno, La Perlita", "plutarco  5588")).toBe(true);
  });
  test("otra altura o dato vacío: no coincide", () => {
    expect(cultivoEnOng("Plutarco 5589", "Plutarco 5588, Moreno")).toBe(false);
    expect(cultivoEnOng("", "Plutarco 5588")).toBe(false);
    expect(cultivoEnOng("Plutarco 5588", null)).toBe(false);
  });
});

describe("el cultivo se evalúa igual en el panel y en el PDF del legajo", () => {
  const ong = "Plutarco 5588, Moreno, La Perlita";
  const m = { first_name: "Juan", last_name: "Delfanti", dni: "29482674", birth_date: "1982-07-28", joined_at: null, address: null, province: null, phone: null, email: null };
  const fila = (l: ReturnType<typeof parseLegajo>, o?: string) => legajoSections(m as never, l, o).flatMap((x) => x.filas).find((x) => x.label.startsWith("Cultivo actualizado"))?.value;
  test("declarado, por credencial o falta", () => {
    expect(cultivoActualizado({ cultivo_confirmado: "2026-12-15T10:00:00Z" }, ong)).toBe("declarado");
    expect(cultivoActualizado({ cultivo_domicilio: "Plutarco 5588" }, ong)).toBe("credencial");
    expect(cultivoActualizado({ cultivo_domicilio: "Plutarco 5588" }, null)).toBe(null);
  });
  test("el PDF dice lo mismo que el panel", () => {
    const l = parseLegajo({ cultivo_domicilio: "Plutarco 5588, Moreno" });
    expect(fila(l, ong)).toBe("Confirmado por la credencial REPROCANN");
    expect(fila(l)).toBeNull();
  });
});
