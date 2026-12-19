import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { PENDING_MIGRATION, PLATFORM_DB_ALLOWLIST } from "./allowlist";
import { findRawClientExports, scanServiceRoleUsage, scanSource } from "./ast-scan";

// Escaneo real del repo (src/ y scripts/), relativo a la raíz donde corre vitest.
const usage = scanServiceRoleUsage(["src", "scripts"]);
const allowed = new Set([...PLATFORM_DB_ALLOWLIST.map((a) => a.file), ...PENDING_MIGRATION.map((p) => p.file)]);

describe("lista blanca de service_role (§6.3.3)", () => {
  test("ningún archivo fuera de la lista blanca usa service_role", () => {
    expect(usage.filter((u) => !allowed.has(u.file))).toEqual([]);
  });

  test("la lista blanca coincide exactamente con el inventario (sin entradas muertas)", () => {
    const used = new Set(usage.map((u) => u.file));
    expect([...allowed].filter((f) => !used.has(f))).toEqual([]);
  });

  test("ningún archivo aparece a la vez en la lista blanca y en pendientes, ni repetido", () => {
    const files = [...PLATFORM_DB_ALLOWLIST.map((a) => a.file), ...PENDING_MIGRATION.map((p) => p.file)];
    expect(files.length).toBe(new Set(files).size);
  });

  test("cada pendiente apunta a una tarea de migración de la Fase 3 (11–18)", () => {
    expect(PENDING_MIGRATION.filter((p) => p.task < 11 || p.task > 18)).toEqual([]);
  });

  test("PENDING_MIGRATION está vacía y src/lib/supabase/admin.ts no existe", () => {
    expect(PENDING_MIGRATION).toEqual([]);
    expect(existsSync("src/lib/supabase/admin.ts")).toBe(false);
  });

  test("ningún archivo importa @/lib/supabase/admin (tampoco tests ni scripts)", () => {
    expect(usage.filter((u) => u.kind === "import-supabase-admin")).toEqual([]);
    // los tests quedan fuera del escáner (mockean a propósito), así que se mira su texto con el mismo parser
    const all = scanServiceRoleUsage(["src", "scripts"], process.cwd(), { includeTests: true });
    expect(all.filter((u) => u.kind === "import-supabase-admin")).toEqual([]);
  });

  test("ningún archivo de la app importa un módulo de test (*.test.* o testing/)", () => {
    expect(usage.filter((u) => u.kind === "import-test-module")).toEqual([]);
  });

  test("cada módulo de la lista blanca exporta solo cosas que no son el cliente crudo ni lo devuelven", () => {
    // platform/db.ts es la fábrica: exportar el cliente es su única función. Los demás (tenants.ts, tenant/db.ts,
    // tenant/storage.ts, identity/*, auth.ts, lookup.ts) lo usan por dentro y no lo exponen.
    const modules = PLATFORM_DB_ALLOWLIST.map((a) => a.file).filter((f) => f !== "src/lib/platform/db.ts" && f.startsWith("src/"));
    expect(modules.length).toBeGreaterThan(5);
    expect(findRawClientExports(modules)).toEqual([]);
    // la fábrica sí lo devuelve: prueba de que el detector muerde
    expect(findRawClientExports(["src/lib/platform/db.ts"])).toEqual(["src/lib/platform/db.ts#createPlatformClient"]);
  }, 120_000);

  test("SUPABASE_SERVICE_ROLE_KEY solo aparece en platform/db.ts; SUPABASE_JWT_SECRET solo en tenant/db.ts y tenant/storage.ts", () => {
    // Los scripts de CLI no importan "server-only" por su cuenta: leen la clave por su cuenta (inventario fila 4; F5: cutover y rotación).
    const keyOk = new Set(["src/lib/platform/db.ts", "scripts/create-platform-admin.ts", "scripts/migrate-tgg-integration.ts", "scripts/rotate-integrations-kek.ts", "scripts/loadtest-ong.ts", "scripts/backfill-pedidos-caja.ts"]);
    const jwtOk = new Set(["src/lib/tenant/db.ts", "src/lib/tenant/storage.ts"]);
    expect(usage.filter((u) => u.kind === "service-key" && !keyOk.has(u.file))).toEqual([]);
    expect(usage.filter((u) => u.kind === "jwt-secret" && !jwtOk.has(u.file))).toEqual([]);
    expect(usage.some((u) => u.kind === "service-key" && u.file === "src/lib/platform/db.ts")).toBe(true);
  });
});

test("nadie en src/ ni scripts/ usa __defineGetter__, __defineSetter__, __lookupGetter__ ni __lookupSetter__", () => {
  expect(usage.filter((u) => u.kind === "legacy-accessor")).toEqual([]);
});

