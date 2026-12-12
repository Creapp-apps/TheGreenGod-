import { beforeEach, describe, expect, test, vi } from "vitest";

type Row = {
  tenant_id?: string;
  conversation_id: string;
  token_hash: string | null;
  used_at: string | null;
  expires_at: string | null;
  data: Record<string, string>;
};
const st = vi.hoisted(() => ({
  rows: [] as Row[],
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  limited: false,
  consumeThrows: false,
  createFails: false,
  convUpdates: [] as { patch: Record<string, unknown>; filters: Record<string, unknown> }[],
  convUpdateFails: false,
  org: { legal_name: "Asociación de Prueba", cuit: "20-12345678-6" } as Record<string, unknown>,
}));

const A_ID = "11111111-1111-4111-8111-111111111111";
const B_ID = "22222222-2222-4222-8222-222222222222";

// Emula a getTenantDb: toda consulta a asociacion_borradores ve solo las filas de la ONG del cliente.
function makeClient(tenantId: string = A_ID) {
  return {
    tenantId,
    mode: "filter",
    from: (table: string) => {
      let op = "select";
      let patch: Record<string, unknown> = {};
      const filters: Record<string, unknown> = {};
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.insert = (p: Record<string, unknown>) => {
        op = "insert";
        st.inserts.push({ table, payload: p });
        return b;
      };
      b.update = (p: Record<string, unknown>) => {
        op = "update";
        patch = p;
        return b;
      };
      const preds: ((r: Row) => boolean)[] = [(r) => (r.tenant_id ?? A_ID) === tenantId];
      b.eq = (k: string, v: unknown) => {
        filters[k] = v;
        preds.push((r) => (r as Record<string, unknown>)[k] === v);
        return b;
      };
      b.is = (k: string, v: unknown) => {
        preds.push((r) => ((r as Record<string, unknown>)[k] ?? null) === v);
        return b;
      };
      b.gt = (k: string, v: string) => {
        preds.push((r) => String((r as Record<string, unknown>)[k]) > v);
        return b;
      };
      for (const m of ["or", "not", "in", "gte", "lte", "lt", "order", "limit"]) b[m] = () => b;
      const settle = () => {
        if (table === "asociacion_borradores") {
          if (op === "update") {
            // Síncrono => atómico: emula el UPDATE condicional de Postgres.
            if (st.consumeThrows && "token_hash" in patch) return { data: null, error: { message: "boom" } };
            const hit = st.rows.filter((r) => preds.every((p) => p(r)));
            for (const r of hit) Object.assign(r, patch);
            return { data: hit[0] ? { conversation_id: hit[0].conversation_id, data: hit[0].data } : null, error: null };
          }
          return { data: st.rows.find((r) => r.token_hash === filters.token_hash && preds.every((p) => p(r))) ?? null, error: null };
        }
        if (table === "conversations" && op === "update") {
          if (st.convUpdateFails) throw new Error("boom");
          st.convUpdates.push({ patch, filters: { ...filters } });
          return { data: null, error: null };
        }
        if (table === "business_settings") return { data: { value: st.org }, error: null };
        if (table === "public_submissions") return { data: null, count: 0, error: null };
        if (op === "insert") return { data: table === "leads" && st.createFails ? null : { id: `${table}-new` }, error: table === "leads" && st.createFails ? { code: "x" } : null };
        return { data: table === "contacts" ? [{ id: "c1" }] : null, error: null };
      };
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(settle()).then(res, rej);
      return b;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4" }),
}));
const conf = vi.hoisted(() => ({ fn: vi.fn(async (..._a: unknown[]) => "sent"), throws: false }));
vi.mock("@/lib/asociacion/confirmacion", () => ({
  enviarConfirmacionFirma: (...a: unknown[]) => {
    if (conf.throws) throw new Error("boom");
    return conf.fn(...a);
  },
}));
vi.mock("@/lib/publico/rate-limit", () => ({ rateLimit: async () => st.limited }));

import { createHash } from "node:crypto";
import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx } from "@/lib/tenant/testing/request-ctx";
import { previewByToken, submitByToken } from "./actions";

const TOKEN = "tok_valido_0123456789abcdefghij";
const h = (t: string) => createHash("sha256").update(t).digest("hex");
const FIRMA =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const DATA = {
  nombre: "Ana", apellido: "García", edad: "34", telefono: "5491155550000", email: "ana@x.com",
  dni: "30111222", codigo_vinculacion: "geQaSJR596596",
  domicilio: "Av. Siempreviva 742", localidad: "Olivos", provincia: "Buenos Aires",
  medico_tratante: "Dra. Prueba", medico_matricula: "12345", diagnostico: "Dolor crónico",
  fecha_nacimiento: "1992-01-01",
};
const row = (over: Partial<Row> = {}): Row => ({
  conversation_id: "conv1",
  token_hash: h(TOKEN),
  used_at: null,
  expires_at: new Date(Date.now() + 3600_000).toISOString(),
  data: { ...DATA },
  ...over,
});
const leads = () => st.inserts.filter((i) => i.table === "leads");

