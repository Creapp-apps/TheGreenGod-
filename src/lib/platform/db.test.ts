import { afterEach, describe, expect, test, vi } from "vitest";

// "server-only" lanza fuera de un bundle de servidor; en tests lo neutralizamos.
vi.mock("server-only", () => ({}));

import { createPlatformClient } from "./db";

describe("createPlatformClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("exige service role", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(() => createPlatformClient()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  test("exige la URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "x");
    expect(() => createPlatformClient()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});
