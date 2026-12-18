import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

// Cada pantalla pública y del portal tiene que llevar el sello y/o el aviso legal. Si alguien saca uno, este test lo marca.
const req = (f: string, ...needles: string[]) => {
  const src = readFileSync(f, "utf8");
  for (const n of needles) expect(src, `${f} debe usar ${n}`).toContain(n);
};

describe("cobertura legal", () => {
  test("layout público: banda del sello", () => req("src/app/(public)/layout.tsx", "<SelloBanda"));
  test("footer público: aviso de uso medicinal", () => req("src/components/publico/site-footer.tsx", '<AvisoLegal nivel="pie"'));
  test("catálogo público: aviso", () => req("src/app/(public)/catalogo/page.tsx", '<AvisoLegal nivel="pie"'));
  test("portal del paciente (todas las pantallas, login incluido): sello y pie", () => req("src/app/paciente/layout.tsx", "<SelloReprocann", '<AvisoLegal nivel="pie"'));
  test("términos del servicio: sección de uso exclusivamente medicinal", () => req("src/app/(public)/terminos/page.tsx", "Uso exclusivamente medicinal", "LEGAL.dispensa", "LEGAL.aporte"));
  test("dispensa: aviso de dispensa y de aporte", () => req("src/components/paciente/dispense-chat.tsx", '<AvisoLegal nivel="dispensa"', '<AvisoLegal nivel="aporte"', "ticketLegalLines"));
});

describe("dispensa sin selector de cantidades", () => {
  const src = readFileSync("src/components/paciente/dispense-chat.tsx", "utf8");
  test("el chat no tiene selector (−/+, atajos ni estado de cantidad)", () => {
    for (const rastro of ["setQty", "QUICK", "aria-label=\"Más\"", "aria-label=\"Menos\"", "setCart"]) expect(src).not.toContain(rastro);
  });
  test("el pedido se crea solo con la genética (la cantidad la pone el servidor)", () => {
    expect(src).toMatch(/crearPedido\(choice\.id,/);
    expect(readFileSync("src/app/paciente/pedido-actions.ts", "utf8")).toContain("planCart(strainId, plan)");
  });
});
