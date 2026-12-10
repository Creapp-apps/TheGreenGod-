/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, any>;
let table: Row[] = [];
const byTenant: Record<string, Row[]> = {};
const TID_A = "11111111-1111-4111-8111-111111111111";
const TID_B = "22222222-2222-4222-8222-222222222222";
let active: string[] = [TID_A];
let listFails = false;
let dbCalls = 0;
let beforeRelease: (() => void) | null = null;
let failRelease = false;
let leads: Row[] = [];

// Fake con semántica honesta: el update aplica los filtros y escribe en un solo paso síncrono.
function makeDb(tid: string = TID_A) {
  const rowsOf = (t: string) => (t === "leads" ? leads : byTenant[tid] ?? table);
  return {
    from(t: string) {
      if (t !== "conversations" && t !== "leads") throw new Error("tabla inesperada " + t);
      dbCalls++;
      const filters: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      let max = Infinity;
      const run = () => {
        if (patch && "bot_nudged_at" in patch && patch.bot_nudged_at === null && !("bot_state" in patch) && beforeRelease) {
          const f = beforeRelease;
          beforeRelease = null;
          f();
        }
        if (failRelease && patch && "bot_nudged_at" in patch && patch.bot_nudged_at === null && !("bot_state" in patch)) {
          return { data: null, error: { message: "boom c1" } };
        }
        const hit = rowsOf(t).filter((r) => filters.every((f) => f(r)));
        if (patch) {
          for (const r of hit) Object.assign(r, patch);
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        return { data: hit.slice(0, max).map((r) => ({ ...r })), error: null };
      };
      const b: any = {
        select: () => b,
        limit: (n: number) => ((max = n), b),
        update: (p: Row) => ((patch = p), b),
        eq: (c: string, v: any) => (filters.push((r) => r[c] === v), b),
        lt: (c: string, v: string) => (filters.push((r) => r[c] != null && r[c] < v), b),
        gt: (c: string, v: string) => (filters.push((r) => r[c] != null && r[c] > v), b),
        is: (c: string, v: any) => (filters.push((r) => (r[c] ?? null) === v), b),
        not: (c: string, op: string, v: any) => (
          op === "is" && v === null && filters.push((r) => (r[c] ?? null) !== null), b
        ),
        then: (ok: any, ko: any) => {
          // Un tick de espera para que dos ejecuciones se intercalen, pero el cuerpo es atómico.
          return Promise.resolve().then(run).then(ok, ko);
        },
      };
      return b;
    },
  };
}

const sendMessage = vi.fn();
const recordOutbound = vi.fn();
const getTenantDb = vi.fn();
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: (...a: any[]) => getTenantDb(...a) }));
vi.mock("@/lib/meta/send-for-tenant", () => ({ sendMessageForTenant: (...a: any[]) => sendMessage(...a) }));
// Marcas de la última corrida por ONG (como last_inactivity_run_at): nunca procesadas primero, luego la más vieja.
const lastRun = new Map<string, number>();
let runClock = 0;
let rotateByAsked: string | undefined;
vi.mock("@/lib/integrations/service", () => ({
  listActiveMetaTenants: async (opts: { rotateBy?: string } = {}) => {
    if (listFails) throw new Error("boom");
    rotateByAsked = opts.rotateBy;
    return [...active]
      .sort((a, b) => (lastRun.get(a) ?? -1) - (lastRun.get(b) ?? -1))
      .map((tenantId) => ({ tenantId, publicIdentifiers: {} }));
  },
  markInactivityRun: async (ids: string[]) => {
    runClock++;
    for (const id of ids) lastRun.set(id, runClock);
  },
}));
// Presupuesto simulado: con `budgetFor` solo se procesan las primeras ONG y el resto queda en `skipped`.
let budgetFor: number | null = null;
vi.mock("@/lib/cron/fanout", async (orig) => {
  const real = await orig<typeof import("@/lib/cron/fanout")>();
  return {
    ...real,
    runFanout: async (opts: Parameters<typeof real.runFanout>[0], fn: Parameters<typeof real.runFanout>[1]) => {
      if (budgetFor === null) return real.runFanout(opts, fn);
      const out = await real.runFanout({ ...opts, tenantIds: opts.tenantIds.slice(0, budgetFor) }, fn);
      return { results: out.results, skipped: [...out.skipped, ...opts.tenantIds.slice(budgetFor)] };
    },
  };
});
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound: (...a: any[]) => recordOutbound(...a) }));

