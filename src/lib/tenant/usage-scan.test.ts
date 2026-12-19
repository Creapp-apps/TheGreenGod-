import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  GRANTS_0040_PATH,
  GRANTS_0043_PATH,
  GRANTS_0045_PATH,
  GRANTS_0052_PATH,
  GRANTS_0059_PATH,
  GRANTS_0085_PATH,
  GRANTS_0087_PATH,
  GRANTS_0091_PATH,
  GRANTS_0100_PATH,
  LATEST_GENERATED,
  MIGRATION_0043,
  MIGRATION_0045,
  MIGRATION_0052,
  MIGRATION_0059,
  MIGRATION_0085,
  MIGRATION_0087,
  MIGRATION_0091,
  MIGRATION_0100,
  MIGRATION_PATH,
  MIGRATIONS_DIR,
  renderTenantServiceRegen,
  renderTenantServiceRollback,
  renderTenantServiceTrim,
  validateGrants,
} from "../../../scripts/gen-tenant-service-trim";
import { TENANT_TABLES } from "./db";
import { embeddedTables, scanTenantDbUsage } from "./usage-scan";

vi.mock("server-only", () => ({}));

const GRANTS = path.resolve("supabase/tests/isolation/tenant-service-grants.json");
const granted = (): Record<string, string[]> => JSON.parse(readFileSync(GRANTS, "utf8"));
const T = 120_000;

// Un solo escaneo para todos los tests (arma un programa de TypeScript con todo src/).
let cache: Record<string, string[]> | undefined;
const used = () => (cache ??= scanTenantDbUsage(["src"]));

// Un `revoke` o un `grant execute on function` (permiso de una RPC, no políticas ni privilegios de tablas) no cuentan.
const touchesTenantService = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, "")
    .split(";")
    .some((st) => /\btenant_service\b/.test(st) && !/^\s*revoke\b/i.test(st) && !/^\s*grant\s+execute\s+on\s+function\b/i.test(st));

