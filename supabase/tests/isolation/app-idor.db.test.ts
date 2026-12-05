import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { importedNames, inventoryProblems, isMigratedFile, listAppEntrypoints, reasonProblems, type AppEntrypoint } from "./app-inventory";
import { createHarness, expectAnyDenial, HOSTILE_MODES, isDenied, type Harness } from "./app-harness";
import { cleanupTenants, seedTenants, type Seeded } from "./fixtures";
import { cleanupIdorFixtures, IDOR_ALLOWED_TASKS, IDOR_CASES, IDOR_CURRENT_TASK, IDOR_PENDING, ROLE_DENIAL_CASES, seedPublicFixtures } from "./idor-cases";

// Task 10 de la Fase 3 (spec §12.5): IDOR de TODA la app con inventario generado. El inventario de Server Actions
// y route handlers sale del árbol de src/ leído con el parser de TypeScript (nunca a mano): una action o ruta nueva
// sin caso en IDOR_CASES ni pendiente en IDOR_PENDING hace fallar este archivo. Los casos corren contra la base
// local real con la sesión real de GoTrue y los headers firmados del proxy (solo se simulan next/headers y
// next/cache, que no existen fuera de un request de Next).

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("./app-harness")).nextHeadersMock);
vi.mock("next/cache", async () => (await import("./app-harness")).nextCacheMock);
// La propiedad de los ids de Meta se prueba en integrations-save/verify-meta.test; acá solo importa el aislamiento por ONG (sin llamar a Graph).
vi.mock("@/lib/integrations/verify-meta", async (orig) => ({ ...(await orig<object>()), verifyMetaOwnership: async () => ({ ok: true }) }));
vi.mock("next/server", async (orig) => (await import("./app-harness")).nextServerMock(await orig<object>()));

const T = 240_000;