beforeEach(() => {
  resetReqCtx(makeClient(A_ID) as never, A_ID);
  conf.fn.mockClear();
  conf.throws = false;
  st.rows = [row()];
  st.inserts = [];
  st.limited = false;
  st.consumeThrows = false;
  st.createFails = false;
  st.convUpdates = [];
  st.convUpdateFails = false;
  st.org = { legal_name: "Asociación de Prueba", cuit: "20-12345678-6" };
});

describe("previewByToken", () => {
  test("token válido: doc con el nombre", async () => {
    const r = await previewByToken(TOKEN);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc.paragraphs.join(" ")).toContain("Ana García");
  });
  test.each([
    ["inventado", () => {}, "tok_inventado_0123456789abcdef"],
    ["usado", () => { st.rows = [row({ used_at: new Date().toISOString() })]; }, TOKEN],
    ["vencido", () => { st.rows = [row({ expires_at: new Date(Date.now() - 1000).toISOString() })]; }, TOKEN],
    ["malformado", () => {}, "x"],
  ])("token %s: {ok:false}", async (_n, setup, tok) => {
    setup();
    expect(await previewByToken(tok)).toEqual({ ok: false });
  });
  test("rate limited: {ok:false}", async () => {
    st.limited = true;
    expect(await previewByToken(TOKEN)).toEqual({ ok: false });
  });
});

describe("submitByToken", () => {
  test.each([
    ["inventado", () => {}, "tok_inventado_0123456789abcdef"],
    ["usado", () => { st.rows = [row({ used_at: new Date().toISOString() })]; }, TOKEN],
    ["vencido", () => { st.rows = [row({ expires_at: new Date(Date.now() - 1000).toISOString() })]; }, TOKEN],
    ["malformado", () => {}, "x"],
  ])("token %s: {ok:false} sin lead", async (_n, setup, tok) => {
    setup();
    expect(await submitByToken(tok, FIRMA)).toEqual({ ok: false });
    expect(leads()).toHaveLength(0);
  });

  test("válido: un lead asociacion y consume el borrador; segundo intento falla", async () => {
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(leads()).toHaveLength(1);
    expect(leads()[0].payload).toMatchObject({ channel_source: "asociacion", dj_firma: FIRMA, edad: 34 });
    expect(st.rows[0].data).toEqual({});
    expect(st.rows[0].token_hash).toBeNull();
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false });
    expect(leads()).toHaveLength(1);
  });

  test("éxito: la sesión del bot de esa conversación pasa a fin", async () => {
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    const bot = st.convUpdates.filter((u) => "bot_state" in u.patch);
    expect(bot).toHaveLength(1);
    expect(bot[0].filters).toEqual({ id: "conv1" });
    expect(JSON.parse(bot[0].patch.bot_state as string)).toMatchObject({ state: "fin", retries: 0, answers: {} });
    expect(bot[0].patch).toMatchObject({ bot_waiting_since: null, bot_nudged_at: null });
    // la conversación queda enlazada a la solicitud firmada (para que la tarjeta de Incorporación muestre «DJ firmada»)
    expect(st.convUpdates.some((u) => "lead_id" in u.patch && u.filters.id === "conv1")).toBe(true);
  });

  test("éxito con falla al cerrar la sesión del bot: igual ok, sin datos en el log", async () => {
    st.convUpdateFails = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(JSON.stringify(err.mock.calls)).not.toContain("Ana");
    expect(JSON.stringify(err.mock.calls)).not.toContain(TOKEN);
    err.mockRestore();
  });

  test("fallo al crear el lead: no toca la sesión del bot", async () => {
    st.createFails = true;
    await submitByToken(TOKEN, FIRMA);
    expect(st.convUpdates).toHaveLength(0);
  });

  test("firma con formato inválido: rechazada, sin lead ni consumo", async () => {
    const r = await submitByToken(TOKEN, "data:image/jpeg;base64,AAAA");
    expect(r).toEqual({ ok: false, error: "datos_invalidos" });
    expect(leads()).toHaveLength(0);
    expect(st.rows[0].used_at).toBeNull();
  });

  test("borrador incompleto: datos_invalidos, sin lead; marca en el log sin datos", async () => {
    st.rows = [row({ data: { nombre: "Anabela" } })];
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "datos_invalidos" });
    expect(leads()).toHaveLength(0);
    expect(err).toHaveBeenCalledWith("[asociacion] token válido con borrador inválido");
    expect(JSON.stringify(err.mock.calls)).not.toContain("Anabela");
    err.mockRestore();
  });

  test("preview con borrador inválido: {ok:false} y marca en el log sin datos", async () => {
    st.rows = [row({ data: { ...DATA, email: "juan@gmail.com." } })];
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await previewByToken(TOKEN)).toEqual({ ok: false });
    expect(err).toHaveBeenCalledWith("[asociacion] token válido con borrador inválido");
    expect(JSON.stringify(err.mock.calls)).not.toContain("juan@");
    err.mockRestore();
  });

  test("falla al crear lead (ONG incompleta): no consume el borrador", async () => {
    st.org = {};
    const r = await submitByToken(TOKEN, FIRMA);
    expect(r.ok).toBe(false);
    expect(st.rows[0].used_at).toBeNull();
    expect(st.rows[0].token_hash).toBe(h(TOKEN));
  });

  test("dos envíos concurrentes con el mismo token: un solo lead, uno ok", async () => {
    const rs = await Promise.all([submitByToken(TOKEN, FIRMA), submitByToken(TOKEN, FIRMA)]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(leads()).toHaveLength(1);
  });

  test("falla createAsociacionLead: libera el claim y el reintento funciona", async () => {
    st.createFails = true;
    expect((await submitByToken(TOKEN, FIRMA)).ok).toBe(false);
    expect(st.rows[0].used_at).toBeNull();
    st.createFails = false;
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
  });

  test("consumeDraft falla tras el éxito: ok y el token no se reutiliza", async () => {
    st.consumeThrows = true;
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    st.consumeThrows = false;
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false });
    expect(leads()).toHaveLength(1);
  });

  test("firma inválida: mismo resultado con token válido o inválido", async () => {
    const a = await submitByToken(TOKEN, "basura");
    const b = await submitByToken("tok_inventado_0123456789abcdef", "basura");
    expect(a).toEqual(b);
    expect(a).toEqual({ ok: false, error: "datos_invalidos" });
  });

  test("rate limited: {ok:false}, sin lead", async () => {
    st.limited = true;
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "demasiados_intentos" });
    expect(leads()).toHaveLength(0);
  });
});

