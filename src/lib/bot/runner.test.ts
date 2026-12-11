import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TurnoDeps } from "./flows/turnos";
import { renderPlainText, type OutMessage } from "./out-message";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  seq: 0,
  failUpdate: undefined as string | undefined,
  failInsert: undefined as string | undefined,
}));
vi.mock("./conversation-lock", () => ({ withConversationLock: (_db: unknown, _id: string, fn: () => Promise<unknown>) => fn() }));
const sendMessage = vi.hoisted(() => vi.fn());
const recordOutbound = vi.hoisted(() => vi.fn());
const classifyReply = vi.hoisted(() => vi.fn());

// Admin client en memoria: select/eq/neq/or/limit/single/maybeSingle/then, insert, update.
function table(name: string) {
  const rows = () => (db.tables[name] ??= []);
  return {
    select() {
      const filters: ((r: Row) => boolean)[] = [];
      const find = () => rows().filter((r) => filters.every((f) => f(r)));
      const b = {
        eq(c: string, v: unknown) {
          filters.push((r) => r[c] === v);
          return b;
        },
        neq(c: string, v: unknown) {
          filters.push((r) => r[c] !== v);
          return b;
        },
        // Formato PostgREST simple: `col.eq."valor",col2.eq."valor2"`.
        or(expr: string) {
          const conds = expr.split(",").map((s) => {
            const m = /^(\w+)\.eq\."(.*)"$/.exec(s)!;
            return [m[1], m[2]] as const;
          });
          filters.push((r) => conds.some(([c, v]) => r[c] === v));
          return b;
        },
        ilike(c: string, p: string) {
          const re = new RegExp(`^${p.replace(/%/g, ".*")}$`, "i");
          filters.push((r) => re.test(String(r[c] ?? "")));
          return b;
        },
        in(c: string, v: unknown[]) {
          filters.push((r) => v.includes(r[c]));
          return b;
        },
        limit: () => b,
        order: () => b,
        single: async () => {
          const r = find()[0];
          return r ? { data: r, error: null } : { data: null, error: { message: "not found" } };
        },
        maybeSingle: async () => ({ data: find()[0] ?? null, error: null }),
        then(res: (v: { data: Row[]; error: null }) => unknown) {
          return Promise.resolve({ data: find(), error: null }).then(res);
        },
      };
      return b;
    },
    insert(row: Row) {
      const r = { id: `${name}-${++db.seq}`, ...row };
      const fail = db.failInsert === name;
      if (!fail) rows().push(r);
      const res = Promise.resolve({ error: fail ? { message: "boom" } : null });
      return Object.assign(res, {
        select: () => ({
          single: async () => (fail ? { data: null, error: { message: "boom" } } : { data: r, error: null }),
        }),
      });
    },
    update(patch: Row) {
      return {
        eq: (c: string, v: unknown) => {
          const extra: ((r: Row) => boolean)[] = [];
          const run = async () => {
            if (db.failUpdate === name) return { error: { message: "boom" } };
            rows()
              .filter((r) => r[c] === v && extra.every((f) => f(r)))
              .forEach((r) => Object.assign(r, patch));
            return { error: null };
          };
          const q = {
            not: (col: string, op: string, val: unknown) => (
              op === "is" && val === null && extra.push((r) => (r[col] ?? null) !== null), q
            ),
            then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => run().then(ok, ko),
          };
          return q;
        },
      };
    },
  };
}

const TID = "11111111-1111-4111-8111-111111111111";
const CREDS = { appSecret: "s", verifyToken: "v", graphToken: "g" };
vi.mock("@/lib/usage/usage", () => ({ bumpUsage: vi.fn(async () => ({ level: "ok", monthTotal: 0, limit: null })) }));
const getTenantDb = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/db", async (orig) => ({ ...(await orig<object>()), getTenantDb }));
const ongVars = vi.hoisted(() => ({ name: "ONG B", calls: 0 }));
vi.mock("@/lib/brand/ong-text", () => ({
  getOngTextVars: async () => ({ name: (ongVars.calls++, ongVars.name), legalName: null, email: null, phone: null, address: null }),
}));
vi.mock("@/lib/platform/tenants", () => ({ getTenantSiteBase: async () => "https://ong-b.example" }));
vi.mock("@/lib/meta/send-for-tenant", () => ({ sendMessageForTenant: sendMessage }));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound, recordInbound: vi.fn() }));
vi.mock("./nlu", async (importOriginal) => ({ ...(await importOriginal<typeof import("./nlu")>()), classifyReply }));
// Intérprete contextual: por defecto apagado (flag false, sin historial) para que nada de lo existente cambie.
const interpretTurn = vi.hoisted(() => vi.fn());
const loadInterpreterEnabled = vi.hoisted(() => vi.fn());
const loadRecentContext = vi.hoisted(() => vi.fn());
vi.mock("./interpreter", async (importOriginal) => ({ ...(await importOriginal<typeof import("./interpreter")>()), interpretTurn }));
// Modo conversacional: por defecto apagado; el flag `enabled` sigue saliendo de loadInterpreterEnabled (una sola lectura por turno).
const loadInterpreterSettings = vi.hoisted(() => vi.fn());
vi.mock("./interpreter-config", () => ({ loadInterpreterEnabled, loadInterpreterSettings }));
const extraerDatos = vi.hoisted(() => vi.fn());
vi.mock("./datos-extractor", () => ({ extraerDatos }));
vi.mock("./context", async (importOriginal) => ({ ...(await importOriginal<typeof import("./context")>()), loadRecentContext }));
const buildKnowledgeBase = vi.hoisted(() => vi.fn());
vi.mock("./knowledge-base", async (importOriginal) => {
  const real = await importOriginal<typeof import("./knowledge-base")>();
  buildKnowledgeBase.mockImplementation(real.buildKnowledgeBase);
  return { ...real, buildKnowledgeBase };
});
const loadBotFaqSpy = vi.hoisted(() => vi.fn());
vi.mock("./faq-data", async (importOriginal) => {
  const real = await importOriginal<typeof import("./faq-data")>();
  loadBotFaqSpy.mockImplementation(real.loadBotFaq);
  return { ...real, loadBotFaq: loadBotFaqSpy };
});
const coalesceBurst = vi.hoisted(() => vi.fn());
vi.mock("./burst", () => ({ coalesceBurst }));
beforeEach(() => {
  coalesceBurst.mockReset().mockImplementation(async (_d: unknown, _c: string, _i: string, t: string) => ({ action: "run", text: t }));
  interpretTurn.mockReset().mockResolvedValue(null);
  loadInterpreterEnabled.mockReset().mockResolvedValue(false);
  loadInterpreterSettings.mockReset().mockImplementation(async () => ({ enabled: await loadInterpreterEnabled(), conversational: false }));
  loadRecentContext.mockReset().mockResolvedValue([]);
  buildKnowledgeBase.mockClear();
  loadBotFaqSpy.mockClear();
});

const SITE_URL = "https://ong-b.example";
import { assertAllScoped } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import { COPY } from "./copy";
import { fillOng } from "@/lib/brand/ong-fill";

const ONG_B = { name: "ONG B", legalName: null, email: null, phone: null, address: null };
import { runBot } from "./runner";

const session = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ state: "menu", retries: 0, consent: false, answers: {}, ...over });

const BORRADORES = "asociacion_borradores";

/** Borrador completo que pasa `asociacionDatosSchema`. */
const VALID_DRAFT: Record<string, string> = {
  nombre: "Ana", apellido: "García", fecha_nacimiento: "1992-01-01", edad: "34", dni: "30123456",
  email: "ana@x.com", telefono: "5491100000000", codigo_vinculacion: "geQaSJR596596", numero_tramite: "123456",
  domicilio: "Av. Siempreviva 742", localidad: "Olivos", provincia: "Buenos Aires",
  medico_tratante: "Dra. Prueba", medico_matricula: "MN 12345", diagnostico: "Dolor crónico",
};

function seedConv(over: Row = {}) {
  db.tables = {
    conversations: [
      {
        id: "c1",
        channel: "whatsapp",
        external_id: "5491100000000",
        contact_name: "Ana",
        last_inbound_at: new Date().toISOString(),
        bot_active: true,
        handled_by: "bot",
        bot_state: session(),
        contact_id: null,
        lead_id: null,
        ...over,
      },
    ],
    contacts: [],
    leads: [],
    consents: [],
    members: [],
    [BORRADORES]: [],
  };
}

/** Mensajes enviados (OutMessage) en orden. */
const sentMsgs = (): OutMessage[] => sendMessage.mock.calls.map((c) => c[3] as OutMessage);
/** Texto de todos los mensajes enviados, para matchear. */
const sentText = () => sentMsgs().map(renderPlainText).join("\n\n");
const botState = () => JSON.parse(db.tables.conversations[0].bot_state as string);

const DOCTORS = [
  { id: "d1", full_name: "Dra. Pérez", especialidad: "Clínica", avatar_url: null, matricula: null, refeps: null },
];
function fakeTurno(over: Partial<TurnoDeps> = {}): TurnoDeps {
  return {
    listDoctors: vi.fn(async () => DOCTORS),
    listDays: vi.fn(async () => [{ dayKey: "2026-12-10", label: "Jue 10/12", count: 2 }]),
    listSlots: vi.fn(async () => []),
    book: vi.fn(async () => ({ ok: true })),
    tz: "UTC",
    ...over,
  };
}

beforeEach(() => {
  getTenantDb.mockReset().mockImplementation((tenantId: string) => ({ tenantId, from: (t: string) => table(t) }));
  sendMessage.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.out" });
  recordOutbound.mockReset().mockResolvedValue(undefined);
  classifyReply.mockReset();
  db.seq = 0;
  db.failInsert = undefined;
  db.failUpdate = undefined;
  seedConv();
});

describe("runBot", () => {
  test("bot inactivo no responde", async () => {
    seedConv({ bot_active: false });
    await runBot(TID, "c1", "hola");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(classifyReply).not.toHaveBeenCalled();
  });

  test("atiende un humano: bot no responde", async () => {
    seedConv({ handled_by: "human" });
    await runBot(TID, "c1", "hola");
    expect(sendMessage).not.toHaveBeenCalled();
  });

  test("responde y persiste el estado avanzado", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await runBot(TID, "c1", "1");
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const m = sentMsgs()[0];
    expect(m.body).toContain("estado de tu REPROCANN");
    expect(m.buttons?.map((b) => b.id)).toEqual(["activo", "inactivo"]);
    expect(botState().state).toBe("asoc_estado");
    expect(recordOutbound).toHaveBeenCalledWith(TID, {
      conversationId: "c1",
      text: renderPlainText(m),
      messageExternalId: "wamid.out",
    });
  });

  test("toque de botón (optionId) avanza SIN llamar al NLU", async () => {
    await runBot(TID, "c1", "🤝 Quiero asociarme", "asociarme");
    expect(classifyReply).not.toHaveBeenCalled();
    expect(botState().state).toBe("asoc_estado");
    expect(sentMsgs()[0].buttons?.map((b) => b.id)).toEqual(["activo", "inactivo"]);
  });

  test("optionId viejo (de otro estado) reenvía el mensaje actual sin avanzar ni sumar reintento", async () => {
    await runBot(TID, "c1", "Lo tengo activo", "activo");
    expect(classifyReply).not.toHaveBeenCalled();
    expect(botState()).toMatchObject({ state: "menu", retries: 0 });
  });

  test("avanzar sin handoff no crea lead ni contacto", async () => {
    await runBot(TID, "c1", null, "asociarme");
    await runBot(TID, "c1", null, "activo");
    const conv = db.tables.conversations[0];
    expect(botState().state).toBe("consentimiento");
    expect(db.tables.leads).toHaveLength(0);
    expect(db.tables.contacts).toHaveLength(0);
    expect(conv.lead_id).toBeNull();
    expect(conv.contact_id).toBeNull();
  });

  test("las opciones del mensaje actual se pasan al NLU", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "guias" });
    await runBot(TID, "c1", "guias");
    expect(classifyReply.mock.calls[0][0].options.map((o: { id: string }) => o.id)).toEqual([
      "asociarme",
      "consultas",
      "guias",
    ]);
    expect(botState().state).toBe("guias");
  });

  test("no entendido: primero el aviso y al final el mensaje interactivo", async () => {
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "eh?");
    const msgs = sentMsgs();
    expect(msgs).toHaveLength(2);
    expect(msgs[0].body).toBe(COPY.noEntendido);
    expect(msgs[1].buttons?.length).toBe(3);
    expect(recordOutbound).toHaveBeenCalledTimes(2);
    expect(botState().retries).toBe(1);
  });

  test("si el envío falla NO avanza el estado ni crea registros", async () => {
    sendMessage.mockResolvedValue({ ok: false, error: "(#131030) Recipient phone number not in allowed list" });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    const before = db.tables.conversations[0].bot_state;
    await runBot(TID, "c1", "1");
    const conv = db.tables.conversations[0];
    expect(conv.bot_state).toBe(before);
    expect(conv.lead_id).toBeNull();
    expect(db.tables.leads).toHaveLength(0);
    expect(db.tables.consents).toHaveLength(0);
    expect(recordOutbound).not.toHaveBeenCalled();
  });

  test("sendMessage que tira se trata como envío fallido (no escapa la excepción)", async () => {
    sendMessage.mockRejectedValue(new Error("network down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = db.tables.conversations[0].bot_state;
    await expect(runBot(TID, "c1", null, "asociarme")).resolves.toBeUndefined();
    expect(db.tables.conversations[0].bot_state).toBe(before);
    err.mockRestore();
  });

  test("envíos fallidos repetidos no suman reintentos hasta derivar", async () => {
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "hola");
    await runBot(TID, "c1", "hola?");
    await runBot(TID, "c1", "holaa");
    const conv = db.tables.conversations[0];
    expect(conv.bot_active).toBe(true);
    expect(botState().retries).toBe(0);
  });

  test("el envío usa sendMessageForTenant con el tenantId de la conversación (dos ONG)", async () => {
    const OTRA = "22222222-2222-4222-8222-222222222222";
    await runBot(TID, "c1", null, "asociarme");
    seedConv({ bot_state: session() });
    await runBot(OTRA, "c1", null, "asociarme");
    expect(sendMessage.mock.calls.map((c) => c[0])).toEqual([TID, OTRA]);
  });

  test("integration_missing no rompe el turno ni reintenta ni avanza el estado", async () => {
    sendMessage.mockResolvedValue({ ok: false, error: "integration_missing" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = db.tables.conversations[0].bot_state;
    await expect(runBot(TID, "c1", null, "asociarme")).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(db.tables.conversations[0].bot_state).toBe(before);
    err.mockRestore();
  });

  test("limit_reached deja la conversación derivada a humano sin bucle", async () => {
    sendMessage.mockResolvedValue({ ok: false, error: "limit_reached" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = db.tables.conversations[0].bot_state;
    await runBot(TID, "c1", null, "asociarme");
    const conv = db.tables.conversations[0];
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(conv).toMatchObject({ handled_by: "human", bot_active: false });
    expect(conv.bot_state).toBe(before);
    err.mockRestore();
  });

  test("derivación a humano se guarda aunque el envío falle", async () => {
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    seedConv({ bot_state: session({ state: "consultas" }) });
    await runBot(TID, "c1", null, "otra_consulta");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(conv.lead_id).toBeTruthy();
    expect(db.tables.leads[0].status).toBe("handoff");
    expect(recordOutbound).not.toHaveBeenCalled();
  });

  test("handoff apaga el bot y marca lead", async () => {
    seedConv({ bot_state: session({ state: "consultas" }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "4");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(conv.lead_id).toBeTruthy();
    expect(conv.contact_id).toBeTruthy();
    expect(db.tables.leads[0]).toMatchObject({ status: "handoff", channel_source: "whatsapp" });
    expect(db.tables.contacts[0]).toMatchObject({ phone: "5491100000000", display_name: "Ana" });
  });

  test("no envía por WhatsApp fuera de 24h", async () => {
    seedConv({ last_inbound_at: new Date(Date.now() - 25 * 3600_000).toISOString() });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await runBot(TID, "c1", "1");
    expect(sendMessage).not.toHaveBeenCalled();
  });

  test("aceptar consentimiento (asociación): consents datos_personales_salud y teléfono al borrador", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", null, "acepto");
    expect(db.tables.consents).toHaveLength(1);
    expect(db.tables.consents[0].kind).toBe("datos_personales_salud");
    const conv = db.tables.conversations[0];
    expect(conv.contact_id).toBe(db.tables.consents[0].contact_id);
    expect(db.tables.leads).toHaveLength(0);
    expect(botState().state).toBe("a_datos");
    expect(db.tables[BORRADORES][0].data).toEqual({ telefono: "5491100000000" });
  });

  test("aceptar consentimiento (turno): manda la lista de médicos y registra booking_whatsapp", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "turno" } }) });
    const turno = fakeTurno();
    await runBot(TID, "c1", null, "acepto", { turno });
    expect(turno.listDoctors).toHaveBeenCalled();
    const msgs = sentMsgs();
    expect(msgs).toHaveLength(1);
    expect(msgs[0].list?.rows.map((r) => r.id)).toEqual(["doc:d1"]);
    expect(db.tables.consents).toHaveLength(1);
    expect(db.tables.consents[0].kind).toBe("booking_whatsapp");
    expect(db.tables.leads).toHaveLength(0);
    expect(botState().state).toBe("t_medico");
    expect(db.tables[BORRADORES]).toHaveLength(0);
  });

  test("consentimiento con envío fallido: no registra consents", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "turno" } }) });
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    await runBot(TID, "c1", null, "acepto", { turno: fakeTurno() });
    expect(db.tables.consents).toHaveLength(0);
    expect(botState().state).toBe("consentimiento");
  });

  test("no aceptar consentimiento no registra consents", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "no_acepto" });
    await runBot(TID, "c1", "no acepto");
    expect(db.tables.consents).toHaveLength(0);
    expect(botState().state).toBe("fin");
  });

  test("falla el update de conversations => throw", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    db.failUpdate = "conversations";
    await expect(runBot(TID, "c1", "1")).rejects.toThrow(/conversations update/);
  });

  test("falla el insert de consents => throw", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "acepto" });
    db.failInsert = "consents";
    await expect(runBot(TID, "c1", "acepto")).rejects.toThrow(/consents insert/);
    // el estado NO avanzó: sigue en consentimiento y sin consent marcado
    const st = botState();
    expect(st.state).toBe("consentimiento");
    expect(st.consent).toBe(false);
    expect(db.tables.consents).toHaveLength(0);
  });
});

