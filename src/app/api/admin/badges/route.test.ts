import { beforeEach, describe, expect, test, vi } from "vitest";

// El handler de badges no pasa por requireUser (un 307 no sirve en el sondeo): usa getVerifiedProfile.
// Se mockea solo lo de abajo (Supabase y la ONG del pedido) para probar la puerta real de roles.ts.

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const state = vi.hoisted(() => ({
  claims: null as null | Record<string, unknown>,
  tenant: "" as string,
  role: "presidente" as string | null,
}));
const signOut = vi.fn(async (o?: unknown) => ({ error: null, o }));
const profilesQuery = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(f: T) => f }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/tenant/current", () => ({
  getTenant: async () => ({ id: state.tenant, slug: "x", name: "X", host: "x.test" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { signOut: (o: unknown) => signOut(o), getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null }) },
    from: (t: string) => {
      profilesQuery(t);
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.maybeSingle = async () => ({ data: state.role ? { id: "u1", role: state.role, full_name: null, doctor_id: null, active: true } : null, error: null });
      return b;
    },
  }),
}));
vi.mock("@/lib/admin/summary", () => ({ getNavCounts: async () => ({ bandeja: 3, turnos: 2, expedientes: 1 }) }));
const overdue = vi.hoisted(() => vi.fn(async (_tenant: string) => 7));
vi.mock("@/lib/incorporacion/overdue", () => ({ countOverdue: overdue }));
vi.mock("@/lib/org/documents-status", () => ({ countMissingOrgDocs: async () => 4 }));

import { GET } from "./route";

beforeEach(() => {
  state.claims = { sub: "u1", app_metadata: { tenant_id: A } };
  state.tenant = A;
  state.role = "presidente";
  signOut.mockClear();
  profilesQuery.mockClear();
  overdue.mockClear();
});

describe("GET /api/admin/badges", () => {
  test("sesión de la ONG del pedido → 200 con los conteos", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ bandeja: 3 });
    expect(signOut).not.toHaveBeenCalled();
  });
  test("sesión de A con host de B → 401 JSON, signOut local y sin leer profiles", async () => {
    state.tenant = B;
    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "no_autorizado" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(profilesQuery).not.toHaveBeenCalled();
  });
  test("sin sesión → 401", async () => {
    state.claims = null;
    const res = await GET();
    expect(res.status).toBe(401);
    expect(profilesQuery).not.toHaveBeenCalled();
  });
  test("sin perfil → 401", async () => {
    state.role = null;
    expect((await GET()).status).toBe(401);
  });
  test("trae las incorporaciones vencidas de la ONG del pedido para quien las ve", async () => {
    const body = await (await GET()).json();
    expect(body.incorporacion).toBe(7);
    expect(overdue).toHaveBeenCalledWith(A);
  });
  test("un rol que no ve Incorporación no dispara la consulta ni recibe el número", async () => {
    state.role = "medico";
    const body = await (await GET()).json();
    expect(body.incorporacion).toBe(0);
    expect(overdue).not.toHaveBeenCalled();
  });
});
