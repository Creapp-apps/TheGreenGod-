import { describe, expect, test } from "vitest";
import { COMO_FUNCIONA, membresiasPlantilla, plantillasBase } from "./plantillas-base";
import { renderPlantilla } from "./plantillas";
import type { Plan } from "@/lib/paciente/plans";

const plan = (over: Partial<Plan>): Plan => ({ slug: "p", nombre: "Oro", gramos: 30, cuota: 90000, tono: "oro", beneficios: ["Envío incluido"], geneticas: ["g1"], arte: null, ...over });

describe("plantillas base", () => {
  test("sin membresías ofrecidas solo viene «cómo funciona»", () => {
    expect(plantillasBase([plan({ cuota: null })]).map((p) => p.id)).toEqual(["base-como-funciona"]);
  });
  test("las membresías salen de los planes con cuota, con valores y beneficios", () => {
    const m = membresiasPlantilla([plan({}), plan({ slug: "x", nombre: "Plata", gramos: 20, cuota: 60000, beneficios: [] }), plan({ slug: "y", nombre: "Sin cuota", cuota: null })])!;
    expect(m.texto).toContain("💎 *Oro*: 30 g por mes · $90.000");
    expect(m.texto).toContain("✅ Envío incluido");
    expect(m.texto).toContain("*Plata*: 20 g por mes");
    expect(m.texto).not.toContain("Sin cuota");
  });
  test("el nombre se completa y sin nombre no queda el marcador", () => {
    expect(renderPlantilla(COMO_FUNCIONA.texto, "Nicolás Pérez")).toMatch(/^Hola Nicolás 👋/);
    expect(renderPlantilla(COMO_FUNCIONA.texto, null)).not.toContain("[NOMBRE]");
  });
  test("cada línea de contenido arranca con emoji, sin líneas de solo emojis", () => {
    for (const l of COMO_FUNCIONA.texto.split("\n").filter(Boolean)) expect(l).not.toMatch(/^\p{Extended_Pictographic}+$/u);
  });
});

import { agruparPlantillas, parsePlantillas } from "./plantillas";

describe("agruparPlantillas", () => {
  test("agrupa por categoría en el orden fijo; sin categoría va a «Otros»; las desconocidas, al final", () => {
    const g = agruparPlantillas([
      { id: "1", categoria: "Zeta" },
      { id: "2" },
      { id: "3", categoria: "Membresías y pagos" },
      { id: "4", categoria: "Asociación" },
    ]);
    expect(g.map((x) => x.categoria)).toEqual(["Asociación", "Membresías y pagos", "Otros", "Zeta"]);
  });
  test("parsePlantillas conserva la categoría guardada", () => {
    expect(parsePlantillas([{ titulo: "A", texto: "t", categoria: " Trámite " }])[0].categoria).toBe("Trámite");
  });
});