describe("pasos de texto libre", () => {
  test("texto en un paso a_* no llama al NLU y va al borrador", async () => {
    seedConv({ bot_state: session({ state: "a_nombre", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", "Ana María Pérez");
    expect(classifyReply).not.toHaveBeenCalled();
    expect(db.tables[BORRADORES][0].data).toEqual({ nombre: "Ana María", apellido: "Pérez" });
    expect(botState()).toMatchObject({ state: "a_nacimiento", answers: { flujo: "asociacion" } });
  });

  test("pregunta en a_nombre («Quiero saber precios»): se responde, no se guarda como nombre y se repite el paso", async () => {
    seedConv({ bot_state: session({ state: "a_nombre", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
    await runBot(TID, "c1", "Quiero saber precios");
    const txt = sentText();
    expect(txt).toContain("Consulta médica: $60.000");
    expect(txt).toContain("nombre completo");
    expect(botState()).toMatchObject({ state: "a_nombre", retries: 0 });
    expect(JSON.stringify(db.tables.conversations[0])).not.toContain("Quiero saber precios");
    expect(classifyReply).not.toHaveBeenCalled();
  });

  test("un solo nombre en a_nombre: error amable, no guarda nada y suma reintento", async () => {
    seedConv({ bot_state: session({ state: "a_nombre", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", "Ana");
    expect(db.tables[BORRADORES]).toHaveLength(0);
    expect(botState()).toMatchObject({ state: "a_nombre", retries: 1 });
    expect(sentMsgs().map((m) => m.body).join("\n")).toContain("nombre y apellido juntos");
  });

  test("sesión vieja guardada en a_apellido: vuelve a la bienvenida sin error", async () => {
    seedConv({ bot_state: session({ state: "a_apellido", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", "Pérez");
    expect(botState().state).toBe("menu");
    expect(sentMsgs().length).toBeGreaterThan(0);
    expect(db.tables[BORRADORES]).toHaveLength(0);
  });

  test("texto en un paso t_* de datos no llama al NLU", async () => {
    seedConv({
      bot_state: session({
        state: "t_nombre",
        consent: true,
        answers: { flujo: "turno", doctorId: "d1", dia: "2026-12-10", slot: "2026-12-10T13:00:00.000Z", duracion: "30" },
      }),
    });
    await runBot(TID, "c1", "Ana Gómez", null, { turno: fakeTurno() });
    expect(classifyReply).not.toHaveBeenCalled();
    expect(botState()).toMatchObject({ state: "t_dni", answers: { t_nombre: "Ana Gómez" } });
  });

  test("toque en una lista t_* va a advanceTurno", async () => {
    seedConv({ bot_state: session({ state: "t_medico", consent: true, answers: { flujo: "turno" } }) });
    const turno = fakeTurno();
    await runBot(TID, "c1", "Dra. Pérez", "doc:d1", { turno });
    expect(classifyReply).not.toHaveBeenCalled();
    expect(turno.listDays).toHaveBeenCalledWith("d1");
    expect(botState()).toMatchObject({ state: "t_dia", answers: { flujo: "turno", doctorId: "d1" } });
    expect(sentMsgs()[0].list?.rows[0].id).toBe("day:2026-12-10");
  });

  test("«quiero hablar con una persona» en un paso de datos deriva sin LLM", async () => {
    seedConv({ bot_state: session({ state: "a_domicilio", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", "quiero hablar con una persona");
    expect(classifyReply).not.toHaveBeenCalled();
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });

  test.each([
    ["a_nombre", { flujo: "asociacion" }],
    ["t_nombre", { flujo: "turno", doctorId: "d1", dia: "2026-12-10", slot: "2026-12-10T13:00:00.000Z", duracion: "30" }],
    ["a_firma", { flujo: "asociacion" }],
  ])("la palabra sola «persona» en %s deriva y no se guarda como dato", async (state, answers) => {
    seedConv({ bot_state: session({ state, consent: true, answers }) });
    await runBot(TID, "c1", "persona", null, { turno: fakeTurno() });
    expect(classifyReply).not.toHaveBeenCalled();
    expect(db.tables.conversations[0].handled_by).toBe("human");
    expect(db.tables[BORRADORES]).toHaveLength(0);
    expect(botState().answers.t_nombre).toBeUndefined();
  });

  test("la palabra sola «humano» en un estado de botones deriva (capa determinista del NLU)", async () => {
    const real = await vi.importActual<typeof import("./nlu")>("./nlu");
    classifyReply.mockImplementation(real.classifyReply);
    await runBot(TID, "c1", "humano");
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });

  test("«persona» dentro de un domicilio se guarda normal", async () => {
    seedConv({ bot_state: session({ state: "a_domicilio", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", "Pasaje La Persona 123");
    expect(db.tables.conversations[0].handled_by).toBe("bot");
    expect(db.tables[BORRADORES][0].data).toEqual({ domicilio: "Pasaje La Persona 123" });
    expect(botState().state).toBe("a_localidad");
  });

  test("el diagnóstico se omite del historial: messages y preview, el borrador conserva el real", async () => {
    const DIAG = "Fibromialgia con dolor crónico lumbar";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    seedConv({
      bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion" } }),
      last_message_preview: DIAG,
    });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, diagnostico: "" } }];
    db.tables.messages = [
      { id: "m0", conversation_id: "c1", external_id: "w0", text: "Av. Siempreviva 742" },
      { id: "m1", conversation_id: "c1", external_id: "w1", text: DIAG },
    ];
    sendMessage.mockResolvedValue({ ok: false, error: "caído" }); // aun si el envío falla
    await runBot(TID, "c1", DIAG, null, {}, "w1");
    expect(db.tables.messages.map((m) => m.text)).toEqual(["Av. Siempreviva 742", "[dato de salud omitido]"]);
    expect(db.tables.conversations[0].last_message_preview).toBe("[dato de salud omitido]");
    expect(db.tables[BORRADORES][0].data).toMatchObject({ diagnostico: DIAG });
    expect(JSON.stringify(err.mock.calls)).not.toContain("Fibromialgia");
    err.mockRestore();
  });

  describe("diagnóstico fuera del historial aunque no se guarde borrador", () => {
    const RED = "[dato de salud omitido]";
    const seedDiag = (retries = 0) => {
      seedConv({
        bot_state: session({ state: "a_diagnostico", consent: true, retries, answers: { flujo: "asociacion" } }),
        last_message_preview: "SECRETO",
      });
      db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, diagnostico: "" } }];
      db.tables.messages = [{ id: "m1", conversation_id: "c1", external_id: "w1", text: "SECRETO" }];
    };

    test("respuesta de más de 600 caracteres: se omite y no hay borrador", async () => {
      seedDiag();
      await runBot(TID, "c1", "x".repeat(601), null, {}, "w1");
      expect((db.tables[BORRADORES][0].data as Row).diagnostico).toBe("");
      expect(db.tables.messages[0].text).toBe(RED);
      expect(db.tables.conversations[0].last_message_preview).toBe(RED);
    });

    test("tercera inválida que deriva a una persona: también se omite", async () => {
      seedDiag(2);
      await runBot(TID, "c1", "x".repeat(601), null, {}, "w1");
      expect(botState().state).not.toBe("a_diagnostico");
      expect(db.tables.messages[0].text).toBe(RED);
      expect(db.tables.conversations[0].last_message_preview).toBe(RED);
    });

    test("«persona» es un intent global: no se omite y deriva", async () => {
      seedDiag();
      await runBot(TID, "c1", "persona", null, {}, "w1");
      expect(db.tables.messages[0].text).toBe("SECRETO");
      expect(db.tables.conversations[0].handled_by).toBe("human");
    });

    test("si la omisión falla se loguea una línea genérica sin texto", async () => {
      seedDiag();
      db.failUpdate = "messages";
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      await runBot(TID, "c1", "x".repeat(601), null, {}, "w1");
      expect(err).toHaveBeenCalledWith("[redaccion] no se pudo omitir un dato de salud del historial");
      expect(JSON.stringify(err.mock.calls)).not.toContain("xxxx");
      err.mockRestore();
    });
  });

  test("diagnóstico sin id de mensaje entrante: no lanza y el flujo sigue", async () => {
    seedConv({ bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, diagnostico: "" } }];
    await expect(runBot(TID, "c1", "Asma severa")).resolves.toBeUndefined();
    expect(botState().state).toBe("a_resumen");
  });

  test("el diagnóstico va al borrador y NUNCA a conversations", async () => {
    const DIAG = "Fibromialgia con dolor crónico lumbar";
    seedConv({ bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, diagnostico: "" } }];
    await runBot(TID, "c1", DIAG);
    expect(classifyReply).not.toHaveBeenCalled();
    expect(db.tables[BORRADORES][0].data).toMatchObject({ diagnostico: DIAG });
    expect(JSON.stringify(db.tables.conversations)).not.toContain(DIAG);
    expect(JSON.stringify(db.tables.conversations)).not.toContain("Fibromialgia");
    // Resumen desde el borrador, sin el diagnóstico.
    expect(botState().state).toBe("a_resumen");
    const m = sentMsgs()[0];
    expect(m.body).toContain("30123456");
    expect(m.body).not.toContain("Fibromialgia");
    expect(m.buttons?.map((b) => b.id)).toEqual(["confirmar", "corregir"]);
  });

  test("DNI ya socio al armar el resumen: mensaje informativo y derivación", async () => {
    seedConv({ bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, diagnostico: "" } }];
    db.tables.members = [{ id: "m1", dni: "30123456" }];
    await runBot(TID, "c1", "Dolor crónico");
    expect(sentText()).toContain(fillOng(COPY.asoc.existente.socio, ONG_B));
    expect(sentText()).not.toContain("Revisá que tus datos");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(db.tables.leads.at(-1)).toMatchObject({ status: "handoff" });
  });

  test("DNI con lead abierto: mensaje informativo y derivación", async () => {
    seedConv({ bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, diagnostico: "" } }];
    db.tables.leads = [{ id: "l0", dni: "30123456", status: "nuevo" }];
    await runBot(TID, "c1", "Dolor crónico");
    expect(sentText()).toContain(fillOng(COPY.asoc.existente.lead_abierto, ONG_B));
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });
});

describe("envío parcial y listas t_*", () => {
  test("primer mensaje enviado y el segundo falla: no persiste y solo el primero va a la bandeja", async () => {
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    sendMessage
      .mockResolvedValueOnce({ ok: true, messageId: "wamid.1" })
      .mockResolvedValueOnce({ ok: false, error: "x" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = db.tables.conversations[0].bot_state;
    await runBot(TID, "c1", "eh?");
    err.mockRestore();
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(db.tables.conversations[0].bot_state).toBe(before);
    expect(recordOutbound).toHaveBeenCalledTimes(1);
    expect(recordOutbound).toHaveBeenCalledWith(TID, { conversationId: "c1", text: COPY.noEntendido, messageExternalId: "wamid.1" });
  });

  test.each([
    ["t_medico", { flujo: "turno" }],
    ["t_dia", { flujo: "turno", doctorId: "d1" }],
    ["t_hora", { flujo: "turno", doctorId: "d1", dia: "2026-12-10", pagina: "0" }],
  ])("texto libre en %s nunca llama al NLU", async (state, answers) => {
    seedConv({ bot_state: session({ state, consent: true, answers }) });
    const slots = [{ starts_at: "2026-12-10T13:00:00.000Z", ends_at: "2026-12-10T13:30:00.000Z" }];
    await runBot(TID, "c1", "el que sea más temprano", null, { turno: fakeTurno({ listSlots: vi.fn(async () => slots) }) });
    expect(classifyReply).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalled();
  });
});

describe("reserva confirmada", () => {
  const ready = () =>
    session({
      state: "t_confirmar",
      consent: true,
      answers: {
        flujo: "turno", doctorId: "d1", dia: "2026-12-10", slot: "2026-12-10T13:00:00.000Z", duracion: "30",
        t_nombre: "Ana Gómez", t_dni: "30123456", t_email: "ana@x.com",
      },
    });

  test("book ok + envío fallido: se persiste fin (sin datos del turno) y no se reserva dos veces", async () => {
    seedConv({ bot_state: ready() });
    const turno = fakeTurno();
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno });
    err.mockRestore();
    expect(turno.book).toHaveBeenCalledTimes(1);
    expect(botState()).toEqual({ state: "fin", retries: 0, consent: true, answers: { flujo: "turno" }, touchedAt: expect.any(String) });
    expect(db.tables.conversations[0].handled_by).toBe("bot");

    sendMessage.mockResolvedValue({ ok: true, messageId: "wamid.out" });
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno });
    expect(turno.book).toHaveBeenCalledTimes(1);
    expect(botState().state).toBe("menu");
  });
});

describe("reserva confirmada: vínculo con la bandeja", () => {
  const ready = () =>
    session({
      state: "t_confirmar",
      consent: true,
      answers: {
        flujo: "turno", doctorId: "d1", dia: "2026-12-10", slot: "2026-12-10T13:00:00.000Z", duracion: "30",
        t_nombre: "Ana Gómez", t_dni: "30123456", t_email: "ana@x.com",
      },
    });
  const booked = () => fakeTurno({ book: vi.fn(async () => ({ ok: true, leadId: "lead-n", contactId: "cont-n" })) });

  test("la conversación queda con contact_id y lead_id del turno", async () => {
    seedConv({ bot_state: ready() });
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno: booked() });
    expect(db.tables.conversations[0].lead_id).toBe("lead-n");
    expect(db.tables.conversations[0].contact_id).toBe("cont-n");
  });

  test("no pisa un lead_id ni un contact_id existentes", async () => {
    seedConv({ bot_state: ready(), lead_id: "lead-old", contact_id: "cont-old" });
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno: booked() });
    expect(db.tables.conversations[0].lead_id).toBe("lead-old");
    expect(db.tables.conversations[0].contact_id).toBe("cont-old");
  });

  test("completa solo el que falta", async () => {
    seedConv({ bot_state: ready(), contact_id: "cont-old" });
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno: booked() });
    expect(db.tables.conversations[0].lead_id).toBe("lead-n");
    expect(db.tables.conversations[0].contact_id).toBe("cont-old");
  });

  test("lead que falló: contacto completado, fin guardado, sin excepción", async () => {
    seedConv({ bot_state: ready() });
    const turno = fakeTurno({ book: vi.fn(async () => ({ ok: true, contactId: "cont-n" })) });
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno });
    expect(db.tables.conversations[0].lead_id).toBeNull();
    expect(db.tables.conversations[0].contact_id).toBe("cont-n");
    expect(botState().state).toBe("fin");
  });

  test("Instagram: no se vincula la conversación", async () => {
    const r = JSON.parse(ready());
    r.answers.t_telefono = "1155550000";
    seedConv({ channel: "instagram", external_id: "ig-1", bot_state: JSON.stringify(r) });
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno: booked() });
    expect(db.tables.conversations[0].lead_id).toBeNull();
    expect(db.tables.conversations[0].contact_id).toBeNull();
    expect(botState().state).toBe("fin");
  });

  test("los ids se guardan aunque falle el envío de la confirmación", async () => {
    seedConv({ bot_state: ready() });
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await runBot(TID, "c1", "Confirmar turno", "confirmar_turno", { turno: booked() });
    err.mockRestore();
    expect(db.tables.conversations[0].lead_id).toBe("lead-n");
    expect(db.tables.conversations[0].contact_id).toBe("cont-n");
  });
});

describe("borrador inválido o vencido", () => {
  test("resumen con borrador incompleto (cron lo limpió): reinicia en a_datos, sin resumen", async () => {
    seedConv({ bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { nombre: "Ana", dni: "30123456" } }];
    await runBot(TID, "c1", "Dolor crónico");
    expect(sentMsgs()).toHaveLength(1);
    expect(sentMsgs()[0].body).toContain(COPY.asoc.reiniciar);
    expect(sentMsgs()[0].body).toContain("Nombre y apellido: ");
    expect(botState()).toMatchObject({ state: "a_datos", retries: 0 });
    // En WhatsApp el teléfono no se vuelve a preguntar: se re-guarda del wa_id.
    expect(db.tables[BORRADORES][0].data).toMatchObject({ telefono: "5491100000000" });
    expect(db.tables.conversations[0].handled_by).toBe("bot");
  });

  test("confirmar con el borrador borrado: reinicia, sin link ni token", async () => {
    seedConv({ bot_state: session({ state: "a_resumen", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", null, "confirmar");
    expect(sentMsgs()).toHaveLength(1);
    expect(sentMsgs()[0].body).toContain(COPY.asoc.reiniciar);
    expect(sentMsgs()[0].body).toContain("Nombre y apellido: ");
    expect(sentMsgs().some((m) => m.link)).toBe(false);
    expect(botState().state).toBe("a_datos");
    expect(db.tables[BORRADORES].some((r) => r.token_hash)).toBe(false);
  });

  test("email que la web rechazaría: reinicia en vez de mandar un link inservible", async () => {
    seedConv({ bot_state: session({ state: "a_resumen", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT, email: "juan@gmail.com." } }];
    await runBot(TID, "c1", null, "confirmar");
    expect(sentMsgs().some((m) => m.link)).toBe(false);
    expect(db.tables[BORRADORES][0].token_hash).toBeUndefined();
    expect(botState().state).toBe("a_datos");
  });
});

describe("mensajes sin texto (audio, foto...)", () => {
  test("en a_dni responde soloTexto + la pregunta; estado y retries intactos (Review Focus 2)", async () => {
    const st = session({ state: "a_dni", retries: 1, consent: true, answers: { flujo: "asociacion" } });
    seedConv({ bot_state: st });
    await runBot(TID, "c1", null);
    const msgs = sentMsgs();
    expect(msgs.map((m) => m.body)).toEqual([COPY.soloTexto, COPY.asoc.prompts.a_dni]);
    expect(db.tables.conversations[0].bot_state).toBe(st);
    expect(classifyReply).not.toHaveBeenCalled();
  });

  test("en un t_* re-renderiza el estado con datos frescos", async () => {
    const st = session({ state: "t_medico", consent: true, answers: { flujo: "turno" } });
    seedConv({ bot_state: st });
    const turno = fakeTurno();
    await runBot(TID, "c1", "", null, { turno });
    const msgs = sentMsgs();
    expect(msgs[0].body).toBe(COPY.soloTexto);
    expect(msgs[1].list?.rows[0].id).toBe("doc:d1");
    expect(db.tables.conversations[0].bot_state).toBe(st);
  });

  test("en un estado de botones repite el mensaje con botones", async () => {
    await runBot(TID, "c1", null);
    const msgs = sentMsgs();
    expect(msgs[0].body).toBe(COPY.soloTexto);
    expect(msgs[1].buttons?.length).toBe(3);
    expect(botState()).toMatchObject({ state: "menu", retries: 0 });
  });
});

describe("link de firma", () => {
  test("confirmar el resumen manda el link; el token solo queda como hash", async () => {
    seedConv({ bot_state: session({ state: "a_resumen", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT } }];
    const logs: unknown[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a)),
    );
    await runBot(TID, "c1", "Confirmar", "confirmar");
    spies.forEach((s) => s.mockRestore());

    const m = sentMsgs()[0];
    expect(m.link?.label).toBe("Revisar y firmar");
    expect(m.link?.url.startsWith(`${SITE_URL}/asociarme/firmar/`)).toBe(true);
    const token = m.link!.url.slice(`${SITE_URL}/asociarme/firmar/`.length);
    expect(token.length).toBeGreaterThan(20);

    const persisted = JSON.stringify(db.tables);
    expect(persisted).not.toContain(token);
    expect(persisted).toContain(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(logs)).not.toContain(token);
    expect(JSON.stringify(recordOutbound.mock.calls)).not.toContain(token);
    expect(botState().state).toBe("a_firma");
  });

  test("demasiados_links: aviso de espera, sin link, sigue en a_resumen", async () => {
    seedConv({ bot_state: session({ state: "a_resumen", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [
      { id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT }, links_issued: 3, links_window_start: new Date().toISOString() },
    ];
    await runBot(TID, "c1", null, "confirmar");
    const msgs = sentMsgs();
    expect(msgs).toHaveLength(1);
    expect(msgs[0].body).toBe(COPY.asoc.demasiadosLinks);
    expect(msgs[0].link).toBeUndefined();
    expect(botState().state).toBe("a_resumen");
  });

  test("a_firma: «Nuevo enlace» manda otro link y sigue en a_firma", async () => {
    seedConv({ bot_state: session({ state: "a_firma", retries: 1, consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT } }];
    await runBot(TID, "c1", "Nuevo enlace", "nuevo_enlace");
    const m = sentMsgs()[0];
    expect(m.link?.url.startsWith(`${SITE_URL}/asociarme/firmar/`)).toBe(true);
    expect(botState()).toMatchObject({ state: "a_firma", retries: 0 });
  });

  test("a_firma: «Nuevo enlace» con demasiados_links avisa y sigue en a_firma", async () => {
    seedConv({ bot_state: session({ state: "a_firma", consent: true, answers: { flujo: "asociacion" } }) });
    db.tables[BORRADORES] = [
      { id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT }, links_issued: 3, links_window_start: new Date().toISOString() },
    ];
    await runBot(TID, "c1", null, "nuevo_enlace");
    expect(sentMsgs().map((m) => m.body)).toEqual([COPY.asoc.demasiadosLinks]);
    expect(botState().state).toBe("a_firma");
  });

  test("a_firma: texto suelto cuenta reintento y a la segunda deriva", async () => {
    seedConv({ bot_state: session({ state: "a_firma", consent: true, answers: { flujo: "asociacion" } }) });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "listo, ya firmé");
    expect(botState()).toMatchObject({ state: "a_firma", retries: 1 });
    expect(sentMsgs().at(-1)?.buttons?.[0].id).toBe("nuevo_enlace");
    await runBot(TID, "c1", "hola?");
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });
});

describe("corregir un dato", () => {
  test("domicilio completo vuelve al resumen desde el borrador, sin diagnóstico", async () => {
    seedConv({ bot_state: session({ state: "a_provincia", consent: true, answers: { flujo: "asociacion", corrigiendo: "domicilio" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT } }];
    await runBot(TID, "c1", "Córdoba");
    expect(botState()).toMatchObject({ state: "a_resumen", answers: { flujo: "asociacion" } });
    expect(db.tables[BORRADORES][0].data).toMatchObject({ provincia: "Córdoba" });
    expect(sentMsgs()[0].body).toContain("Córdoba");
    expect(sentMsgs()[0].body).not.toContain("Dolor crónico");
  });

  test("corrigiendo se persiste en answers mientras dura la corrección", async () => {
    seedConv({ bot_state: session({ state: "a_corregir", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", null, "grupo:domicilio");
    expect(botState()).toMatchObject({ state: "a_domicilio", answers: { flujo: "asociacion", corrigiendo: "domicilio" } });
  });

  test("instagram: la lista de corregir incluye Teléfono y un botón viejo reenvía la lista de 9 filas", async () => {
    seedConv({ channel: "instagram", external_id: "ig-1", bot_state: session({ state: "a_corregir", consent: true, answers: { flujo: "asociacion" } }) });
    await runBot(TID, "c1", null, "grupo:inexistente");
    expect(botState()).toMatchObject({ state: "a_corregir", retries: 0 });
    expect(sentMsgs()[0].list?.rows).toHaveLength(9);
    await runBot(TID, "c1", null, "grupo:telefono");
    expect(botState()).toMatchObject({ state: "a_telefono", answers: { corrigiendo: "telefono" } });
  });

  test("corregir el DNI a uno de un socio existente deriva por el resumen", async () => {
    seedConv({ bot_state: session({ state: "a_dni", consent: true, answers: { flujo: "asociacion", corrigiendo: "dni" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT } }];
    db.tables.members = [{ id: "m1", dni: "27111222" }];
    await runBot(TID, "c1", "27111222");
    expect(sentText()).toContain(fillOng(COPY.asoc.existente.socio, ONG_B));
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });

  test("el diagnóstico corregido no aparece en conversations", async () => {
    const DIAG = "Migraña crónica refractaria";
    seedConv({ bot_state: session({ state: "a_diagnostico", consent: true, answers: { flujo: "asociacion", corrigiendo: "diagnostico" } }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT } }];
    await runBot(TID, "c1", DIAG);
    expect(db.tables[BORRADORES][0].data).toMatchObject({ diagnostico: DIAG });
    expect(JSON.stringify(db.tables.conversations)).not.toContain("Migraña");
    expect(botState().state).toBe("a_resumen");
  });
});

describe("bot_state", () => {
  test("answers solo guarda flujo y claves del turno", async () => {
    seedConv({
      bot_state: session({ state: "a_nombre", consent: true, answers: { flujo: "asociacion", diagnostico: "secreto" } }),
    });
    await runBot(TID, "c1", "Ana");
    expect(botState().answers).toEqual({ flujo: "asociacion" });
    expect(Object.keys(botState()).sort()).toEqual(["answers", "consent", "retries", "state", "touchedAt"]);
  });
});

describe("horario de atención en handoff", () => {
  const closed = { tz: "UTC", days: { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null } };
  const open = { tz: "UTC", days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: "00:00", close: "23:59" }])) };
  const NORMAL = /la recibe una persona del equipo/;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    seedConv({ last_inbound_at: new Date().toISOString() });
  });
  afterEach(() => vi.useRealTimers());

  test("fuera de horario: avisa horario, lead queda en handoff", async () => {
    seedConv({ last_inbound_at: new Date().toISOString(), bot_state: session({ state: "consultas" }) });
    db.tables.business_settings = [{ key: "business_hours", value: closed }];
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "4");
    expect(sentText()).toMatch(/horario de atención/);
    expect(sentText()).not.toMatch(NORMAL);
    expect(db.tables.leads[0].status).toBe("handoff");
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });

  test("dentro de horario: respuesta normal de handoff", async () => {
    seedConv({ last_inbound_at: new Date().toISOString(), bot_state: session({ state: "consultas" }) });
    db.tables.business_settings = [{ key: "business_hours", value: open }];
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "4");
    expect(sentText()).toMatch(NORMAL);
    expect(sentText()).not.toMatch(/fuera del horario/);
  });

  test("tz inválida: no tira, se comporta como siempre abierto", async () => {
    seedConv({ last_inbound_at: new Date().toISOString(), bot_state: session({ state: "consultas" }) });
    db.tables.business_settings = [{ key: "business_hours", value: { ...closed, tz: "No/Existe" } }];
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "4");
    expect(sentText()).toMatch(NORMAL);
    expect(db.tables.leads[0].status).toBe("handoff");
  });

  test("sin config: siempre abierto (respuesta normal)", async () => {
    seedConv({ last_inbound_at: new Date().toISOString(), bot_state: session({ state: "consultas" }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "4");
    expect(sentText()).toMatch(NORMAL);
    expect(sentText()).not.toMatch(/fuera del horario/);
  });
});

describe("consultas: flujo del paciente", () => {
  beforeEach(() => seedConv({ bot_state: session() }));

  test("Consultas -> tema -> Ver más temas -> Otra consulta termina en handoff con el equipo a cargo", async () => {
    await runBot(TID, "c1", null, "consultas");
    expect(botState().state).toBe("consultas");
    expect(sentMsgs().at(-1)?.list?.rows).toHaveLength(9);
    await runBot(TID, "c1", null, "tema:costo");
    expect(botState().state).toBe("consulta_tema");
    await runBot(TID, "c1", null, "mas_temas");
    expect(botState().state).toBe("consultas");
    expect(db.tables.leads).toHaveLength(0);
    await runBot(TID, "c1", null, "otra_consulta");
    expect(sentText()).toMatch(/la recibe una persona del equipo/);
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(db.tables.leads[0].status).toBe("handoff");
    expect(conv.lead_id).toBeTruthy();
  });

  const ana = { full_name: "Dra. Ana", matricula: "MN 1", especialidad: "Clínica", refeps: "R-1", fee_amount: 70000, active: true, dni: "999", phone: "1155", email: "x@y.z" };
  const enConsultas = () => seedConv({ bot_state: session({ state: "consultas" }) });

  test("¿Cuánto cuesta? usa el precio cargado por la ONG, no el honorario del médico", async () => {
    enConsultas();
    db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000", valores: "Autocultivo: $90.000" } }];
    db.tables.doctors = [ana];
    await runBot(TID, "c1", null, "tema:costo");
    expect(sentText()).toContain("Consulta médica: $60.000");
    expect(sentText()).toContain("Autocultivo: $90.000");
    expect(sentText()).not.toContain("70.000");
  });

  test("¿Cuánto cuesta? sin carga de la ONG usa el honorario del médico", async () => {
    enConsultas();
    db.tables.doctors = [ana];
    await runBot(TID, "c1", null, "tema:costo");
    expect(sentText()).toContain("Consulta médica: $70.000");
  });

  test("Cuota mensual y dispensa: responde el texto cargado en Ajustes con {{cuota}} reemplazado", async () => {
    enConsultas();
    db.tables.business_settings = [{ key: "bot_faq", value: { cuota: "$40.000", dispensa: "La cuota mensual es de {{cuota}} y corresponde a una dispensa mínima de 10 gramos." } }];
    await runBot(TID, "c1", null, "tema:cuota");
    expect(sentText()).toContain("La cuota mensual es de $40.000 y corresponde a una dispensa mínima de 10 gramos.");
  });

  test("botón viejo otra_consulta de la bienvenida abre la lista de temas (no deriva)", async () => {
    await runBot(TID, "c1", null, "otra_consulta");
    expect(botState().state).toBe("consultas");
    expect(db.tables.conversations[0].bot_active).toBe(true);
    expect(db.tables.leads).toHaveLength(0);
  });

  test("fuera de horario, Otra consulta reemplaza la respuesta por el aviso de horario", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    try {
      seedConv({ last_inbound_at: new Date().toISOString(), bot_state: session({ state: "consulta_tema" }) });
      db.tables.business_settings = [
        { key: "business_hours", value: { tz: "UTC", days: { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null } } },
      ];
      await runBot(TID, "c1", null, "otra_consulta");
      expect(sentText()).toMatch(/horario de atención/);
      expect(sentText()).not.toMatch(/la recibe una persona/);
      expect(db.tables.leads[0].status).toBe("handoff");
    } finally {
      vi.useRealTimers();
    }
  });

  test("consulta_tema: número 1-3 mapea a los botones; una etiqueta de tema de la lista vieja también vale", async () => {
    seedConv({ bot_state: session({ state: "consulta_tema" }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "mas_temas" });
    await runBot(TID, "c1", "1");
    expect(classifyReply.mock.calls[0][0].options[0].id).toBe("mas_temas"); // 1 = primer botón
    expect(botState().state).toBe("consultas");
    seedConv({ bot_state: session({ state: "consulta_tema" }) });
    classifyReply.mockClear();
    classifyReply.mockResolvedValue({ kind: "option", optionId: "tema:costo" });
    await runBot(TID, "c1", "cuanto cuesta");
    expect(classifyReply.mock.calls[0][0].options.map((o: { id: string }) => o.id)).toContain("tema:costo");
    expect(botState().state).toBe("consulta_tema");
    classifyReply.mockClear();
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "4");
    expect(classifyReply.mock.calls[0][0].options.map((o: { id: string }) => o.id)).toEqual(["mas_temas", "otra_consulta", "inicio"]);
  });

  test("fuera de horario, Otra consulta conserva el pedido de dejar la consulta escrita", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    try {
      seedConv({ last_inbound_at: new Date().toISOString(), bot_state: session({ state: "consultas" }) });
      db.tables.business_settings = [
        { key: "business_hours", value: { tz: "UTC", days: { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null } } },
      ];
      await runBot(TID, "c1", null, "otra_consulta");
      expect(sentText()).toContain(COPY.consultas.fueraDeHorario);
    } finally {
      vi.useRealTimers();
    }
  });

  test("texto libre en la lista pasa por el NLU acotado con las filas como opciones", async () => {
    seedConv({ bot_state: session({ state: "consultas" }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "tema:cuota" });
    await runBot(TID, "c1", "como funciona la cuota");
    expect(classifyReply.mock.calls[0][0].options.map((o: { id: string }) => o.id)).toContain("tema:costo");
    expect(botState().state).toBe("consulta_tema");
  });
});

describe("pregunta del FAQ en un paso de botones", () => {
  test("en consentimiento: se responde el FAQ, se repite el consentimiento y no suma reintento (ni deriva)", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", retries: 1, consent: false, answers: { flujo: "asociacion" } }) });
    db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
    classifyReply.mockResolvedValue({ kind: "topic", topic: "costo" });
    await runBot(TID, "c1", "Hola cuánto cuesta o precios");
    const txt = sentText();
    expect(txt).toContain("Consulta médica: $60.000");
    expect(txt).toContain("¿Aceptás que tratemos tus datos?");
    expect(botState()).toMatchObject({ state: "consentimiento", retries: 1 });
    expect(db.tables.conversations[0].handled_by).toBe("bot");
  });

  test("en asoc_estado: lo mismo", async () => {
    seedConv({ bot_state: session({ state: "asoc_estado" }) });
    classifyReply.mockResolvedValue({ kind: "topic", topic: "tiempo" });
    await runBot(TID, "c1", "cuanto tarda?");
    expect(sentText()).toContain("Ministerio de Salud");
    expect(sentText()).toContain("estado de tu REPROCANN");
    expect(botState()).toMatchObject({ state: "asoc_estado", retries: 0 });
  });
});

describe("saludo con el menú ya mostrado", () => {
  test("«Ahora si?» no dice «no te entendimos» ni repite la bienvenida larga, y no suma reintento", async () => {
    seedConv({ bot_state: session() });
    await runBot(TID, "c1", "Ahora si?");
    expect(sentText()).toContain("Acá estamos");
    expect(sentText()).not.toContain("no te entendimos");
    expect(sentText()).not.toContain("Te damos la bienvenida");
    expect(sentMsgs().at(-1)?.buttons).toHaveLength(3);
    expect(botState().retries).toBe(0);
  });
});

describe("sesión fresca", () => {
  test("pedido de humano en el primer mensaje => handoff sin menú", async () => {
    seedConv({ bot_state: null });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "humano" });
    await runBot(TID, "c1", "necesito hablar con una persona");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(db.tables.leads[0].status).toBe("handoff");
    expect(sentText()).not.toContain("¿En qué podemos ayudarte hoy?");
  });

  test("pregunta del FAQ en el primer mensaje se responde directo (sin repetir la bienvenida larga)", async () => {
    seedConv({ bot_state: null });
    db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
    classifyReply.mockResolvedValue({ kind: "topic", topic: "costo" });
    await runBot(TID, "c1", "Hola cuánto cuesta asociarse");
    expect(sentText()).toContain("Consulta médica: $60.000");
    expect(sentText()).not.toContain("¿En qué podemos ayudarte hoy?");
    expect(botState().state).toBe("consulta_tema");
  });

  test("hola en sesión fresca sigue yendo al menú", async () => {
    seedConv({ bot_state: null });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "hola");
    expect(sentText()).toContain("¿En qué podemos ayudarte hoy?");
    expect(botState().state).toBe("menu");
  });

  test("«Hola» y enseguida «¿Cómo están?»: el segundo no repite el menú entero", async () => {
    seedConv({ bot_state: session({ state: "menu", touchedAt: new Date().toISOString() }) });
    await runBot(TID, "c1", "Como estan?");
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const m = sentMsgs()[0];
    expect(m.body).toContain("Elegí una de las opciones de arriba");
    expect(m.buttons).toBeUndefined();
    expect(sentText()).not.toContain("¿En qué podemos ayudarte hoy?");
    expect(botState().state).toBe("menu");
    expect(classifyReply).not.toHaveBeenCalled();
  });

  test("el mismo saludo con el menú mostrado hace rato sí lo vuelve a mostrar", async () => {
    seedConv({ bot_state: session({ state: "menu", touchedAt: new Date(Date.now() - 10 * 60_000).toISOString() }) });
    await runBot(TID, "c1", "como estan");
    expect(sentMsgs()[0].buttons?.map((b) => b.id)).toEqual(["asociarme", "consultas", "guias"]);
  });

  test("«Buenas!» como primer mensaje con el intérprete activo: bienvenida directa, sin «Te entiendo…» ni consultar al LLM", async () => {
    seedConv({ bot_state: null });
    loadInterpreterEnabled.mockResolvedValue(true);
    await runBot(TID, "c1", "Buenas!");
    expect(interpretTurn).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sentText()).toContain("¿En qué podemos ayudarte hoy?");
    expect(sentText()).not.toContain("Te entiendo");
  });

  test("sesión fresca: manda la bienvenida con los 3 botones y no procesa el evento", async () => {
    seedConv({ bot_state: null });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "2");
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const m = sentMsgs()[0];
    expect(m.body.startsWith("🌿 ¡Hola! ¡Te damos la bienvenida a ONG B!")).toBe(true);
    expect(m.body).not.toMatch(/The Green God|ONG A|\{\{/);
    expect(m.buttons?.map((b) => b.title)).toEqual(["🤝 Quiero asociarme", "💬 Consultas", "📚 Guías/Tutoriales"]);
    const conv = db.tables.conversations[0];
    expect(botState().state).toBe("menu");
    expect(conv.handled_by).toBe("bot");
  });
});

describe("el bot siempre corre con el cliente de UNA ONG (nunca sin tenant)", () => {
  const OTRA = "22222222-2222-4222-8222-222222222222";

  test("sin cliente inyectado: pide getTenantDb(tenantId) y lo usa para todo", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await runBot(TID, "c1", "1");
    expect(getTenantDb).toHaveBeenCalledWith(TID);
    expect(getTenantDb.mock.calls.every(([id]) => id === TID)).toBe(true);
    expect(recordOutbound.mock.calls.every(([id]) => id === TID)).toBe(true);
  });

  test("un cliente inyectado de otra ONG, o sin tenantId, se rechaza antes de leer nada", async () => {
    const foreign = { tenantId: OTRA, from: (t: string) => table(t) } as never;
    await expect(runBot(TID, "c1", "hola", null, { db: foreign })).rejects.toThrow(/no es de la ONG/);
    const sinTenant = { from: (t: string) => table(t) } as never; // p. ej. un cliente admin suelto
    await expect(runBot(TID, "c1", "hola", null, { db: sinTenant })).rejects.toThrow(/no es de la ONG/);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(recordOutbound).not.toHaveBeenCalled();
  });

  test("runBot(A, …) con getTenantDb real: horario, lead, contacto, consents y conversación solo de A", async () => {
    const f = fakeRestTenantDb(TID, (table, method) => {
      if (table === "conversations" && method === "GET")
        return [{ id: "c1", channel: "whatsapp", external_id: "5491100000000", contact_name: "Ana", last_inbound_at: new Date().toISOString(),
          bot_active: true, handled_by: "bot", bot_state: session({ state: "consultas" }), contact_id: null, lead_id: null }];
      if (table === "contacts" && method === "POST") return [{ id: "k1" }];
      if (table === "leads" && method === "POST") return [{ id: "l1" }];
      return [];
    });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot(TID, "c1", "4", null, { db: f.db });
    assertAllScoped(f.requests, TID);
    const tables = new Set(f.requests.map((r) => new URL(r.url).pathname.split("/").pop()));
    expect([...tables]).toEqual(expect.arrayContaining(["conversations", "business_settings", "contacts", "leads"]));
    expect(f.requests.some((r) => r.method === "POST" && r.url.includes("/leads") && (r.body as { tenant_id?: string }).tenant_id === TID)).toBe(true);
    expect(JSON.stringify(f.requests)).not.toContain("22222222-2222-4222-8222-222222222222");
    // los mensajes salientes se registran en la misma ONG
    expect(recordOutbound.mock.calls.every(([id]) => id === TID)).toBe(true);
  });

  test("runner.ts y redaccion.ts no importan el cliente admin ni de plataforma", async () => {
    const fs = await import("node:fs");
    for (const f of ["runner.ts", "redaccion.ts"]) {
      const src = fs.readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/supabase\/admin|platform\/db|createAdminClient|createPlatformClient/);
    }
  });

  test("maybeRunBot busca la conversación en la ONG indicada y corre el bot con ella", async () => {
    getTenantDb.mockClear();
    const { maybeRunBot } = await import("./runner");
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await maybeRunBot(TID, "whatsapp", "549", "hola");
    expect(getTenantDb).toHaveBeenCalledWith(TID);
    expect(getTenantDb).not.toHaveBeenCalledWith(OTRA);
  });
});

describe("maybeRunBot: ráfagas", () => {
  const heard = () => JSON.stringify(classifyReply.mock.calls);
  beforeEach(() => classifyReply.mockResolvedValue({ kind: "unknown" }));

  test("toque de botón: sin espera", async () => {
    const { maybeRunBot } = await import("./runner");
    seedConv({ bot_state: session({ state: "consultas" }) });
    await maybeRunBot(TID, "whatsapp", "5491100000000", null, "otra_consulta", "m1");
    expect(coalesceBurst).not.toHaveBeenCalled();
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });

  test("paso de datos: sin espera", async () => {
    const { maybeRunBot } = await import("./runner");
    seedConv({ bot_state: session({ state: "a_dni" }) });
    await maybeRunBot(TID, "whatsapp", "5491100000000", "12345678", null, "m1");
    expect(coalesceBurst).not.toHaveBeenCalled();
  });

  test("sin id de mensaje: sin espera", async () => {
    const { maybeRunBot } = await import("./runner");
    seedConv({ bot_state: session({ state: "consultas" }) });
    await maybeRunBot(TID, "whatsapp", "5491100000000", "hola", null, null);
    expect(coalesceBurst).not.toHaveBeenCalled();
  });

  test("skip: el bot no corre", async () => {
    const { maybeRunBot } = await import("./runner");
    coalesceBurst.mockResolvedValue({ action: "skip" });
    seedConv({ bot_state: session({ state: "consultas" }) });
    await maybeRunBot(TID, "whatsapp", "5491100000000", "hola", null, "m1");
    expect(coalesceBurst).toHaveBeenCalledTimes(1);
    expect(classifyReply).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  test("run: el bot corre con el texto unido", async () => {
    const { maybeRunBot } = await import("./runner");
    coalesceBurst.mockResolvedValue({ action: "run", text: "texto unido xyz" });
    seedConv({ bot_state: session({ state: "consultas" }) });
    await maybeRunBot(TID, "whatsapp", "5491100000000", "hola", null, "m1");
    expect(heard()).toContain("texto unido xyz");
  });

  test("estado de contexto sin sesión guardada también espera", async () => {
    const { maybeRunBot } = await import("./runner");
    seedConv({ bot_state: null });
    await maybeRunBot(TID, "whatsapp", "5491100000000", "hola", null, "m1");
    expect(coalesceBurst).toHaveBeenCalledTimes(1);
  });
});

describe("webhook duplicado", () => {
  test("recordInbound NEW=false => no corre el bot (una sola respuesta)", async () => {
    vi.resetModules();
    const recordInbound = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const maybeRunBot = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/lib/meta/inbox", () => ({ recordInbound }));
    vi.doMock("./runner", () => ({ maybeRunBot }));
    const { handleEvent } = await import("@/lib/meta/receive");
    const payload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [{ from: "549", id: "wamid.1", timestamp: "1700000000", type: "text", text: { body: "hola" } }],
              },
            },
          ],
        },
      ],
    };
    await handleEvent(TID, CREDS, payload);
    await handleEvent(TID, CREDS, payload);
    expect(maybeRunBot).toHaveBeenCalledTimes(1);
    expect(maybeRunBot.mock.calls[0][0]).toBe(TID); // la ONG va primero, siempre
  });

  test("bot que explota no rompe el webhook", async () => {
    vi.resetModules();
    vi.doMock("@/lib/meta/inbox", () => ({ recordInbound: vi.fn().mockResolvedValue(true) }));
    vi.doMock("./runner", () => ({ maybeRunBot: vi.fn().mockRejectedValue(new Error("boom")) }));
    const { handleEvent } = await import("@/lib/meta/receive");
    await expect(
      handleEvent(TID, CREDS, {
        object: "instagram",
        entry: [{ messaging: [{ sender: { id: "1" }, message: { mid: "m1", text: "hola" } }] }],
      }),
    ).resolves.toEqual([]);
  });
});