describe("inventario de entrypoints (parser de TypeScript sobre src/)", () => {
  const entrypoints = listAppEntrypoints();
  const problems = () => inventoryProblems(entrypoints, IDOR_CASES, IDOR_PENDING, IDOR_CURRENT_TASK, IDOR_ALLOWED_TASKS);

  test("encuentra las actions, las inline de páginas y los route handlers conocidos", () => {
    const ids = entrypoints.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("src/app/admin/ajustes/roles/actions.ts#updateUserDetails");
    expect(ids).toContain("src/app/(public)/actions.ts#submitLead");
    expect(ids).toContain("src/app/admin/dispensario/[id]/ticket/route.ts#GET");
    expect(ids).toContain("src/app/api/webhooks/meta/route.ts#POST");
    expect(ids).toContain("src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage.onRemoveTimeOff");
    // los módulos que solo mencionan "use server" en un comentario no son actions
    expect(ids.some((id) => id.startsWith("src/lib/turnos/public-booking.ts#"))).toBe(false);
    expect(entrypoints.filter((e) => e.kind === "route").length).toBeGreaterThanOrEqual(8);
    expect(entrypoints.filter((e) => e.kind === "action").length).toBeGreaterThanOrEqual(100);
  });

  test("todo entrypoint tiene caso o está pendiente con tarea", () => {
    expect(problems().missing).toEqual([]);
  });

  test("no hay casos ni pendientes de entrypoints que ya no existen", () => {
    expect(problems().stale).toEqual([]);
  });

  test("ningún entrypoint está a la vez en IDOR_CASES y en IDOR_PENDING", () => {
    expect(problems().duplicated).toEqual([]);
  });

  test("cada pendiente es de una tarea del plan que todavía no cerró (Task 24 deja IDOR_PENDING vacío)", () => {
    expect(problems().badTask).toEqual([]);
    expect(problems().overdue).toEqual([]);
    // por contenido: un pendiente de una tarea de migración cuyo archivo ya migró tiene que tener su caso
    expect(problems().migratedNoCase).toEqual([]);
    if (IDOR_CURRENT_TASK >= 24) expect(IDOR_PENDING).toEqual({});
  });

  test("los casos public/platform/fixed-tenant traen su justificación", () => {
    expect(problems().noReason).toEqual([]);
  });

  test("cada caso `platform` apunta a platform-roles.db.test.ts y esa prueba ejecuta la acción de verdad", () => {
    const roles = fs.readFileSync(path.join(__dirname, "platform-roles.db.test.ts"), "utf8");
    const bad: string[] = [];
    for (const [id, c] of Object.entries(IDOR_CASES)) {
      if (c.kind !== "platform") continue;
      const action = id.split("#")[1];
      if (!c.reason.includes("platform-roles.db.test.ts")) bad.push(`${id}: la razón no cita platform-roles.db.test.ts`);
      if (!roles.includes(`${action}`)) bad.push(`${id}: platform-roles.db.test.ts no ejecuta ${action}`);
    }
    expect(bad).toEqual([]);
  });

  test("un `public` no importa guardas de sesión y la razón de public/webhook/cron nombra el mecanismo de protección (≥ 40 caracteres)", () => {
    const r = reasonProblems(entrypoints, IDOR_CASES);
    expect(r.publicWithSession).toEqual([]);
    expect(r.weakReason).toEqual([]);
    // los entrypoints sin sesión de hoy están clasificados (no pasa por no tener ninguno)
    expect(entrypoints.filter((e) => /^src\/app\/api\/(?:webhooks|cron)\//.test(e.file)).length).toBeGreaterThanOrEqual(5);
  });

  test("Task 24: IDOR_PENDING quedó vacío y ninguna tarea está exenta de la guardia por contenido", () => {
    expect(IDOR_CURRENT_TASK).toBe(24);
    expect(IDOR_PENDING).toEqual({});
  });
});

describe("el inventario muerde (mutaciones sobre un árbol de prueba)", () => {
  let root: string;
  const write = (rel: string, text: string) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  };

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "idor-inv-"));
    write(
      "src/app/x/actions.ts",
      `"use server";
       import { z } from "zod";
       export type Algo = { a: string };
       export interface Otro { b: number }
       export async function crear(id: string) { return id; }
       export const borrar = async (id: string) => id;
       async function interna() {}
       export { interna as renombrada };
       export default async function principal() {}`,
    );
    write("src/app/x/comentario.ts", `// "use server" en un comentario no cuenta\nexport async function noEsAction() {}`);
    write("src/lib/plano.ts", `"use strict";\nexport async function tampoco() {}`);
    write(
      "src/app/api/y/route.ts",
      `export const dynamic = "force-dynamic";
       export async function GET() { return new Response(); }
       export const POST = async () => new Response();
       async function h() { return new Response(); }
       export { h as DELETE };
       export function helper() {}`,
    );
    write(
      "src/app/z/page.tsx",
      `export default async function Pagina() {
         async function guardar(v: string) { "use server"; return v; }
         const quitar = async (id: string) => { "use server"; return id; };
         return null;
       }`,
    );
    write("src/app/z/actions.test.ts", `"use server";\nexport async function deTest() {}`);
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  test("lee exports de 'use server', métodos de route.ts y actions inline; ignora tipos, comentarios y tests", () => {
    const got = listAppEntrypoints(root).map((e: AppEntrypoint) => `${e.kind}:${e.id}`);
    expect(got).toEqual(
      [
        "action:src/app/x/actions.ts#crear",
        "action:src/app/x/actions.ts#borrar",
        "action:src/app/x/actions.ts#renombrada",
        "action:src/app/x/actions.ts#default",
        "route:src/app/api/y/route.ts#GET",
        "route:src/app/api/y/route.ts#POST",
        "route:src/app/api/y/route.ts#DELETE",
        "action:src/app/z/page.tsx#Pagina.guardar",
        "action:src/app/z/page.tsx#Pagina.quitar",
      ].sort((a, b) => a.split(":")[1].localeCompare(b.split(":")[1])),
    );
  });

  test("`export * from` en un archivo 'use server' no se puede inventariar: lanza (falla cerrado)", () => {
    write("src/app/w/actions.ts", `"use server";\nexport * from "./otras";`);
    try {
      expect(() => listAppEntrypoints(root)).toThrow(/export \*/);
    } finally {
      fs.rmSync(path.join(root, "src/app/w"), { recursive: true, force: true });
    }
  });

  test("una action nueva sin clasificar rompe la guardia", () => {
    const nueva: AppEntrypoint = { id: "src/app/admin/nueva/actions.ts#hackear", file: "src/app/admin/nueva/actions.ts", exportName: "hackear", kind: "action" };
    const p = inventoryProblems([...listAppEntrypoints(), nueva], IDOR_CASES, IDOR_PENDING, IDOR_CURRENT_TASK, IDOR_ALLOWED_TASKS);
    expect(p.missing).toEqual([nueva.id]);
  });

  test("borrar un entrypoint deja su entrada obsoleta y rompe la guardia", () => {
    const all = listAppEntrypoints();
    const gone = all.find((e) => e.id in IDOR_CASES)!;
    const p = inventoryProblems(all.filter((e) => e !== gone), IDOR_CASES, IDOR_PENDING, IDOR_CURRENT_TASK, IDOR_ALLOWED_TASKS);
    expect(p.stale).toEqual([gone.id]);
  });

  test("un pendiente (de cualquier tarea, también la 24) cuyo archivo ya usa getTenantDb o dejó de importar el cliente de plataforma exige su caso", () => {
    write("src/app/m/actions.ts", `"use server";\nimport { getTenantDb } from "@/lib/tenant/db";\nexport async function listar() { return getTenantDb("x"); }`);
    write("src/app/m/viejo.ts", `"use server";\nimport { createPlatformClient } from "@/lib/platform/db";\nexport async function viejo() { return createPlatformClient(); }`);
    write("src/app/m/limpio.ts", `"use server";\nexport async function limpio() { return 1; }`);
    const eps = listAppEntrypoints(root).filter((e) => e.file.startsWith("src/app/m/"));
    const migrated = (f: string) => isMigratedFile(f, root);
    const id = (n: string) => eps.find((e) => e.exportName === n)!.id;
    for (const task of [16, 24]) {
      const pend = { [id("listar")]: task, [id("viejo")]: task, [id("limpio")]: task };
      expect(inventoryProblems(eps, {}, pend, 15, IDOR_ALLOWED_TASKS, migrated).migratedNoCase.sort(), `tarea ${task}`).toEqual([id("limpio"), id("listar")].sort());
    }
    // con su caso ya no se marca
    const caso = { [id("listar")]: { kind: "public", reason: "x".repeat(20) }, [id("limpio")]: { kind: "public", reason: "x".repeat(20) } };
    expect(inventoryProblems(eps, caso, { [id("viejo")]: 24 }, 15, IDOR_ALLOWED_TASKS, migrated).migratedNoCase).toEqual([]);
    fs.rmSync(path.join(root, "src/app/m"), { recursive: true, force: true });
  });

  test("reasonProblems: razón corta o sin mecanismo, y `public` que importa guardas de sesión, rompen la guardia", () => {
    const ep = (file: string, name: string): AppEntrypoint => ({ id: `${file}#${name}`, file, exportName: name, kind: "route" });
    const pub = ep("src/app/api/p/route.ts", "GET");
    const hook = ep("src/app/api/webhooks/x/route.ts", "POST");
    const cron = ep("src/app/api/cron/y/route.ts", "GET");
    const good = "verifica la firma HMAC del cuerpo con el secreto del proveedor antes de leer nada";
    const none = () => [] as string[];
    const bad = (cases: Record<string, { kind: string; reason?: string }>, imports: (f: string) => string[] = none) => reasonProblems([pub, hook, cron], cases, imports);
    expect(bad({ [pub.id]: { kind: "public", reason: good }, [hook.id]: { kind: "fixed-tenant", reason: good }, [cron.id]: { kind: "fixed-tenant", reason: good } })).toEqual({ publicWithSession: [], weakReason: [] });
    // corta (< 40)
    expect(bad({ [pub.id]: { kind: "public", reason: "firma de Meta" } }).weakReason).toEqual([pub.id]);
    // larga pero sin ningún mecanismo de protección
    const vaga = "es una ruta pública que no hace nada importante para nadie ni para ninguna organización";
    expect(vaga.length).toBeGreaterThanOrEqual(40);
    expect(bad({ [hook.id]: { kind: "fixed-tenant", reason: vaga } }).weakReason).toEqual([hook.id]);
    expect(bad({ [cron.id]: { kind: "fixed-tenant", reason: vaga } }).weakReason).toEqual([cron.id]);
    // un caso real (by-id / no-id) no necesita razón
    expect(bad({ [hook.id]: { kind: "no-id" } }).weakReason).toEqual([]);
    // public + guarda de sesión importada
    expect(bad({ [pub.id]: { kind: "public", reason: good } }, (f) => (f === pub.file ? ["NextResponse", "requirePermission"] : [])).publicWithSession).toEqual([pub.id]);
    for (const g of ["requireUser", "requireStaff"]) expect(bad({ [pub.id]: { kind: "public", reason: good } }, () => [g]).publicWithSession).toEqual([pub.id]);
  });

  test("importedNames lee imports con alias, default, namespace y reexports (parser, no regex)", () => {
    write("src/app/n/route.ts", `import a, { requireUser as ru, type T } from "@/lib/auth/roles";\nimport * as ns from "x";\nexport { requireStaff as rs } from "y";\n// import { requirePermission } from "z";`);
    try {
      expect(importedNames("src/app/n/route.ts", root).sort()).toEqual(["T", "a", "ns", "requireStaff", "requireUser"].sort());
    } finally {
      fs.rmSync(path.join(root, "src/app/n"), { recursive: true, force: true });
    }
  });

  test("route.tsx también es un route handler", () => {
    write("src/app/api/tsx/route.tsx", `export async function GET() { return new Response(); }`);
    try {
      expect(listAppEntrypoints(root).map((e) => e.id)).toContain("src/app/api/tsx/route.tsx#GET");
    } finally {
      fs.rmSync(path.join(root, "src/app/api/tsx"), { recursive: true, force: true });
    }
  });

  test("un pendiente de una tarea ya cerrada, o de una tarea que no existe, rompe la guardia", () => {
    const [first] = Object.keys(IDOR_CASES); // IDOR_PENDING está vacío: el id solo importa como entrypoint existente
    const all = listAppEntrypoints();
    // la Task 11 no tiene entrypoints propios: si cierra con uno asignado, solo ese queda vencido
    const vencido = inventoryProblems(all, IDOR_CASES, { ...IDOR_PENDING, [first]: 11 }, 11, IDOR_ALLOWED_TASKS);
    expect(vencido.overdue).toEqual([first]);
    const inventado = inventoryProblems(all, IDOR_CASES, { ...IDOR_PENDING, [first]: 99 }, IDOR_CURRENT_TASK, IDOR_ALLOWED_TASKS);
    expect(inventado.badTask).toEqual([first]);
  });
});

