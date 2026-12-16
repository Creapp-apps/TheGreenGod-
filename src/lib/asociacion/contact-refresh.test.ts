import { describe, expect, test } from "vitest";
import { refreshContactFromForm } from "./contact-refresh";

type Row = { display_name: string | null; email: string | null; phone: string | null };

function fakeDb(contact: Row, isMember: boolean, failEmailUpdate = false) {
  const updates: Partial<Row>[] = [];
  const db = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: table === "contacts" ? contact : isMember ? { id: "m1" } : null }) }),
      }),
      update: (patch: Partial<Row>) => ({
        eq: async () => {
          if (failEmailUpdate && "email" in patch) return { error: { code: "23505" } };
          updates.push(patch);
          return { error: null };
        },
      }),
    }),
  };
  return { db: db as never, updates };
}

const firmado = { display: "Juan Sebastian Maza", email: "real@gmail.com", phone: "5491136434314" };
const fantasma: Row = { display_name: "asdasdas asdasd", email: "asd@asd.com", phone: "5491136434314" };

describe("refreshContactFromForm: sin datos fantasma de pruebas anteriores", () => {
  test("pisa nombre y email viejos con lo firmado y avisa qué reemplazó", async () => {
    const { db, updates } = fakeDb(fantasma, false);
    const r = await refreshContactFromForm(db, "c1", firmado);
    expect(updates).toEqual([{ display_name: "Juan Sebastian Maza", email: "real@gmail.com" }]);
    expect(r).toEqual({ nombreAnterior: "asdasdas asdasd", emailAnterior: "asd@asd.com" });
  });
  test("un socio no se toca desde un formulario público", async () => {
    const { db, updates } = fakeDb(fantasma, true);
    const r = await refreshContactFromForm(db, "c1", firmado);
    expect(updates).toEqual([]);
    expect(r).toEqual({ nombreAnterior: null, emailAnterior: null });
  });
  test("si el email ya es de otro contacto, igual actualiza el nombre", async () => {
    const { db, updates } = fakeDb(fantasma, false, true);
    const r = await refreshContactFromForm(db, "c1", firmado);
    expect(updates).toEqual([{ display_name: "Juan Sebastian Maza" }]);
    expect(r.emailAnterior).toBeNull();
  });
  test("mismos datos: no escribe nada", async () => {
    const { db, updates } = fakeDb({ display_name: "Juan Sebastian Maza", email: "real@gmail.com", phone: "5491136434314" }, false);
    await refreshContactFromForm(db, "c1", firmado);
    expect(updates).toEqual([]);
  });
});