describe("reconocer solicitante por teléfono", () => {
  const person = (stored: string) => ({ id: "p1", display_name: "Ana García", phone: stored });

  test.each(["5491100000000", "541100000000", "+54 9 11 0000-0000", "11 0000 0000"])(
    "socio (%s): info + bienvenida, estado menu, sin lead ni borrador",
    async (stored) => {
      db.tables.contacts = [person(stored)];
      db.tables.members = [{ id: "m1", contact_id: "p1", status: "activo" }];
      await runBot(TID, "c1", null, "asociarme");
      const msgs = sentMsgs();
      expect(msgs).toHaveLength(2);
      expect(msgs[0].body).toContain("Ana");
      expect(msgs[0].body).toContain("socio");
      expect(msgs[1].buttons?.map((b) => b.id)).toEqual(["asociarme", "consultas", "guias"]);
      expect(botState()).toMatchObject({ state: "menu", consent: false, answers: {} });
      expect(db.tables.leads).toHaveLength(0);
      expect(db.tables[BORRADORES]).toHaveLength(0);
      expect(db.tables.conversations[0].bot_active).toBe(true);
    },
  );

  test("trámite abierto: info + bienvenida, sin derivar", async () => {
    db.tables.contacts = [person("5491100000000")];
    db.tables.leads = [{ id: "l1", contact_id: "p1", status: "nuevo", channel_source: "asociacion" }];
    await runBot(TID, "c1", null, "asociarme");
    const msgs = sentMsgs();
    expect(msgs[0].body).toContain("solicitud en curso");
    expect(msgs[1].buttons).toHaveLength(3);
    expect(botState().state).toBe("menu");
    expect(db.tables.leads).toHaveLength(1);
    expect(db.tables.conversations[0].handled_by).toBe("bot");
  });

  test("lead 'fuera' no bloquea: sigue a asoc_estado", async () => {
    db.tables.contacts = [person("5491100000000")];
    db.tables.leads = [{ id: "l1", contact_id: "p1", status: "fuera" }];
    await runBot(TID, "c1", null, "asociarme");
    expect(botState().state).toBe("asoc_estado");
  });

  test("número desconocido: sigue a asoc_estado", async () => {
    db.tables.contacts = [{ id: "p2", display_name: "Otro", phone: "5491199999999" }];
    db.tables.members = [{ id: "m1", contact_id: "p2", status: "activo" }];
    await runBot(TID, "c1", null, "asociarme");
    expect(botState().state).toBe("asoc_estado");
    expect(sentMsgs()).toHaveLength(1);
  });

  test("error de base: el flujo continúa", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    db.tables.contacts = undefined as unknown as Row[];
    db.tables.contacts = new Proxy([] as Row[], {
      get(t, k) {
        if (k === "filter") throw new Error("boom");
        return Reflect.get(t, k);
      },
    });
    await runBot(TID, "c1", null, "asociarme");
    expect(botState().state).toBe("asoc_estado");
    err.mockRestore();
  });

  test("canal no WhatsApp: no se consulta", async () => {
    seedConv({ channel: "instagram", external_id: "5491100000000" });
    db.tables.contacts = [person("5491100000000")];
    db.tables.members = [{ id: "m1", contact_id: "p1", status: "activo" }];
    await runBot(TID, "c1", null, "asociarme");
    expect(botState().state).toBe("asoc_estado");
  });
});