describe("IDOR contra la base local (sesión real: Presidente de A)", () => {
  let seeded: Seeded;
  let h: Harness;

  beforeAll(async () => {
    seeded = await seedTenants();
    h = await createHarness(seeded, { tenant: "A", role: "presidente" });
    // organización y borrador con link de firma de A y B: antes de las huellas, así nada del caso las mueve
    await seedPublicFixtures(h);
  }, T);

  afterAll(async () => {
    if (h) await cleanupIdorFixtures(h);
    await h?.close();
    await cleanupTenants();
  }, T);

  test("arnés: en modo normal la sesión es la de A y getTenant() devuelve A", async () => {
    const { requireUser } = await import("@/lib/auth/roles");
    const { getTenant } = await import("@/lib/tenant/current");
    const out = await h.invoke(async () => ({ user: await requireUser(), tenant: await getTenant() }));
    expect(out).toMatchObject({ kind: "value", value: { user: { id: h.userId, tenantId: h.tenantId }, tenant: { id: h.tenantId } } });
  });

  test("arnés: headers x-forwarded-host/forwarded y cookies tenant_id de B se ignoran (sigue siendo A)", async () => {
    const { requireUser } = await import("@/lib/auth/roles");
    const out = await h.withRequest("spoof-client", () => h.invoke(() => requireUser()));
    expect(out).toMatchObject({ kind: "value", value: { tenantId: h.tenantId } });
  });

  test.each(HOSTILE_MODES)("arnés: modo %s → requireUser deniega", async (mode) => {
    const { requireUser } = await import("@/lib/auth/roles");
    const out = await h.withRequest(mode, () => h.invoke(() => requireUser()));
    expect(isDenied(out), JSON.stringify(out)).toBe(true);
  });

  test("arnés: la huella de B es estable sin cambios y cambia con una fila de B o la contraseña de un usuario de B", async () => {
    const before = await h.fingerprint("B");
    expect(await h.fingerprint("B")).toBe(before);
    // doctors tiene trigger de updated_at: la huella no vuelve atrás, por eso este cambio va al final de la lista
    const victim = seeded.users["B:tesoreria"].id;
    const { rows } = await h.db.query("select encrypted_password from auth.users where id = $1", [victim]);
    await h.db.query("update auth.users set encrypted_password = 'x' where id = $1", [victim]);
    try {
      expect(await h.fingerprint("B")).not.toBe(before);
    } finally {
      await h.db.query("update auth.users set encrypted_password = $2 where id = $1", [victim, rows[0].encrypted_password]);
    }
    const mid = await h.fingerprint("B");
    await h.db.query("update public.doctors set full_name = full_name || ' x' where tenant_id = $1", [h.tenantIdOf("B")]);
    expect(await h.fingerprint("B")).not.toBe(mid);
  });

  for (const [id, c] of Object.entries(IDOR_CASES)) {
    if (c.kind === "by-id") {
      test(`${id}: sesión de A + ids de B, C y _platform → denegado y B/C/_platform intactos`, async () => {
        const before = await h.foreignFingerprint();
        const ids = c.foreignIds(seeded, h);
        expect(ids.length).toBeGreaterThan(0);
        for (const fid of ids) c.expectDenied(await h.invoke(() => c.run(h, fid)));
        expect(await h.foreignFingerprint()).toEqual(before);
      }, T);

      test(`${id}: headers x-tenant-*/forwarded y cookies de B + tenant_id en el cuerpo → ignorados`, async () => {
        const before = await h.foreignFingerprint();
        for (const fid of c.foreignIds(seeded, h)) c.expectDenied(await h.withRequest("spoof-client", () => h.invoke(() => c.run(h, fid))));
        expect(await h.foreignFingerprint()).toEqual(before);
      }, T);

      test.each(HOSTILE_MODES)(`${id}: modo hostil %s → denegado y B/C/_platform intactos`, async (mode) => {
        const before = await h.foreignFingerprint();
        for (const fid of c.foreignIds(seeded, h)) {
          const out = await h.withRequest(mode, () => h.invoke(() => c.run(h, fid)));
          expect(isDenied(out), `${fid}: ${JSON.stringify(out)}`).toBe(true);
        }
        expect(await h.foreignFingerprint()).toEqual(before);
      }, T);
    } else if (c.kind === "no-id") {
      test(`${id}: sin id → actúa solo sobre A y B/C/_platform intactos`, async () => {
        const before = await h.foreignFingerprint();
        await h.invoke(() => c.run(h));
        await c.assertScopedToA(h);
        expect(await h.foreignFingerprint()).toEqual(before);
      }, T);

      test(`${id}: headers x-tenant-*/forwarded y cookies de B → ignorados`, async () => {
        const before = await h.foreignFingerprint();
        await h.withRequest("spoof-client", () => h.invoke(() => c.run(h)));
        await c.assertScopedToA(h);
        expect(await h.foreignFingerprint()).toEqual(before);
      }, T);
    } else if (c.kind === "fixed-tenant") {
      test(`${id}: tenant fijo documentado (${c.reason})`, async () => {
        const before = await h.foreignFingerprint();
        await c.assert(h);
        expect(await h.foreignFingerprint()).toEqual(before);
      }, T);
    }
  }
});