describe("mensaje de cierre por WhatsApp", () => {
  test("firma exitosa: se envía una vez para la conversación del claim", async () => {
    const r = await submitByToken(TOKEN, FIRMA);
    expect(r.ok).toBe(true);
    expect(conf.fn).toHaveBeenCalledTimes(1);
    expect(conf.fn.mock.calls[0][1]).toBe("conv1");
  });
  test("lead fallido: no se envía nada", async () => {
    st.createFails = true;
    const r = await submitByToken(TOKEN, FIRMA);
    expect(r.ok).toBe(false);
    expect(conf.fn).not.toHaveBeenCalled();
  });
  test("segunda llamada con el mismo token: falla antes y no reenvía", async () => {
    expect((await submitByToken(TOKEN, FIRMA)).ok).toBe(true);
    expect((await submitByToken(TOKEN, FIRMA)).ok).toBe(false);
    expect(conf.fn).toHaveBeenCalledTimes(1);
  });
  test("si el envío lanza, la firma sigue ok", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    conf.throws = true;
    expect((await submitByToken(TOKEN, FIRMA)).ok).toBe(true);
    spy.mockRestore();
  });
});

describe("ONG del Host", () => {
  test("token de un borrador de B usado en el host de A → no encontrado y sin escribir", async () => {
    st.rows = [row({ tenant_id: B_ID })];
    expect(await previewByToken(TOKEN)).toEqual({ ok: false });
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false });
    expect(st.rows[0].used_at).toBeNull(); // el claim no lo tocó
    expect(st.rows[0].token_hash).toBe(h(TOKEN));
    expect(st.inserts).toHaveLength(0);
    expect(st.convUpdates).toHaveLength(0);
    expect(conf.fn).not.toHaveBeenCalled();
    expect(new Set(reqCtx.dbIds)).toEqual(new Set([A_ID]));
  });

  test("el mismo token en el host de B sí lo encuentra (la ONG sale del Host)", async () => {
    st.rows = [row({ tenant_id: B_ID })];
    resetReqCtx(makeClient(B_ID) as never, B_ID);
    expect((await previewByToken(TOKEN)).ok).toBe(true);
  });

  test("todas las consultas de previewByToken/submitByToken llevan la ONG del Host", async () => {
    for (const run of [() => previewByToken(TOKEN), () => submitByToken(TOKEN, FIRMA)]) {
      const { db, requests } = instrumentedTenantDb(A_ID);
      resetReqCtx(db, A_ID);
      await run();
      assertAllScoped(requests, A_ID);
    }
  });

  test("sin ONG firmada → lanza y no toca la base", async () => {
    const { db, requests } = instrumentedTenantDb(A_ID);
    resetReqCtx(db, A_ID);
    reqCtx.noTenant = true;
    await expect(previewByToken(TOKEN)).rejects.toMatchObject({ name: "TenantResolutionError" });
    await expect(submitByToken(TOKEN, FIRMA)).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });
});