describe("matriz de tenant_service (código ↔ tenant-service-grants.json ↔ 0040/0043)", () => {
  test("lo que usa el código ⊆ tenant-service-grants.json (si alguien agrega un update nuevo, falla)", () => {
    const g = granted();
    const missing: string[] = [];
    for (const [t, cmds] of Object.entries(used())) for (const c of cmds) if (!(g[t] ?? []).includes(c)) missing.push(`${t}:${c}`);
    expect(missing, "el código usa esto y tenant_service no lo tiene: sumalo al JSON y regenerá 0040").toEqual([]);
  }, T);

  test("tenant-service-grants.json ⊆ lo que usa el código (ningún privilegio concedido sin uso)", () => {
    const u = used();
    const extra: string[] = [];
    for (const [t, cmds] of Object.entries(granted())) for (const c of cmds) if (!(u[t] ?? []).includes(c)) extra.push(`${t}:${c}`);
    expect(extra, "concedido y nadie lo usa: sacalo del JSON y regenerá 0040").toEqual([]);
  }, T);

  test("el JSON solo nombra tablas de getTenantDb y es válido", () => {
    const g = validateGrants(granted());
    expect(Object.keys(g).filter((t) => !(TENANT_TABLES as readonly string[]).includes(t))).toEqual([]);
  });

  test("0040 quedó fija: coincide con tenant-service-grants.0040.json (el JSON de la Fase 3)", () => {
    expect(readFileSync(MIGRATION_PATH, "utf8")).toBe(renderTenantServiceTrim(JSON.parse(readFileSync(GRANTS_0040_PATH, "utf8"))));
  });

  test("la última migración generada (LATEST_GENERATED) sale del JSON actual y es la más nueva que toca tenant_service", () => {
    expect(LATEST_GENERATED).toBe("0102_tenant_service_contable.sql");
    expect(readFileSync(path.join(MIGRATIONS_DIR, LATEST_GENERATED), "utf8")).toBe(renderTenantServiceRegen(granted(), LATEST_GENERATED));
    // ninguna migración posterior cambia políticas o privilegios de tenant_service por fuera del generador
    // (un `revoke … tenant_service` solo quita acceso, como en las tablas de plataforma, y no cuenta; los comentarios tampoco)
    const later = readdirSync(MIGRATIONS_DIR).filter((f) => f > LATEST_GENERATED && touchesTenantService(readFileSync(path.join(MIGRATIONS_DIR, f), "utf8")));
    expect(later).toEqual([]);
  });

  test("touchesTenantService ignora grant execute on function pero marca un grant de tabla", () => {
    expect(touchesTenantService("grant execute on function public.f(uuid) to authenticated, tenant_service;")).toBe(false);
    expect(touchesTenantService("revoke all on public.t from tenant_service;")).toBe(false);
    expect(touchesTenantService("grant select on public.t to tenant_service;")).toBe(true);
  });

  test("0043 quedó fija: coincide con tenant-service-grants.0043.json (el JSON de la Task 1 de la Fase 4)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0043), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0043_PATH, "utf8")), MIGRATION_0043));
  });

  test("la regeneración es completa: borra toda política tenant_service_* y todo privilegio antes de volver a dar", () => {
    const sql = renderTenantServiceRegen({ case_events: ["insert"] }, "0099_x.sql");
    expect(sql).toContain("'tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete'");
    expect(sql).toContain("execute format('revoke all on public.%I from tenant_service', r.relname);");
    expect(sql).toContain("bloque `rollback-0099`");
    expect(() => renderTenantServiceRegen({}, "0099-x.sql")).toThrow(/nombre de migración inválido/);
  });

  test("el bloque rollback-0043 del runbook vuelve a los permisos de 0040 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0043\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0043").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0040_PATH, "utf8")), MIGRATION_0043, "0040"));
  });

  test("el bloque rollback-0045 del runbook vuelve a los permisos de 0043 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0045\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0045").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0043_PATH, "utf8")), MIGRATION_0045, "0043"));
  });

  test("0045 quedó fija: coincide con tenant-service-grants.0045.json (el JSON de la Fase 4)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0045), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0045_PATH, "utf8")), MIGRATION_0045));
  });

  test("el bloque rollback-0052 del runbook vuelve a los permisos de 0045 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0052\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0052").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0045_PATH, "utf8")), MIGRATION_0052, "0045"));
  });

  test("0052 quedó fija: coincide con tenant-service-grants.0052.json (el JSON del módulo clínico)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0052), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0052_PATH, "utf8")), MIGRATION_0052));
  });

  test("el bloque rollback-0059 del runbook vuelve a los permisos de 0052 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0059\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0059").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0052_PATH, "utf8")), MIGRATION_0059, "0052"));
  });

  test("0059 quedó fija: coincide con tenant-service-grants.0059.json (el JSON de incorporación)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0059), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0059_PATH, "utf8")), MIGRATION_0059));
  });

  test("el bloque rollback-0085 del runbook vuelve a los permisos de 0059 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0085\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0085").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0059_PATH, "utf8")), MIGRATION_0085, "0059"));
  });

  test("0085 quedó fija: coincide con tenant-service-grants.0085.json (el JSON de la conexión MCP)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0085), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0085_PATH, "utf8")), MIGRATION_0085));
  });

  test("el bloque rollback-0087 del runbook vuelve a los permisos de 0085 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0087\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0087").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0085_PATH, "utf8")), MIGRATION_0087, "0085"));
  });

  test("0087 quedó fija: coincide con tenant-service-grants.0087.json (el JSON de las propuestas MCP)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0087), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0087_PATH, "utf8")), MIGRATION_0087));
  });

  test("el bloque rollback-0091 del runbook vuelve a los permisos de 0087 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0091\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0091").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0087_PATH, "utf8")), MIGRATION_0091, "0087"));
  });

  test("0091 quedó fija: coincide con tenant-service-grants.0091.json (el JSON del portal del paciente)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0091), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0091_PATH, "utf8")), MIGRATION_0091));
  });

  test("el bloque rollback-0100 del runbook vuelve a los permisos de 0091 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0100\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0100").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0091_PATH, "utf8")), MIGRATION_0100, "0091"));
  });

  test("0100 quedó fija: coincide con tenant-service-grants.0100.json (el JSON de las firmas)", () => {
    expect(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION_0100), "utf8")).toBe(renderTenantServiceRegen(JSON.parse(readFileSync(GRANTS_0100_PATH, "utf8")), MIGRATION_0100));
  });

  test("el bloque rollback-0102 del runbook vuelve a los permisos de 0100 (generado, igual al del generador)", () => {
    const runbook = readFileSync(path.resolve("docs/runbooks/tenancy-rollback.md"), "utf8");
    const m = /```sql rollback-0102\n([\s\S]*?)\n```/.exec(runbook);
    expect(m, "falta el bloque rollback-0102").not.toBeNull();
    expect(m![1]).toBe(renderTenantServiceRollback(JSON.parse(readFileSync(GRANTS_0100_PATH, "utf8")), LATEST_GENERATED, "0100"));
  });

  test("el generador rechaza comandos desconocidos, nombres raros y listas vacías", () => {
    expect(() => renderTenantServiceTrim({ contacts: ["truncate"] })).toThrow(/desconocido/);
    expect(() => renderTenantServiceTrim({ "contacts; drop table x": ["select"] })).toThrow(/inválido/);
    expect(() => renderTenantServiceTrim({ contacts: [] })).toThrow(/sin comandos/);
    expect(() => renderTenantServiceTrim({ contacts: ["select", "select"] })).toThrow(/repetidos/);
  });

  test("una política por comando, nunca FOR ALL", () => {
    const sql = renderTenantServiceTrim({ case_events: ["insert"], contacts: ["select", "update"] });
    expect(sql).not.toMatch(/for all to tenant_service/);
    expect(sql).toContain("grant insert on public.case_events to tenant_service;");
    expect(sql).toContain("create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service");
    expect(sql).toContain("grant select, update on public.contacts to tenant_service;");
    expect(sql).not.toContain("tenant_service_delete on public.contacts");
  });
});

