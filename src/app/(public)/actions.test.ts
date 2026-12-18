import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/incorporacion/doc-review", () => ({ reviewLeadDocuments: async () => undefined }));

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][]; cols?: unknown };
const calls = vi.hoisted(() => [] as Call[]);
const state = vi.hoisted(() => ({
  tables: {} as Record<string, { data?: unknown; count?: number }>,
  apptInsertError: null as unknown,
  insertErrorTables: [] as string[],
  genArgs: [] as unknown[],
}));

function makeClient() {
  return {
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const settle = (single: boolean) => {
        if (call.op === "insert") {
          if (state.insertErrorTables.includes(table)) return { data: null, error: { code: "x" } };
          if (table === "appointments" && state.apptInsertError) {
            return { data: null, error: state.apptInsertError };
          }
          return { data: single ? { id: `${table}-new` } : null, error: null };
        }
        const t = state.tables[table] ?? {};
        return { data: t.data ?? null, count: t.count ?? 0, error: null };
      };
      const b: Record<string, unknown> = {};
      b.select = (cols?: unknown) => {
        call.cols = cols;
        return b;
      };
      b.insert = (payload?: unknown) => {
        call.op = "insert";
        call.payload = payload;
        return b;
      };
      b.update = (payload?: unknown) => {
        call.op = "update";
        call.payload = payload;
        return b;
      };
      for (const m of ["eq", "or", "not", "in", "gte", "lte", "lt", "order", "limit", "ilike"]) {
        b[m] = (...args: unknown[]) => {
          call.filters.push([m, ...args]);
          return b;
        };
      }
      b.single = async () => settle(true);
      b.maybeSingle = async () => settle(true);
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(settle(false)).then(res, rej);
      return b;
    },
  };
}

vi.mock("server-only", () => ({}));
// El consentimiento adjunto se verifica en Storage antes de enlazarlo al trámite.
vi.mock("@/lib/tenant/storage", () => ({ getTenantStorage: () => ({ stat: async () => ({ size: 1, contentType: "application/pdf" }) }) }));
// La ONG sale del Host firmado (getOngTenant) y los datos por getTenantDb: ya no hay cliente admin. Si una action
// tocara la base sin pasar por getTenantDb, el test falla (no hay otro cliente que mockear).
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));
vi.mock("next/headers", () => ({
  // Además de la IP: headers y cookies que un cliente hostil mandaría para apuntar a la ONG B.
  headers: async () =>
    new Headers({
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      "x-tenant-id": "22222222-2222-4222-8222-222222222222",
      "x-forwarded-host": "ong-b.localhost",
    }),
}));
vi.mock("@/lib/time/zone", async (orig) => ({
  ...(await orig<typeof import("@/lib/time/zone")>()),
  getClubTz: async () => "America/Argentina/Buenos_Aires",
}));
vi.mock("@/lib/turnos/slots", async (orig) => {
  const m = await orig<typeof import("@/lib/turnos/slots")>();
  return {
    ...m,
    generateSlots: (p: Parameters<typeof m.generateSlots>[0]) => {
      state.genArgs.push(p.dateRange);
      return m.generateSlots(p);
    },
  };
});

import { dateParts } from "@/lib/asociacion/declaracion-jurada";
import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import * as actions from "./actions";
import {
  getPublicAvailability,
  getPublicDoctors,
  publicBookAppointment,
  previewDeclaracion,
  submitAsociacion,
  submitLead,
} from "./actions";

const AV = [{ weekday: 1, start_time: "09:00:00", end_time: "10:00:00", slot_minutes: 20 }];
const OK_START = "2026-11-30T12:00:00.000Z"; // lunes 09:00 ART
const writes = (table?: string) =>
  calls.filter((c) => c.op === "insert" && (!table || c.table === table));

