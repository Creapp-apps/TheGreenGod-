import { describe, expect, test, vi } from "vitest";
import { firmaHash, insertSolicitudFirma } from "./solicitud-firma";
import type { TenantDb } from "@/lib/tenant/db";

function fakeDb(error: unknown = null) {
  const inserts: { table: string; payload: Record<string, unknown> }[] = [];
  const db = {
    from: (table: string) => ({
      insert: (payload: Record<string, unknown>) => {
        inserts.push({ table, payload });
        return Promise.resolve({ error });
      },
    }),
  } as unknown as TenantDb;
  return { db, inserts };
}

describe("firmaHash", () => {
  test("es SHA-256 hex determinista de texto + firma", () => {
    expect(firmaHash("a", "b")).toBe(firmaHash("a", "b"));
    expect(firmaHash("a", "b")).toMatch(/^[0-9a-f]{64}$/);
  });
  test("cambia si cambia el texto o la firma", () => {
    expect(firmaHash("a", "b")).not.toBe(firmaHash("a2", "b"));
    expect(firmaHash("a", "b")).not.toBe(firmaHash("a", "b2"));
  });
});

describe("insertSolicitudFirma", () => {
  const args = { leadId: "L1", texto: "TEXTO", firma: "data:image/png;base64,AAAA", version: "2026-12-18", firmadaAt: new Date("2026-12-18T15:00:00Z") };

  test("inserta la evidencia en lead_firmas con el hash", async () => {
    const { db, inserts } = fakeDb();
    expect(await insertSolicitudFirma(db, args)).toEqual({ ok: true });
    expect(inserts).toEqual([
      { table: "lead_firmas", payload: { lead_id: "L1", kind: "solicitud_alta", texto: "TEXTO", firma: args.firma, version: "2026-12-18", hash: firmaHash("TEXTO", args.firma), firmada_at: "2026-12-18T15:00:00.000Z" } },
    ]);
  });

  test("si el insert falla devuelve ok:false y no loguea la firma ni el texto", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = fakeDb({ message: "boom" });
    expect(await insertSolicitudFirma(db, args)).toEqual({ ok: false });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("TEXTO");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("AAAA");
    spy.mockRestore();
  });
});