describe("inactividad: reinicio a las 4 h y respuesta al aviso", () => {
  const NOW = new Date();
  const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
  const deps = (over: Record<string, unknown> = {}) => ({ now: () => NOW, turno: fakeTurno(), ...over });
  const conv = () => db.tables.conversations[0];
  const dniSession = (over: Record<string, unknown> = {}) =>
    session({ state: "a_dni", retries: 1, consent: true, answers: { flujo: "asociacion" }, ...over });

  test("t_nombre tocada hace 5 h: aviso + bienvenida, estado menu, turno limpio, borrador intacto", async () => {
    seedConv({
      bot_state: session({
        state: "t_nombre", consent: true, touchedAt: ago(5),
        answers: { flujo: "turno", doctorId: "d1", dia: "2026-12-10", slot: "2026-12-10T13:00:00.000Z", duracion: "30" },
      }),
    });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { nombre: "Ana" } }];
    await runBot(TID, "c1", "Ana Gómez", null, deps());
    expect(sentMsgs()[0].body).toBe(COPY.sesionVencida);
    expect(sentMsgs()[1].buttons?.map((b) => b.id)).toEqual(["asociarme", "consultas", "guias"]);
    expect(botState()).toMatchObject({ state: "menu", retries: 0, consent: false, answers: {} });
    expect(db.tables[BORRADORES][0].data).toEqual({ nombre: "Ana" });
  });

  test("a_dni de hace 5 h: no procesa el mensaje como respuesta y no toca el borrador", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(5) }) });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { nombre: "Ana" } }];
    await runBot(TID, "c1", "30123456", null, deps());
    expect(sentMsgs().map((m) => m.body)[0]).toBe(COPY.sesionVencida);
    expect(sentMsgs()).toHaveLength(2);
    expect(botState()).toMatchObject({ state: "menu", answers: {} });
    expect(db.tables[BORRADORES][0].data).toEqual({ nombre: "Ana" });
    expect(conv().bot_waiting_since).toBe(NOW.toISOString()); // queda en el menú: también espera respuesta
    expect(conv().bot_nudged_at).toBeNull();
  });

  test("a_dni de hace 3 h: se procesa normal", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(3) }) });
    await runBot(TID, "c1", "30123456", null, deps());
    expect(sentText()).not.toContain(COPY.sesionVencida);
    expect(botState().state).toBe("a_email");
    expect(db.tables[BORRADORES][0].data).toEqual({ dni: "30123456" });
  });

  test("menu de hace 10 h: no se reinicia", async () => {
    seedConv({ bot_state: session({ touchedAt: ago(10) }) });
    await runBot(TID, "c1", null, "asociarme", deps());
    expect(sentText()).not.toContain(COPY.sesionVencida);
    expect(botState().state).toBe("asoc_estado");
  });

  test("sesión guardada sin touchedAt: no se reinicia", async () => {
    seedConv({ bot_state: dniSession() });
    await runBot(TID, "c1", "30123456", null, deps());
    expect(sentText()).not.toContain(COPY.sesionVencida);
    expect(botState().state).toBe("a_email");
  });

  test("cada persistencia guarda touchedAt = now", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(1) }) });
    await runBot(TID, "c1", "30123456", null, deps());
    expect(botState().touchedAt).toBe(NOW.toISOString());
  });

  test("con aviso enviado, «sí» en a_dni: seguimos + pregunta, sin cambiar estado ni reintentos (Review Focus 2)", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(1) }), bot_nudged_at: ago(0.5), bot_waiting_since: ago(1) });
    await runBot(TID, "c1", "Sí!", null, deps());
    expect(sentMsgs().map((m) => m.body)).toEqual([COPY.seguimos, COPY.asoc.prompts.a_dni]);
    expect(classifyReply).not.toHaveBeenCalled();
    expect(botState()).toMatchObject({ state: "a_dni", retries: 1, answers: { flujo: "asociacion" } });
    expect(botState().touchedAt).toBe(NOW.toISOString());
    expect(conv().bot_nudged_at).toBeNull();
    expect(conv().bot_waiting_since).toBe(NOW.toISOString());
    expect(db.tables[BORRADORES]).toHaveLength(0);
  });

  test.each(["si", "siii", "acá", "aquí", "Estoy acá 🙋", "presente", "ok", "dale!!", "hola", "¡Hola!"])(
    "con aviso enviado, «%s» es una afirmación",
    async (txt) => {
      seedConv({ bot_state: dniSession({ touchedAt: ago(1) }), bot_nudged_at: ago(0.5) });
      await runBot(TID, "c1", txt, null, deps());
      expect(sentMsgs()[0].body).toBe(COPY.seguimos);
      expect(botState()).toMatchObject({ state: "a_dni", retries: 1 });
    },
  );

  test("con aviso enviado, en un t_* repite el estado re-renderizado", async () => {
    seedConv({ bot_state: session({ state: "t_medico", consent: true, answers: { flujo: "turno" } }), bot_nudged_at: ago(0.5) });
    await runBot(TID, "c1", "dale", null, deps());
    expect(sentMsgs()[0].body).toBe(COPY.seguimos);
    expect(sentMsgs()[1].list?.rows[0].id).toBe("doc:d1");
    expect(botState().state).toBe("t_medico");
  });

  test("con aviso enviado, «12345678» se procesa como DNI", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(1) }), bot_nudged_at: ago(0.5) });
    await runBot(TID, "c1", "12345678", null, deps());
    expect(sentText()).not.toContain(COPY.seguimos);
    expect(botState().state).toBe("a_email");
    expect(db.tables[BORRADORES][0].data).toEqual({ dni: "12345678" });
    expect(conv().bot_nudged_at).toBeNull();
  });

  test("con aviso enviado, un toque de botón nunca es afirmación", async () => {
    seedConv({ bot_nudged_at: ago(0.5) });
    await runBot(TID, "c1", "ok", "asociarme", deps());
    expect(sentText()).not.toContain(COPY.seguimos);
    expect(botState().state).toBe("asoc_estado");
  });

  test("sin aviso, «sí» en a_dni se procesa normal (DNI inválido)", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(1) }) });
    await runBot(TID, "c1", "sí", null, deps());
    expect(sentText()).not.toContain(COPY.seguimos);
    expect(botState()).toMatchObject({ state: "a_dni", retries: 2 });
  });

  test("respuesta al aviso con envío fallido: no persiste el estado, pero el aviso queda limpio", async () => {
    const st = dniSession({ touchedAt: ago(1) });
    seedConv({ bot_state: st, bot_nudged_at: ago(0.5) });
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await runBot(TID, "c1", "sí", null, deps());
    err.mockRestore();
    expect(conv().bot_state).toBe(st);
    expect(conv().bot_nudged_at).toBeNull();
  });

  test("reinicio por vencimiento con envío fallido: no persiste nada", async () => {
    const st = dniSession({ touchedAt: ago(5) });
    seedConv({ bot_state: st });
    sendMessage.mockResolvedValue({ ok: false, error: "x" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await runBot(TID, "c1", "hola", null, deps());
    err.mockRestore();
    expect(conv().bot_state).toBe(st);
  });

  describe("limpieza temprana del aviso", () => {
    test("audio después del aviso: aviso limpio y espera renovada aunque no se persista el estado", async () => {
      const st = dniSession({ touchedAt: ago(1) });
      seedConv({ bot_state: st, bot_nudged_at: ago(0.5), bot_waiting_since: ago(1) });
      await runBot(TID, "c1", null, null, deps());
      expect(sentMsgs()[0].body).toBe(COPY.soloTexto);
      expect(conv().bot_state).toBe(st);
      expect(conv().bot_nudged_at).toBeNull();
      expect(conv().bot_waiting_since).toBe(NOW.toISOString());
    });

    test("texto + envío fallido después del aviso: aviso limpio", async () => {
      const st = dniSession({ touchedAt: ago(1) });
      seedConv({ bot_state: st, bot_nudged_at: ago(0.5), bot_waiting_since: ago(1) });
      sendMessage.mockResolvedValue({ ok: false, error: "x" });
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      await runBot(TID, "c1", "30123456", null, deps());
      err.mockRestore();
      expect(conv().bot_state).toBe(st);
      expect(conv().bot_nudged_at).toBeNull();
      expect(conv().bot_waiting_since).toBe(NOW.toISOString());
    });

    test("vencida + aviso + envío fallido: aviso limpio", async () => {
      seedConv({ bot_state: dniSession({ touchedAt: ago(5) }), bot_nudged_at: ago(0.5) });
      sendMessage.mockResolvedValue({ ok: false, error: "x" });
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      await runBot(TID, "c1", "hola", null, deps());
      err.mockRestore();
      expect(conv().bot_nudged_at).toBeNull();
    });

    test("sin aviso no hay escritura extra", async () => {
      const st = dniSession({ touchedAt: ago(1) });
      seedConv({ bot_state: st, bot_nudged_at: null, bot_waiting_since: ago(1) });
      await runBot(TID, "c1", null, null, deps());
      expect(conv().bot_waiting_since).toBe(ago(1));
      expect(conv().bot_nudged_at).toBeNull();
    });

    test("si la limpieza falla, el flujo sigue y se loguea genérico", async () => {
      seedConv({ bot_state: dniSession({ touchedAt: ago(1) }), bot_nudged_at: ago(0.5) });
      db.failUpdate = "conversations";
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      await expect(runBot(TID, "c1", null, null, deps())).resolves.toBeUndefined();
      expect(err).toHaveBeenCalledWith("[bot] no se pudo limpiar el aviso de inactividad");
      expect(sentMsgs()[0].body).toBe(COPY.soloTexto);
      err.mockRestore();
    });
  });

  test("vencida + «quiero hablar con una persona»: deriva en vez de reiniciar", async () => {
    seedConv({ bot_state: dniSession({ touchedAt: ago(5) }) });
    await runBot(TID, "c1", "quiero hablar con una persona", null, deps());
    expect(sentText()).not.toContain(COPY.sesionVencida);
    expect(conv().handled_by).toBe("human");
    expect(conv().bot_active).toBe(false);
    expect(botState().state).toBe("handoff");
    expect(db.tables.leads[0].status).toBe("handoff");
    expect(conv().bot_waiting_since).toBeNull();
  });

  describe("bot_waiting_since / bot_nudged_at en cada persistencia", () => {
    test.each([
      ["asoc_estado (a medias)", session(), "asociarme", true],
      ["a_nombre (a medias)", session({ state: "consentimiento", answers: { flujo: "asociacion" } }), "acepto", true],
      ["t_medico (a medias)", session({ state: "consentimiento", answers: { flujo: "turno" } }), "acepto", true],
      ["guias (también espera)", session(), "guias", true],
      ["fin", session({ state: "consentimiento", answers: { flujo: "asociacion" } }), "no_acepto", false],
      ["menu (también espera)", session({ state: "guias" }), null, true],
    ])("%s", async (_n, st, optionId, waiting) => {
      seedConv({ bot_state: st, bot_nudged_at: ago(0.5), bot_waiting_since: ago(1) });
      if (optionId === null) classifyReply.mockResolvedValue({ kind: "intent", intent: "menu" });
      await runBot(TID, "c1", optionId ? null : "menú", optionId, deps());
      expect(conv().bot_waiting_since).toBe(waiting ? NOW.toISOString() : null);
      expect(conv().bot_nudged_at).toBeNull();
    });

    test("handoff: bot_waiting_since null", async () => {
      seedConv({ bot_state: dniSession(), bot_nudged_at: ago(0.5), bot_waiting_since: ago(1) });
      await runBot(TID, "c1", "persona", null, deps());
      expect(conv().handled_by).toBe("human");
      expect(conv().bot_waiting_since).toBeNull();
      expect(conv().bot_nudged_at).toBeNull();
    });
    test("a_firma de hace 5 h: no se reinicia y «Nuevo enlace» vuelve a emitir el link", async () => {
      seedConv({ bot_state: session({ state: "a_firma", consent: true, touchedAt: ago(5), answers: { flujo: "asociacion" } }) });
      db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { ...VALID_DRAFT } }];
      await runBot(TID, "c1", "Nuevo enlace", "nuevo_enlace", deps());
      expect(sentText()).not.toContain(COPY.sesionVencida);
      expect(sentMsgs()[0].link?.url.startsWith(`${SITE_URL}/asociarme/firmar/`)).toBe(true);
      expect(botState().state).toBe("a_firma");
      expect(conv().bot_waiting_since).toBe(NOW.toISOString());
      expect(conv().bot_nudged_at).toBeNull();
    });

    test("diagnóstico con la sesión vencida (5 h): se redacta del historial y se reinicia igual", async () => {
      const DIAG = "Fibromialgia con dolor crónico lumbar";
      seedConv({
        bot_state: session({ state: "a_diagnostico", consent: true, touchedAt: ago(5), answers: { flujo: "asociacion" } }),
        last_message_preview: DIAG,
      });
      db.tables.messages = [{ id: "m1", conversation_id: "c1", external_id: "w1", text: DIAG }];
      await runBot(TID, "c1", DIAG, null, deps(), "w1");
      expect(db.tables.messages.map((m) => m.text)).toEqual(["[dato de salud omitido]"]);
      expect(conv().last_message_preview).toBe("[dato de salud omitido]");
      expect(sentMsgs()[0].body).toBe(COPY.sesionVencida);
      expect(botState().state).toBe("menu");
    });

    test("después de un cierre del cron (estado fin), «Hola» da la bienvenida y no «no entendimos»", async () => {
      seedConv({ bot_state: JSON.stringify({ ...JSON.parse(session()), state: "fin", touchedAt: ago(0.1) }) });
      await runBot(TID, "c1", "Hola", null, deps());
      expect(sentText()).not.toContain(COPY.noEntendido);
      expect(sentMsgs().at(-1)?.buttons?.map((b) => b.id)).toEqual(["asociarme", "consultas", "guias"]);
      expect(botState().state).toBe("menu");
    });

    describe("texto después de un cierre por inactividad", () => {
      const RED = "[dato de salud omitido]";
      const DIAG = "Fibromialgia con dolor crónico lumbar";
      const closed = (closedFrom: string, hoursAgo = 0.1) =>
        JSON.stringify({ ...JSON.parse(session()), state: "fin", touchedAt: ago(hoursAgo), closedFrom });
      const seedMsg = (text: string) => {
        db.tables.messages = [{ id: "m1", conversation_id: "c1", external_id: "w1", text }];
      };

      test("cerrada desde a_diagnostico: el primer texto se omite y recibe la bienvenida sin marca", async () => {
        seedConv({ bot_state: closed("a_diagnostico"), last_message_preview: DIAG });
        seedMsg(DIAG);
        await runBot(TID, "c1", DIAG, null, deps(), "w1");
        expect(db.tables.messages.map((m) => m.text)).toEqual([RED]);
        expect(conv().last_message_preview).toBe(RED);
        expect(sentMsgs().at(-1)?.buttons?.map((b) => b.id)).toEqual(["asociarme", "consultas", "guias"]);
        expect(botState().state).toBe("menu");
        expect("closedFrom" in botState()).toBe(false);
      });

      test("un audio (sin texto) después del cierre no persiste nada y conserva la marca; el primer texto se omite", async () => {
        const stored = closed("a_diagnostico");
        seedConv({ bot_state: stored, last_message_preview: "[audio]" });
        await runBot(TID, "c1", null, null, deps(), "w0");
        expect(conv().bot_state).toBe(stored);
        expect(botState().closedFrom).toBe("a_diagnostico");
        expect(sentText()).toContain(COPY.soloTexto);

        conv().last_message_preview = DIAG;
        seedMsg(DIAG);
        await runBot(TID, "c1", DIAG, null, deps(), "w1");
        expect(db.tables.messages.map((m) => m.text)).toEqual([RED]);
        expect("closedFrom" in botState()).toBe(false);
      });

      test("la marca vence a las 24 h: cerrada hace 2 h se omite; hace 30 h no", async () => {
        seedConv({ bot_state: closed("a_diagnostico", 2), last_message_preview: DIAG });
        seedMsg(DIAG);
        await runBot(TID, "c1", DIAG, null, deps(), "w1");
        expect(db.tables.messages.map((m) => m.text)).toEqual([RED]);

        seedConv({ bot_state: closed("a_diagnostico", 30), last_message_preview: DIAG });
        seedMsg(DIAG);
        await runBot(TID, "c1", DIAG, null, deps(), "w1");
        expect(db.tables.messages.map((m) => m.text)).toEqual([DIAG]);
        expect(conv().last_message_preview).toBe(DIAG);
        expect("closedFrom" in botState()).toBe(false);
      });

      describe("bordes de la marca de cierre", () => {
        const withTouched = (touchedAt: unknown) =>
          JSON.stringify({ ...JSON.parse(session()), state: "fin", closedFrom: "a_diagnostico", touchedAt });
        const redactedWith = async (touchedAt: unknown) => {
          seedConv({ bot_state: withTouched(touchedAt), last_message_preview: DIAG });
          seedMsg(DIAG);
          await runBot(TID, "c1", DIAG, null, deps(), "w1");
          return db.tables.messages[0].text === RED;
        };
        test("exactamente 24 h: conserva la marca (omite)", async () => {
          expect(await redactedWith(ago(24))).toBe(true);
        });
        test("24 h + 1 ms: ignora la marca", async () => {
          expect(await redactedWith(new Date(NOW.getTime() - 24 * 3600_000 - 1).toISOString())).toBe(false);
        });
        test("touchedAt en el futuro: conserva la marca", async () => {
          expect(await redactedWith(new Date(NOW.getTime() + 3600_000).toISOString())).toBe(true);
        });
        test("touchedAt ausente o inválido: conserva la marca", async () => {
          expect(await redactedWith(undefined)).toBe(true);
          expect(await redactedWith("no-es-fecha")).toBe(true);
        });
      });

      test("cerrada desde a_dni: el texto no se omite", async () => {
        seedConv({ bot_state: closed("a_dni"), last_message_preview: DIAG });
        seedMsg(DIAG);
        await runBot(TID, "c1", DIAG, null, deps(), "w1");
        expect(db.tables.messages.map((m) => m.text)).toEqual([DIAG]);
        expect(conv().last_message_preview).toBe(DIAG);
        expect("closedFrom" in botState()).toBe(false);
      });

      test("el segundo texto después del cierre no se omite", async () => {
        seedConv({ bot_state: closed("a_diagnostico"), last_message_preview: DIAG });
        seedMsg(DIAG);
        await runBot(TID, "c1", DIAG, null, deps(), "w1");
        classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
        db.tables.messages.push({ id: "m2", conversation_id: "c1", external_id: "w2", text: "hola de nuevo" });
        await runBot(TID, "c1", "hola de nuevo", null, deps(), "w2");
        expect(db.tables.messages.map((m) => m.text)).toEqual([RED, "hola de nuevo"]);
      });

      test.each([
        ["persona", "persona", null],
        ["menú", "menu", null],
        ["botón", "Quiero asociarme", "asociarme"],
      ])("%s no se omite", async (_n, text, optionId) => {
        seedConv({ bot_state: closed("a_diagnostico"), last_message_preview: text });
        seedMsg(text);
        await runBot(TID, "c1", text, optionId, deps(), "w1");
        expect(db.tables.messages.map((m) => m.text)).toEqual([text]);
        expect("closedFrom" in botState()).toBe(false);
      });
    });
  });
});

