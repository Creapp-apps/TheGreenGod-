import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
// Cupos: por defecto hay lugar; los tests de cupo lo hacen lanzar QuotaError.
const quota = vi.hoisted(() => ({ block: false }));
vi.mock("@/lib/usage/quotas", async (orig) => {
  const actual = await orig<typeof import("@/lib/usage/quotas")>();
  return {
    ...actual,
    assertQuota: async (_t: string, kind: "staff" | "members" | "storage") => {
      if (quota.block) throw new actual.QuotaError(kind);
    },
  };
});

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const results = vi.hoisted(() => ({} as Record<string, { data?: unknown; error?: { code?: string; message: string } | null }>));

vi.mock("@/lib/auth/roles", () => ({ requirePermission: async () => ({ id: "u1", tenantId: "00000000-0000-4000-8000-0000000000aa" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// la conversión lee y escribe por getTenantDb con la ONG de la sesión (0043)
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: () => ({
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const settle = () => {
        const r = results[`${table}.${call.op}`] ?? {};
        return { data: r.data ?? null, error: r.error ?? null };
      };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update", "delete"]) {
        b[m] = (payload?: unknown) => {
          if (m !== "select" || call.op === "select") {
            if (m !== "select") call.op = m;
            if (m !== "select") call.payload = payload;
          }
          return b;
        };
      }
      for (const m of ["eq", "or", "limit", "order", "is"]) {
        b[m] = (...args: unknown[]) => {
          call.filters.push([m, ...args]);
          return b;
        };
      }
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(settle()).then(res, rej);
      return b;
    },
  }),
}));

import { convertLeadToMember, finalizeConversion, getConvertPrefill } from "./convert-actions";

const base = { first_name: "Ana", last_name: "Paz", dni: "30.111.222" };
const dup = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "members_dni_uidx"',
};
const ops = (table: string, op: string) =>
  calls.filter((c) => c.table === table && c.op === op);

beforeEach(() => {
  quota.block = false;
  calls.length = 0;
  for (const k of Object.keys(results)) delete results[k];
});

describe("convertLeadToMember", () => {
  test("lead inexistente", async () => {
    results["leads.select"] = { data: null };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: false, error: "lead_inexistente" });
  });

  test("convertir lead rechazado por cupo no toca el lead ni inserta el socio", async () => {
    results["leads.select"] = { data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null } };
    results["members.select"] = { data: null };
    quota.block = true;
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: false, error: "cupo_socios" });
    expect(ops("members", "insert")).toHaveLength(0);
    expect(ops("leads", "update")).toHaveLength(0);
  });

  test("ya convertido: idempotente, sin insert ni update", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "socio", converted_member_id: "M9" },
    };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: true, memberId: "M9", alreadyConverted: true });
    expect(ops("members", "insert")).toHaveLength(0);
    expect(ops("leads", "update")).toHaveLength(0);
  });

  test("crea member origin=lead y actualiza el lead", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null },
    };
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: true, memberId: "M1" });
    const ins = ops("members", "insert")[0].payload as Record<string, unknown>;
    expect(ins).toMatchObject({
      origin: "lead",
      source_lead_id: "L1",
      contact_id: "C1",
      dni: "30111222",
    });
    const upd = ops("leads", "update")[0];
    expect(upd.payload).toEqual({ status: "socio", converted_member_id: "M1" });
    expect(upd.filters).toContainEqual(["eq", "id", "L1"]);
  });

  test("tenant_id, status y source_lead_id del cuerpo no llegan al insert del socio", async () => {
    results["leads.select"] = { data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null } };
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    const spoof = { ...base, tenant_id: "00000000-0000-4000-8000-0000000000bb", status: "inactivo", source_lead_id: "OTRO" };
    expect(await convertLeadToMember("L1", spoof as never)).toEqual({ ok: true, memberId: "M1" });
    const ins = ops("members", "insert")[0].payload as Record<string, unknown>;
    expect(ins).not.toHaveProperty("tenant_id");
    expect(ins).not.toHaveProperty("status");
    expect(ins.source_lead_id).toBe("L1");
  });

  test("dni duplicado: error y lead intacto", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null },
    };
    results["members.select"] = { data: null };
    results["members.insert"] = { error: dup };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: false, error: "dni_duplicado" });
    expect(ops("leads", "update")).toHaveLength(0);
  });

  test("falla leads.update: devuelve lead_update_error con memberId", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null },
    };
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    results["leads.update"] = { error: { message: "boom" } };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: false, memberId: "M1", error: "lead_update_error" });
  });

  test("reintento: member ya creado desde este lead repara el lead", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null },
    };
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1" } };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: true, memberId: "M1", alreadyConverted: true });
    expect(ops("members", "insert")).toHaveLength(0);
    expect(ops("leads", "update")[0].payload).toEqual({
      status: "socio",
      converted_member_id: "M1",
    });
  });

  test("error en lookup de member: member_error", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null },
    };
    results["members.select"] = { error: { message: "net" } };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: false, error: "member_error" });
    expect(ops("members", "insert")).toHaveLength(0);
  });

  test("contacto ya socio", async () => {
    results["leads.select"] = {
      data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null },
    };
    results["members.select"] = { data: { id: "M7", source_lead_id: "L2" } };
    const r = await convertLeadToMember("L1", base);
    expect(r).toEqual({ ok: false, error: "ya_socio" });
    expect(ops("members", "insert")).toHaveLength(0);
  });
});

