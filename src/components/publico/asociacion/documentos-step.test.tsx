import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/(public)/asociarme/firmar/[token]/actions", () => ({ uploadDocByToken: vi.fn(), confirmCultivoByToken: vi.fn(), unconfirmCultivoByToken: vi.fn() }));
import { DocumentosStep } from "./documentos-step";

const render = (initial: Record<string, { name: string }> = {}) => renderToStaticMarkup(<DocumentosStep token="t" initial={initial} onDone={() => {}} />);

describe("DocumentosStep", () => {
  test("pide los cinco documentos, cada uno con su botón de subir", () => {
    const html = render();
    for (const l of ["Consentimiento informado", "DNI · frente", "DNI · dorso", "Credencial REPROCANN · frente", "Credencial REPROCANN · dorso"]) expect(html).toContain(l);
    expect(html.match(/type="file"/g)).toHaveLength(5);
    expect(html).toContain("0 de 5 documentos subidos");
  });
  test("sin los cinco, «Continuar a la firma» está bloqueado y se ofrece subirlos después", () => {
    const html = render({ dni_frente: { name: "d.jpg" } });
    expect(html).toContain("1 de 5 documentos subidos");
    expect(html).toMatch(/disabled=""[^>]*>Continuar a la firma/);
    expect(html).toContain("No los tengo ahora, los envío después");
  });
  test("con los cinco ya subidos (volvió al enlace): se puede continuar y no ofrece saltearlos", () => {
    const all = Object.fromEntries(["consentimiento", "dni_frente", "dni_dorso", "credencial_frente", "credencial_dorso"].map((k) => [k, { name: `${k}.jpg` }]));
    const html = render(all);
    expect(html).toContain("5 de 5 documentos subidos");
    expect(html).not.toMatch(/disabled=""[^>]*>Continuar a la firma/);
    expect(html).not.toContain("No los tengo ahora");
    expect(html).toContain("Cambiar");
  });
  test("el aviso de «los envío después» no se muestra hasta que la persona lo elige", () => {
    expect(render()).not.toContain("el equipo se va a estar comunicando");
  });

  test("con dirección de cultivo de la ONG: paso obligatorio y credenciales bloqueadas hasta confirmarlo", () => {
    const html = renderToStaticMarkup(<DocumentosStep token="t" initial={{}} cultivo={{ address: "Calle 1, Ciudad", confirmedAt: null }} onDone={() => {}} />);
    expect(html).toContain("Calle 1, Ciudad");
    expect(html).toContain("0 de 6 documentos subidos");
    expect(html).toContain("Primero actualizá tu REPROCANN");
    const ok = renderToStaticMarkup(<DocumentosStep token="t" initial={{}} cultivo={{ address: "Calle 1, Ciudad", confirmedAt: "2026-12-15T10:00:00Z" }} onDone={() => {}} />);
    expect(ok).toContain("1 de 6 documentos subidos");
    expect(ok).not.toContain("Primero actualizá tu REPROCANN (paso");
  });

  test("credencial con frente y dorso en el mismo archivo: el dorso no se pide y no cuenta", () => {
    const html = renderToStaticMarkup(<DocumentosStep token="t" initial={{ credencial_frente: { name: "c.pdf" }, credencial_dorso: { name: "c.pdf" } }} initialBoth={["credencial_dorso"]} onDone={() => {}} />);
    expect(html).not.toContain("Credencial REPROCANN · dorso");
    expect(html).toContain("1 de 4 documentos subidos");
    expect(html.match(/type="file"/g)).toHaveLength(4);
  });

  test("la confirmación del cultivo se puede destildar (no queda deshabilitada al confirmar)", () => {
    const html = renderToStaticMarkup(<DocumentosStep token="t" initial={{}} cultivo={{ address: "Calle 1, Ciudad", confirmedAt: "2026-12-15T10:00:00Z" }} onDone={() => {}} />);
    expect(html).toMatch(/<input type="checkbox"(?![^>]*disabled)[^>]*checked=""/);
  });

  test("la advertencia de cultivo no se muestra hasta que se sube una credencial que no coincide", () => {
    const html = render({ credencial_frente: { name: "c.pdf" } });
    expect(html).not.toContain("El lugar de cultivo no coincide");
    expect(html).not.toContain("Ver la guía paso a paso");
  });

  test("con un documento extra (la solicitud) lo lista al final y lo cuenta en el avance", () => {
    const html = renderToStaticMarkup(<DocumentosStep token="t" initial={{}} onDone={() => {}} extra={{ done: false, node: <li>FILA-SOLICITUD</li> }} />);
    expect(html).toContain("0 de 6 documentos subidos");
    expect(html.indexOf("FILA-SOLICITUD")).toBeGreaterThan(html.indexOf("Credencial REPROCANN · dorso"));
    const hecho = renderToStaticMarkup(<DocumentosStep token="t" initial={{}} onDone={() => {}} extra={{ done: true, node: <li>FILA</li> }} />);
    expect(hecho).toContain("1 de 6 documentos subidos");
  });
});
