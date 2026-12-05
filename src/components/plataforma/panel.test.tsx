import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("@/app/plataforma/(panel)/ong/[id]/actions", () => ({
  assignPlanAction: vi.fn(),
  changeStatusAction: vi.fn(),
  exportTenantAction: vi.fn(),
  resyncBansAction: vi.fn(),
  setLimitsAction: vi.fn(),
}));

import type { PlanRecord, TenantDetail, TenantSummary } from "@/lib/platform/admin";
import { IntegrationStatus } from "./integration-status";
import { PanelNav } from "./panel-nav";
import { TenantControls } from "./tenant-controls";
import { TenantList } from "./tenant-list";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const summary: TenantSummary = {
  id: T,
  slug: "mi-ong",
  name: "Mi ONG",
  status: "active",
  plan: { id: "p", name: "Piloto" },
  usage: [
    { metric: "messages_out", monthTotal: 90, limit: 100 },
    { metric: "nlu_calls", monthTotal: 12, limit: null },
  ],
  purgeAfter: null,
};
const detail: TenantDetail = {
  ...summary,
  statusReason: null,
  createdAt: "2030-01-01",
  suspendedAt: null,
  cancelledAt: null,
  purgedAt: null,
  domains: [],
  limits: { messagesMonth: 100, nluMonth: null, hardBlock: false, staffMax: 5, membersMax: 50, storageMb: 100 },
  quotas: null,
};
const plans: PlanRecord[] = [{ id: "p", name: "Piloto", messagesMonth: 100, nluMonth: null, hardBlock: false, staffMax: 5, membersMax: 50, storageMb: 100, active: true }];

describe("panel de plataforma: componentes", () => {
  test("un support no ve los botones de escritura", () => {
    expect(renderToStaticMarkup(<TenantControls tenant={detail} plans={plans} canWrite={false} />)).toBe("");
    const owner = renderToStaticMarkup(<TenantControls tenant={detail} plans={plans} canWrite />);
    for (const t of ["Suspender", "Cancelar", "Exportar datos", "Reintentar bloqueo de sesiones", "Asignar"]) expect(owner).toContain(t);
    expect(owner).toContain("mi-ong"); // el slug a tipear
  });

  test("la barra del menú solo ofrece lo que el rol puede leer", () => {
    const readonly = renderToStaticMarkup(<PanelNav role="readonly" signOut={async () => {}} />);
    expect(readonly).toContain("Auditoría");
    const owner = renderToStaticMarkup(<PanelNav role="owner" signOut={async () => {}} />);
    expect(owner).toContain("Alertas");
  });

  test("la lista muestra la barra de uso contra el tope y 'sin tope' cuando es nulo", () => {
    const html = renderToStaticMarkup(<TenantList tenants={[summary]} filter="todas" />);
    expect(html).toContain("90 de 100");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="90"');
    expect(html).toContain("12 · sin tope");
    expect(html.match(/role="progressbar"/g)).toHaveLength(1); // sin tope: sin barra
  });

  test("el filtro por estado oculta las que no coinciden", () => {
    expect(renderToStaticMarkup(<TenantList tenants={[summary]} filter="suspended" />)).toContain("No hay ONG en este estado.");
  });

  test("la integración nunca muestra valores: solo conectada o desconectada", () => {
    const html = renderToStaticMarkup(<ul><IntegrationStatus name="Meta" connected /><IntegrationStatus name="Otra" connected={false} /></ul>);
    expect(html).toContain("Conectada");
    expect(html).toContain("Desconectada");
    expect(html).not.toMatch(/secret|token|phone/i);
  });
});