// Task 1 de la F4 (0043): dispensario, finanzas, expedientes, bandeja y conversión van por getTenantDb, y tenant_service
// no mira el rol. El permiso que antes también frenaba la RLS (can_front_office, can_finance, alcance del médico) ahora
// lo frena solo el código: con cada rol, todo caso que la matriz de permissions.ts le niega tiene que rechazar sobre
// filas de A, y la huella de A no cambia. Corre en el plan del entorno (TENANT_DB_MODE=filter → plan B).
describe("roles distintos de Presidente: el permiso lo frena el código, no la RLS", () => {
  let seeded: Seeded;

  beforeAll(async () => {
    seeded = await seedTenants();
  }, T);
  afterAll(async () => {
    await cleanupTenants();
  }, T);

  describe.each(["tesoreria", "medico", "administracion"] as const)("rol %s de A", (role) => {
    let h: Harness;
    /** Expediente de A asignado a la ficha del médico (solo para el rol médico). */
    let ownCaseId = "";

    beforeAll(async () => {
      h = await createHarness(seeded, { tenant: "A", role });
      // el médico tiene ficha (el médico sembrado de A); el expediente sembrado de A no es suyo (doctor_id nulo)
      if (role === "medico") {
        await h.db.query("update public.profiles set doctor_id = $1 where id = $2", [seeded.rowIds.A.doctors, h.userId]);
        // un expediente que SÍ es suyo (contacto propio: hay un solo expediente activo por contacto)
        const c = await h.db.query("insert into public.contacts (tenant_id, display_name) values ($1, 'Paciente del médico') returning id", [h.tenantId]);
        const k = await h.db.query("insert into public.reprocann_cases (tenant_id, contact_id, doctor_id) values ($1, $2, $3) returning id", [h.tenantId, c.rows[0].id, seeded.rowIds.A.doctors]);
        ownCaseId = String(k.rows[0].id);
      }
    }, T);
    afterAll(async () => {
      if (role === "medico") await h?.db.query("update public.profiles set doctor_id = null where id = $1", [h.userId]);
      await h?.close();
    }, T);

    const denied = ROLE_DENIAL_CASES.filter((c) => c.deniedTo(role));

    test("hay casos para este rol y un control positivo (una lectura permitida sí devuelve datos)", async () => {
      expect(denied.length).toBeGreaterThan(0);
      const allowed: Record<typeof role, () => Promise<unknown>> = {
        tesoreria: async () => (await import("@/app/admin/finanzas/actions")).listAccounts(),
        medico: async () => (await import("@/app/admin/expedientes/actions")).listCases(),
        administracion: async () => (await import("@/app/admin/dispensario/actions")).listStrainOptions(),
      };
      const out = await h.invoke(allowed[role]);
      expect(out.kind, JSON.stringify(out)).toBe("value");
      expect(isDenied(out)).toBe(false);
      expect(Array.isArray((out as { value: unknown }).value)).toBe(true);
      if (role === "medico") {
        // ve el suyo y no el expediente sembrado de A, que no tiene médico asignado
        const ids = ((out as { value: { id: string }[] }).value).map((c) => c.id);
        expect(ids).toContain(ownCaseId);
        expect(ids).not.toContain(seeded.rowIds.A.reprocann_cases);
      }
    }, T);

    test.each(denied.map((c) => [c.id, c] as const))("%s → rechazado y la fila de A intacta", async (_id, c) => {
      const before = await h.fingerprint("A");
      const out = await h.invoke(() => c.run(h));
      (c.expectDenied ?? expectAnyDenial)(out);
      expect(await h.fingerprint("A")).toBe(before);
    }, T);
  });
});

