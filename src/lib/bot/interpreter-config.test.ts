import { afterEach, describe, expect, it, vi } from "vitest";
import type { TenantDb } from "@/lib/tenant/db";
import { loadInterpreterEnabled } from "./interpreter-config";

/** db falso: resuelve `maybeSingle` con lo indicado; `from` es espía. */
function fakeDb(result: unknown | (() => never)) {
  const maybeSingle = vi.fn(async () => {
    if (typeof result === "function") return (result as () => never)();
    return result;
  });
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { db: { from } as unknown as TenantDb, from, select, eq };
}

afterEach(() => vi.unstubAllEnvs());

describe("loadInterpreterEnabled", () => {
  it("apagado general: BOT_INTERPRETER=off => false sin tocar la db", async () => {
    vi.stubEnv("BOT_INTERPRETER", "off");
    const { db, from } = fakeDb({ data: { value: { enabled: true } }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(false);
    expect(from).not.toHaveBeenCalled();
  });

  it("sin fila => false", async () => {
    const { db } = fakeDb({ data: null, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it("enabled false => false", async () => {
    const { db } = fakeDb({ data: { value: { enabled: false } }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it('enabled "true" (string) => false', async () => {
    const { db } = fakeDb({ data: { value: { enabled: "true" } }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it("value vacío {} => false", async () => {
    const { db } = fakeDb({ data: { value: {} }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it("error devuelto por la lectura => false", async () => {
    const { db } = fakeDb({ data: null, error: { message: "boom" } });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it("excepción en la lectura => false", async () => {
    const { db } = fakeDb(() => {
      throw new Error("red caída");
    });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it("enabled true => true, leyendo la clave bot_interpreter", async () => {
    const { db, from, eq } = fakeDb({ data: { value: { enabled: true } }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(true);
    expect(from).toHaveBeenCalledWith("business_settings");
    expect(eq).toHaveBeenCalledWith("key", "bot_interpreter");
  });
});
