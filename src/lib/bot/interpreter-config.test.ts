import { afterEach, describe, expect, it, vi } from "vitest";
import type { TenantDb } from "@/lib/tenant/db";
import { loadInterpreterEnabled, loadInterpreterSettings } from "./interpreter-config";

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

  it("sin fila => true (comportamiento nativo)", async () => {
    const { db } = fakeDb({ data: null, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(true);
  });

  it("enabled false => false", async () => {
    const { db } = fakeDb({ data: { value: { enabled: false } }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(false);
  });

  it('enabled "true" (string) => true: solo un false explícito lo apaga', async () => {
    const { db } = fakeDb({ data: { value: { enabled: "true" } }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(true);
  });

  it("value vacío {} => true", async () => {
    const { db } = fakeDb({ data: { value: {} }, error: null });
    expect(await loadInterpreterEnabled(db)).toBe(true);
  });

  it("error devuelto por la lectura => true (sin fila legible, el valor nativo)", async () => {
    const { db } = fakeDb({ data: null, error: { message: "boom" } });
    expect(await loadInterpreterEnabled(db)).toBe(true);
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

describe("loadInterpreterSettings", () => {
  const val = (v: unknown) => fakeDb({ data: { value: v }, error: null }).db;
  it("enabled + conversational true => ambos true", async () => {
    expect(await loadInterpreterSettings(val({ enabled: true, conversational: true }))).toEqual({ enabled: true, conversational: true });
  });
  it("conversational ausente => true; solo un false explícito lo apaga", async () => {
    expect(await loadInterpreterSettings(val({ enabled: true }))).toEqual({ enabled: true, conversational: true });
    expect(await loadInterpreterSettings(val({ enabled: true, conversational: false }))).toEqual({ enabled: true, conversational: false });
  });
  it("conversational sin enabled => ambos false", async () => {
    expect(await loadInterpreterSettings(val({ enabled: false, conversational: true }))).toEqual({ enabled: false, conversational: false });
    expect(await loadInterpreterSettings(val({ conversational: true }))).toEqual({ enabled: true, conversational: true });
  });
  it("BOT_CONVERSATIONAL=off apaga solo lo conversacional", async () => {
    vi.stubEnv("BOT_CONVERSATIONAL", "off");
    expect(await loadInterpreterSettings(val({ enabled: true, conversational: true }))).toEqual({ enabled: true, conversational: false });
  });
  it("BOT_INTERPRETER=off apaga ambos sin tocar la db", async () => {
    vi.stubEnv("BOT_INTERPRETER", "off");
    const { db, from } = fakeDb({ data: { value: { enabled: true, conversational: true } }, error: null });
    expect(await loadInterpreterSettings(db)).toEqual({ enabled: false, conversational: false });
    expect(from).not.toHaveBeenCalled();
  });
  it("error de lectura => ambos false; una sola lectura", async () => {
    const { db, from } = fakeDb(() => {
      throw new Error("red");
    });
    expect(await loadInterpreterSettings(db)).toEqual({ enabled: false, conversational: false });
    expect(from).toHaveBeenCalledTimes(1);
  });
});
