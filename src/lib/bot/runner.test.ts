import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  seq: 0,
  failUpdate: undefined as string | undefined,
  failInsert: undefined as string | undefined,
}));
const sendText = vi.hoisted(() => vi.fn());
const recordOutbound = vi.hoisted(() => vi.fn());
const classifyReply = vi.hoisted(() => vi.fn());

// Admin client en memoria: soporta select/eq/single/maybeSingle, insert, update.
function table(name: string) {
  const rows = () => (db.tables[name] ??= []);
  return {
    select() {
      const filters: [string, unknown][] = [];
      const b = {
        eq(c: string, v: unknown) {
          filters.push([c, v]);
          return b;
        },
        _find: () => rows().find((r) => filters.every(([c, v]) => r[c] === v)) ?? null,
        single: async () => {
          const r = b._find();
          return r ? { data: r, error: null } : { data: null, error: { message: "not found" } };
        },
        maybeSingle: async () => ({ data: b._find(), error: null }),
      };
      return b;
    },
    insert(row: Row) {
      const r = { id: `${name}-${++db.seq}`, ...row };
      if (db.failInsert !== name) rows().push(r);
      const res = Promise.resolve({ error: db.failInsert === name ? { message: "boom" } : null });
      return Object.assign(res, {
        select: () => ({ single: async () => ({ data: r, error: null }) }),
      });
    },
    update(patch: Row) {
      return {
        eq: async (c: string, v: unknown) => {
          rows()
            .filter((r) => r[c] === v)
            .forEach((r) => Object.assign(r, patch));
          return { error: db.failUpdate === name ? { message: "boom" } : null };
        },
      };
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (t: string) => table(t) }),
}));
vi.mock("@/lib/meta/send", () => ({ sendText }));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound, recordInbound: vi.fn() }));
vi.mock("./nlu", () => ({ classifyReply }));

import { runBot } from "./runner";

const session = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ state: "menu", retries: 0, consent: false, answers: {}, ...over });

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
  };
}

beforeEach(() => {
  sendText.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.out" });
  recordOutbound.mockReset().mockResolvedValue(undefined);
  classifyReply.mockReset();
  db.seq = 0;
  seedConv();
});

