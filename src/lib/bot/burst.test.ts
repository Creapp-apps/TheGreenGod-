import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TenantDb } from "@/lib/tenant/db";
import { coalesceBurst, joinBurst } from "./burst";

type Msg = { conversation_id: string; external_id: string | null; id: string; direction: "in" | "out"; text: string | null; created_at: string };

function fakeDb(msgs: Msg[], opts: { fail?: boolean } = {}) {
  const queries = { n: 0 };
  const db = {
    from: () => {
      queries.n++;
      const f: ((m: Msg) => boolean)[] = [];
      let asc = true;
      let lim = 1000;
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => (f.push((m) => (m as never)[c] === v), b),
        gt: (c: string, v: string) => (f.push((m) => String((m as never)[c]) > v), b),
        order: (c: string, o: { ascending: boolean }) => ((asc = o.ascending), b),
        limit: (n: number) => ((lim = n), b),
        then: (res: (v: unknown) => unknown) => {
          if (opts.fail) return Promise.resolve({ data: null, error: { message: "boom" } }).then(res);
          const rows = msgs
            .filter((m) => f.every((x) => x(m)))
            .sort((a, c) => (a.created_at === c.created_at ? a.id.localeCompare(c.id) : a.created_at.localeCompare(c.created_at)) * (asc ? 1 : -1));
          return Promise.resolve({ data: rows.slice(0, lim), error: null }).then(res);
        },
      };
      return b;
    },
  } as unknown as TenantDb;
  return { db, queries };
}

const t = (s: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, s)).toISOString();
const inn = (id: string, s: number, text: string | null): Msg => ({ conversation_id: "c", external_id: `w-${id}`, id, direction: "in", text, created_at: t(s) });
const out = (id: string, s: number): Msg => ({ conversation_id: "c", external_id: `w-${id}`, id, direction: "out", text: "resp", created_at: t(s) });
const sleep = vi.fn(async () => {});

beforeEach(() => {
  sleep.mockClear();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.BOT_BURST_MS;
});

describe("coalesceBurst", () => {
  test("un solo mensaje: corre con el mismo texto", async () => {
    const { db } = fakeDb([inn("a", 1, "Hola")]);
    expect(await coalesceBurst(db, "c", "w-a", "Hola", { waitMs: 3000, sleep })).toEqual({ action: "run", text: "Hola" });
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  const burst = [inn("a", 1, "Hola soy de San Juan"), inn("b", 2, "Cómo tramito el reprocann,"), inn("c", 3, "Para asociarme a la ONG")];

  test("llamado para el primero: skip", async () => {
    const { db } = fakeDb(burst);
    expect(await coalesceBurst(db, "c", "w-a", "Hola soy de San Juan", { waitMs: 1, sleep })).toEqual({ action: "skip" });
    expect(await coalesceBurst(db, "c", "w-b", "x", { waitMs: 1, sleep })).toEqual({ action: "skip" });
  });

  test("llamado para el último: texto unido en orden, sin «,.»", async () => {
    const { db } = fakeDb(burst);
    const r = await coalesceBurst(db, "c", "w-c", "Para asociarme a la ONG", { waitMs: 1, sleep });
    expect(r).toEqual({ action: "run", text: "Hola soy de San Juan. Cómo tramito el reprocann. Para asociarme a la ONG" });
  });

  test("ignora lo anterior a la última respuesta saliente", async () => {
    const { db } = fakeDb([inn("a", 1, "viejo"), out("o", 2), inn("b", 3, "nuevo")]);
    expect(await coalesceBurst(db, "c", "w-b", "nuevo", { waitMs: 1, sleep })).toEqual({ action: "run", text: "nuevo" });
  });

  test("mismo created_at: desempata por id", async () => {
    const { db } = fakeDb([inn("a", 1, "uno"), inn("b", 1, "dos")]);
    expect(await coalesceBurst(db, "c", "w-a", "uno", { waitMs: 1, sleep })).toEqual({ action: "skip" });
    expect(await coalesceBurst(db, "c", "w-b", "dos", { waitMs: 1, sleep })).toEqual({ action: "run", text: "uno. dos" });
  });

  test("el match es por external_id, no por id", async () => {
    const { db } = fakeDb([inn("a", 1, "uno"), inn("b", 2, "dos")]);
    expect(await coalesceBurst(db, "c", "a", "uno", { waitMs: 1, sleep })).toEqual({ action: "run", text: "uno" });
    expect(await coalesceBurst(db, "c", "w-a", "uno", { waitMs: 1, sleep })).toEqual({ action: "skip" });
  });

  test("id que no matchea ninguna fila: corre con el texto original", async () => {
    const { db } = fakeDb(burst);
    expect(await coalesceBurst(db, "c", "nada", "orig", { waitMs: 1, sleep })).toEqual({ action: "run", text: "orig" });
  });

  test("waitMs 0: sin espera ni consulta", async () => {
    const { db, queries } = fakeDb(burst);
    expect(await coalesceBurst(db, "c", "w-a", "orig", { waitMs: 0, sleep })).toEqual({ action: "run", text: "orig" });
    expect(sleep).not.toHaveBeenCalled();
    expect(queries.n).toBe(0);
  });

  test("BOT_BURST_MS inválido apaga la función", async () => {
    process.env.BOT_BURST_MS = "abc";
    const { db, queries } = fakeDb(burst);
    expect(await coalesceBurst(db, "c", "w-a", "orig", { sleep })).toEqual({ action: "run", text: "orig" });
    expect(sleep).not.toHaveBeenCalled();
    expect(queries.n).toBe(0);
  });

  test("por defecto espera 3000 ms", async () => {
    const { db } = fakeDb([inn("a", 1, "x")]);
    await coalesceBurst(db, "c", "w-a", "x", { sleep });
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  test("error de base: corre con el texto original", async () => {
    const { db } = fakeDb(burst, { fail: true });
    expect(await coalesceBurst(db, "c", "w-a", "orig", { waitMs: 1, sleep })).toEqual({ action: "run", text: "orig" });
  });
});

describe("joinBurst", () => {
  test("recorta, descarta vacíos y topea a 1000", () => {
    expect(joinBurst([" a, ", "", "b."])).toBe("a. b");
    expect(joinBurst(["Leonardo", "25/06/1985"], "\n")).toBe("Leonardo\n25/06/1985");
    expect(joinBurst(["x".repeat(800), "y".repeat(800)]).length).toBe(1000);
  });

  test("noWait: no duerme pero igual junta los textos pendientes", async () => {
    const { db } = fakeDb([inn("a", 1, "uno"), inn("b", 2, "dos"), inn("c", 3, "tres")]);
    const r = await coalesceBurst(db, "c", "w-c", "tres", { noWait: true, sleep });
    expect(r).toEqual({ action: "run", text: "uno. dos. tres" });
    expect(sleep).not.toHaveBeenCalled();
  });

  test("noWait con BOT_BURST_MS=0: sigue apagado (texto original)", async () => {
    process.env.BOT_BURST_MS = "0";
    const { db } = fakeDb([inn("a", 1, "uno"), inn("b", 2, "dos")]);
    expect(await coalesceBurst(db, "c", "w-b", "dos", { noWait: true, sleep })).toEqual({ action: "run", text: "dos" });
  });
});
