import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { RESERVED_SLUGS } from "./slugs";

// La lista de slugs reservados vive en dos lugares: RESERVED_SLUGS (app) y public.is_reserved_slug (0038).
// Este test falla si se cambia una sin la otra.

const MIGRATION = "supabase/migrations/0038_tenant_routing.sql";

/** Lee el literal `array['admin', …]` que está entre `-- reserved:begin` y `-- reserved:end`. */
function parseReservedArray(sql: string): string[] {
  const block = sql.match(/-- reserved:begin\n([\s\S]*?)-- reserved:end/);
  if (!block) throw new Error(`${MIGRATION} sin los marcadores -- reserved:begin / -- reserved:end`);
  const arr = block[1].match(/array\[([\s\S]*?)\]/);
  if (!arr) throw new Error("no hay un literal array[...] entre los marcadores");
  return [...arr[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

describe("slugs reservados: app y base", () => {
  test("RESERVED_SLUGS coincide con is_reserved_slug de 0038", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    expect(parseReservedArray(sql).sort()).toEqual([...RESERVED_SLUGS].sort());
  });

  test("la lista de la migración no tiene repetidos", () => {
    const list = parseReservedArray(readFileSync(MIGRATION, "utf8"));
    expect(new Set(list).size).toBe(list.length);
  });
});