describe("persistencia de pending y ctxSince", () => {
  const NOW = new Date("2026-12-09T12:00:00.000Z");
  const deps = () => ({ now: () => NOW, turno: fakeTurno() });
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  const pend = (at: string) => ({ optionId: "asociarme", label: "Quiero asociarme", state: "menu", at });

  test("conserva pending vigente y ctxSince", async () => {
    const ctxSince = ago(60_000);
    seedConv({ bot_state: session({ pending: pend(ago(1000)), ctxSince }) });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "blah", null, deps(), "w1");
    expect(botState().pending).toEqual(pend(ago(1000)));
    expect(botState().ctxSince).toBe(ctxSince);
  });

  test("descarta pending vencido; sesión vieja sin ambos campos no falla", async () => {
    seedConv({ bot_state: session({ pending: pend(ago(700_000)) }) });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot(TID, "c1", "blah", null, deps(), "w1");
    expect("pending" in botState()).toBe(false);
    expect("ctxSince" in botState()).toBe(false);
  });
});

describe("intérprete", () => {
  const NOW = new Date("2026-12-09T12:00:00.000Z");
  const deps = () => ({ now: () => NOW, turno: fakeTurno() });
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  const PUENTE = "¡Genial que ya tengas tu REPROCANN! Te ayudo con tu asociación.";
  const opcion = (optionId: string, confianza: "alta" | "media" | "baja" = "alta") => ({ kind: "opcion", optionId, confianza, puente: PUENTE });
  const fuera = { kind: "fuera_de_tema", confianza: "alta", puente: "Te entiendo 🙂 Te ayudo con tu REPROCANN." };
  const pend = (at: string, over: Record<string, unknown> = {}) => ({ optionId: "asociarme", label: COPY.welcome.asociarme, state: "menu", at, ...over });

  beforeEach(() => {
    loadInterpreterEnabled.mockResolvedValue(true);
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
  });

  test("captura 1: «Tengo reprocann» en el menú => puente + paso asoc_estado con sus botones", async () => {
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(opcion("asociarme"));
    await runBot(TID, "c1", "Tengo reprocann", null, deps());
    expect(sentMsgs()[0].body).toBe(PUENTE);
    expect(sentMsgs()[1].buttons?.map((b) => b.id)).toEqual(["activo", "inactivo"]);
    expect(botState().state).toBe("asoc_estado");
    expect(interpretTurn.mock.calls[0][0]).toMatchObject({ text: "Tengo reprocann", state: "menu", topics: true, dataStep: false });
    expect(interpretTurn.mock.calls[0][0].options.map((o: { id: string }) => o.id)).toContain("asociarme");
  });

  test("el puente es su propio mensaje y no incluye el texto de la persona", async () => {
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(opcion("asociarme"));
    await runBot(TID, "c1", "Tengo reprocann", null, deps());
    expect(sentMsgs().map((m) => m.body)).not.toContain("Tengo reprocann");
    expect(sentMsgs()[0]).toEqual({ body: PUENTE });
  });

  describe("confianza media: candidata pendiente", () => {
    test("se envía la confirmación y se guarda pending (sin cambiar de estado)", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(opcion("asociarme", "media"));
      await runBot(TID, "c1", "algo del reprocann", null, deps());
      const m = sentMsgs();
      expect(m).toHaveLength(1);
      expect(m[0].body).toBe(COPY.interprete.confirmar(COPY.welcome.asociarme));
      expect(m[0].buttons?.map((b) => b.id)).toEqual(["pend_si", "pend_no"]);
      expect(botState().state).toBe("menu");
      expect(botState().pending).toEqual(pend(NOW.toISOString()));
    });

    test("«sí» avanza al estado de esa opción (sin puente) y limpia pending", async () => {
      seedConv({ bot_state: session({ pending: pend(ago(60_000)) }) });
      await runBot(TID, "c1", "sí", null, deps());
      expect(botState().state).toBe("asoc_estado");
      expect("pending" in botState()).toBe(false);
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(sentMsgs()[0].buttons?.map((b) => b.id)).toEqual(["activo", "inactivo"]);
    });

    test("el botón «Sí» (pend_si) también avanza", async () => {
      seedConv({ bot_state: session({ pending: pend(ago(60_000)) }) });
      await runBot(TID, "c1", null, "pend_si", deps());
      expect(botState().state).toBe("asoc_estado");
    });

    test("«no» re-renderiza el menú, limpia pending y no suma reintento", async () => {
      seedConv({ bot_state: session({ retries: 1, pending: pend(ago(60_000)) }) });
      await runBot(TID, "c1", "no", null, deps());
      expect(sentMsgs()).toHaveLength(1);
      expect(sentMsgs()[0].buttons?.map((b) => b.id)).toContain("asociarme");
      expect(botState()).toMatchObject({ state: "menu", retries: 1 });
      expect("pending" in botState()).toBe(false);
    });

    test("otro texto limpia pending y sigue el camino normal", async () => {
      seedConv({ bot_state: session({ pending: pend(ago(60_000)) }) });
      interpretTurn.mockResolvedValue(opcion("guias"));
      await runBot(TID, "c1", "mejor las guías", null, deps());
      expect(botState().state).toBe("guias");
      expect("pending" in botState()).toBe(false);
    });

    test("pending vencido (>10 min) + «sí»: no avanza con la candidata", async () => {
      seedConv({ bot_state: session({ pending: pend(ago(700_000)) }) });
      await runBot(TID, "c1", "sí", null, deps());
      expect(botState().state).not.toBe("asoc_estado");
      expect("pending" in botState()).toBe(false);
    });

    test("pending de otro estado + «sí»: no avanza con la candidata", async () => {
      seedConv({ bot_state: session({ state: "guias", pending: pend(ago(60_000), { state: "menu" }) }) });
      await runBot(TID, "c1", "sí", null, deps());
      expect(botState().state).not.toBe("asoc_estado");
    });

    test("sesión nueva con media: menú + confirmación, pending en estado menu", async () => {
      seedConv({ bot_state: null });
      interpretTurn.mockResolvedValue(opcion("asociarme", "media"));
      await runBot(TID, "c1", "algo del reprocann", null, deps());
      const m = sentMsgs();
      expect(m).toHaveLength(2);
      expect(m[0].buttons?.map((b) => b.id)).toContain("asociarme");
      expect(m[1].body).toBe(COPY.interprete.confirmar(COPY.welcome.asociarme));
      expect(botState().pending).toEqual(pend(NOW.toISOString()));
    });
  });

  describe("fuera de tema / baja confianza", () => {
    test("puente + menú y +1 reintento; el siguiente seguido deriva a una persona (retry)", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", "qué linda tarde", null, deps());
      expect(sentMsgs()[0]).toEqual({ body: fuera.puente });
      expect(sentMsgs()[1].buttons?.map((b) => b.id)).toContain("asociarme");
      expect(sentMsgs().map((m) => m.body)).not.toContain(COPY.noEntendido);
      expect(botState()).toMatchObject({ state: "menu", retries: 1 });
      sendMessage.mockClear();
      await runBot(TID, "c1", "y el fútbol?", null, deps());
      expect(botState().state).toBe("handoff");
      expect(db.tables.conversations[0].handled_by).toBe("human");
      expect(sentText()).not.toContain(fuera.puente);
    });

    test("opción con confianza baja se trata igual", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(opcion("asociarme", "baja"));
      await runBot(TID, "c1", "mmm", null, deps());
      expect(sentMsgs()[0].body).toBe(PUENTE);
      expect(botState()).toMatchObject({ state: "menu", retries: 1 });
    });

    test("sesión nueva: puente + bienvenida", async () => {
      seedConv({ bot_state: null });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", "qué linda tarde", null, deps());
      expect(sentMsgs()[0]).toEqual({ body: fuera.puente });
      expect(sentMsgs()[1].buttons).toHaveLength(3);
      expect(botState()).toMatchObject({ state: "menu", retries: 0 });
    });
  });

  test("humano => handoff común, sin puente", async () => {
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue({ kind: "humano", confianza: "alta", puente: PUENTE });
    await runBot(TID, "c1", "necesito que me atienda alguien", null, deps());
    expect(sentText()).not.toContain(PUENTE);
    expect(botState().state).toBe("handoff");
  });

  test("tema => respuesta del FAQ con puente antepuesto", async () => {
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue({ kind: "tema", topic: "tiempo", confianza: "alta", puente: PUENTE });
    await runBot(TID, "c1", "cuanto demora todo esto", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: PUENTE });
    expect(sentText()).toContain("Ministerio de Salud");
    expect(botState().state).toBe("consulta_tema");
  });

  describe("sesión nueva", () => {
    test("opción con confianza alta => puente + ese paso (sin bienvenida)", async () => {
      seedConv({ bot_state: null });
      interpretTurn.mockResolvedValue(opcion("asociarme"));
      await runBot(TID, "c1", "Tengo reprocann", null, deps());
      expect(sentMsgs()[0]).toEqual({ body: PUENTE });
      expect(sentMsgs()[1].buttons?.map((b) => b.id)).toEqual(["activo", "inactivo"]);
      expect(botState().state).toBe("asoc_estado");
      expect(botState().ctxSince).toBe(NOW.toISOString());
    });
  });

  describe("camino de hoy", () => {
    test("flag apagado: no se consulta al intérprete y sale lo de siempre", async () => {
      loadInterpreterEnabled.mockResolvedValue(false);
      seedConv({ bot_state: session() });
      await runBot(TID, "c1", "Tengo reprocann", null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(sentText()).toContain(COPY.noEntendido);
      expect(botState()).toMatchObject({ state: "menu", retries: 1 });
    });

    test("intérprete devuelve null: cae al NLU de siempre (tema por palabras clave)", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(null);
      classifyReply.mockResolvedValue({ kind: "topic", topic: "tiempo" });
      await runBot(TID, "c1", "cuanto tarda?", null, deps());
      expect(interpretTurn).toHaveBeenCalledTimes(1);
      expect(sentText()).toContain("Ministerio de Salud");
      expect(botState().state).toBe("consulta_tema");
    });

    test("toque de botón: ni se mira el flag ni se consulta al intérprete", async () => {
      seedConv({ bot_state: session() });
      await runBot(TID, "c1", null, "asociarme", deps());
      expect(loadInterpreterEnabled).not.toHaveBeenCalled();
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(botState().state).toBe("asoc_estado");
    });

    test("número y etiqueta exacta se resuelven sin intérprete", async () => {
      seedConv({ bot_state: session() });
      await runBot(TID, "c1", "1", null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(botState().state).toBe("asoc_estado");
    });

    test("«menú» global no pasa por el intérprete", async () => {
      seedConv({ bot_state: session({ state: "asoc_estado" }) });
      await runBot(TID, "c1", "menú", null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(botState().state).toBe("menu");
    });

    test("audio/foto: no se consulta al intérprete", async () => {
      seedConv({ bot_state: session() });
      await runBot(TID, "c1", null, null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(loadInterpreterEnabled).not.toHaveBeenCalled();
      expect(sentText()).toContain(COPY.soloTexto);
    });

    test("paso de datos con dato válido: no se consulta al intérprete (Tarea 7: solo si el validador rechaza)", async () => {
      seedConv({ bot_state: session({ state: "a_dni", consent: true }) });
      await runBot(TID, "c1", "30123456", null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
    });
  });

  describe("historial y ctxSince", () => {
    test("en un estado de contexto se carga con since = ctxSince y 6 líneas", async () => {
      const ctxSince = ago(120_000);
      seedConv({ bot_state: session({ ctxSince, touchedAt: ago(60_000) }) });
      loadRecentContext.mockResolvedValue([
        { from: "persona", text: "hola" },
        { from: "bot", text: "Te damos la bienvenida" },
      ]);
      interpretTurn.mockResolvedValue(opcion("asociarme"));
      await runBot(TID, "c1", "Tengo reprocann", null, deps());
      expect(loadRecentContext).toHaveBeenCalledTimes(1);
      expect(loadRecentContext.mock.calls[0].slice(1)).toEqual(["c1", 6, ctxSince]);
      expect(interpretTurn.mock.calls[0][0].history).toHaveLength(2);
      expect(interpretTurn.mock.calls[0][0].lastBotBody).toBe("Te damos la bienvenida");
    });

    test("sin ctxSince usa touchedAt; sin ninguno de los dos no carga historial (falla cerrado)", async () => {
      const touchedAt = ago(60_000);
      seedConv({ bot_state: session({ touchedAt }) });
      interpretTurn.mockResolvedValue(null);
      await runBot(TID, "c1", "algo raro", null, deps());
      expect(loadRecentContext.mock.calls[0][3]).toBe(touchedAt);

      loadRecentContext.mockClear();
      seedConv({ bot_state: session() });
      await runBot(TID, "c1", "algo raro", null, deps());
      expect(loadRecentContext).not.toHaveBeenCalled();
      expect(interpretTurn.mock.calls.at(-1)![0].history).toEqual([]);
    });

    test("sesión nueva: no se carga historial", async () => {
      seedConv({ bot_state: null });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", "qué linda tarde", null, deps());
      expect(loadRecentContext).not.toHaveBeenCalled();
    });

    test("estado fuera de CONTEXT_STATES: nunca se carga historial", async () => {
      seedConv({ bot_state: session({ state: "a_resumen", consent: true, ctxSince: ago(60_000) }) });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", "qué linda tarde", null, deps());
      expect(loadRecentContext).not.toHaveBeenCalled();
    });

    test("de un paso de datos al menú («menú») se marca ctxSince", async () => {
      seedConv({ bot_state: session({ state: "a_dni", consent: true, touchedAt: ago(60_000) }) });
      await runBot(TID, "c1", "menú", null, deps());
      expect(botState().state).toBe("menu");
      expect(botState().ctxSince).toBe(NOW.toISOString());
    });

    test("dentro de estados de contexto, ctxSince se conserva", async () => {
      const ctxSince = ago(120_000);
      seedConv({ bot_state: session({ ctxSince }) });
      await runBot(TID, "c1", null, "asociarme", deps());
      expect(botState().state).toBe("asoc_estado");
      expect(botState().ctxSince).toBe(ctxSince);
    });

    test("al salir a un paso de datos ctxSince no se guarda", async () => {
      seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" }, ctxSince: ago(60_000) }) });
      await runBot(TID, "c1", null, "acepto", deps());
      expect(botState().state).toBe("a_datos");
      expect("ctxSince" in botState()).toBe(false);
    });
  });

  describe("fix ronda 1: solo estados de contexto, un único intento LLM, plazo compartido", () => {
    const TURNO_ANS = {
      flujo: "turno", doctorId: "d1", dia: "2026-12-10", slot: "2026-12-10T13:00:00.000Z", duracion: "30",
      t_nombre: "Ana Gómez", t_dni: "30123456", t_email: "ana@x.com",
    };
    const legacy: [string, Record<string, unknown>][] = [
      ["a_corregir", { state: "a_corregir", consent: true }],
      ["a_firma", { state: "a_firma", consent: true }],
      ["a_resumen", { state: "a_resumen", consent: true }],
      ["t_confirmar", { state: "t_confirmar", consent: true, answers: TURNO_ANS }],
    ];
    test.each(legacy)("%s con flag encendido: no se consulta al intérprete y se usa el NLU de siempre", async (_n, over) => {
      seedConv({ bot_state: session(over) });
      classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
      await runBot(TID, "c1", "Tengo reprocann", null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(loadRecentContext).not.toHaveBeenCalled();
      expect(classifyReply).toHaveBeenCalledTimes(1);
    });

    test("pending en t_confirmar (o en cualquier estado que no es de contexto) + «sí»: se ignora y se limpia, no se va al menú", async () => {
      seedConv({ bot_state: session({ state: "t_confirmar", consent: true, answers: TURNO_ANS, pending: pend(ago(60_000), { state: "t_confirmar" }) }) });
      classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
      await runBot(TID, "c1", "sí", null, deps());
      expect(botState().state).toBe("t_confirmar");
      expect("pending" in botState()).toBe(false);
    });

    test("intérprete null (timeout): no se llama al LLM del NLU; la palabra clave de FAQ se responde igual", async () => {
      seedConv({ bot_state: session() });
      db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
      interpretTurn.mockResolvedValue(null);
      await runBot(TID, "c1", "cuánto cuesta", null, deps());
      expect(classifyReply).not.toHaveBeenCalled();
      expect(sentText()).toContain("Consulta médica: $60.000");
      expect(botState().state).toBe("consulta_tema");
    });

    test("intérprete null y nada determinista: no entendido, sin segundo LLM", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(null);
      await runBot(TID, "c1", "blah blah", null, deps());
      expect(classifyReply).not.toHaveBeenCalled();
      expect(sentText()).toContain(COPY.noEntendido);
      expect(botState()).toMatchObject({ state: "menu", retries: 1 });
    });

    test("pending vivo + flag apagado + «1»: elige la opción 1 del menú (el texto no toca el pending)", async () => {
      loadInterpreterEnabled.mockResolvedValue(false);
      seedConv({ bot_state: session({ pending: pend(ago(60_000), { optionId: "guias", label: "Guías" }) }) });
      const real = await vi.importActual<typeof import("./nlu")>("./nlu");
      classifyReply.mockImplementation(real.classifyReply);
      await runBot(TID, "c1", "1", null, deps());
      expect(botState().state).toBe("asoc_estado");
    });

    test("historial que tarda más que el plazo: se sigue con [] y el turno termina", async () => {
      vi.useFakeTimers();
      try {
        seedConv({ bot_state: session({ ctxSince: ago(60_000) }) });
        loadRecentContext.mockReturnValue(new Promise(() => {}));
        interpretTurn.mockResolvedValue(opcion("asociarme"));
        const run = runBot(TID, "c1", "Tengo reprocann", null, deps());
        await vi.advanceTimersByTimeAsync(2_000);
        await run;
        expect(interpretTurn.mock.calls[0][0].history).toEqual([]);
        expect(botState().state).toBe("asoc_estado");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("revisión final", () => {
    const sinPuente = (kind: string, extra: Record<string, unknown> = {}) => ({ kind, confianza: "alta", ...extra });

    test("I2: en consentimiento una opción con confianza alta pasa por «¿Quisiste decir…?» y no registra consentimiento", async () => {
      seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
      interpretTurn.mockResolvedValue(sinPuente("opcion", { optionId: "acepto", puente: PUENTE }));
      await runBot(TID, "c1", "bueno dale, ¿qué hacen con mis datos?", null, deps());
      expect(sentMsgs().map((m) => m.body)).toEqual([COPY.interprete.confirmar(COPY.consentimiento.acepto)]);
      expect(botState().state).toBe("consentimiento");
      expect(botState().consent).toBeFalsy();
      expect(botState().pending).toMatchObject({ optionId: "acepto" });
    });

    test("I6 menú: puente inválida en opción alta => sin puente (solo el paso)", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(sinPuente("opcion", { optionId: "asociarme" }));
      await runBot(TID, "c1", "Tengo reprocann", null, deps());
      expect(sentText()).not.toContain(COPY.interprete.puenteFijo);
      expect(sentMsgs()).toHaveLength(1);
    });

    test("I6 menú: puente inválida en tema => solo la respuesta del FAQ, sin puente fija", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(sinPuente("tema", { topic: "tiempo" }));
      await runBot(TID, "c1", "y eso cuánto lleva", null, deps());
      expect(sentText()).not.toContain(COPY.interprete.puenteFijo);
    });

    test("I6 menú: fuera_de_tema sin puente válida => puenteFijo + menú", async () => {
      seedConv({ bot_state: session() });
      interpretTurn.mockResolvedValue(sinPuente("fuera_de_tema"));
      await runBot(TID, "c1", "qué lindo día", null, deps());
      expect(sentMsgs()[0]).toEqual({ body: COPY.interprete.puenteFijo });
    });

    test("I6 paso de datos: fuera_de_tema sin puente válida => se conserva el error del validador (sin puenteFijo)", async () => {
      seedConv({ bot_state: session({ state: "a_dni", consent: true, answers: { flujo: "asociacion" }, retries: 0 }) });
      interpretTurn.mockResolvedValue(sinPuente("fuera_de_tema"));
      await runBot(TID, "c1", "soy del interior de San Juan", null, deps());
      expect(sentText()).not.toContain(COPY.interprete.puenteFijo);
      expect(sentMsgs().at(-1)?.body).toBe(COPY.asoc.prompts.a_dni);
      expect(botState()).toMatchObject({ state: "a_dni", retries: 1 });
    });

    test.each(["1234567", "juan@gmail", "12 34"])("I4 a_dni con «%s»: no se llama al intérprete ni se lee el flag", async (txt) => {
      seedConv({ bot_state: session({ state: "a_dni", consent: true, answers: { flujo: "asociacion" } }) });
      interpretTurn.mockResolvedValue(sinPuente("fuera_de_tema", { puente: PUENTE }));
      await runBot(TID, "c1", txt, null, deps());
      expect(loadInterpreterEnabled).not.toHaveBeenCalled();
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(sentText()).not.toContain(PUENTE);
    });

    test("I4: 6 dígitos en a_dni conserva el error específico del validador", async () => {
      seedConv({ bot_state: session({ state: "a_dni", consent: true, answers: { flujo: "asociacion" } }) });
      await runBot(TID, "c1", "123456", null, deps());
      expect(sentText()).toMatch(/7 u 8/);
    });

    test("I7: historial y nombre de la ONG se piden en paralelo", async () => {
      seedConv({ bot_state: session({ ctxSince: ago(60_000) }) });
      ongVars.calls = 0;
      let vistoAlResolver = -1;
      loadRecentContext.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 5));
        vistoAlResolver = ongVars.calls;
        return [];
      });
      interpretTurn.mockResolvedValue(null);
      await runBot(TID, "c1", "algo raro", null, deps());
      expect(vistoAlResolver).toBeGreaterThanOrEqual(1);
    });
  });

  describe("pasos de datos de la asociación", () => {
    const aSess = (state: string, over: Record<string, unknown> = {}) =>
      session({ state, consent: true, answers: { flujo: "asociacion" }, ...over });
    const FUERA_TEXTO = "soy del interior de San Juan";

    test("a_dni con texto que el validador rechaza + fuera_de_tema => puente + pregunta del DNI, retries +1", async () => {
      seedConv({ bot_state: aSess("a_dni", { retries: 1 }) });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", FUERA_TEXTO, null, deps());
      expect(sentMsgs().map((m) => m.body)).toEqual([fuera.puente, COPY.asoc.prompts.a_dni]);
      expect(botState()).toMatchObject({ state: "a_dni", retries: 2 });
      expect(sentText()).not.toContain(FUERA_TEXTO);
    });

    test("tercera inválida seguida => handoff sin puente", async () => {
      seedConv({ bot_state: aSess("a_dni", { retries: 2 }) });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", FUERA_TEXTO, null, deps());
      expect(sentText()).not.toContain(fuera.puente);
      expect(botState().state).toBe("handoff");
    });

    test("opcion en un paso de datos se trata como fuera_de_tema", async () => {
      seedConv({ bot_state: aSess("a_dni") });
      interpretTurn.mockResolvedValue(opcion("asociarme"));
      await runBot(TID, "c1", FUERA_TEXTO, null, deps());
      expect(sentMsgs()[0]).toEqual({ body: PUENTE });
      expect(botState()).toMatchObject({ state: "a_dni", retries: 1 });
    });

    test("a_dni con DNI válido: ni se mira el flag ni se llama al intérprete", async () => {
      seedConv({ bot_state: aSess("a_dni") });
      await runBot(TID, "c1", "30123456", null, deps());
      expect(loadInterpreterEnabled).not.toHaveBeenCalled();
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(botState().state).not.toBe("a_dni");
    });

    test("a_nombre con «cuánto cuesta»: la rama de FAQ de siempre gana y no hay intérprete", async () => {
      seedConv({ bot_state: aSess("a_nombre") });
      db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
      await runBot(TID, "c1", "cuánto cuesta", null, deps());
      expect(sentText()).toContain("Consulta médica: $60.000");
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(botState()).toMatchObject({ state: "a_nombre", retries: 0 });
    });

    test("a_nombre con una pregunta que las palabras clave no atrapan + tema/costo => respuesta + pregunta del nombre, sin reintento", async () => {
      seedConv({ bot_state: aSess("a_nombre") });
      db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
      interpretTurn.mockResolvedValue({ kind: "tema", topic: "costo", confianza: "alta", puente: PUENTE });
      await runBot(TID, "c1", "y eso sale mucho?", null, deps());
      expect(interpretTurn).toHaveBeenCalledTimes(1);
      const m = sentMsgs();
      expect(m[0].body).toContain("Consulta médica: $60.000");
      expect(m.at(-1)?.body).toBe(COPY.asoc.prompts.a_nombre);
      expect(m.map((x) => x.body)).not.toContain(PUENTE);
      expect(botState()).toMatchObject({ state: "a_nombre", retries: 0 });
    });

    test.each(["a_diagnostico", "a_corregir", "a_firma", "a_resumen"])("%s: el intérprete nunca se llama", async (state) => {
      seedConv({ bot_state: aSess(state) });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", FUERA_TEXTO, null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
    });

    test("t_nombre (turno): el intérprete nunca se llama", async () => {
      seedConv({ bot_state: session({ state: "t_nombre", consent: true, answers: { flujo: "turno" } }) });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", "1", null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
    });

    test("se llama con dataStep, history [] y el texto tal cual (el enmascarado ocurre dentro)", async () => {
      seedConv({ bot_state: aSess("a_dni", { ctxSince: ago(60_000) }) });
      interpretTurn.mockResolvedValue(fuera);
      await runBot(TID, "c1", "mi dni es doce y soy del interior", null, deps());
      expect(interpretTurn.mock.calls[0][0]).toMatchObject({
        dataStep: true, history: [], options: [], topics: true, state: "a_dni", text: "mi dni es doce y soy del interior",
      });
      expect(loadRecentContext).not.toHaveBeenCalled();
    });

    test("intérprete null => igual que antes (mensaje de error del validador)", async () => {
      seedConv({ bot_state: aSess("a_dni", { retries: 1 }) });
      interpretTurn.mockResolvedValue(null);
      await runBot(TID, "c1", FUERA_TEXTO, null, deps());
      expect(sentMsgs()).toHaveLength(2);
      expect(sentMsgs()[0].body).not.toBe(fuera.puente);
      expect(sentMsgs()[1].body).toBe(COPY.asoc.prompts.a_dni);
      expect(botState()).toMatchObject({ state: "a_dni", retries: 2 });
    });

    test("flag apagado => no se llama", async () => {
      loadInterpreterEnabled.mockResolvedValue(false);
      seedConv({ bot_state: aSess("a_dni") });
      await runBot(TID, "c1", FUERA_TEXTO, null, deps());
      expect(interpretTurn).not.toHaveBeenCalled();
      expect(botState()).toMatchObject({ state: "a_dni", retries: 1 });
    });

    test("humano => handoff común", async () => {
      seedConv({ bot_state: aSess("a_dni") });
      interpretTurn.mockResolvedValue({ kind: "humano", confianza: "alta", puente: PUENTE });
      await runBot(TID, "c1", "quiero hablar con alguien de verdad", null, deps());
      expect(sentText()).not.toContain(PUENTE);
      expect(botState().state).toBe("handoff");
    });
  });
});

describe("intérprete conversacional", () => {
  const NOW = new Date("2026-12-09T12:00:00.000Z");
  const deps = () => ({ now: () => NOW, turno: fakeTurno() });
  const RESP = "¡Hola! Qué bueno que escribas desde San Juan. Primero necesitamos saber si ya tenés el REPROCANN activo, ¿seguimos?";
  const tema = (topic: string, over: Record<string, unknown> = {}) => ({ kind: "tema", topic, confianza: "alta", puente: "Te ayudo con eso.", respuesta: RESP, ...over });
  const conv = (on: boolean) => loadInterpreterSettings.mockImplementation(async () => ({ enabled: true, conversational: on }));

  beforeEach(() => {
    loadInterpreterEnabled.mockResolvedValue(true);
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
  });

  test("conversacional + tema + respuesta => UN mensaje con la respuesta y los mismos botones", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("tiempo"));
    await runBot(TID, "c1", "cuanto demora todo esto", null, deps());
    const m = sentMsgs();
    expect(m).toHaveLength(1);
    expect(m[0].body).toBe(RESP);
    expect(m[0].buttons?.map((b) => b.id)).toEqual(["mas_temas", "otra_consulta", "inicio"]);
    expect(botState().state).toBe("consulta_tema");
    const input = interpretTurn.mock.calls[0][0];
    expect(input.base).toContain("[tema:tiempo]");
    expect(input.base.length).toBeLessThanOrEqual(3500);
  });

  test("tema con enlace: el enlace del mensaje fijo no se pierde", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("asociarme"));
    await runBot(TID, "c1", "como me asocio", null, deps());
    const m = sentMsgs();
    expect(m).toHaveLength(1);
    expect(m[0].body.startsWith(RESP)).toBe(true);
    expect(m[0].body).toContain(SITE_URL);
    // además del enlace, se ofrece asociarse acá mismo: cuatro opciones, en lista
    expect(m[0].list?.rows.map((r) => r.id)).toEqual(["asociarme", "mas_temas", "otra_consulta", "inicio"]);
  });

  test("conversacional apagado => exactamente lo de siempre (puente + respuesta fija) y sin base", async () => {
    conv(false);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("tiempo"));
    await runBot(TID, "c1", "cuanto demora todo esto", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: "Te ayudo con eso." });
    expect(sentText()).toContain("Ministerio de Salud");
    expect(interpretTurn.mock.calls[0][0].base).toBeUndefined();
    expect(buildKnowledgeBase).not.toHaveBeenCalled();
  });

  test("conversacional sin respuesta válida => puente + mensaje fijo de siempre", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("tiempo", { respuesta: undefined }));
    await runBot(TID, "c1", "cuanto demora todo esto", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: "Te ayudo con eso." });
    expect(sentText()).toContain("Ministerio de Salud");
  });

  test("opción con confianza alta: la respuesta ocupa el lugar del puente", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue({ kind: "opcion", optionId: "asociarme", confianza: "alta", puente: "Puente.", respuesta: RESP });
    await runBot(TID, "c1", "hola soy de San Juan, cómo tramito el reprocann para asociarme", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: RESP });
    expect(sentMsgs()[1].buttons?.map((b) => b.id)).toEqual(["activo", "inactivo"]);
  });

  test("sesión nueva + tema: un solo mensaje conversacional con botones", async () => {
    conv(true);
    interpretTurn.mockResolvedValue(tema("costo"));
    seedConv({ bot_state: null });
    await runBot(TID, "c1", "cuánto cuesta?", null, deps());
    expect(sentMsgs()).toHaveLength(1);
    expect(sentMsgs()[0].body).toBe(RESP);
    expect(sentMsgs()[0].buttons).toBeDefined();
    expect(interpretTurn.mock.calls[0][0].base).toBeDefined();
  });

  test("fuera de tema con conversacional: igual que siempre (puente + paso actual)", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue({ kind: "fuera_de_tema", confianza: "alta", puente: "Te entiendo 🙂", respuesta: RESP });
    await runBot(TID, "c1", "qué lindo día", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: "Te entiendo 🙂" });
    expect(sentText()).not.toContain(RESP);
  });

  test("info con conversacional: respuesta propia + el paso actual, sin derivar", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue({ kind: "info", confianza: "alta", puente: "Te entiendo 🙂", respuesta: RESP });
    await runBot(TID, "c1", "hacen envíos a San Juan", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: RESP });
    expect(sentMsgs().length).toBeGreaterThan(1);
  });

  test("info con conversacional apagado: se trata como fuera de tema (puente + paso actual)", async () => {
    conv(false);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue({ kind: "info", confianza: "alta", puente: "Te entiendo 🙂", respuesta: RESP });
    await runBot(TID, "c1", "hacen envíos a San Juan", null, deps());
    expect(sentMsgs()[0]).toEqual({ body: "Te entiendo 🙂" });
    expect(sentText()).not.toContain(RESP);
  });

  test("paso de datos: no se arma ni se pide base aunque el modo esté activo", async () => {
    conv(true);
    seedConv({ bot_state: session({ state: "a_dni", answers: { flujo: "asociacion" } }) });
    interpretTurn.mockResolvedValue({ kind: "fuera_de_tema", confianza: "alta", puente: "Te entiendo 🙂" });
    await runBot(TID, "c1", "soy del interior de San Juan", null, deps());
    expect(interpretTurn.mock.calls[0][0].base).toBeUndefined();
    expect(buildKnowledgeBase).not.toHaveBeenCalled();
  });

  test("falla al armar la base => sin base y el comportamiento de siempre", async () => {
    conv(true);
    buildKnowledgeBase.mockImplementation(() => {
      throw new Error("boom");
    });
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("tiempo", { respuesta: undefined }));
    await runBot(TID, "c1", "cuanto demora todo esto", null, deps());
    expect(interpretTurn.mock.calls[0][0].base).toBeUndefined();
    expect(sentMsgs()[0]).toEqual({ body: "Te ayudo con eso." });
    expect(sentText()).toContain("Ministerio de Salud");
  });

  test("el FAQ se lee UNA sola vez por turno (base del intérprete + render del tema)", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("costo", { respuesta: undefined }));
    await runBot(TID, "c1", "cuanto cuesta esto", null, deps());
    expect(buildKnowledgeBase).toHaveBeenCalledTimes(1);
    expect(loadBotFaqSpy).toHaveBeenCalledTimes(1);
    expect(sentText()).toContain("Te ayudo con eso.");
  });

  test("una sola lectura de la config por turno", async () => {
    conv(true);
    seedConv({ bot_state: session() });
    interpretTurn.mockResolvedValue(tema("tiempo"));
    await runBot(TID, "c1", "cuanto demora todo esto", null, deps());
    expect(loadInterpreterSettings).toHaveBeenCalledTimes(1);
  });
});