// Task 9 de la F4: Ajustes → Marca con la sesión del Presidente de una ONG SUSPENDIDA (C): denegado, sin escribir
// en la base ni en Storage. (Rol distinto de Presidente: ROLE_DENIAL_CASES. Ids ajenos: IDOR_CASES.)
describe("Ajustes → Marca en una ONG suspendida", () => {
  let seeded: Seeded;
  let h: Harness;
  beforeAll(async () => {
    seeded = await seedTenants();
    h = await createHarness(seeded, { tenant: "C", role: "presidente" });
  }, T);
  afterAll(async () => {
    await h?.close();
    await cleanupTenants();
  }, T);

  test.each(["saveBranding", "uploadBrandLogo", "removeBrandLogo"] as const)("%s → denegado y C intacta", async (name) => {
    const m = await import("@/app/admin/ajustes/marca/actions");
    const png = new Uint8Array(128);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 64, 0, 0, 0, 64]);
    const form = new FormData();
    form.set("file", new File([png], "logo.png", { type: "image/png" }));
    const { derivePalette } = await import("@/lib/brand/palette");
    const calls = {
      saveBranding: () => m.saveBranding({ displayName: "Pisada", tagline: null, palette: derivePalette("#336699") }),
      uploadBrandLogo: () => m.uploadBrandLogo("mark", form),
      removeBrandLogo: () => m.removeBrandLogo("mark"),
    };
    const before = { c: await h.fingerprint("C"), others: await h.foreignFingerprint() };
    const out = await h.invoke(calls[name]);
    expect(isDenied(out), JSON.stringify(out)).toBe(true);
    expect(await h.fingerprint("C")).toBe(before.c);
    expect(await h.foreignFingerprint()).toEqual(before.others);
  }, T);
});

