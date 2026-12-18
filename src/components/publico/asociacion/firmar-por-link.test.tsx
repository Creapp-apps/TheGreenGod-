import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/(public)/asociarme/firmar/[token]/actions", () => ({
  uploadDocByToken: vi.fn(),
  confirmCultivoByToken: vi.fn(),
  unconfirmCultivoByToken: vi.fn(),
  submitByToken: vi.fn(),
  unlockByToken: vi.fn(),
  signSolicitudByToken: vi.fn(),
}));
import { FirmarPorLink } from "./firmar-por-link";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";

const dj: DjDocument = { title: "DJ", subtitle: "s", paragraphs: ["p"], closing: "c", signature: { label: "Firma", aclaracion: "Ana", dni: "1" }, version: "v" };
const sol: DjDocument = { ...dj, title: "NOTA DE SOLICITUD DE MEMBRESÍA.", closing: "" };
const todos = Object.fromEntries(["consentimiento", "dni_frente", "dni_dorso", "credencial_frente", "credencial_dorso"].map((k) => [k, { name: `${k}.jpg` }]));
const render = (p: { docs?: typeof todos; solicitudFirmada?: boolean; solicitud?: DjDocument | null }) =>
  renderToStaticMarkup(<FirmarPorLink token="t" doc={dj} solicitud={p.solicitud === undefined ? sol : p.solicitud} solicitudFirmada={p.solicitudFirmada ?? false} needsCode={false} chatUrl={null} initialDocs={p.docs ?? {}} />);

describe("FirmarPorLink: la solicitud de membresía va en el paso de documentos", () => {
  test("enlace abierto con todos los archivos pero sin la solicitud firmada: cae en Documentos, no en la firma de la DJ", () => {
    const html = render({ docs: todos });
    expect(html).toContain("Paso 1 de 2 · Documentos");
    expect(html).toContain("Solicitud de membresía");
    expect(html).toContain("Ver y firmar");
    expect(html).not.toContain("Paso 2 de 2 · Firma");
  });
  test("con los archivos y la solicitud ya firmada va directo a firmar la declaración jurada", () => {
    expect(render({ docs: todos, solicitudFirmada: true })).toContain("Paso 2 de 2 · Firma");
  });
  test("la solicitud es un paso más de la lista de documentos: va DEBAJO de la credencial, con el mismo orden y avance", () => {
    const html = render({ solicitudFirmada: true });
    expect(html).toContain("Paso 1 de 2 · Documentos");
    expect(html).toContain("Volver a leer");
    expect(html.indexOf("Solicitud de membresía")).toBeGreaterThan(html.indexOf("Credencial REPROCANN · dorso"));
    // El avance la cuenta como un documento más: 5 archivos + la solicitud (ya firmada) = 1 de 6.
    expect(html).toContain("1 de 6 documentos subidos");
  });
});