const lead = (over: Record<string, unknown> = {}) => ({
  nombre: "Ana",
  telefono: "+5491155550000",
  email: "ana@x.com",
  motivo: "otra",
  mensaje: "Quiero saber los tiempos de envío a Rosario.",
  consentimiento: true,
  ...over,
});
const INTAKE = {
  consent: true,
  values: {
    nombre: "Ana Gómez", dni: "30111222", whatsapp: "+5491155550000", sexo: "Femenino", nacimiento: "1990-05-20",
    domicilio: "Calle 123", cp: "1900", localidad: "La Plata", provincia: "Buenos Aires", email: "ana@x.com", obraSocial: "sin cobertura",
    altura: "170", peso: "70", estudios: "Grado completo", ocupacion: "Docente",
  },
};
const booking = (over: Record<string, unknown> = {}) => ({
  nombre: "Ana",
  dni: "30111222",
  codigoVinculacion: "ab12 cd34 ef567",
  telefono: "+5491155550000",
  email: "ana@x.com",
  consentimiento: true,
  doctorId: "7b0f6c7e-5a52-4a52-9a3c-1f1d3c1f2a11",
  startsAt: OK_START,
  durationMin: 20,
  intake: INTAKE,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T15:00:00Z"));
  calls.length = 0;
  resetReqCtx({ ...makeClient(), tenantId: TENANT_A, mode: "filter" } as never);
  state.genArgs = [];
  state.apptInsertError = null;
  state.insertErrorTables = [];
  state.tables = {
    doctors: { data: { id: "d1", fee_amount: 15000, active: true } },
    doctor_availability: { data: AV },
    doctor_time_off: { data: [] },
    appointments: { data: [], count: 0 },
    contacts: { data: [{ id: "c1" }] },
    public_submissions: { count: 0 },
  };
});
afterEach(() => vi.useRealTimers());

describe("submitLead", () => {
  test("honeypot relleno: ok silencioso y cero escrituras", async () => {
    const r = await submitLead(lead({ website: "http://spam" }));
    expect(r).toEqual({ ok: true });
    expect(calls).toHaveLength(0);
  });

  test("datos invalidos", async () => {
    expect(await submitLead(lead({ consentimiento: false }))).toEqual({ ok: false, error: "datos_invalidos" });
    expect(writes()).toHaveLength(0);
  });

  test("sin motivo, motivo asociarme o mensaje vacío/corto: datos_invalidos", async () => {
    for (const over of [{ motivo: undefined }, { motivo: "asociarme" }, { motivo: "socio" }, { mensaje: undefined }, { mensaje: "hola" }]) {
      expect(await submitLead(lead(over))).toEqual({ ok: false, error: "datos_invalidos" });
    }
    expect(writes()).toHaveLength(0);
  });

  test("rate limited: demasiados_intentos, sin contact/lead/consent", async () => {
    state.tables.public_submissions = { data: Array.from({ length: 99 }, () => ({ created_at: new Date().toISOString() })) };
    const r = await submitLead(lead());
    expect(r).toMatchObject({ ok: false, error: "demasiados_intentos" });
    expect((r as { retryAfter?: number }).retryAfter).toBeGreaterThan(0);
    expect(writes()).toHaveLength(0);
  });

  test("ok: crea contact + lead de consulta + consent", async () => {
    state.tables.contacts = { data: [] };
    const r = await submitLead(lead());
    expect(r.ok).toBe(true);
    expect(writes("contacts")).toHaveLength(1);
    expect(writes("leads")[0].payload).toMatchObject({ channel_source: "consulta" });
    expect(writes("consents")[0].payload).toMatchObject({ kind: "lead_web" });
    const sub = writes("public_submissions")[0].payload as Record<string, string>;
    expect(JSON.stringify(sub)).not.toContain("1155550000");
    expect(JSON.stringify(sub)).not.toContain("1.2.3.4");
  });
});

const asoc = (over: Record<string, unknown> = {}) => ({
  nombre: "Ana",
  apellido: "García",
  edad: "34",
  telefono: "+5491155550000",
  email: "ana@x.com",
  dni: "30111222",
  codigo_vinculacion: "geQaSJR596596",
  domicilio: "Av. Siempreviva 742",
  localidad: "Olivos",
  provincia: "Buenos Aires",
  medico_tratante: "Dra. Prueba",
  medico_matricula: "12345",
  diagnostico: "Dolor crónico",
  consentimiento_doc: { file: "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.pdf", name: "consentimiento.pdf" },
  firma: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  firma_alta: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  consentimiento: true,
  ...over,
});