describe("números sueltos: viejos y decisiones apuradas", () => {
  const NOW = new Date("2026-12-09T12:00:00.000Z");
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  const deps = (receivedAt?: Date) => ({ now: () => NOW, turno: fakeTurno(), ...(receivedAt ? { receivedAt } : {}) });
  const consent = (touched: string) => session({ state: "consentimiento", answers: { flujo: "asociacion" }, touchedAt: touched });

  test("número que llegó ANTES de la pregunta actual: no se toma, se repite la pregunta, sin reintento", async () => {
    seedConv({ bot_state: consent(ago(1_000)) });
    await runBot(TID, "c1", "2", null, deps(at(-3_000)));
    expect(sentText()).toContain(COPY.numeroViejo);
    expect(sentText()).toContain("¿Aceptás que tratemos tus datos?");
    expect(botState()).toMatchObject({ state: "consentimiento", retries: 0 });
  });

  test("número a segundos del consentimiento: pide confirmar (botones) y no registra nada", async () => {
    seedConv({ bot_state: consent(ago(3_000)) });
    await runBot(TID, "c1", "2", null, deps(NOW));
    const m = sentMsgs()[0];
    expect(m.body).toBe(COPY.confirmarApurado("2", "No acepto"));
    expect(m.buttons?.map((b) => b.id)).toEqual(["pend_si", "pend_no"]);
    expect(botState()).toMatchObject({ state: "consentimiento", pending: { optionId: "no_acepto" } });
  });

  test("confirmar con el botón aplica la decisión; «No, otra cosa» repite el consentimiento", async () => {
    seedConv({ bot_state: consent(ago(3_000)) });
    await runBot(TID, "c1", "2", null, deps(NOW));
    sendMessage.mockClear();
    await runBot(TID, "c1", null, "pend_no", deps(at(1_000)));
    expect(sentText()).toContain("¿Aceptás que tratemos tus datos?");
    expect(botState().state).toBe("consentimiento");
  });

  test("número con tiempo de leer (30 s): avanza como siempre", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "no_acepto" });
    seedConv({ bot_state: consent(ago(30_000)) });
    await runBot(TID, "c1", "2", null, deps(NOW));
    expect(sentText()).not.toContain(COPY.numeroViejo);
    expect(botState().state).toBe("fin");
  });

  test("sin receivedAt (otros llamadores) no se aplica ninguna regla nueva", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "no_acepto" });
    seedConv({ bot_state: consent(ago(1_000)) });
    await runBot(TID, "c1", "2", null, deps());
    expect(botState().state).toBe("fin");
  });
});