describe("convertLeadToMember → incorporación", () => {
  const plan = {
    value: { alta_monto: 40000, expensa_monto: 60000, expensa_periodo: "mensual", alta_descontable: true },
  };
  const leadNuevo = { data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null } };

  test("con tarjeta en el tablero la cierra como «activa», la vincula al socio y le pone la cuota del plan", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_revision_medica" } };
    results["business_settings.select"] = { data: plan };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M1" });

    const onb = ops("member_onboarding", "update")[0];
    expect(onb.payload).toMatchObject({ step: "activa", member_id: "M1", due_at: null });
    expect(onb.filters).toContainEqual(["eq", "lead_id", "L1"]);
    expect(onb.filters).toContainEqual(["eq", "step", "en_revision_medica"]);

    const mem = ops("members", "update")[0];
    expect(mem.payload).toEqual({ fee_amount: 60000, fee_period: "mensual" });
    expect(mem.filters).toContainEqual(["eq", "id", "M1"]);
  });

  test("sin tarjeta para ese lead (nunca se envió a incorporaciones) el socio queda como siempre", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    results["member_onboarding.select"] = { data: null };
    results["business_settings.select"] = { data: plan };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M1" });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
    expect(ops("members", "update")).toHaveLength(0);
  });

  test("con el plan sin configurar cierra la tarjeta pero no toca la cuota del socio", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    results["business_settings.select"] = { data: null };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M1" });
    expect(ops("member_onboarding", "update")[0].payload).toMatchObject({ step: "activa", member_id: "M1" });
    expect(ops("members", "update")).toHaveLength(0);
  });

  test("ya convertido antes: cierra la tarjeta sin tocar el lead ni crear otro socio", async () => {
    results["leads.select"] = { data: { id: "L1", contact_id: "C1", status: "socio", converted_member_id: "M9" } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_revision_medica" } };
    results["business_settings.select"] = { data: plan };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M9", alreadyConverted: true });
    expect(ops("members", "insert")).toHaveLength(0);
    expect(ops("leads", "update")).toHaveLength(0);
    expect(ops("member_onboarding", "update")[0].payload).toMatchObject({ step: "activa", member_id: "M9" });
  });

  test("una tarjeta ya cerrada (activa o descartada) no se vuelve a escribir", async () => {
    results["leads.select"] = { data: { id: "L1", contact_id: "C1", status: "socio", converted_member_id: "M9" } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "activa" } };
    results["business_settings.select"] = { data: plan };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M9", alreadyConverted: true });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
    expect(ops("members", "update")).toHaveLength(0);
  });

  test("si falla el update de la tarjeta la conversión sigue ok con el socio creado", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    results["member_onboarding.update"] = { error: { message: "boom" } };
    results["business_settings.select"] = { data: plan };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M1" });
  });

  test("self-healing: el member ya creado desde este lead también cierra la tarjeta", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1" } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    results["business_settings.select"] = { data: plan };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: true, memberId: "M1", alreadyConverted: true });
    expect(ops("member_onboarding", "update")[0].payload).toMatchObject({ step: "activa", member_id: "M1" });
  });
});

