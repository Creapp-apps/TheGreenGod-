import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { LEGAL } from "@/lib/legal/legal-copy";
import { AvisoLegal } from "./aviso-legal";
import { SelloReprocann } from "./sello-reprocann";

describe("SelloReprocann", () => {
  test("muestra los dos logos oficiales con alt y la leyenda", () => {
    const h = renderToStaticMarkup(<SelloReprocann />);
    expect(h).toContain('src="/reprocann/reprocann.png"');
    expect(h).toContain('src="/reprocann/ministerio-salud.png"');
    expect(h).toMatch(/alt="REPROCANN[^"]*"/);
    expect(h).toMatch(/alt="Ministerio de Salud[^"]*"/);
    expect(h).toContain("programa REPROCANN");
  });
  test("con N.º de inscripción lo muestra; sin él no", () => {
    expect(renderToStaticMarkup(<SelloReprocann registro="123/45" />)).toContain("N.º de inscripción: 123/45");
    expect(renderToStaticMarkup(<SelloReprocann />)).not.toContain("inscripción:");
  });
  test("variante compacta también lleva los dos logos", () => {
    const h = renderToStaticMarkup(<SelloReprocann variant="compacto" />);
    expect(h.match(/<img/g)).toHaveLength(2);
  });
});

describe("AvisoLegal", () => {
  test.each([["pie", LEGAL.pie], ["dispensa", LEGAL.dispensa], ["aporte", LEGAL.aporte]] as const)("nivel %s", (nivel, texto) => {
    const h = renderToStaticMarkup(<AvisoLegal nivel={nivel} />);
    expect(h).toContain('role="note"');
    expect(h).toContain(texto.replace(/&/g, "&amp;"));
  });
});