describe("escáner de AST", () => {
  const kinds = (code: string, file = "src/app/nuevo.ts") => scanSource(file, code).map((u) => u.kind);

  test("el escáner detecta un import nuevo (fixture en memoria)", () => {
    expect(kinds(`import { createAdminClient } from "@/lib/supabase/admin";`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`import { createPlatformClient } from "@/lib/platform/db";`)).toEqual(["import-platform-db"]);
  });

  test("detecta alias, type-only, side-effect, re-exports, require e import() dinámicos", () => {
    expect(kinds(`import { createAdminClient as db } from "@/lib/supabase/admin";`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`import type { createAdminClient } from "@/lib/supabase/admin";`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`import * as adm from "@/lib/platform/db";`)).toEqual(["import-platform-db"]);
    expect(kinds(`import "@/lib/platform/db";`)).toEqual(["import-platform-db"]);
    expect(kinds(`export { createPlatformClient as x } from "@/lib/platform/db";`)).toEqual(["import-platform-db"]);
    expect(kinds(`export * from "@/lib/supabase/admin";`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`const m = require("@/lib/supabase/admin");`)).toEqual(["import-supabase-admin"]);
    expect(kinds("const m = await import(`@/lib/platform/db`);")).toEqual(["import-platform-db"]);
  });

  test("vi.mock / vi.doMock / vi.importActual de un módulo vigilado cuentan como referencia", () => {
    expect(kinds(`vi.mock("@/lib/supabase/admin", () => ({}));`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`vi.doMock("@/lib/platform/db", () => ({}));`)).toEqual(["import-platform-db"]);
    expect(kinds(`const a = await vi.importActual("@/lib/supabase/admin");`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`vi.mock("@/lib/otro", () => ({}));`)).toEqual([]);
  });

  test("resuelve rutas relativas, con extensión o /index, al mismo módulo", () => {
    expect(kinds(`import { createPlatformClient } from "./db";`, "src/lib/platform/otro.ts")).toEqual(["import-platform-db"]);
    expect(kinds(`import { createAdminClient } from "../supabase/admin.ts";`, "src/lib/x/y.ts")).toEqual(["import-supabase-admin"]);
    expect(kinds(`import { createAdminClient } from "../src/lib/supabase/admin";`, "scripts/a.ts")).toEqual(["import-supabase-admin"]);
    expect(kinds(`import { x } from "./dbx";`, "src/lib/platform/otro.ts")).toEqual([]);
  });

  test("el escáner detecta createClient de supabase-js con la clave de servicio armada por concatenación", () => {
    const code = [
      `import { createClient as mk } from "@supabase/supabase-js";`,
      `const k = process.env["SUPABASE_" + "SERVICE_ROLE" + \`_KEY\`];`,
      `export const c = mk("http://x", k!);`,
    ].join("\n");
    expect(kinds(code).sort()).toEqual(["raw-createClient", "service-key"]);
  });

  test("createClient por namespace, require, import() o re-export también es cliente crudo", () => {
    expect(kinds(`import * as sb from "@supabase/supabase-js";`)).toEqual(["raw-createClient"]);
    expect(kinds(`const { createClient } = require("@supabase/supabase-js");`)).toEqual(["raw-createClient"]);
    expect(kinds(`const sb = await import("@supabase/supabase-js");`)).toEqual(["raw-createClient"]);
    expect(kinds(`export { createClient } from "@supabase/supabase-js";`)).toEqual(["raw-createClient"]);
  });

  test("los tipos de supabase-js no cuentan como cliente crudo", () => {
    expect(kinds(`import type { SupabaseClient } from "@supabase/supabase-js";`)).toEqual([]);
    expect(kinds(`import { type SupabaseClient } from "@supabase/supabase-js";`)).toEqual([]);
    expect(kinds(`export type { SupabaseClient } from "@supabase/supabase-js";`)).toEqual([]);
  });

  test("la clave se detecta por process.env, destructuring o literal; los comentarios no cuentan", () => {
    expect(kinds(`const k = process.env.SUPABASE_SERVICE_ROLE_KEY;`)).toEqual(["service-key"]);
    expect(kinds(`const { SUPABASE_JWT_SECRET: s } = process.env;`)).toEqual(["jwt-secret"]);
    expect(kinds(`const n = "SUPABASE_JWT_SECRET";`)).toEqual(["jwt-secret"]);
    expect(kinds(`// usa SUPABASE_SERVICE_ROLE_KEY en otro lado\nconst a = 1;`)).toEqual([]);
  });

  test("detecta __defineGetter__ y compañía por nombre, acceso con corchetes o texto", () => {
    expect(kinds(`b.__defineGetter__("x", f);`)).toEqual(["legacy-accessor"]);
    expect(kinds(`b["__lookup" + "Setter__"]("x");`)).toEqual(["legacy-accessor"]);
    expect(kinds(`Object.prototype.__defineSetter__.call(b, "x", f);`)).toEqual(["legacy-accessor"]);
    expect(kinds(`const k = \`__lookupGetter__\`;`)).toEqual(["legacy-accessor"]);
    expect(kinds(`// __defineGetter__ en un comentario\nconst a = 1;`)).toEqual([]);
  });

  test("une plantillas con ${literal}: la clave y los módulos armados así también se detectan", () => {
    expect(kinds("const k = process.env[`SUPABASE_${\"SERVICE_ROLE\"}_KEY`];")).toEqual(["service-key"]);
    expect(kinds("const k = process.env[`SUPABASE_${\"JWT\"}_${\"SECRET\"}`];")).toEqual(["jwt-secret"]);
    expect(kinds("const m = require(`@/lib/platform/${\"db\"}`);")).toEqual(["import-platform-db"]);
    expect(kinds("const m = await import(`@/lib/${\"supabase\"}/${\"admin\"}`);")).toEqual(["import-supabase-admin"]);
    expect(kinds("import x = require(`@/lib/platform/${\"db\"}`);")).toEqual(["import-platform-db"]);
    // con una parte dinámica no se puede saber: no es un hallazgo (pero los trozos fijos sí se miran)
    expect(kinds("const m = require(`@/lib/platform/${name}`);")).toEqual([]);
    expect(kinds("const k = process.env[`SUPABASE_SERVICE_ROLE_KEY${x}`];")).toEqual(["service-key"]);
  });

  test("acepta subpaths de @supabase/supabase-js", () => {
    expect(kinds(`import { createClient } from "@supabase/supabase-js/dist/module/index";`)).toEqual(["raw-createClient"]);
    expect(kinds(`const { createClient } = require("@supabase/supabase-js/dist/main");`)).toEqual(["raw-createClient"]);
    expect(kinds(`import type { SupabaseClient } from "@supabase/supabase-js/dist/module/index";`)).toEqual([]);
    expect(kinds(`import { x } from "@supabase/supabase-jsx";`)).toEqual([]);
  });

  test("marca a un archivo de la app que importa un módulo *.test.* o testing/", () => {
    expect(kinds(`import { fake } from "./otro.test";`, "src/lib/x/y.ts")).toEqual(["import-test-module"]);
    expect(kinds(`import { fake } from "@/lib/tenant/testing/fake-rest";`, "src/lib/x/y.ts")).toEqual(["import-test-module"]);
    expect(kinds(`import { fake } from "../tenant/testing";`, "src/lib/x/y.ts")).toEqual(["import-test-module"]);
    expect(kinds(`const m = await import("./y.test.ts");`, "src/lib/x/z.ts")).toEqual(["import-test-module"]);
    expect(kinds(`import { a } from "./testing-utils";`, "src/lib/x/y.ts")).toEqual([]);
    // la infraestructura de tests (testing/) puede importar otros módulos de test
    expect(kinds(`import { a } from "./fake-rest";`, "src/lib/tenant/testing/instrumented.ts")).toEqual([]);
    expect(kinds(`import { a } from "../testing/fake-rest";`, "src/lib/tenant/testing/instrumented.ts")).toEqual([]);
  });

  test("tipos de import: typeof import(), import type * as", () => {
    expect(kinds(`type A = typeof import("@/lib/supabase/admin");`)).toEqual(["import-supabase-admin"]);
    expect(kinds(`type A = import("@/lib/platform/db").X;`)).toEqual(["import-platform-db"]);
    expect(kinds(`import type * as sb from "@supabase/supabase-js";`)).toEqual([]);
    expect(kinds(`import * as sb from "@supabase/supabase-js";`)).toEqual(["raw-createClient"]);
  });

  test("el escáner ya no se excluye: se escanea a sí mismo y solo omite su chequeo de nombres de secretos", () => {
    expect(usage.some((u) => u.file === "src/lib/platform/ast-scan.ts")).toBe(false); // no usa nada: limpio
    const self = "src/lib/platform/ast-scan.ts";
    expect(scanSource(self, `const n = "SUPABASE_SERVICE_ROLE_KEY"; b.__defineGetter__("x", f);`)).toEqual([]);
    // pero un import prohibido o un createClient dentro del escáner sí se marcan
    expect(scanSource(self, `import { createClient } from "@supabase/supabase-js";`).map((u) => u.kind)).toEqual(["raw-createClient"]);
    expect(scanSource(self, `import { createPlatformClient } from "./db";`).map((u) => u.kind)).toEqual(["import-platform-db"]);
    // y otro archivo con los mismos nombres sí se marca
    expect(scanSource("src/lib/platform/otro.ts", `const n = "SUPABASE_SERVICE_ROLE_KEY";`).map((u) => u.kind)).toEqual(["service-key"]);
  });

  test("devuelve un registro por archivo y tipo, aunque haya varios usos", () => {
    const code = `const a = process.env.SUPABASE_SERVICE_ROLE_KEY; const b = "SUPABASE_SERVICE_ROLE_KEY";`;
    expect(kinds(code)).toEqual(["service-key"]);
  });
});
