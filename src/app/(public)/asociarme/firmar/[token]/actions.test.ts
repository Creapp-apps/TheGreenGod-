import { beforeEach, describe, expect, test, vi } from "vitest";
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/incorporacion/doc-review", () => ({ reviewLeadDocuments: async () => undefined }));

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
  firmaFails: false,
  draftWrites: [] as Record<string, unknown>[],
  deletes: [] as { table: string; filters: Record<string, unknown> }[],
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
      b.delete = () => {
        op = "delete";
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
            if ("data" in patch) st.draftWrites.push(patch);
            for (const r of hit) Object.assign(r, patch);
            return { data: hit[0] ? { conversation_id: hit[0].conversation_id, data: hit[0].data } : null, error: null };
          }
          return { data: st.rows.find((r) => ("token_hash" in filters ? r.token_hash === filters.token_hash : true) && preds.every((p) => p(r))) ?? null, error: null };
        }
        if (table === "conversations" && op === "update") {
          if (st.convUpdateFails) throw new Error("boom");
          st.convUpdates.push({ patch, filters: { ...filters } });
          return { data: null, error: null };
        }
        if (table === "business_settings") return { data: { value: st.org }, error: null };
        if (table === "public_submissions") return { data: null, count: 0, error: null };
        if (op === "delete") {
          st.deletes.push({ table, filters: { ...filters } });
          return { data: null, error: null };
        }
        if (op === "insert") {
          const fails = (table === "leads" && st.createFails) || (table === "lead_firmas" && st.firmaFails);
          return { data: fails ? null : { id: `${table}-new` }, error: fails ? { code: "x" } : null };
        }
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
const stor = vi.hoisted(() => ({ uploads: [] as { bucket: string; path: string }[], fail: false }));
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: () => ({
    upload: async (bucket: string, path: string) => {
      if (stor.fail) throw new Error("boom");
      stor.uploads.push({ bucket, path });
    },
  }),
}));
vi.mock("@/lib/publico/rate-limit", () => ({ rateLimitWait: async () => (st.limited ? 30 : 0) }));

import { createHash } from "node:crypto";
import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx } from "@/lib/tenant/testing/request-ctx";
import { saContentHash } from "@/lib/asociacion/solicitud-firma";
import { buildSolicitudAlta } from "@/lib/asociacion/solicitud-alta";
import { toPatient } from "@/lib/asociacion/submit";
import { docsByToken, firmarPageData, previewByToken, signSolicitudByToken, submitByToken, uploadDocByToken } from "./actions";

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
const saHash = (d: Record<string, string> = DATA) => {
  const r = buildSolicitudAlta(toPatient(d as never), { legal_name: "Asociación de Prueba", cuit: "20-12345678-6" } as never, new Date("2026-12-18T15:00:00Z"));
  if (!r.ok) throw new Error("x");
  return saContentHash(r.doc);
};
/** Lo que deja guardado el borrador cuando la persona firmó la solicitud en Documentos. */
const SA_SIGNED = { sa_firma: FIRMA, sa_firmada_at: "2026-12-18T15:00:00.000Z", sa_hash: saHash() };
const row = (over: Partial<Row> = {}): Row => ({
  conversation_id: "conv1",
  token_hash: h(TOKEN),
  used_at: null,
  expires_at: new Date(Date.now() + 3600_000).toISOString(),
  // La solicitud de membresía ya firmada en Documentos (la DJ la exige para crear el lead).
  data: { ...DATA, ...SA_SIGNED },
  ...over,
});
const leads = () => st.inserts.filter((i) => i.table === "leads");

