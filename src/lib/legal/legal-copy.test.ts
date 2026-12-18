import { describe, expect, test } from "vitest";
import { LEGAL, selloLinea, ticketLegalLines } from "./legal-copy";

describe("textos legales", () => {
  const todos = { sello: LEGAL.sello, pie: LEGAL.pie, dispensa: LEGAL.dispensa, aporte: LEGAL.aporte };
  test.each(Object.entries(todos))("el nivel %s habla de uso medicinal o del marco REPROCANN", (_k, t) => {
    expect(t).toMatch(/medicinal|REPROCANN/);
  });
  test("«recreativo» solo aparece negado", () => {
    for (const t of [LEGAL.pie, LEGAL.dispensa, ...LEGAL.comprobante({ nombre: "Ana Pérez", dni: "30111222" })]) {
      if (/recreativ/i.test(t)) expect(t).toMatch(/no |ni |prohib/i);
    }
  });
  test("dispensa: exclusiva de la persona registrada y responsabilidad suya", () => {
    expect(LEGAL.dispensa).toContain("EXCLUSIVAMENTE a la persona registrada");
    expect(LEGAL.dispensa).toContain("responsabilidad exclusiva de la persona registrada");
  });
  test("aporte: sin fines de lucro, sostiene la asociación civil", () => {
    expect(LEGAL.aporte).toContain("sostiene el funcionamiento de la asociación civil");
    expect(LEGAL.aporte).toContain("fines de lucro");
  });
  test("comprobante: nominal, con titular y DNI y el aporte", () => {
    const c = LEGAL.comprobante({ nombre: "Ana Pérez", dni: "30111222" }).join(" ");
    expect(c).toContain("Ana Pérez");
    expect(c).toContain("DNI 30111222");
    expect(c).toContain("DESTINADO ÚNICAMENTE A LA PERSONA REGISTRADA");
    expect(c).toContain("fines de lucro");
  });
  test("comprobante sin DNI no imprime «DNI undefined»", () => {
    expect(LEGAL.comprobante({ nombre: "Ana", dni: "" }).join(" ")).not.toMatch(/undefined|DNI\s*[·.]/);
  });
  test("el sello nombra el programa REPROCANN y la ley", () => {
    expect(LEGAL.sello).toContain("programa REPROCANN");
    expect(LEGAL.sello).toContain("Ley 27.350");
  });
  test("selloLinea suma el N.º de inscripción solo si existe", () => {
    expect(selloLinea(null)).not.toMatch(/inscripción/);
    expect(selloLinea("  ")).not.toMatch(/inscripción/);
    expect(selloLinea("123/45")).toContain("N.º de inscripción: 123/45");
  });
});

describe("ticketLegalLines", () => {
  const l = ticketLegalLines("Seba");
  test("líneas cortas que caben en el ticket", () => {
    for (const x of l) expect(x.replace(/^\^/, "").length).toBeLessThanOrEqual(26);
  });
  test("lleva uso medicinal, exclusivo del titular y el aporte; sin «cultivo»", () => {
    const t = l.join("\n");
    expect(t).toContain("USO SOLO MEDICINAL");
    expect(t).toContain("EXCLUSIVO DEL TITULAR");
    expect(t).toContain("Sin fines de lucro");
    expect(t).not.toMatch(/cultivo|operativos/i);
  });
  test("nombra al titular con su nombre de pila recortado", () => {
    expect(ticketLegalLines("Maximiliano Alejandro Fernández").join("\n")).toMatch(/Titular: Maximiliano/);
    for (const x of ticketLegalLines("Maximiliano Alejandro Fernández")) expect(x.replace(/^\^/, "").length).toBeLessThanOrEqual(26);
  });
});