describe("a_datos: todos los datos en un solo mensaje", () => {
  const NOW = new Date("2026-12-10T15:00:00.000Z");
  const deps = () => ({ now: () => NOW, turno: fakeTurno() });
  const aDatos = (over: Record<string, unknown> = {}) => session({ state: "a_datos", consent: true, answers: { flujo: "asociacion" }, ...over });
  const TODO = [
    "Nombre y apellido: Ana Pérez", "Fecha de nacimiento: 15/03/1990", "DNI: 30123456", "Email: ana@mail.com",
    "Código de vinculación: ABC123DEF4567", "N° de trámite: 123456", "Domicilio: Av. Siempre Viva 742", "Localidad: Rosario",
    "Provincia: Santa Fe", "Médico/a tratante: Dra. Gómez", "Matrícula: MN 1234", "Diagnóstico: insomnio crónico",
  ].join("\n");

  beforeEach(() => {
    loadInterpreterEnabled.mockResolvedValue(false);
    extraerDatos.mockReset();
  });

  test("un solo mensaje completo: se guarda todo, va al resumen y el mensaje se omite del historial (trae el diagnóstico)", async () => {
    seedConv({ bot_state: aDatos() });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { telefono: "5491100000000" } }]; // lo guarda el consentimiento en WhatsApp
    db.tables.messages = [{ id: "m1", conversation_id: "c1", external_id: "w1", text: TODO }];
    await runBot(TID, "c1", TODO, null, deps(), "w1");
    expect(db.tables[BORRADORES][0].data).toMatchObject({ nombre: "Ana", apellido: "Pérez", dni: "30123456", diagnostico: "insomnio crónico" });
    expect(botState().state).toBe("a_resumen");
    expect(sentMsgs().at(-1)?.buttons?.map((b) => b.id)).toEqual(["confirmar", "corregir"]);
    expect(sentText()).not.toContain("insomnio");
    expect(db.tables.messages.map((m) => m.text)).toEqual(["[dato de salud omitido]"]);
    expect(extraerDatos).not.toHaveBeenCalled();
  });

  test("los datos con una pregunta de costo al final: se guardan los datos Y se responde el costo (no se pierde la lista)", async () => {
    seedConv({ bot_state: aDatos() });
    db.tables[BORRADORES] = [{ id: "b1", conversation_id: "c1", data: { telefono: "5491100000000" } }];
    db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
    const msg = [
      "Nicolás Albarracín", "16/03/1997", "40241910", "nico@mail.com", "ABC123DEF4567", "489269",
      "Felipe Lavallol 105", "Isidro Casanova", "Buenos Aires", "Me gustaría saber el costo mensual y que incluye",
    ].join("\n");
    await runBot(TID, "c1", msg, null, deps());
    const data = db.tables[BORRADORES][0].data as Record<string, string>;
    expect(data).toMatchObject({ nombre: "Nicolás", apellido: "Albarracín", dni: "40241910", domicilio: "Felipe Lavallol 105", provincia: "Buenos Aires" });
    // la pregunta no se tomó como diagnóstico
    expect(data.diagnostico).toBeUndefined();
    const txt = sentText();
    expect(txt).toContain("Consulta médica: $60.000");
    expect(txt).toContain("Anoté");
    expect(botState().state).toBe("a_datos");
    expect((botState().answers as Record<string, string>).faltan).toBe("a_diagnostico");
  });

  test("incompleto: guarda lo válido y pide solo lo que falta; `faltan` queda en la sesión", async () => {
    seedConv({ bot_state: aDatos() });
    await runBot(TID, "c1", "Nombre: Ana Pérez\nDNI: 12", null, deps());
    expect(db.tables[BORRADORES][0].data).toMatchObject({ nombre: "Ana", apellido: "Pérez" });
    expect((db.tables[BORRADORES][0].data as Record<string, string>).dni).toBeUndefined();
    expect(sentText()).toContain("Anoté: Nombre y apellido");
    expect(botState().state).toBe("a_datos");
    const faltan = (botState().answers as Record<string, string>).faltan;
    expect(faltan).toContain("a_dni");
    expect(faltan).not.toContain("a_nombre");
  });

  test("texto libre con la IA apagada: no se manda nada a ningún modelo", async () => {
    seedConv({ bot_state: aDatos() });
    await runBot(TID, "c1", "Hola, me llamo Ana Pérez y mi DNI es 30123456, vivo en Rosario", null, deps());
    expect(extraerDatos).not.toHaveBeenCalled();
    expect(botState()).toMatchObject({ state: "a_datos", retries: 1 });
  });

  test("texto libre con la IA prendida: el extractor ordena, pero igual se valida", async () => {
    loadInterpreterEnabled.mockResolvedValue(true);
    extraerDatos.mockResolvedValue({ a_nombre: "Ana Pérez", a_dni: "30.123.456", a_email: "esto-no-es-un-mail" });
    seedConv({ bot_state: aDatos() });
    await runBot(TID, "c1", "Hola, me llamo Ana Pérez, mi DNI es 30.123.456 y mi mail es esto-no-es-un-mail", null, deps());
    expect(extraerDatos).toHaveBeenCalledTimes(1);
    expect(db.tables[BORRADORES][0].data).toMatchObject({ nombre: "Ana", dni: "30123456" });
    expect((db.tables[BORRADORES][0].data as Record<string, string>).email).toBeUndefined(); // el validador rechaza lo que el modelo devolvió
    expect(sentText()).toContain("*Email*");
  });

  test("con rótulos no se llama al extractor aunque la IA esté prendida", async () => {
    loadInterpreterEnabled.mockResolvedValue(true);
    seedConv({ bot_state: aDatos() });
    await runBot(TID, "c1", "DNI: 30123456", null, deps());
    expect(extraerDatos).not.toHaveBeenCalled();
  });

  test("una pregunta («cuánto cuesta») se responde y se repite el paso, sin reintento", async () => {
    seedConv({ bot_state: aDatos() });
    db.tables.business_settings = [{ key: "bot_faq", value: { consulta: "$60.000" } }];
    await runBot(TID, "c1", "cuánto cuesta", null, deps());
    expect(sentText()).toContain("Consulta médica: $60.000");
    expect(botState()).toMatchObject({ state: "a_datos", retries: 0 });
  });
});

