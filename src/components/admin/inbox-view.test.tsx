import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactElement } from "react";

const s = vi.hoisted(() => ({ loginEmail: null as string | null, lookups: [] as unknown[][] }));

vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/inbox", () => ({ Inbox: () => null }));
vi.mock("@/app/admin/inbox-data", () => ({ getInbox: async () => ({ items: [], staff: [], webPending: 0, webTotal: 0 }) }));
vi.mock("@/lib/auth/roles", () => ({
  getSessionProfile: async () => ({ id: "u1", role: "administracion", full_name: null, doctor_id: null, active: true, tenantId: "t1" }),
  canProfile: () => false,
  requireUser: async () => ({ id: "u1", email: null, tenantId: "t1" }),
}));
vi.mock("@/lib/identity/users", () => ({ loginEmailOf: async (...a: unknown[]) => (s.lookups.push(a), s.loginEmail) }));

import { InboxView } from "./inbox-view";

const props = async () => ((await InboxView({ searchParams: {} })) as ReactElement<{ userId: string; userEmail: string }>).props;

beforeEach(() => {
  s.loginEmail = "adm@club.com";
  s.lookups = [];
});

describe("InboxView", () => {
  test("pasa el email de ingreso real del usuario (de su ONG)", async () => {
    expect(await props()).toMatchObject({ userId: "u1", userEmail: "adm@club.com" });
    expect(s.lookups).toEqual([["t1", "u1"]]);
  });
  test("sin email de ingreso cae en 'staff'", async () => {
    s.loginEmail = null;
    expect((await props()).userEmail).toBe("staff");
  });
});
