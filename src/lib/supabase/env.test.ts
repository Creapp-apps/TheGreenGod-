import { afterEach, describe, expect, test, vi } from "vitest";

// "server-only" lanza fuera de un bundle de servidor; en tests lo neutralizamos.
vi.mock("server-only", () => ({}));

import { createAdminClient } from "./admin";

describe("createAdminClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("createAdminClient exige service role", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(() => createAdminClient()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});