// Task 10 de la F5: Ajustes → Integraciones con la sesión del Presidente de una ONG SUSPENDIDA (C): denegado, sin
// escribir en tenant_integrations. (Rol distinto de Presidente: ROLE_DENIAL_CASES.)
describe("Ajustes → Integraciones en una ONG suspendida", () => {
  let seeded: Seeded;
  let h: Harness;
  beforeAll(async () => {
    seeded = await seedTenants();
    h = await createHarness(seeded, { tenant: "C", role: "presidente" });
  }, T);
  afterAll(async () => {
    await h?.close();
    await cleanupTenants();
  }, T);

  test.each(["saveMetaIntegration", "disconnectMeta", "rotateMetaWebhookKey"] as const)("%s → denegado y C intacta", async (name) => {
    process.env.INTEGRATIONS_KEK_1 ??= Buffer.alloc(32, 7).toString("base64");
    process.env.INTEGRATIONS_KEK_CURRENT ??= "1";
    const m = await import("@/app/admin/ajustes/integraciones/actions");
    const calls = {
      saveMetaIntegration: () => m.saveMetaIntegration({ appSecret: "idor-app-secret-0001", verifyToken: "idor-verify-token", graphToken: "idor-graph-token-0001" }),
      disconnectMeta: () => m.disconnectMeta(),
      rotateMetaWebhookKey: () => m.rotateMetaWebhookKey(),
    };
    const before = { c: await h.fingerprint("C"), others: await h.foreignFingerprint() };
    const out = await h.invoke(calls[name]);
    expect(isDenied(out), JSON.stringify(out)).toBe(true);
    expect(await h.fingerprint("C")).toBe(before.c);
    expect(await h.foreignFingerprint()).toEqual(before.others);
  }, T);
});