import { GET } from "./route";
import { COPY } from "@/lib/bot/copy";

const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

function conv(over: Row = {}): Row {
  return {
    id: "c1",
    channel: "whatsapp",
    external_id: "5491122334455",
    bot_active: true,
    handled_by: "bot",
    bot_state: JSON.stringify({ state: "t_dia", retries: 0, consent: true, answers: { flujo: "turno", t_dia: "x" } }),
    bot_waiting_since: ago(31),
    bot_nudged_at: null,
    last_inbound_at: ago(31),
    ...over,
  };
}

function req(auth?: string) {
  return new Request("http://x/api/cron/inactividad", { headers: auth ? { authorization: auth } : {} });
}
const run = () => GET(req("Bearer s3cret"));

beforeEach(() => {
  leads = [];
  vi.useFakeTimers();
  failRelease = false;
  vi.setSystemTime(NOW);
  process.env.CRON_SECRET = "s3cret";
  dbCalls = 0;
  getTenantDb.mockReset().mockImplementation((id: string) => makeDb(id));
  for (const k of Object.keys(byTenant)) delete byTenant[k];
  active = [TID_A];
  lastRun.clear();
  runClock = 0;
  budgetFor = null;
  rotateByAsked = undefined;
  listFails = false;
  beforeRelease = null;
  table = [];
  sendMessage.mockReset().mockResolvedValue({ ok: true, messageId: "w1" });
  recordOutbound.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/inactividad", () => {
  it("rota las ONG por su última corrida: dos corridas con 40 ONG y presupuesto para 30 procesan todas", async () => {
    active = Array.from({ length: 40 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    budgetFor = 30;
    const seen = new Set<string>();
    getTenantDb.mockImplementation((id: string) => (seen.add(id), makeDb(id)));
    await run();
    expect(rotateByAsked).toBe("last_inactivity_run_at");
    expect(seen.size).toBe(30);
    await run();
    expect(seen.size).toBe(40); // las 10 salteadas van primero en la segunda corrida
  });

  it("limit_reached no se reintenta cada minuto (sigue el reclamo entre corridas)", async () => {
    table = [conv()];
    sendMessage.mockResolvedValue({ ok: false, error: "limit_reached" });
    await run();
    await run();
    await run();
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("integration_missing tampoco se reintenta cada minuto y la corrida igual se marca", async () => {
    table = [conv()];
    sendMessage.mockResolvedValue({ ok: false, error: "integration_missing" });
    await run();
    await run();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(lastRun.has(TID_A)).toBe(true);
  });

  it("sin cabecera, secret malo o sin CRON_SECRET -> 401 sin DB ni envíos", async () => {
    table = [conv()];
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req("Bearer nope"))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer "))).status).toBe(401);
    expect(dbCalls).toBe(0);
    expect(getTenantDb).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(table[0].bot_nudged_at).toBeNull();
  });

  it("solo procesa ONG de listActiveMetaTenants; la respuesta no contiene tokens ni ids", async () => {
    table = [conv()];
    const res = await run();
    const text = JSON.stringify(await res.json());
    expect(getTenantDb.mock.calls.every(([id]) => id === TID_A)).toBe(true);
    expect(getTenantDb).toHaveBeenCalled();
    expect(recordOutbound.mock.calls.every(([id]) => id === TID_A)).toBe(true);
    expect(text).toBe('{"nudged":1,"closed":0,"failed":0,"skipped":0}');
  });

  describe("fan-out por ONG", () => {
    it("una ONG suspendida o sin integración (fuera de la lista) no se procesa", async () => {
      byTenant[TID_A] = [conv()];
      byTenant[TID_B] = [conv({ id: "b1" })];
      active = [TID_A]; // B no figura: suspendida o sin Meta
      await run();
      expect(getTenantDb.mock.calls.map(([id]) => id)).toEqual([TID_A]);
      expect(sendMessage.mock.calls.every(([id]) => id === TID_A)).toBe(true);
      expect(byTenant[TID_B][0].bot_nudged_at).toBeNull();
    });

    it("cada ONG usa su propio tenantId para enviar y registrar", async () => {
      byTenant[TID_A] = [conv()];
      byTenant[TID_B] = [conv({ id: "b1" })];
      active = [TID_A, TID_B];
      expect(await (await run()).json()).toEqual({ nudged: 2, closed: 0, failed: 0, skipped: 0 });
      expect(sendMessage.mock.calls.map(([id]) => id).sort()).toEqual([TID_A, TID_B]);
      expect(recordOutbound.mock.calls.map(([id]) => id).sort()).toEqual([TID_A, TID_B]);
    });

    it("una ONG que cuelga se corta a 20 s y B se procesa", async () => {
      byTenant[TID_B] = [conv({ id: "b1" })];
      active = [TID_A, TID_B];
      getTenantDb.mockImplementation((id: string) =>
        id === TID_A ? { from: () => ({ select: () => new Promise(() => {}) }) } : makeDb(id),
      );
      vi.spyOn(console, "error").mockImplementation(() => {});
      const p = run();
      await vi.advanceTimersByTimeAsync(20_000);
      const res = await p;
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ nudged: 1, closed: 0, failed: 1, skipped: 0 });
    });

    it("si la ONG A falla, B se procesa", async () => {
      byTenant[TID_B] = [conv({ id: "b1" })];
      active = [TID_A, TID_B];
      getTenantDb.mockImplementation((id: string) => {
        if (id === TID_A) throw new Error("boom A");
        return makeDb(id);
      });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ nudged: 1, closed: 0, failed: 1, skipped: 0 });
    });

    it("500 si todas fallan o falla el listado", async () => {
      getTenantDb.mockImplementation(() => {
        throw new Error("boom");
      });
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect((await run()).status).toBe(500);
      listFails = true;
      expect((await run()).status).toBe(500);
    });

    it("doble ejecución simultánea de la misma ONG no duplica avisos", async () => {
      byTenant[TID_A] = [conv()];
      const [a, b] = await Promise.all([run(), run()]);
      expect((await a.json()).nudged + (await b.json()).nudged).toBe(1);
      expect(sendMessage).toHaveBeenCalledTimes(1);
    });
  });

  describe("aviso", () => {
    it("a medias hace 31 min -> un aviso enviado y registrado", async () => {
      table = [conv()];
      const res = await run();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ nudged: 1, closed: 0, failed: 0, skipped: 0 });
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(sendMessage).toHaveBeenCalledWith(TID_A, "whatsapp", "5491122334455", { body: COPY.inactividadAviso });
      expect(recordOutbound).toHaveBeenCalledWith(
        TID_A,
        expect.objectContaining({ conversationId: "c1", text: COPY.inactividadAviso, messageExternalId: "w1" }),
      );
      expect(table[0].bot_nudged_at).toBe(NOW.toISOString());
    });

    it("dos ejecuciones simultáneas mandan un solo aviso", async () => {
      table = [conv()];
      const [a, b] = await Promise.all([run(), run()]);
      const total = (await a.json()).nudged + (await b.json()).nudged;
      expect(total).toBe(1);
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(recordOutbound).toHaveBeenCalledTimes(1);
    });

    it("espera de 29 min -> sin aviso", async () => {
      table = [conv({ bot_waiting_since: ago(29) })];
      expect(await (await run()).json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("last_inbound_at de hace 24 h (fuera de ventana) -> sin aviso", async () => {
      table = [conv({ last_inbound_at: ago(24 * 60) })];
      expect(await (await run()).json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("ya avisada -> no se vuelve a avisar", async () => {
      table = [conv({ bot_nudged_at: ago(2) })];
      expect((await (await run()).json()).nudged).toBe(0);
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it.each([
      ["menu", { bot_waiting_since: null, bot_state: JSON.stringify({ state: "menu", retries: 0, consent: false, answers: {} }) }],
      ["fin", { bot_waiting_since: null }],
      ["guias", { bot_waiting_since: null }],
      ["handoff", { bot_waiting_since: null }],
      ["derivada a una persona", { handled_by: "human" }],
      ["bot inactivo", { bot_active: false }],
      ["no WhatsApp", { channel: "instagram" }],
    ])("%s -> ni aviso ni cierre", async (_n, over) => {
      table = [conv({ ...over }), conv({ ...over, id: "c2", bot_nudged_at: ago(6) })];
      expect(await (await run()).json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(sendMessage).not.toHaveBeenCalled();
      expect(recordOutbound).not.toHaveBeenCalled();
    });

    it("el envío falla -> no rompe, no cuenta, libera el reclamo y no hay registro", async () => {
      table = [conv()];
      sendMessage.mockResolvedValue({ ok: false, error: "x" });
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(recordOutbound).not.toHaveBeenCalled();
      expect(table[0].bot_nudged_at).toBeNull();
      expect(JSON.stringify(err.mock.calls)).not.toMatch(/c1|5491122334455/);
      err.mockRestore();
    });

    it.each(["limit_reached", "integration_missing"])("%s -> conserva el reclamo (no reintenta cada minuto) y no registra", async (error) => {
      table = [conv()];
      sendMessage.mockResolvedValue({ ok: false, error });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(res.status).toBe(200);
      expect((await res.json()).nudged).toBe(0);
      expect(table[0].bot_nudged_at).toBe(NOW.toISOString());
      expect(recordOutbound).not.toHaveBeenCalled();
      await run();
      expect(sendMessage).toHaveBeenCalledTimes(1);
    });

    it("falla la liberación del reclamo (error devuelto, no lanzado) -> se loguea sin ids", async () => {
      table = [conv()];
      sendMessage.mockResolvedValue({ ok: false, error: "x" });
      failRelease = true;
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(res.status).toBe(200);
      expect(err).toHaveBeenCalledWith("[cron inactividad] no se pudo liberar un reclamo");
      expect(JSON.stringify(err.mock.calls)).not.toMatch(/c1|5491122334455/);
      err.mockRestore();
    });

    it("el envío lanza -> no rompe la corrida", async () => {
      table = [conv(), conv({ id: "c2" })];
      sendMessage.mockRejectedValueOnce(new Error("boom"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(res.status).toBe(200);
      expect((await res.json()).nudged).toBe(1);
    });
  });

  describe("ronda de correcciones", () => {
    it("envío fallido del aviso -> libera el reclamo y la próxima corrida reintenta", async () => {
      table = [conv()];
      sendMessage.mockResolvedValueOnce({ ok: false, error: "x" });
      vi.spyOn(console, "error").mockImplementation(() => {});
      await run();
      expect(table[0].bot_nudged_at).toBeNull();
      expect((await (await run()).json()).nudged).toBe(1);
      expect(sendMessage).toHaveBeenCalledTimes(2);
    });

    it("si el paciente contestó antes de la liberación, no se pisa", async () => {
      table = [conv()];
      sendMessage.mockResolvedValue({ ok: false, error: "x" });
      vi.spyOn(console, "error").mockImplementation(() => {});
      beforeRelease = () => {
        table[0].bot_nudged_at = "otro-valor";
      };
      await run();
      expect(table[0].bot_nudged_at).toBe("otro-valor");
    });

    it("falla solo recordOutbound -> no libera ni reenvía", async () => {
      table = [conv()];
      recordOutbound.mockRejectedValue(new Error("db"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(res.status).toBe(200);
      expect(table[0].bot_nudged_at).toBe(NOW.toISOString());
      await run();
      expect(sendMessage).toHaveBeenCalledTimes(1);
    });

    it("esperando hace 3 h -> no se avisa", async () => {
      table = [conv({ bot_waiting_since: ago(180) })];
      expect((await (await run()).json()).nudged).toBe(0);
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("último mensaje hace 10 s (respuesta en vuelo) -> no se avisa", async () => {
      table = [conv({ last_inbound_at: new Date(NOW.getTime() - 10_000).toISOString() })];
      expect((await (await run()).json()).nudged).toBe(0);
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("avisada pero último mensaje hace 1 min -> no se cierra", async () => {
      table = [conv({ bot_nudged_at: ago(6), last_inbound_at: ago(1) })];
      expect((await (await run()).json()).closed).toBe(0);
      expect(table[0].bot_waiting_since).not.toBeNull();
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("ventana vencida (25 h) -> no se cierra ni se reinicia", async () => {
      table = [conv({ bot_nudged_at: ago(6), last_inbound_at: ago(25 * 60) })];
      expect((await (await run()).json()).closed).toBe(0);
      expect(table[0].bot_waiting_since).not.toBeNull();
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("con 60 elegibles procesa a lo sumo 50 por fase", async () => {
      table = Array.from({ length: 60 }, (_, i) => conv({ id: "n" + i }));
      expect((await (await run()).json()).nudged).toBe(50);
      table = Array.from({ length: 60 }, (_, i) => conv({ id: "k" + i, bot_nudged_at: ago(6) }));
      sendMessage.mockClear();
      expect((await (await run()).json()).closed).toBe(50);
    });
  });

  it("a_firma nunca se avisa ni se cierra por el reloj (sin bot_waiting_since)", async () => {
    table = [
      conv({ bot_state: JSON.stringify({ state: "a_firma", retries: 0, consent: true, answers: {} }), bot_waiting_since: null }),
    ];
    expect(await (await run()).json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  describe("cierre", () => {
    it("el lead en handoff pasa a en_seguimiento (deja de figurar como pendiente); otro estado no se toca", async () => {
      table = [conv({ bot_nudged_at: ago(6), lead_id: "L1" }), conv({ id: "c2", external_id: "5491100000002", bot_nudged_at: ago(6), lead_id: "L2" })];
      leads = [{ id: "L1", status: "handoff" }, { id: "L2", status: "convertido" }];
      expect((await (await run()).json()).closed).toBe(2);
      expect(leads).toEqual([{ id: "L1", status: "en_seguimiento" }, { id: "L2", status: "convertido" }]);
    });

    it("avisada hace 6 min -> cierra: estado fin, nulos y un mensaje", async () => {
      table = [conv({ bot_nudged_at: ago(6) })];
      expect(await (await run()).json()).toEqual({ nudged: 0, closed: 1, failed: 0, skipped: 0 });
      const r = table[0];
      expect(r.bot_waiting_since).toBeNull();
      expect(r.bot_nudged_at).toBeNull();
      const s = JSON.parse(r.bot_state);
      expect(s).toMatchObject({ state: "fin", answers: {}, touchedAt: NOW.toISOString() });
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(sendMessage).toHaveBeenCalledWith(TID_A, "whatsapp", "5491122334455", { body: COPY.inactividadCierre });
      expect(recordOutbound).toHaveBeenCalledWith(
        TID_A,
        expect.objectContaining({ conversationId: "c1", text: COPY.inactividadCierre }),
      );
    });

    it("cierre desde a_diagnostico deja closedFrom en la sesión guardada", async () => {
      table = [conv({
        bot_nudged_at: ago(6),
        bot_state: JSON.stringify({ state: "a_diagnostico", retries: 0, consent: true, answers: { flujo: "asociacion" } }),
      })];
      await run();
      expect(JSON.parse(table[0].bot_state)).toMatchObject({ state: "fin", closedFrom: "a_diagnostico" });
    });

    it("cierre desde otro estado marca ese estado; con bot_state ilegible no marca", async () => {
      table = [conv({
        bot_nudged_at: ago(6),
        bot_state: JSON.stringify({ state: "a_dni", retries: 0, consent: true, answers: {} }),
      })];
      await run();
      expect(JSON.parse(table[0].bot_state).closedFrom).toBe("a_dni");
      table = [conv({ bot_nudged_at: ago(6), bot_state: "{no es json" })];
      await run();
      const s = JSON.parse(table[0].bot_state);
      expect(s.state).toBe("fin");
      expect("closedFrom" in s).toBe(false);
    });

    it("bot_state con un estado desconocido: cierra sin closedFrom", async () => {
      for (const st of ["estado_inventado", 42, null, "__proto__"]) {
        table = [conv({
          bot_nudged_at: ago(6),
          bot_state: JSON.stringify({ state: st, retries: 0, consent: true, answers: {} }),
        })];
        await run();
        const s = JSON.parse(table[0].bot_state);
        expect(s.state).toBe("fin");
        expect("closedFrom" in s).toBe(false);
      }
    });

    it("avisada hace 4 min -> no cierra", async () => {
      table = [conv({ bot_nudged_at: ago(4) })];
      expect(await (await run()).json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(table[0].bot_waiting_since).not.toBeNull();
    });

    it("el paciente contestó (nudged nulo, waiting reciente) -> no cierra", async () => {
      table = [conv({ bot_nudged_at: null, bot_waiting_since: ago(1) })];
      expect(await (await run()).json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it("dos cierres simultáneos mandan un solo mensaje", async () => {
      table = [conv({ bot_nudged_at: ago(6) })];
      const [a, b] = await Promise.all([run(), run()]);
      expect((await a.json()).closed + (await b.json()).closed).toBe(1);
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(recordOutbound).toHaveBeenCalledTimes(1);
    });

    it("el envío del cierre falla -> no cuenta ni rompe", async () => {
      table = [conv({ bot_nudged_at: ago(6) })];
      sendMessage.mockResolvedValue({ ok: false, error: "x" });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await run();
      expect(await res.json()).toEqual({ nudged: 0, closed: 0, failed: 0, skipped: 0 });
      expect(recordOutbound).not.toHaveBeenCalled();
    });
  });
});
