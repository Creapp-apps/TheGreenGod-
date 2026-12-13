import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/admin/mcp/actions", () => ({
  createConnectionAction: vi.fn(),
  approveProposalAction: vi.fn(),
  rejectProposalAction: vi.fn(),
  revokeAllAction: vi.fn(),
  revokeAllMineAction: vi.fn(),
  revokeConnectionAction: vi.fn(),
  saveLimitsAction: vi.fn(),
  setMcpEnabledAction: vi.fn(),
}));

import { McpPanel, type McpPanelProps } from "./mcp-panel";

const base: McpPanelProps = { isPresident: true, enabled: false, orgNotice: "AVISO DE ORGANIZACIÓN datos de salud", limits: { sessionIdleMin: 30, connectionIdleMin: 15 }, connections: [], audit: [], proposals: [], people: [], filters: {} };
const conn = { id: "c1", persona: "Ana", mia: true, etiqueta: "Claude", estado: "activa" as const, creada: "2026-12-13T10:00:00Z", autorizada: "2026-12-13T10:01:00Z", ultimoUso: null, cliente: null, ip: null, pedidos: 3, terminada: null, motivo: null, inusual: false };

describe("McpPanel", () => {
  test("apagado + Presidencia: muestra el aviso de organización y el botón de activar (deshabilitado hasta aceptar)", () => {
    const html = renderToStaticMarkup(<McpPanel {...base} />);
    expect(html).toContain("El MCP está apagado");
    expect(html).toContain("AVISO DE ORGANIZACIÓN");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Activar MCP/);
    expect(html).not.toContain("Nueva conexión");
  });
  test("apagado + otro rol: pide a Presidencia que lo active, sin aviso ni botón", () => {
    const html = renderToStaticMarkup(<McpPanel {...base} isPresident={false} />);
    expect(html).toContain("Pedile a Presidencia que lo active");
    expect(html).not.toContain("Activar MCP");
  });
  test("activo: nueva conexión, conexiones propias con Revocar y auditoría; las tarjetas de Presidencia solo para Presidencia", () => {
    const pres = renderToStaticMarkup(<McpPanel {...base} enabled connections={[conn]} />);
    expect(pres).toContain("Nueva conexión");
    expect(pres).toContain("Seguridad (Presidencia)");
    expect(pres).toContain("Revocar");
    expect(pres).toContain("Ana (vos)");
    const staff = renderToStaticMarkup(<McpPanel {...base} enabled isPresident={false} connections={[conn]} />);
    expect(staff).not.toContain("Seguridad (Presidencia)");
    expect(staff).toContain("Tus conexiones");
  });
  test("conexión terminada: sin botón Revocar y con el motivo", () => {
    const html = renderToStaticMarkup(<McpPanel {...base} enabled connections={[{ ...conn, estado: "vencida", terminada: "2026-12-13T11:00:00Z", motivo: "inactividad_web" }]} />);
    expect(html).toContain("Inactividad en el panel");
    expect(html).not.toMatch(/>Revocar<\/button>/);
  });
});
