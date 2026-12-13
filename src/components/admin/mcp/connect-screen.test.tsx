import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/admin/mcp/actions", () => ({ authorizeConnectionAction: vi.fn() }));

import { ConnectScreen } from "./connect-screen";
import { CONSIDERACIONES, CONSIDERACIONES_VERSION } from "@/lib/mcp/consideraciones";

const props = { connectionId: "c1", label: "Claude", person: "Ana Pérez", roleLabel: "Presidente", version: CONSIDERACIONES_VERSION, items: CONSIDERACIONES, state: "pendiente" as const };

describe("ConnectScreen", () => {
  test("pendiente: muestra quién conecta, rol y asistente; todo bloqueado hasta leer", () => {
    const html = renderToStaticMarkup(<ConnectScreen {...props} />);
    expect(html).toContain("MCP Conexión");
    expect(html).toContain("Ana Pérez");
    expect(html).toContain("Presidente");
    expect(html).toContain("Claude");
    expect(html).toContain("Consideraciones a tener en cuenta");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Autorizar conexión/);
    expect(html).not.toContain("salen hacia el proveedor");
  });
  test("ya autorizada: lo dice y no ofrece autorizar de nuevo", () => {
    const html = renderToStaticMarkup(<ConnectScreen {...props} state="activa" />);
    expect(html).toContain("ya está autorizada");
    expect(html).not.toContain("Autorizar conexión");
  });
  test("terminada o vencida: pide generar una nueva", () => {
    const html = renderToStaticMarkup(<ConnectScreen {...props} state="terminada" />);
    expect(html).toContain("ya no es válida");
    expect(html).not.toContain("Autorizar conexión");
  });
});
