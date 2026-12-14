import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactElement } from "react";

const s = vi.hoisted(() => ({
  profile: null as null | Record<string, unknown>,
  loginEmail: null as string | null,
  lookups: [] as unknown[][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/mobile-table-labels", () => ({ MobileTableLabels: () => null }));
vi.mock("@/components/admin/admin-dial", () => ({ AdminDial: () => null }));
vi.mock("@/components/admin/admin-sidebar", () => ({ AdminSidebar: () => null }));
vi.mock("@/components/admin/nav-config", () => ({ navFor: () => [] }));
vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));
vi.mock("@/lib/auth/roles", () => ({
  requireStaff: async () => s.profile,
  getSessionProfile: async () => s.profile,
  // si el layout volviera a usar el email del JWT, mostraría esto (el alias)
  requireUser: async () => ({ id: "u1", email: "u_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@t-000000000000.id.miong.invalid", tenantId: "t1" }),
}));
vi.mock("@/lib/brand/branding", () => ({ getBranding: async () => ({ tenantId: "t1", displayName: "ONG A", faviconUrl: null, ogImageUrl: null, tagline: null }) }));
vi.mock("@/components/brand/brand-style", () => ({ BrandStyle: () => null }));
vi.mock("@/lib/identity/users", () => ({
  loginEmailOf: async (...a: unknown[]) => (s.lookups.push(a), s.loginEmail),
}));

import AdminLayout from "./layout";
import { AdminDial } from "@/components/admin/admin-dial";
import { Chrome } from "@/components/admin/chrome-gate";
import { AdminSidebar } from "@/components/admin/admin-sidebar";

/** Props de email que reciben el sidebar y el dial en el árbol que devuelve el layout. */
async function emails() {
  const tree = (await AdminLayout({ children: null })) as ReactElement<{ children: ReactElement<{ email: string | null }>[] }>;
  // Sidebar y dial van envueltos en <Chrome> (se ocultan en la pantalla de autorización de asistentes).
  const kids = tree.props.children.flatMap((k) => (k && k.type === Chrome ? [(k.props as unknown as { children: ReactElement<{ email: string | null }> }).children] : [k]));
  return {
    sidebar: kids.find((k) => k.type === AdminSidebar)!.props.email,
    dial: kids.find((k) => k.type === AdminDial)!.props.email,
  };
}

beforeEach(() => {
  s.profile = { id: "u1", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "t1" };
  s.loginEmail = "pres@club.com";
  s.lookups = [];
});

describe("AdminLayout", () => {
  test("muestra el email de ingreso real del usuario (de su ONG), nunca el alias", async () => {
    expect(await emails()).toEqual({ sidebar: "pres@club.com", dial: "pres@club.com" });
    expect(s.lookups).toEqual([["t1", "u1"]]);
  });
  test("sin fila en tenant_users no muestra email", async () => {
    s.loginEmail = null;
    expect(await emails()).toEqual({ sidebar: null, dial: null });
  });
});