describe("preguntas de costo en cualquier paso", () => {
  const NOW = new Date("2026-12-10T15:00:00.000Z");
  const deps = () => ({ now: () => NOW, turno: fakeTurno() });
  const FAQ = { cuota: "$40.000", dispensa: "La cuota mensual es de {{cuota}} y corresponde a una dispensa mínima de 10 gramos." };

  // seedConv reinicia las tablas: la config del bot se carga después.
  const seed = (state: string, consent = false) => {
    seedConv({ bot_state: session({ state, consent, answers: { flujo: "asociacion" } }) });
    db.tables.business_settings = [{ key: "bot_faq", value: FAQ }];
  };

  test.each([
    ["consentimiento, con el intérprete prendido (no deriva)", "consentimiento", true, "Quería saber costos de las florcitas xfa"],
    ["consentimiento, sin signo de pregunta", "consentimiento", true, "Me encantaría asociarme pero primero saber cuánto en va a salir $ xfaa"],
    ["consentimiento, intérprete apagado", "consentimiento", false, "Quería saber costos xfa"],
  ])("%s: responde con la cuota cargada y repite el consentimiento, sin derivar", async (_n, state, interp, texto) => {
    loadInterpreterEnabled.mockResolvedValue(interp);
    interpretTurn.mockResolvedValue({ kind: "fuera_de_tema", confianza: "alta", puente: "Te entiendo perfectamente." });
    seed(state);
    await runBot(TID, "c1", texto, null, deps());
    expect(sentText()).toContain("La cuota mensual es de $40.000 y corresponde a una dispensa mínima de 10 gramos.");
    expect(sentText()).not.toContain("Te entiendo perfectamente");
    expect(botState()).toMatchObject({ state: "consentimiento", retries: 0 });
    expect(db.tables.conversations[0].handled_by).toBe("bot");
  });

  test("en la lista de datos: «Antes de enviar mis datos… cuota mensual» se responde sin perder el paso", async () => {
    loadInterpreterEnabled.mockResolvedValue(false);
    seed("a_datos", true);
    await runBot(
      TID, "c1",
      "Antes de enviar mis datos, es posible saber cómo se maneja la ONG acerca de la dispensa de la medicina, si cuenta con una cuota mensual o hay algún tipo de manejo específico con ese tema",
      null, deps(),
    );
    expect(sentText()).toContain("La cuota mensual es de $40.000");
    expect(sentText()).toContain("Nombre y apellido: "); // se vuelve a mostrar la lista
    expect(botState()).toMatchObject({ state: "a_datos", retries: 0 });
  });
});