describe("getConvertPrefill", () => {
  test("lee contacto del lead", async () => {
    results["leads.select"] = {
      data: {
        contact_id: "C1",
        notes: "DNI: 30111222",
        contact: { display_name: "Ana", phone: "1", email: "a@b.c" },
      },
    };
    expect(await getConvertPrefill("L1")).toEqual({
      display_name: "Ana",
      phone: "1",
      email: "a@b.c",
      contact_id: "C1",
      dni: "30111222",
      birth_date: null,
      address: null,
      province: null,
      legajo: {},
      docs: [],
    });
  });

  test("el domicilio de la solicitud llega partido en calle y número al legajo", async () => {
    results["leads.select"] = {
      data: {
        contact_id: "C1", notes: null, contact: { display_name: "Rocio", phone: null, email: null },
        domicilio: "Gregorio araoz de Lamadrid 410", localidad: "La boca", provincia: "Caba", dni: "36702234",
      },
    };
    const r = await getConvertPrefill("L1");
    expect(r.address).toBe("Gregorio araoz de Lamadrid 410");
    expect(r.legajo).toMatchObject({ calle: "Gregorio araoz de Lamadrid", altura: "410", localidad: "La boca" });
  });

  test("un domicilio que no se entiende no inventa calle ni número", async () => {
    results["leads.select"] = { data: { contact_id: "C1", notes: null, contact: null, domicilio: "Barrio Norte, manzana 4 casa 2" } };
    const r = await getConvertPrefill("L1");
    expect(r.legajo.calle).toBeUndefined();
    expect(r.legajo.altura).toBeUndefined();
  });
});

describe("convertLeadToMember stage «legajo»", () => {
  const leadNuevo = { data: { id: "L1", contact_id: "C1", status: "nuevo", converted_member_id: null } };

  test("inserta el socio como en_legajo sin tocar el lead ni cerrar la tarjeta", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    expect(await convertLeadToMember("L1", base, "legajo")).toEqual({ ok: true, memberId: "M1" });
    expect(ops("members", "insert")[0].payload).toMatchObject({ status: "en_legajo", origin: "lead", source_lead_id: "L1" });
    expect(ops("leads", "update")).toHaveLength(0);
    const onb = ops("member_onboarding", "update");
    expect(onb).toHaveLength(1);
    expect(onb[0].payload).toEqual({ member_id: "M1" });
  });

  test("no consume cupo de socios", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "M1" } };
    quota.block = true;
    expect(await convertLeadToMember("L1", base, "legajo")).toEqual({ ok: true, memberId: "M1" });
  });

  test("reintento con socio ya creado desde este lead: lo reabre, vuelve a vincular la tarjeta y no cura el lead", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1", status: "en_legajo" } };
    expect(await convertLeadToMember("L1", base, "legajo")).toEqual({ ok: true, memberId: "M1", alreadyConverted: true });
    expect(ops("members", "insert")).toHaveLength(0);
    expect(ops("leads", "update")).toHaveLength(0);
    expect(ops("member_onboarding", "update")[0].payload).toEqual({ member_id: "M1" });
  });

  test("el alta directa («Convertir a socio» sin tarjeta) no da por socia a quien tiene el legajo en armado", async () => {
    results["leads.select"] = leadNuevo;
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1", status: "en_legajo" } };
    expect(await convertLeadToMember("L1", base)).toEqual({ ok: false, error: "legajo_en_curso" });
    expect(ops("leads", "update")).toHaveLength(0);
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });
});

describe("finalizeConversion", () => {
  test("rechazado por cupo: no activa al socio", async () => {
    quota.block = true;
    expect(await finalizeConversion("L1", "M1")).toEqual({ ok: false, error: "cupo_socios" });
    expect(ops("members", "update")).toHaveLength(0);
  });

  test("pasa el socio a activo, el lead a socio y cierra la tarjeta", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    expect(await finalizeConversion("L1", "M1")).toEqual({ ok: true });
    expect(ops("members", "update")[0].payload).toEqual({ status: "activo" });
    expect(ops("leads", "update")[0].payload).toEqual({ status: "socio", converted_member_id: "M1" });
    expect(ops("member_onboarding", "update").some((c) => (c.payload as { step?: string }).step === "activa")).toBe(true);
  });

  test("error al activar el socio: no toca el lead", async () => {
    results["members.update"] = { error: { message: "boom" } };
    expect(await finalizeConversion("L1", "M1")).toEqual({ ok: false, error: "member_error" });
    expect(ops("leads", "update")).toHaveLength(0);
  });
});
