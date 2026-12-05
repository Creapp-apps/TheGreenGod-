import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

// Cookies de sesión por host (Fase 3): sin `domain`, así una sesión de una ONG nunca viaja a otro subdominio.

vi.mock("server-only", () => ({}));

type CookieHandler = { getAll: () => { name: string; value: string }[]; setAll: (c: { name: string; value: string; options?: object }[]) => void };
type Opts = { cookies: CookieHandler; cookieOptions?: Record<string, unknown> };
const captured: Opts[] = [];
const getClaims = vi.fn();

vi.mock("@supabase/ssr", () => {
  const make = (_url: string, _key: string, opts: Opts) => {
    captured.push(opts);
    return { auth: { getClaims, signOut: vi.fn(), refreshSession: vi.fn() } };
  };
  return { createServerClient: make, createBrowserClient: make };
});

const cookieJar = { getAll: () => [], set: vi.fn() };
vi.mock("next/headers", () => ({ cookies: async () => cookieJar }));

import { SESSION_COOKIE_OPTIONS, createServerClient } from "./server";
import { createBrowserClient } from "./client";
import { updateSession } from "./session";

const TGG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  captured.length = 0;
  vi.clearAllMocks();
});

describe("cookies de sesión por host", () => {
  test("ningún cliente de Supabase fija domain en las cookies", () => {
    for (const f of ["src/lib/supabase/server.ts", "src/lib/supabase/session.ts", "src/lib/supabase/client.ts", "src/lib/supabase/cookie-options.ts"])
      expect(readFileSync(resolve(process.cwd(), f), "utf8")).not.toMatch(/domain\s*:/i);
  });

  test("SESSION_COOKIE_OPTIONS: lax, path /, sin domain", () => {
    expect(SESSION_COOKIE_OPTIONS).toMatchObject({ sameSite: "lax", path: "/" });
    expect(SESSION_COOKIE_OPTIONS).not.toHaveProperty("domain");
    expect(SESSION_COOKIE_OPTIONS.secure).toBe(process.env.NODE_ENV === "production");
  });

  test("los tres clientes pasan SESSION_COOKIE_OPTIONS como cookieOptions", async () => {
    await createServerClient();
    createBrowserClient();
    getClaims.mockResolvedValue({ data: null, error: null });
    await updateSession(new NextRequest("http://ong.test/"), { tenantId: TGG, platform: false });
    expect(captured).toHaveLength(3);
    for (const o of captured) expect(o.cookieOptions).toEqual(SESSION_COOKIE_OPTIONS);
  });

  test("setAll del proxy escribe Set-Cookie sin Domain= y con SameSite=Lax", async () => {
    // Simula un refresco de sesión: @supabase/ssr llama a setAll con cookieOptions + maxAge.
    getClaims.mockImplementation(async () => {
      const o = captured[0];
      o.cookies.setAll([{ name: "sb-x-auth-token", value: "nuevo", options: { ...o.cookieOptions, maxAge: 3600 } }]);
      return { data: { claims: { sub: "u1", app_metadata: { tenant_id: TGG } } }, error: null };
    });
    const res = await updateSession(new NextRequest("http://ong.test/admin"), { tenantId: TGG, platform: false });
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("sb-x-auth-token=nuevo");
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//);
    expect(setCookie).not.toMatch(/Domain=/i);
  });
});