const ORG = { legal_name: "Asociación de Prueba", cuit: "20-12345678-6" };

describe("previewDeclaracion", () => {
  test("arma el documento con datos del paciente y de la ONG, sin escribir", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    const { firma: _omit, ...datos } = asoc();
    const r = await previewDeclaracion(datos);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc.paragraphs.join(" ")).toContain("Ana García");
    expect(writes()).toHaveLength(0);
  });
  test("trae también la solicitud de membresía lista para firmar en Documentos", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    const { firma: _omit, ...datos } = asoc();
    const r = await previewDeclaracion(datos);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.solicitud.title).toBe("NOTA DE SOLICITUD DE MEMBRESÍA.");
      expect(r.solicitud.signature).toMatchObject({ aclaracion: "Ana García", dni: "30111222", codigo: "geQaSJR596596" });
    }
  });
  test("datos inválidos", async () => {
    expect(await previewDeclaracion({})).toEqual({ ok: false, error: "datos_invalidos" });
  });
  test("ONG incompleta en Ajustes", async () => {
    state.tables.business_settings = { data: { value: {} } };
    const { firma: _omit, ...datos } = asoc();
    expect(await previewDeclaracion(datos)).toEqual({ ok: false, error: "documento_no_disponible" });
  });
});

describe("submitAsociacion", () => {
  test("honeypot relleno: ok silencioso y cero escrituras", async () => {
    expect(await submitAsociacion(asoc({ website: "x" }))).toEqual({ ok: true });
    expect(calls).toHaveLength(0);
  });

  test("sin codigo_vinculacion: datos_invalidos, sin escrituras", async () => {
    const { codigo_vinculacion: _omit, ...rest } = asoc();
    expect(await submitAsociacion(rest)).toEqual({ ok: false, error: "datos_invalidos" });
    expect(writes()).toHaveLength(0);
  });

  test("rate limited: demasiados_intentos", async () => {
    state.tables.public_submissions = { data: Array.from({ length: 99 }, () => ({ created_at: new Date().toISOString() })) };
    expect(await submitAsociacion(asoc())).toMatchObject({ ok: false, error: "demasiados_intentos" });
    expect(writes()).toHaveLength(0);
  });

  test("sin firma: datos_invalidos, sin escrituras", async () => {
    const { firma: _omit, ...rest } = asoc();
    expect(await submitAsociacion(rest)).toEqual({ ok: false, error: "datos_invalidos" });
    expect(writes()).toHaveLength(0);
  });

  test("ONG sin razón social/CUIT en Ajustes: documento_no_disponible, sin escrituras", async () => {
    state.tables.business_settings = { data: { value: {} } };
    expect(await submitAsociacion(asoc())).toEqual({ ok: false, error: "documento_no_disponible" });
    expect(writes("leads")).toHaveLength(0);
    expect(writes("consents")).toHaveLength(0);
  });

  test("ok: crea lead asociacion con campos REPROCANN + consent", async () => {
    state.tables.contacts = { data: [] };
    state.tables.business_settings = { data: { value: ORG } };
    const r = await submitAsociacion(asoc());
    expect(r.ok).toBe(true);
    expect(writes("leads")[0].payload).toMatchObject({
      channel_source: "asociacion",
      codigo_vinculacion: "geQaSJR596596",
      dni: "30111222",
      edad: 34,
      domicilio: "Av. Siempreviva 742",
      localidad: "Olivos",
      provincia: "Buenos Aires",
      medico_tratante: "Dra. Prueba",
      medico_matricula: "12345",
      diagnostico: "Dolor crónico",
      dj_version: expect.any(String),
      dj_firmada_at: expect.any(String),
    });
    const lead = writes("leads")[0].payload as Record<string, string>;
    expect(lead.dj_firma).toBe(asoc().firma);
    expect(lead.dj_texto).toContain("Asociación de Prueba");
    expect(lead.dj_texto).toContain("Ana García, DNI N° 30111222");
    expect(lead.dj_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(writes("consents")[0].payload).toMatchObject({ kind: "asociacion_web" });
  });
});

describe("publicBookAppointment", () => {
  test("tope de pendientes: limite_turnos, sin insertar turno", async () => {
    state.tables.appointments = { data: [], count: 2 };
    const r = await publicBookAppointment(booking());
    expect(r).toEqual({ ok: false, error: "limite_turnos" });
    expect(writes("appointments")).toHaveLength(0);
    expect(writes("leads")).toHaveLength(0);
  });

  test("honeypot: ok silencioso sin escrituras", async () => {
    expect(await publicBookAppointment(booking({ website: "x" }))).toEqual({ ok: true });
    expect(calls).toHaveLength(0);
  });

  test("ok: turno web pendiente_pago + lead web + consent", async () => {
    const r = await publicBookAppointment(booking());
    expect(r.ok).toBe(true);
    expect(writes("appointments")[0].payload).toMatchObject({
      origin: "web",
      status: "pendiente_pago",
      starts_at: OK_START,
      ends_at: "2026-11-30T12:20:00.000Z",
    });
    expect(writes("leads")[0].payload).toMatchObject({ channel_source: "web" });
    expect(writes("consents")[0].payload).toMatchObject({ kind: "booking_web" });
  });

  test("el resultado no expone leadId/contactId (ok ni error)", async () => {
    const ok = await publicBookAppointment(booking());
    expect(ok).toMatchObject({ ok: true });
    expect(Object.keys(ok).sort()).toEqual(["ok", "ticket"]); // solo el ticket firmado: ni lead ni contacto
    expect(Object.keys(ok)).not.toContain("leadId");
    expect(Object.keys(ok)).not.toContain("contactId");
    state.apptInsertError = { code: "23P01" };
    const err = await publicBookAppointment(booking());
    expect(err).toEqual({ ok: false, error: "slot_ocupado" });
    expect(Object.keys(err)).toEqual(["ok", "error"]);
  });

  test("23P01 -> slot_ocupado", async () => {
    state.apptInsertError = { code: "23P01" };
    expect(await publicBookAppointment(booking())).toEqual({ ok: false, error: "slot_ocupado" });
    expect(writes("leads")).toHaveLength(0);
  });

  test("slot fuera de agenda -> slot_invalido, sin turno", async () => {
    const r = await publicBookAppointment(booking({ startsAt: "2026-11-30T20:00:00.000Z" }));
    expect(r).toEqual({ ok: false, error: "slot_invalido" });
    expect(writes("appointments")).toHaveLength(0);
  });
});

describe("teléfono estricto en formularios web", () => {
  test("lead con teléfono mal formado -> datos_invalidos; sin teléfono (solo email) sigue válido", async () => {
    expect(await submitLead(lead({ telefono: "1155550000" }))).toEqual({ ok: false, error: "datos_invalidos" });
    expect((await submitLead(lead({ telefono: undefined }))).ok).toBe(true);
  });
});

describe("historia clínica", () => {
  test("sin ficha o sin aceptación expresa -> ficha_requerida, sin turno", async () => {
    expect(await publicBookAppointment(booking({ intake: undefined }))).toEqual({ ok: false, error: "ficha_requerida" });
    expect(await publicBookAppointment(booking({ intake: { ...INTAKE, consent: false } }))).toEqual({ ok: false, error: "ficha_requerida" });
    expect(await publicBookAppointment(booking({ intake: { consent: true, values: { ...INTAKE.values, dni: "1" } } }))).toEqual({ ok: false, error: "ficha_requerida" });
    expect(writes("appointments")).toHaveLength(0);
  });
});

describe("código de vinculación", () => {
  test("código inválido -> codigo_invalido, sin turno (el código es opcional: quien empieza el trámite aún no lo tiene)", async () => {
    expect(await publicBookAppointment(booking({ codigoVinculacion: "A$" }))).toEqual({
      ok: false,
      error: "codigo_invalido",
    });
    expect(writes("appointments")).toHaveLength(0);
  });

  test("teléfono mal formado -> datos_invalidos, sin turno", async () => {
    for (const telefono of ["1155550000", "+54911555", "+549115555abcd"]) {
      expect(await publicBookAppointment(booking({ telefono }))).toEqual({ ok: false, error: "datos_invalidos" });
    }
    expect(writes("appointments")).toHaveLength(0);
  });

  test("otro campo inválido sigue siendo datos_invalidos", async () => {
    expect(await publicBookAppointment(booking({ dni: "12" }))).toEqual({ ok: false, error: "datos_invalidos" });
  });

  test("contacto sin expediente: inserta vinculacion con el código normalizado", async () => {
    const r = await publicBookAppointment(booking());
    expect(r.ok).toBe(true);
    expect(writes("reprocann_cases")[0].payload).toMatchObject({
      codigo_vinculacion: "AB12CD34EF567",
      status: "vinculacion",
      contact_id: "c1",
    });
  });

  test("sin expediente: crea también el evento inicial", async () => {
    await publicBookAppointment(booking());
    expect(writes("case_events")[0]?.payload).toMatchObject({ to_status: "vinculacion", type: "cambio_estado" });
  });

  test("expediente con código ya cargado: no se pisa", async () => {
    state.tables.reprocann_cases = {
      data: { id: "r1", doctor_id: null, appointment_id: null, codigo_vinculacion: "OTRO-123" },
    };
    expect((await publicBookAppointment(booking())).ok).toBe(true);
    expect(calls.find((c) => c.table === "reprocann_cases" && c.op === "update")).toBeUndefined();
    expect(writes("reprocann_cases")).toHaveLength(0);
  });

  test("expediente activo existente: actualiza, no inserta", async () => {
    state.tables.reprocann_cases = { data: { id: "r1", doctor_id: null, appointment_id: null, codigo_vinculacion: null } };
    const r = await publicBookAppointment(booking());
    expect(r.ok).toBe(true);
    expect(writes("reprocann_cases")).toHaveLength(0);
    const upd = calls.find((c) => c.table === "reprocann_cases" && c.op === "update");
    expect(upd?.payload).toMatchObject({ codigo_vinculacion: "AB12CD34EF567" });
  });

  test("falla al guardar el expediente: el turno igual queda", async () => {
    state.insertErrorTables = ["reprocann_cases"];
    expect((await publicBookAppointment(booking())).ok).toBe(true);
    expect(writes("appointments")).toHaveLength(1);
  });
});

describe("fix round 1", () => {
  test("rateLimit no es un server action exportado", () => {
    expect((actions as Record<string, unknown>).rateLimit).toBeUndefined();
  });

  test("booking rate limited -> demasiados_intentos", async () => {
    state.tables.public_submissions = { data: Array.from({ length: 99 }, () => ({ created_at: new Date().toISOString() })) };
    expect(await publicBookAppointment(booking())).toMatchObject({ ok: false, error: "demasiados_intentos" });
    expect(writes("appointments")).toHaveLength(0);
    expect(writes("contacts")).toHaveLength(0);
  });

  test("booking hashea telefono e IP en public_submissions", async () => {
    await publicBookAppointment(booking());
    const sub = JSON.stringify(writes("public_submissions")[0].payload);
    expect(sub).not.toContain("1155550000");
    expect(sub).not.toContain("1.2.3.4");
  });

  test("medico inactivo -> error, sin turno", async () => {
    state.tables.doctors = { data: { id: "d1", fee_amount: 1, active: false } };
    const r = await publicBookAppointment(booking());
    expect(r.ok).toBe(false);
    expect(writes("appointments")).toHaveLength(0);
  });

  test("DNI en notes de turno y lead; lead despues del turno", async () => {
    await publicBookAppointment(booking());
    expect(writes("appointments")[0].payload).toMatchObject({ notes: "DNI: 30111222" });
    expect(writes("leads")[0].payload).toMatchObject({ notes: "Solicitud de turno · DNI: 30111222" });
    const order = calls.filter((c) => c.op === "insert").map((c) => c.table);
    expect(order.indexOf("consents")).toBeLessThan(order.indexOf("appointments"));
    expect(order.indexOf("appointments")).toBeLessThan(order.indexOf("leads"));
  });

  test("falla de consent -> error, sin turno", async () => {
    state.insertErrorTables = ["consents"];
    expect(await publicBookAppointment(booking())).toEqual({ ok: false, error: "error" });
    expect(writes("appointments")).toHaveLength(0);
  });

  test("falla de consent en lead -> error", async () => {
    state.insertErrorTables = ["consents"];
    expect(await submitLead(lead())).toEqual({ ok: false, error: "error" });
    expect(writes("leads")).toHaveLength(0);
  });

  test("cap por contact_id aunque cambie el telefono", async () => {
    state.tables.appointments = { data: [], count: 2 };
    const r = await publicBookAppointment(booking({ telefono: "+5491199990000" }));
    expect(r).toEqual({ ok: false, error: "limite_turnos" });
    const q = calls.find((c) => c.table === "appointments" && c.filters.some((f) => f[1] === "contact_id"));
    expect(q?.filters).toContainEqual(["eq", "contact_id", "c1"]);
  });
});

describe("getPublicAvailability", () => {
  test("clampa rango enorme/pasado y devuelve solo Slot[]", async () => {
    state.tables.appointments = {
      data: [{ id: "a", contact_id: "secret", notes: "x", starts_at: "2026-12-01T12:00:00Z", ends_at: "2026-12-01T12:20:00Z", status: "confirmado" }],
    };
    const slots = await getPublicAvailability("d1", { from: "2020-01-01", to: "2030-01-01" });
    expect(state.genArgs[0]).toEqual({ from: "2026-11-29", to: "2027-01-13" });
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) expect(Object.keys(s).sort()).toEqual(["ends_at", "starts_at"]);
    expect(JSON.stringify(slots)).not.toContain("secret");
  });

  test("rango totalmente pasado -> []", async () => {
    expect(await getPublicAvailability("d1", { from: "2020-01-01", to: "2020-02-01" })).toEqual([]);
  });
});

