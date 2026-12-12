import { beforeEach, describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

const ALIAS = "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-000000000000.id.miong.invalid";
const s = vi.hoisted(() => ({ loginEmail: null as string | null, lookups: [] as unknown[][], overdue: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: unknown }) => <a href={href}>{children as never}</a> }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); } }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({}) }));
vi.mock("@/lib/auth/roles", () => ({
  getSessionProfile: async () => ({ id: "u1", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "t1" }),
  requireStaff: async () => ({ id: "u1", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "t1" }),
  // el JWT trae el alias: requireUser ya no lo expone (email null)
  requireUser: async () => ({ id: "u1", email: null, tenantId: "t1" }),
}));
vi.mock("@/lib/identity/users", () => ({ loginEmailOf: async (...a: unknown[]) => (s.lookups.push(a), s.loginEmail) }));
vi.mock("@/lib/org/documents-status", () => ({ countMissingOrgDocs: async () => 0, TOTAL_ORG_DOCS: 13 }));
vi.mock("./incorporacion/actions", () => ({ countOverdueCards: async () => s.overdue, listSignedCards: async () => [] }));
vi.mock("@/lib/time/zone", () => ({ getClubTz: async () => "America/Argentina/Buenos_Aires" }));
vi.mock("@/lib/admin/pipeline", () => ({ getPipeline: async () => ({ verificar: [], confirmado: [], alta: [] }) }));
vi.mock("@/components/admin/live-refresh", () => ({ LiveRefresh: () => null }));
vi.mock("@/lib/admin/summary", () => ({
  getDashboard: async () => ({
    counts: { bandeja: 0, turnos: 0, expedientes: 0, leadsNuevos: 0, sinLeer: 0 },
    leads: [],
    convs: [],
    appointments: [],
    turnosHoy: 0,
    expiring: [],
    socios: 0,
  }),
}));

import PanoramaPage from "./page";

const greeting = async () => {
  const html = renderToStaticMarkup((await PanoramaPage()) as ReactElement);
  // el saludo va hasta la fecha (el <span> que sigue)
  return html.match(/(Buen día|Buenas tardes|Buenas noches)[^<]*/)?.[0].trim();
};

beforeEach(() => {
  s.loginEmail = "pres@club.com";
  s.lookups = [];
  s.overdue = 0;
});

describe("Panorama: saludo", () => {
  test("saluda con el email de ingreso real (de su ONG)", async () => {
    expect(await greeting()).toMatch(/, pres@club\.com\.$/);
    expect(s.lookups).toEqual([["t1", "u1"]]);
  });
  test("sin email de ingreso, saluda sin email (nunca 'Buenas, .' ni el alias)", async () => {
    s.loginEmail = null;
    const g = await greeting();
    expect(g).toMatch(/^(Buen día|Buenas tardes|Buenas noches)\.$/);
    expect(renderToStaticMarkup((await PanoramaPage()) as ReactElement)).not.toContain(ALIAS);
  });
});

describe("Panorama: incorporaciones vencidas", () => {
  test("con tarjetas vencidas muestra el aviso con el número y el enlace al tablero", async () => {
    s.overdue = 3;
    const html = renderToStaticMarkup((await PanoramaPage()) as ReactElement);
    expect(html).toContain("3 incorporaciones vencidas");
    expect(html).toContain('href="/admin/incorporacion"');
  });
  test("una sola se escribe en singular", async () => {
    s.overdue = 1;
    expect(renderToStaticMarkup((await PanoramaPage()) as ReactElement)).toContain("1 incorporación vencida");
  });
  test("sin vencidas no hay aviso", async () => {
    expect(renderToStaticMarkup((await PanoramaPage()) as ReactElement)).not.toContain("/admin/incorporacion");
  });
});