beforeEach(() => {
  resetReqCtx(makeClient(A_ID) as never, A_ID);
  conf.fn.mockClear();
  conf.throws = false;
  st.rows = [row()];
  stor.uploads = [];
  stor.fail = false;
  st.inserts = [];
  st.limited = false;
  st.consumeThrows = false;
  st.createFails = false;
  st.firmaFails = false;
  st.draftWrites = [];
  st.deletes = [];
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

  test("los documentos subidos antes de firmar pasan al lead (consentimiento en su columna, el resto en `documentos`)", async () => {
    const F = (n: number) => `0b7e1c1e-8a53-4f0e-9a43-2f5f6a1d7c0${n}`;
    st.rows = [row({ data: { ...DATA, ...SA_SIGNED, doc_consentimiento: `${F(1)}.pdf|consent.pdf`, doc_dni_frente: `${F(2)}.jpg|frente.jpg`, doc_credencial_dorso: `${F(3)}.png|dorso.png` } })];
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(leads()[0].payload).toMatchObject({
      consentimiento_doc: { file: `${F(1)}.pdf`, name: "consent.pdf" },
      documentos: { dni_frente: { file: `${F(2)}.jpg`, name: "frente.jpg" }, credencial_dorso: { file: `${F(3)}.png`, name: "dorso.png" } },
    });
  });

  test("sin documentos no se agrega la columna `documentos` (firmar sigue andando igual)", async () => {
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(leads()[0].payload).not.toHaveProperty("documentos");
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
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "demasiados_intentos", retryAfter: 30 });
    expect(leads()).toHaveLength(0);
  });
});