describe("runBot", () => {
  test("bot inactivo no responde", async () => {
    seedConv({ bot_active: false });
    await runBot("c1", "hola");
    expect(sendText).not.toHaveBeenCalled();
    expect(classifyReply).not.toHaveBeenCalled();
  });

  test("atiende un humano: bot no responde", async () => {
    seedConv({ handled_by: "human" });
    await runBot("c1", "hola");
    expect(sendText).not.toHaveBeenCalled();
  });

  test("responde y persiste el estado avanzado", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await runBot("c1", "1");
    expect(sendText).toHaveBeenCalledTimes(1);
    const sent = sendText.mock.calls[0][2] as string;
    expect(sent).toContain("estado de tu REPROCANN");
    expect(sent).toContain("1. Lo tengo activo");
    const conv = db.tables.conversations[0];
    expect(JSON.parse(conv.bot_state as string).state).toBe("asoc_estado");
    expect(recordOutbound).toHaveBeenCalled();
  });

  test("avanzar sin handoff no crea lead ni contacto", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await runBot("c1", "1");
    classifyReply.mockResolvedValue({ kind: "option", optionId: "activo" });
    await runBot("c1", "activo");
    const conv = db.tables.conversations[0];
    expect(JSON.parse(conv.bot_state as string).state).toBe("consentimiento");
    expect(db.tables.leads).toHaveLength(0);
    expect(db.tables.contacts).toHaveLength(0);
    expect(conv.lead_id).toBeNull();
    expect(conv.contact_id).toBeNull();
  });

  test("las opciones del mensaje actual se pasan al NLU", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "guias" });
    await runBot("c1", "guias");
    expect(classifyReply.mock.calls[0][0].options.map((o: { id: string }) => o.id)).toEqual([
      "asociarme",
      "otra_consulta",
      "guias",
    ]);
    expect(JSON.parse(db.tables.conversations[0].bot_state as string).state).toBe("guias");
  });

  test("si el envío falla NO avanza el estado ni crea registros", async () => {
    sendText.mockResolvedValue({ ok: false, error: "(#131030) Recipient phone number not in allowed list" });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    const before = db.tables.conversations[0].bot_state;
    await runBot("c1", "1");
    const conv = db.tables.conversations[0];
    expect(conv.bot_state).toBe(before);
    expect(conv.lead_id).toBeNull();
    expect(db.tables.leads).toHaveLength(0);
    expect(db.tables.consents).toHaveLength(0);
    expect(recordOutbound).not.toHaveBeenCalled();
  });

  test("envíos fallidos repetidos no suman reintentos hasta derivar", async () => {
    sendText.mockResolvedValue({ ok: false, error: "x" });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot("c1", "hola");
    await runBot("c1", "hola?");
    await runBot("c1", "holaa");
    const conv = db.tables.conversations[0];
    expect(conv.bot_active).toBe(true);
    expect(JSON.parse(conv.bot_state as string).retries).toBe(0);
  });

  test("derivación a humano se guarda aunque el envío falle", async () => {
    sendText.mockResolvedValue({ ok: false, error: "x" });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "4");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.lead_id).toBeTruthy();
    expect(recordOutbound).not.toHaveBeenCalled();
  });

  test("handoff apaga el bot y marca lead", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "4");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(conv.lead_id).toBeTruthy();
    expect(db.tables.leads[0].status).toBe("handoff");
  });

  test("no envía por WhatsApp fuera de 24h", async () => {
    seedConv({ last_inbound_at: new Date(Date.now() - 25 * 3600_000).toISOString() });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    await runBot("c1", "1");
    expect(sendText).not.toHaveBeenCalled();
  });

  test("aceptar consentimiento (asociación) registra consents datos_personales_salud", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "acepto" });
    await runBot("c1", "acepto");
    expect(db.tables.consents).toHaveLength(1);
    expect(db.tables.consents[0].kind).toBe("datos_personales_salud");
    expect(JSON.parse(db.tables.conversations[0].bot_state as string).state).toBe("a_nombre");
  });

  test("aceptar consentimiento (turno) registra consents booking_whatsapp", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "turno" } }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "acepto" });
    await runBot("c1", "acepto");
    expect(db.tables.consents).toHaveLength(1);
    expect(db.tables.consents[0].kind).toBe("booking_whatsapp");
    expect(JSON.parse(db.tables.conversations[0].bot_state as string).state).toBe("t_medico");
  });

  test("no aceptar consentimiento no registra consents", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "no_acepto" });
    await runBot("c1", "no acepto");
    expect(db.tables.consents).toHaveLength(0);
    expect(JSON.parse(db.tables.conversations[0].bot_state as string).state).toBe("fin");
  });

  test("falla el update de conversations => throw", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "asociarme" });
    db.failUpdate = "conversations";
    await expect(runBot("c1", "1")).rejects.toThrow(/conversations update/);
    db.failUpdate = undefined;
  });

  test("falla el insert de consents => throw", async () => {
    seedConv({ bot_state: session({ state: "consentimiento", answers: { flujo: "asociacion" } }) });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "acepto" });
    db.failInsert = "consents";
    await expect(runBot("c1", "acepto")).rejects.toThrow(/consents insert/);
    db.failInsert = undefined;
    // el estado NO avanzó: sigue en consentimiento y sin consent marcado
    const st = JSON.parse(db.tables.conversations[0].bot_state as string);
    expect(st.state).toBe("consentimiento");
    expect(st.consent).toBe(false);
    expect(db.tables.consents).toHaveLength(0);
  });
});

