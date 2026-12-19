import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const perms: string[] = [];
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    perms.push(p);
    return { id: "user-1", tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "tesoreria" };
  }),
}));
let fake: FakeDb;
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => fake.db }));

import { createDonation, listDonations } from "./donaciones-actions";

const ACC = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const base = { amount: "50.000", accountId: ACC, occurredOn: "2026-12-15", method: "transferencia" as const };

beforeEach(() => {
  perms.length = 0;
  fake = makeFakeDb(
    {
      finance_accounts: [{ id: ACC, name: "BBVA", kind: "banco", channel: "digital", active: true }],
      members: [{ id: MEMBER, first_name: "Juan", last_name: "Delfanti", dni: "29482674" }],
      finance_categories: [{ id: "cat-don", kind: "ingreso", name: "Donaciones", accounting_account_id: null }],
    },
    { finance_movements: [["source_type", "source_id"]], donations: [["receipt_number"]] },
  );
});

describe("createDonation", () => {
  test("pide donante: sin socio ni nombre no registra nada", async () => {
    const r = await createDonation({ ...base });
    expect(r.ok).toBe(false);
    expect(fake.writes).toHaveLength(0);
  });

  test("monto inválido o caja inactiva se rechazan", async () => {
    expect((await createDonation({ ...base, amount: "0", donorName: "Ana" })).ok).toBe(false);
    fake.tables.finance_accounts[0].active = false;
    expect((await createDonation({ ...base, donorName: "Ana" })).ok).toBe(false);
    expect(fake.tables.finance_movements ?? []).toHaveLength(0);
  });

  test("el medio de pago tiene que coincidir con el canal de la caja", async () => {
    const r = await createDonation({ ...base, method: "efectivo", donorName: "Ana" });
    expect(r.ok).toBe(false);
    expect(fake.tables.finance_movements ?? []).toHaveLength(0);
  });

  test("de un socio: toma nombre y DNI del socio y enlaza donación y movimiento", async () => {
    const r = await createDonation({ ...base, donorMemberId: MEMBER, campaign: "Obra sede" });
    expect(r).toMatchObject({ ok: true, receiptNumber: 1 });
    const don = fake.tables.donations[0];
    const mov = fake.tables.finance_movements[0];
    expect(don).toMatchObject({ donor_name: "Juan Delfanti", donor_dni_cuit: "29482674", donor_member_id: MEMBER, amount: 50000, campaign: "Obra sede", movement_id: mov.id });
    expect(mov).toMatchObject({ kind: "ingreso", amount: 50000, source_type: "donacion", source_id: don.id, member_id: MEMBER, channel: "digital", payment_method: "transferencia", category_id: "cat-don", created_by: "user-1" });
    expect(perms).toContain("contabilidad");
  });

  test("si el DNI cargado es de un socio, la donación queda vinculada a su perfil", async () => {
    const r = await createDonation({ ...base, donorName: "J. Delfanti", donorDniCuit: "29.482.674" });
    expect(r.ok).toBe(true);
    expect(fake.tables.donations[0]).toMatchObject({ donor_member_id: MEMBER, donor_name: "J. Delfanti" });
    expect(fake.tables.finance_movements[0]).toMatchObject({ member_id: MEMBER });
  });

  test("el número de recibo es correlativo por ONG", async () => {
    const a = await createDonation({ ...base, donorName: "Ana" });
    const b = await createDonation({ ...base, donorName: "Beto" });
    expect(a).toMatchObject({ ok: true, receiptNumber: 1 });
    expect(b).toMatchObject({ ok: true, receiptNumber: 2 });
  });
});

describe("listDonations", () => {
  test("lista las más nuevas primero", async () => {
    await createDonation({ ...base, donorName: "Ana" });
    await createDonation({ ...base, donorName: "Beto" });
    const rows = await listDonations();
    expect(rows.map((r) => r.donorName)).toEqual(["Beto", "Ana"]);
  });
});
