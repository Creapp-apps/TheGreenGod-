import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

// La regla de aislamiento (migración 0028): toda FK entre tablas de ONG es compuesta (tenant_id, col) -> padre(tenant_id, id),
// para que una fila de la ONG A no pueda apuntar a un lead de la ONG B. keys.db.test.ts lo exige contra la base real.
describe("0099_lead_firmas.sql", () => {
  const sql = readFileSync(path.resolve("supabase/migrations/0099_lead_firmas.sql"), "utf8");

  test("la FK al lead es compuesta (tenant_id, lead_id) -> leads(tenant_id, id)", () => {
    expect(sql).toMatch(/foreign key \(tenant_id, lead_id\) references public\.leads \(tenant_id, id\) on delete cascade/i);
  });
  test("no hay ninguna FK simple a leads(id)", () => {
    expect(sql).not.toMatch(/references public\.leads \(id\)/i);
  });
});