describe("horario de atención en handoff", () => {
  const closed = { tz: "UTC", days: { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null } };
  const open = { tz: "UTC", days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: "00:00", close: "23:59" }])) };
  const NORMAL = /te atiende una persona del equipo/;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    seedConv({ last_inbound_at: new Date().toISOString() });
  });
  afterEach(() => vi.useRealTimers());

  test("fuera de horario: avisa horario, lead queda en handoff", async () => {
    db.tables.business_settings = [{ key: "business_hours", value: closed }];
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "4");
    expect(sendText.mock.calls[0][2]).toMatch(/horario de atención/);
    expect(sendText.mock.calls[0][2]).not.toMatch(NORMAL);
    expect(db.tables.leads[0].status).toBe("handoff");
    expect(db.tables.conversations[0].handled_by).toBe("human");
  });

  test("dentro de horario: respuesta normal de handoff", async () => {
    db.tables.business_settings = [{ key: "business_hours", value: open }];
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "4");
    expect(sendText.mock.calls[0][2]).toMatch(NORMAL);
    expect(sendText.mock.calls[0][2]).not.toMatch(/fuera del horario/);
  });

  test("tz inválida: no tira, se comporta como siempre abierto", async () => {
    db.tables.business_settings = [{ key: "business_hours", value: { ...closed, tz: "No/Existe" } }];
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "4");
    expect(sendText.mock.calls[0][2]).toMatch(NORMAL);
    expect(db.tables.leads[0].status).toBe("handoff");
  });

  test("sin config: siempre abierto (respuesta normal)", async () => {
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "4");
    expect(sendText.mock.calls[0][2]).toMatch(NORMAL);
    expect(sendText.mock.calls[0][2]).not.toMatch(/fuera del horario/);
  });
});

describe("sesión fresca", () => {
  test("pedido de humano en el primer mensaje => handoff sin menú", async () => {
    seedConv({ bot_state: null });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "humano" });
    await runBot("c1", "necesito hablar con una persona");
    const conv = db.tables.conversations[0];
    expect(conv.handled_by).toBe("human");
    expect(conv.bot_active).toBe(false);
    expect(db.tables.leads[0].status).toBe("handoff");
    const sent = sendText.mock.calls[0][2] as string;
    expect(sent).not.toContain("¿En qué podemos ayudarte hoy?");
  });

  test("hola en sesión fresca sigue yendo al menú", async () => {
    seedConv({ bot_state: null });
    classifyReply.mockResolvedValue({ kind: "intent", intent: "no_entendido" });
    await runBot("c1", "hola");
    expect(sendText.mock.calls[0][2]).toContain("¿En qué podemos ayudarte hoy?");
    expect(JSON.parse(db.tables.conversations[0].bot_state as string).state).toBe("menu");
  });

  test("sesión fresca: manda la bienvenida con los 3 botones y no procesa el evento", async () => {
    seedConv({ bot_state: null });
    classifyReply.mockResolvedValue({ kind: "option", optionId: "otra_consulta" });
    await runBot("c1", "2");
    expect(sendText).toHaveBeenCalledTimes(1);
    const sent = sendText.mock.calls[0][2] as string;
    expect(sent.startsWith("🌿 ¡Hola! ¡Te damos la bienvenida a The Green God!")).toBe(true);
    expect(sent).toContain("1. 🤝 Quiero asociarme\n2. 💬 Consultas\n3. 📚 Guías/Tutoriales");
    const conv = db.tables.conversations[0];
    expect(JSON.parse(conv.bot_state as string).state).toBe("menu");
    expect(conv.handled_by).toBe("bot");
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
    await handleEvent(payload);
    await handleEvent(payload);
    expect(maybeRunBot).toHaveBeenCalledTimes(1);
  });

  test("bot que explota no rompe el webhook", async () => {
    vi.resetModules();
    vi.doMock("@/lib/meta/inbox", () => ({ recordInbound: vi.fn().mockResolvedValue(true) }));
    vi.doMock("./runner", () => ({ maybeRunBot: vi.fn().mockRejectedValue(new Error("boom")) }));
    const { handleEvent } = await import("@/lib/meta/receive");
    await expect(
      handleEvent({
        object: "page",
        entry: [{ messaging: [{ sender: { id: "1" }, message: { mid: "m1", text: "hola" } }] }],
      }),
    ).resolves.toBeUndefined();
  });
});