describe("scanTenantDbUsage (con archivos de prueba)", () => {
  test("db['from'] y db[variable] son error", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    const os = await import("node:os");
    const dir = mkdtempSync(path.join(os.tmpdir(), "usage-scan-br-"));
    try {
      mkdirSync(path.join(dir, "src/lib/tenant"), { recursive: true });
      mkdirSync(path.join(dir, "src/app"), { recursive: true });
      writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, moduleResolution: "bundler", module: "esnext", target: "ES2022", baseUrl: ".", paths: { "@/*": ["./src/*"] } } }));
      writeFileSync(
        path.join(dir, "src/lib/tenant/db.ts"),
        `type Q = { select(c?: string): Q; insert(v: unknown): Q };
         export interface TenantDb { readonly tenantId: string; from(table: string): Q }
         export declare function getTenantDb(id: string): TenantDb;`,
      );
      // llamada directa por corchetes, sin comando encadenado: igual se marca, con el archivo y la línea
      writeFileSync(path.join(dir, "src/app/br.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\nexport const q = db["from"]("leads");\n`);
      expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/acceso a `from`[\s\S]*src\/app\/br\.ts:3/);
      // clave en una variable de tipo string (puede ser "from"): también
      writeFileSync(path.join(dir, "src/app/br.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\n// @ts-expect-error índice libre\nexport const k = (key: string) => db[key]("leads");\n`);
      expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/acceso a `from`[\s\S]*src\/app\/br\.ts:4/);
      // y si se lo disfraza con un cast para indexarlo, el TenantDb pierde su tipo: también es error
      writeFileSync(path.join(dir, "src/app/br.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\nexport const k = (key: string) => (db as unknown as Record<string, (t: string) => unknown>)[key]("leads");\n`);
      expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/pierde su tipo[\s\S]*src\/app\/br\.ts:3/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, T);

  test("embeddedTables lee embebidos con alias, hints y anidados, y no cuenta agregados", () => {
    expect(embeddedTables("id, actor:profiles!lead_events_actor_id_fkey(full_name)")).toEqual(["profiles"]);
    expect(embeddedTables("id,items:purchase_items(quantity,supply:supplies(name))")).toEqual(["purchase_items", "supplies"]);
    expect(embeddedTables("count(), amount.sum(), total:count()")).toEqual([]);
  });

  test("detecta comandos, upsert, RETURNING y embebidos por el tipo (no por el nombre de la variable)", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
    const os = await import("node:os");
    const dir = mkdtempSync(path.join(os.tmpdir(), "usage-scan-"));
    // repo mínimo: un db.ts con la misma interfaz TenantDb y un tsconfig con el alias @/
    mkdirSync(path.join(dir, "src/lib/tenant"), { recursive: true });
    mkdirSync(path.join(dir, "src/app"), { recursive: true });
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { strict: true, moduleResolution: "bundler", module: "esnext", target: "ES2022", baseUrl: ".", paths: { "@/*": ["./src/*"] } } }),
    );
    writeFileSync(
      path.join(dir, "src/lib/tenant/db.ts"),
      `type Q = { select(c?: string): Q; insert(v: unknown): Q; upsert(v: unknown): Q; update(v: unknown): Q; delete(): Q; eq(c: string, v: unknown): Q };
       export interface TenantDb { readonly tenantId: string; from(table: string): Q }
       export declare function getTenantDb(id: string): TenantDb;`,
    );
    writeFileSync(
      path.join(dir, "src/app/a.ts"),
      `import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
       type Otro = { from(t: string): { delete(): unknown } };
       export async function f(otro: Otro, d: Pick<TenantDb, "from">) {
         const supabase = getTenantDb("x");
         await supabase.from("case_events").insert({});
         await d.from("contacts").update({}).eq("id", 1);
         await getTenantDb("x").from("business_settings").upsert({});
         await supabase.from("leads").insert({}).select("id, contact:contacts(display_name)");
         const t = Math.random() > 0.5 ? "doctors" : "strains";
         await supabase.from(t).delete();
         otro.from("members").delete(); // no es TenantDb: no cuenta
       }`,
    );
    expect(scanTenantDbUsage(["src"], dir)).toEqual({
      business_settings: ["select", "insert", "update"],
      case_events: ["insert"],
      contacts: ["select", "update"],
      doctors: ["select", "delete"],
      leads: ["select", "insert"],
      strains: ["select", "delete"],
    });

    // un TenantDb que pierde su tipo (`as never`, parámetro estructural) → error con la línea
    writeFileSync(
      path.join(dir, "src/app/b.ts"),
      `import { getTenantDb } from "@/lib/tenant/db";
       declare function helper(db: { from(t: string): unknown }): void;
       export function g() { helper(getTenantDb("x")); }`,
    );
    expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/pierde su tipo[\s\S]*src\/app\/b\.ts:3/);

    // from(...) guardado en una variable (sin comando a la vista) → error
    writeFileSync(path.join(dir, "src/app/b.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nexport const q = getTenantDb("x").from("contacts");\n`);
    expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/sin comando reconocible[\s\S]*b\.ts:2/);

    // acceso por corchetes a `from` (literal o computado) → error con la línea: esquivaría el reconocimiento por nombre
    writeFileSync(path.join(dir, "src/app/b.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\nawait db["from"]("contacts").select();\n`);
    expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/acceso a `from`[\s\S]*src\/app\/b\.ts:3/);
    // clave computada sobre un TenantDb (no se puede saber cuál es) → error
    writeFileSync(path.join(dir, "src/app/b.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\nexport const k = (key: "from" | "tenantId") => db[key];\n`);
    expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/acceso a `from`[\s\S]*b\.ts:3/);
    // `db["tenantId"]` no es `from`: pasa
    writeFileSync(path.join(dir, "src/app/b.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\nexport const id = db["tenantId"];\n`);
    expect(() => scanTenantDbUsage(["src"], dir)).not.toThrow();
    // from sin llamar (`const f = db.from`) → error
    writeFileSync(path.join(dir, "src/app/b.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nconst db = getTenantDb("x");\nexport const f = db.from;\n`);
    expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/acceso a `from`[\s\S]*b\.ts:3/);

    // tabla que no es un literal → error
    writeFileSync(path.join(dir, "src/app/b.ts"), `import { getTenantDb } from "@/lib/tenant/db";\nexport const h = (t: string) => getTenantDb("x").from(t).select();\n`);
    expect(() => scanTenantDbUsage(["src"], dir)).toThrow(/no es un literal/);
  }, T);
});
