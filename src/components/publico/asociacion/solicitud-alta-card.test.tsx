import { describe, expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SolicitudAltaCard } from "./solicitud-alta-card";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";

const doc: DjDocument = {
  title: "NOTA DE SOLICITUD DE MEMBRESÍA.",
  subtitle: "DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD.",
  paragraphs: ["Buenos Aires, 18 de diciembre de 2026.", "COMISIÓN DIRECTIVA ONG", "S/D"],
  closing: "",
  signature: { label: "Firma del paciente", aclaracion: "Ana Prueba", dni: "30111222", codigo: "ABC123" },
  version: "2026-12-18",
};
const render = (p: { firmada?: boolean; pendiente?: boolean } = {}) =>
  renderToStaticMarkup(<SolicitudAltaCard doc={doc} firmada={p.firmada ?? false} pendiente={p.pendiente} onSign={async () => ({ ok: true })} />);

describe("SolicitudAltaCard (fila del paso Documentos)", () => {
  test("es una fila de la lista de documentos (<li>), no una tarjeta aparte", () => {
    expect(render().startsWith("<li")).toBe(true);
  });
  test("sin firmar: pide leer y firmar y no figura como firmada", () => {
    const html = render();
    expect(html).toContain("Solicitud de membresía");
    expect(html).toContain("Ver y firmar");
    expect(html).not.toContain("Firmada");
  });
  test("firmada: se marca y ofrece volver a leerla", () => {
    const html = render({ firmada: true });
    expect(html).toContain("Firmada");
    expect(html).toContain("Volver a leer");
    expect(html).not.toContain("Ver y firmar");
  });
  test("si intentó continuar sin firmar, avisa que falta firmarla", () => {
    const html = render({ pendiente: true });
    expect(html).toContain("Firmá la solicitud de membresía para continuar.");
    expect(html).toContain('role="alert"');
  });
  test("firmada no muestra el aviso aunque esté pendiente", () => {
    expect(render({ firmada: true, pendiente: true })).not.toContain("para continuar.");
  });
});