describe("getPublicDoctors", () => {
  test("solo active y campos públicos (sin monto)", async () => {
    state.tables.doctors = { data: [{ id: "d1", full_name: "Dra", especialidad: "Clinica" }] };
    const r = await getPublicDoctors();
    expect(r).toHaveLength(1);
    const c = calls[0];
    expect(c.cols).toBe("id,full_name,especialidad,avatar_url,matricula,refeps");
    expect(c.cols).not.toContain("fee_amount");
    expect(c.filters).toContainEqual(["eq", "active", true]);
  });
});

describe("submitAsociacion (delegado a createAsociacionLead)", () => {
  test("mismo orden de escrituras y mismo lead que antes: consent y luego lead", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    await submitAsociacion(asoc());
    expect(writes().map((c) => c.table)).toEqual(["public_submissions", "contacts", "consents", "leads", "lead_firmas", "member_onboarding"].filter((t) => writes().some((c) => c.table === t)));
    const l = writes("leads")[0].payload as Record<string, unknown>;
    expect(l.channel_source).toBe("asociacion");
    expect(l.dj_firma).toBe(asoc().firma);
    expect(l.dj_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("guarda la solicitud de membresía firmada con el texto oficial y el hash", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    await submitAsociacion(asoc());
    const f = writes("lead_firmas")[0]?.payload as Record<string, unknown> | undefined;
    expect(f?.kind).toBe("solicitud_alta");
    expect(String(f?.texto)).toContain("NOTA DE SOLICITUD DE MEMBRESÍA.");
    expect(String(f?.texto)).toContain("Código de vinculación REPROCANN: geQaSJR596596");
    expect(f?.firma).toBe(asoc().firma_alta);
    expect(f?.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("sin firma de la solicitud: solicitud_pendiente y no escribe ningún lead", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    const r = await submitAsociacion(asoc({ firma_alta: undefined }));
    expect(r).toEqual({ ok: false, error: "solicitud_pendiente" });
    expect(writes("leads")).toHaveLength(0);
    expect(writes("lead_firmas")).toHaveLength(0);
  });

  test("sin firma de la solicitud responde enseguida: ni consulta la base ni gasta un intento del límite", async () => {
    await submitAsociacion(asoc({ firma_alta: undefined }));
    expect(calls).toHaveLength(0);
  });

  test("el texto guardado lleva el día en que la persona firmó la solicitud, no el del envío", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    const ayer = new Date(Date.now() - 24 * 3600_000);
    await submitAsociacion(asoc({ firma_alta_at: ayer.toISOString() }));
    const f = writes("lead_firmas")[0]?.payload as Record<string, unknown>;
    const { day } = dateParts(ayer);
    expect(String(f.texto)).toContain(`Buenos Aires, ${day} de `);
    expect(f.firmada_at).toBe(ayer.toISOString());
  });

  test("firma de la solicitud que no es un PNG: datos_invalidos y no escribe nada", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    const r = await submitAsociacion(asoc({ firma_alta: "basura" }));
    expect(r).toEqual({ ok: false, error: "datos_invalidos" });
    expect(writes("leads")).toHaveLength(0);
  });

  test("la solicitud firmada entra sola a Incorporación en «En proceso»", async () => {
    state.tables.business_settings = { data: { value: ORG } };
    await submitAsociacion(asoc());
    const o = writes("member_onboarding")[0]?.payload as Record<string, unknown> | undefined;
    expect(o?.step).toBe("en_proceso");
  });
});

// --- ONG del Host (MiONG Fase 3, Task 12) -------------------------------------------------------------------

const DOCTOR = "7b0f6c7e-5a52-4a52-9a3c-1f1d3c1f2a11";
const asocDatos: Record<string, unknown> = asoc();
delete asocDatos.firma;
/** Cada action pública con entrada válida: todas tienen que hacer al menos una consulta. */
const PUBLIC_ACTIONS: [string, () => Promise<unknown>][] = [
  ["getPublicDoctors", () => getPublicDoctors()],
  ["getPublicBookingSetup", () => actions.getPublicBookingSetup()],
  ["getPublicAvailability", () => getPublicAvailability(DOCTOR, { from: "2026-11-30", to: "2026-12-02" })],
  ["previewDeclaracion", () => previewDeclaracion(asocDatos)],
  ["submitLead", () => submitLead(lead())],
  ["submitAsociacion", () => submitAsociacion(asoc())],
  ["publicBookAppointment", () => publicBookAppointment(booking())],
];

describe("ONG del Host", () => {
  test.each(PUBLIC_ACTIONS)("%s: todas las consultas e inserts llevan la ONG del Host (A)", async (_n, run) => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    await run();
    expect(reqCtx.dbIds.length).toBeGreaterThan(0);
    expect(new Set(reqCtx.dbIds)).toEqual(new Set([TENANT_A]));
    assertAllScoped(requests, TENANT_A);
  });

  test.each(PUBLIC_ACTIONS)("%s: sin ONG firmada (getOngTenant lanza) → lanza y no toca la base", async (_n, run) => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(run()).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });

  test("tenant_id/tenantId/slug/x-tenant-id en el cuerpo → ignorados: el lead queda en A, nada va a B", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    const spoof = { tenant_id: TENANT_B, tenantId: TENANT_B, tenant: TENANT_B, slug: "ong-b", "x-tenant-id": TENANT_B };
    await submitLead(lead(spoof)); // el fetch simulado responde [] y la action corta en el alta del contacto
    expect(new Set(reqCtx.dbIds)).toEqual(new Set([TENANT_A]));
    assertAllScoped(requests, TENANT_A);
    const posts = requests.filter((q) => q.method === "POST");
    expect(posts.length).toBeGreaterThan(0);
    expect(JSON.stringify(posts)).not.toContain(TENANT_B);
    expect(JSON.stringify(requests.map((q) => q.url))).not.toContain(TENANT_B);
  });

  test("un host de B usa B (la ONG viene del Host, no de un valor fijo)", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_B);
    resetReqCtx(db, TENANT_B);
    await submitLead(lead());
    assertAllScoped(requests, TENANT_B);
    expect(() => assertAllScoped(requests, TENANT_A)).toThrow();
  });
});