describe("solicitud de membresía firmada en Documentos", () => {
  const firmas = () => st.inserts.filter((i) => i.table === "lead_firmas");

  test("al firmar la DJ guarda la solicitud: texto oficial, versión, hash y la fecha en que la firmó", async () => {
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(firmas()).toHaveLength(1);
    const p = firmas()[0].payload as Record<string, unknown>;
    expect(p.kind).toBe("solicitud_alta");
    expect(p.lead_id).toBe("leads-new");
    expect(String(p.texto)).toMatch(/^NOTA DE SOLICITUD DE MEMBRESÍA\. DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD\./);
    expect(String(p.texto)).toContain("Código de vinculación REPROCANN: geQaSJR596596");
    expect(p.firma).toBe(FIRMA);
    expect(p.version).toBe("2026-12-18");
    expect(p.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.firmada_at).toBe("2026-12-18T15:00:00.000Z");
  });

  test("sin la solicitud firmada: solicitud_pendiente, no crea el lead y libera el link", async () => {
    st.rows = [row({ data: { ...DATA } })];
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "solicitud_pendiente" });
    expect(leads()).toHaveLength(0);
    expect(firmas()).toHaveLength(0);
    expect(st.rows[0].used_at).toBeNull();
    expect(st.rows[0].token_hash).toBe(h(TOKEN));
  });

  test("firma de la solicitud guardada como basura: también solicitud_pendiente", async () => {
    st.rows = [row({ data: { ...DATA, ...SA_SIGNED, sa_firma: "basura" } })];
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "solicitud_pendiente" });
    expect(leads()).toHaveLength(0);
  });

  test("falla guardar la solicitud: borra el lead recién creado, libera el link y el reintento funciona", async () => {
    st.firmaFails = true;
    expect((await submitByToken(TOKEN, FIRMA)).ok).toBe(false);
    expect(st.deletes).toEqual([{ table: "leads", filters: { id: "leads-new" } }]);
    expect(st.rows[0].used_at).toBeNull();
    expect(conf.fn).not.toHaveBeenCalled();
    st.firmaFails = false;
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
  });

  test("ONG sin razón social o CUIT: no firma nada (documento_no_disponible) y libera el link", async () => {
    st.org = {};
    const r = await submitByToken(TOKEN, FIRMA);
    expect(r.ok).toBe(false);
    expect(firmas()).toHaveLength(0);
    expect(st.rows[0].used_at).toBeNull();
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

const PNG = Uint8Array.from(Buffer.from(FIRMA.split(",")[1], "base64"));
const formWith = (bytes: Uint8Array | string, name = "dni.png") => {
  const f = new FormData();
  f.set("file", new File([bytes as BlobPart], name));
  return f;
};

describe("uploadDocByToken", () => {
  test("guarda el archivo, anota la referencia en el borrador y devuelve el nombre", async () => {
    const r = await uploadDocByToken(TOKEN, "dni_frente", formWith(PNG, "mi dni.png"));
    expect(r).toEqual({ ok: true, name: "mi dni.png" });
    expect(stor.uploads).toHaveLength(1);
    expect(stor.uploads[0]).toMatchObject({ bucket: "org-documents" });
    expect(stor.uploads[0].path).toMatch(/^documentos\/[0-9a-f-]{36}\.png$/);
    expect(st.rows[0].data.doc_dni_frente).toMatch(/^[0-9a-f-]{36}\.png\|mi dni\.png$/);
  });
  test("el consentimiento va a su carpeta de siempre (lo abre el panel con la ruta de antes)", async () => {
    await uploadDocByToken(TOKEN, "consentimiento", formWith(PNG, "c.png"));
    expect(stor.uploads[0].path).toMatch(/^consentimientos\//);
  });
  test("un tipo de documento desconocido se rechaza sin subir nada", async () => {
    expect(await uploadDocByToken(TOKEN, "pasaporte", formWith(PNG))).toEqual({ ok: false, error: "tipo_invalido" });
    expect(stor.uploads).toHaveLength(0);
  });
  test("lo que no es imagen ni PDF se rechaza aunque venga con extensión de imagen", async () => {
    expect(await uploadDocByToken(TOKEN, "dni_dorso", formWith("<script>alert(1)</script>", "x.png"))).toEqual({ ok: false, error: "tipo_no_permitido" });
    expect(stor.uploads).toHaveLength(0);
  });
  test("token inválido, vencido o usado: no sube nada", async () => {
    expect(await uploadDocByToken("tok_inventado_0123456789abcdef", "dni_frente", formWith(PNG))).toEqual({ ok: false, error: "enlace_invalido" });
    st.rows = [row({ used_at: new Date().toISOString() })];
    expect((await uploadDocByToken(TOKEN, "dni_frente", formWith(PNG))).ok).toBe(false);
    expect(stor.uploads).toHaveLength(0);
  });
  test("si falla el almacenamiento no queda referencia en el borrador", async () => {
    stor.fail = true;
    expect(await uploadDocByToken(TOKEN, "dni_frente", formWith(PNG))).toEqual({ ok: false, error: "error_subir" });
    expect(st.rows[0].data.doc_dni_frente).toBeUndefined();
  });
});

describe("docsByToken", () => {
  test("devuelve qué documentos ya subió (solo el nombre) y null con un enlace inválido", async () => {
    await uploadDocByToken(TOKEN, "dni_dorso", formWith(PNG, "dorso.png"));
    expect(await docsByToken(TOKEN)).toEqual({ dni_dorso: { name: "dorso.png" } });
    expect(await docsByToken("x")).toBeNull();
  });
});

describe("signSolicitudByToken", () => {
  const SIN = () => ({ ...DATA });

  test("guarda la firma y el momento en que se firmó en el borrador del enlace", async () => {
    st.rows = [row({ data: SIN() })];
    const antes = Date.now();
    expect(await signSolicitudByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(st.rows[0].data.sa_firma).toBe(FIRMA);
    expect(Date.parse(st.rows[0].data.sa_firmada_at)).toBeGreaterThanOrEqual(antes);
  });

  test("firma y momento se guardan en UNA sola escritura (no pueden quedar a medias ni pisarse con la subida de un archivo)", async () => {
    st.rows = [row({ data: SIN() })];
    await signSolicitudByToken(TOKEN, FIRMA);
    expect(st.draftWrites).toHaveLength(1);
    expect(st.draftWrites[0].data).toMatchObject({ sa_firma: FIRMA, sa_firmada_at: expect.any(String), dni: "30111222" });
  });

  test("firmar de nuevo reemplaza la firma anterior", async () => {
    st.rows = [row({ data: { ...SIN(), sa_firma: "data:image/png;base64,AAAA", sa_firmada_at: "2026-01-01T00:00:00.000Z" } })];
    expect(await signSolicitudByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    expect(st.rows[0].data.sa_firma).toBe(FIRMA);
  });

  test.each([
    ["inventado", () => {}, "tok_inventado_0123456789abcdef"],
    ["usado", () => { st.rows = [row({ data: SIN(), used_at: new Date().toISOString() })]; }, TOKEN],
    ["vencido", () => { st.rows = [row({ data: SIN(), expires_at: new Date(Date.now() - 1000).toISOString() })]; }, TOKEN],
    ["de otra ONG", () => { st.rows = [row({ data: SIN(), tenant_id: B_ID })]; }, TOKEN],
  ])("token %s: {ok:false} y no escribe en el borrador", async (_n, setup, tok) => {
    st.rows = [row({ data: SIN() })];
    setup();
    expect(await signSolicitudByToken(tok, FIRMA)).toEqual({ ok: false });
    expect(st.rows.every((r) => r.data.sa_firma === undefined)).toBe(true);
  });

  test("firma que no es un PNG: datos_invalidos y no se guarda", async () => {
    st.rows = [row({ data: SIN() })];
    expect(await signSolicitudByToken(TOKEN, "basura")).toEqual({ ok: false, error: "datos_invalidos" });
    expect(st.rows[0].data.sa_firma).toBeUndefined();
  });

  test("rate limited: espera y no guarda", async () => {
    st.rows = [row({ data: SIN() })];
    st.limited = true;
    expect(await signSolicitudByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "demasiados_intentos", retryAfter: 30 });
    expect(st.rows[0].data.sa_firma).toBeUndefined();
  });
});

describe("la solicitud en la pantalla del enlace", () => {
  test("previewByToken trae también el texto de la solicitud con el código de vinculación", async () => {
    const r = await previewByToken(TOKEN);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.solicitud.title).toBe("NOTA DE SOLICITUD DE MEMBRESÍA.");
      expect(r.solicitud.signature.codigo).toBe("geQaSJR596596");
    }
  });

  test("firmarPageData: solicitudFirmada refleja lo que hay en el borrador", async () => {
    st.rows = [row({ data: { ...DATA } })];
    const sin = await firmarPageData(TOKEN);
    expect(sin).toMatchObject({ state: "ok", solicitudFirmada: false });
    st.rows = [row()];
    const con = await firmarPageData(TOKEN);
    expect(con).toMatchObject({ state: "ok", solicitudFirmada: true });
    if (con.state === "ok") expect(con.solicitud?.title).toBe("NOTA DE SOLICITUD DE MEMBRESÍA.");
  });

  test("una firma guardada que no es un PNG no cuenta como firmada", async () => {
    st.rows = [row({ data: { ...DATA, ...SA_SIGNED, sa_firma: "basura" } })];
    expect(await firmarPageData(TOKEN)).toMatchObject({ state: "ok", solicitudFirmada: false });
  });
});

describe("la solicitud firmada tiene que ser la que la persona vio", () => {
  test("al firmar guarda el hash del contenido que se le mostró", async () => {
    st.rows = [row({ data: { ...DATA } })];
    await signSolicitudByToken(TOKEN, FIRMA);
    expect(st.rows[0].data.sa_hash).toBe(saHash());
  });

  test("si después de firmar cambian sus datos (p. ej. el equipo corrige el DNI), la firma ya no vale: se pide firmar de nuevo", async () => {
    st.rows = [row({ data: { ...DATA } })];
    await signSolicitudByToken(TOKEN, FIRMA);
    st.rows[0].data.dni = "99999999";
    expect(await firmarPageData(TOKEN)).toMatchObject({ state: "ok", solicitudFirmada: false });
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "solicitud_pendiente" });
    expect(leads()).toHaveLength(0);
  });

  test("una firma guardada sin hash (enlace viejo) tampoco cuenta", async () => {
    st.rows = [row({ data: { ...DATA, sa_firma: FIRMA, sa_firmada_at: "2026-12-18T15:00:00.000Z" } })];
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "solicitud_pendiente" });
  });

  test("ONG sin razón social o CUIT: no se guarda ninguna firma (documento_no_disponible)", async () => {
    st.rows = [row({ data: { ...DATA } })];
    st.org = {};
    expect(await signSolicitudByToken(TOKEN, FIRMA)).toEqual({ ok: false, error: "documento_no_disponible" });
    expect(st.rows[0].data.sa_firma).toBeUndefined();
  });

  test("la fecha del texto guardado es la del día en que firmó la solicitud", async () => {
    st.rows = [row({ data: { ...DATA, ...SA_SIGNED, sa_firmada_at: "2026-12-10T15:00:00.000Z" } })];
    expect(await submitByToken(TOKEN, FIRMA)).toEqual({ ok: true });
    const p = st.inserts.find((i) => i.table === "lead_firmas")?.payload as Record<string, unknown>;
    expect(String(p.texto)).toContain("Buenos Aires, 10 de diciembre de 2026.");
    expect(p.firmada_at).toBe("2026-12-10T15:00:00.000Z");
  });
});
