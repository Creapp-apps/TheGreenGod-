import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/app/admin/mcp/actions", () => ({ approveOAuthAction: vi.fn() }));
import { OAuthScreen } from "./oauth-screen";

const props = { params: {}, clientName: "Claude", destination: "claude.ai", orgName: "The Green God", logoUrl: "https://x/logo.png", person: "Ana", roleLabel: "Presidente", version: "v1", items: [{ id: "a", titulo: "T", texto: "texto" }] };

describe("OAuthScreen", () => {
  test("pantalla de conexión: logos, quién, a dónde vuelve, y arranca con aceptar y autorizar bloqueados", () => {
    const html = renderToStaticMarkup(<OAuthScreen {...props} />);
    expect(html).toContain("Claude quiere conectarse a The Green God");
    expect(html).toContain("https://x/logo.png");
    expect(html).toContain("claude.ai");
    expect(html).toContain("Ana");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Autorizar conexión/);
    expect(html).not.toContain("<nav");
    expect(html).not.toContain("¡Conectado!"); // el aviso aparece recién al autorizar
  });
});
