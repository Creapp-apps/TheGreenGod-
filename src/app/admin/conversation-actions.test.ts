import { beforeEach, describe, expect, test, vi } from "vitest";

type Call = [string, unknown[]];
const h = vi.hoisted(() => ({
  calls: [] as [string, unknown[]][],
  results: {} as Record<string, unknown>,
  adminCalls: [] as [string, unknown[]][],
  adminResult: { data: [{ id: "c1" }], error: null } as { data: unknown; error: unknown },
  revalidate: [] as string[],
  role: "admin" as "admin" | "agente",
  tenantIds: [] as string[],
}));

// Builder encadenable falso: registra cada llamada y resuelve con h.results[`tabla.modo`].
function builder(table: string, sink: Call[], resolve: (mode: string) => unknown) {
  const b: Record<string, unknown> = {};
  let mode = "select";
  for (const m of ["select", "eq", "is", "or", "update", "insert", "delete"]) {
    b[m] = (...args: unknown[]) => {
      sink.push([`${table}.${m}`, args]);
      if (m === "update" || m === "insert" || m === "delete") mode = m;
      return b;
    };
  }
  b.maybeSingle = async () => resolve(mode);
  b.then = (res: (v: unknown) => unknown) => Promise.resolve(resolve(mode)).then(res);
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => h.revalidate.push(p) }));
const sendMsg = vi.hoisted(() => vi.fn());
const recordOut = vi.hoisted(() => vi.fn());
vi.mock("@/lib/meta/send-for-tenant", () => ({ sendMessageForTenant: sendMsg }));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound: recordOut }));
vi.mock("@/lib/auth/roles", () => ({
  // Jerárquico como el real: admin cumple "agente"; sin permiso redirige (tira).
  requirePermission: vi.fn(async (needed: string) => {
    if (needed === "eliminar" && h.role !== "admin") throw new Error("REDIRECT:/acceso-denegado");
    return { id: "staff1", role: h.role, full_name: null, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
const A = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: (id: string) => {
    h.tenantIds.push(id);
    return {
      tenantId: id,
      from: (t: string) =>
        builder(t, h.calls, (mode) => (mode === "delete" ? h.adminResult : (h.results[`${t}.${mode}`] ?? { data: [], error: null }))),
    };
  },
}));

import { requirePermission } from "@/lib/auth/roles";
import { closeConversation, deleteConversation, devolverAlBot, previewDevolverAlBot, getDatosTramite, guardarDatoTramite, puedeRetomarTramite, setConversationStar, retomarTramite, tieneDatosTramite } from "./conversation-actions";

/** Conversación tomada por una persona (lectura con la guardia) y su update. */
function setConv(leadId: string | null) {
  h.results["conversations.select"] = { data: { id: "c1", lead_id: leadId }, error: null };
  h.results["conversations.update"] = { data: [{ id: "c1" }], error: null };
}

const C1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const callsOf = (sink: Call[], name: string) => sink.filter(([n]) => n === name).map(([, a]) => a);

beforeEach(() => {
  h.calls.length = 0;
  h.tenantIds.length = 0;
  h.revalidate.length = 0;
  h.results = {};
  h.adminResult = { data: [{ id: "c1" }], error: null };
  h.role = "admin";
  vi.mocked(requirePermission).mockClear();
});

describe("closeConversation", () => {
  test("exige rol de staff", async () => {
    setConv(null);
    await closeConversation(C1);
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
  });

  test("devuelve la conversación al bot con sesión nueva y sin asignar", async () => {
    setConv(null);
    const res = await closeConversation(C1);
    expect(res).toEqual({ ok: true });
    const [patch] = callsOf(h.calls, "conversations.update")[0] as [Record<string, unknown>];
    expect(patch).toMatchObject({
      handled_by: "bot",
      bot_active: true,
      assigned_to: null,
      bot_waiting_since: null,
      bot_nudged_at: null,
    });
    const session = JSON.parse(patch.bot_state as string);
    expect(session.state).toBe("fin");
    expect(typeof session.touchedAt).toBe("string");
    expect(callsOf(h.calls, "conversations.eq")).toContainEqual(["id", C1]);
    expect(h.revalidate).toContain("/admin/leads");
  });

  test("solo aplica a chats tomados por una persona (guardia server-side en lectura y update)", async () => {
    setConv(null);
    await closeConversation(C1);
    expect(callsOf(h.calls, "conversations.or")).toEqual([
      ["handled_by.eq.human,bot_active.eq.false"],
      ["handled_by.eq.human,bot_active.eq.false"],
    ]);
  });

  test("un chat que atiende el bot se rechaza y no cambia nada", async () => {
    // El filtro handled_by=human|bot_active=false no matchea: la lectura no trae fila.
    h.results["conversations.select"] = { data: null, error: null };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
    expect(callsOf(h.calls, "leads.update")).toHaveLength(0);
    expect(callsOf(h.calls, "lead_events.insert")).toHaveLength(0);
    expect(h.revalidate).toHaveLength(0);
  });

  test("un agente puede cerrar", async () => {
    h.role = "agente";
    setConv(null);
    expect(await closeConversation(C1)).toEqual({ ok: true });
  });

  test("lead en handoff pasa a en_seguimiento (solo si sigue en handoff)", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
    expect(await closeConversation(C1)).toEqual({ ok: true });
    expect(callsOf(h.calls, "leads.update")).toEqual([[{ status: "en_seguimiento" }]]);
    const eqs = callsOf(h.calls, "leads.eq");
    expect(eqs).toContainEqual(["id", "l1"]);
    expect(eqs).toContainEqual(["status", "handoff"]);
    // Auditoría del cambio de estado.
    expect(callsOf(h.calls, "lead_events.insert")[0]?.[0]).toMatchObject({
      lead_id: "l1",
      actor_id: "staff1",
      kind: "status",
      data: { from: "handoff", to: "en_seguimiento" },
    });
  });

  test("lead en otro estado no se toca (sin auditoría)", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: [], error: null }; // el filtro status=handoff no matcheó
    expect(await closeConversation(C1)).toEqual({ ok: true });
    expect(callsOf(h.calls, "lead_events.insert")).toHaveLength(0);
  });

  test("sin lead no consulta leads", async () => {
    setConv(null);
    await closeConversation(C1);
    expect(callsOf(h.calls, "leads.update")).toHaveLength(0);
  });

  test("si el update no afecta filas (RLS o cambió en el medio) devuelve error", async () => {
    setConv(null);
    h.results["conversations.update"] = { data: [], error: null };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(h.revalidate).toHaveLength(0);
  });

  test("si el update falla devuelve error", async () => {
    setConv(null);
    h.results["conversations.update"] = { data: null, error: { message: "db" } };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
  });

  test("si falla el lead no se toca la conversación (nada a medias)", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: null, error: { message: "db" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    spy.mockRestore();
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
    expect(callsOf(h.calls, "lead_events.insert")).toHaveLength(0);
    expect(h.revalidate).toHaveLength(0);
  });

  test("el lead se actualiza antes que la conversación", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
    await closeConversation(C1);
    const order = h.calls.map(([n]) => n).filter((n) => n === "leads.update" || n === "conversations.update");
    expect(order).toEqual(["leads.update", "conversations.update"]);
  });

  test("si la lectura falla devuelve error sin cambios", async () => {
    h.results["conversations.select"] = { data: null, error: { message: "db" } };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
  });
});

describe("deleteConversation", () => {
  test("exige rol admin y borra la conversación por service_role", async () => {
    const res = await deleteConversation(C1);
    expect(requirePermission).toHaveBeenCalledWith("eliminar");
    expect(res).toEqual({ ok: true });
    expect(callsOf(h.calls, "conversations.delete")).toHaveLength(1);
    expect(callsOf(h.calls, "conversations.eq")).toContainEqual(["id", C1]);
  });

  test("un agente (no admin) es rechazado y no se borra nada", async () => {
    h.role = "agente";
    await expect(deleteConversation(C1)).rejects.toThrow("REDIRECT:/acceso-denegado");
    expect(h.calls).toHaveLength(0);
  });

  test("no borra leads, contactos ni socios", async () => {
    await deleteConversation(C1);
    const tables = new Set(h.calls.map(([n]) => n.split(".")[0]));
    expect([...tables]).toEqual(["conversations"]);
  });

  test("sin revalidatePath: el cliente refresca tras la animación de salida", async () => {
    await deleteConversation(C1);
    expect(h.revalidate).toHaveLength(0);
  });

  test("si no borró filas devuelve error", async () => {
    h.adminResult = { data: [], error: null };
    expect(await deleteConversation(C1)).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
  });

  test("si falla el borrado devuelve error", async () => {
    h.adminResult = { data: null, error: { message: "db" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteConversation(C1)).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    spy.mockRestore();
  });

  test("id vacío o que no es uuid no llama a la base", async () => {
    expect(await deleteConversation("")).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    expect(await deleteConversation("../x")).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    expect(await closeConversation("x")).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(h.calls).toHaveLength(0);
  });

  test("todo va por getTenantDb de la ONG de la sesión (nunca otra)", async () => {
    await deleteConversation(C1);
    setConv(null);
    await closeConversation(C1);
    expect(h.tenantIds.length).toBeGreaterThan(0);
    expect(h.tenantIds.every((id) => id === A)).toBe(true);
  });
});


describe("retomarTramite", () => {
  const draftRow = (data: Record<string, string>, used_at: string | null = null) => ({ data: { data, used_at }, error: null });
  const DATA = { nombre: "Ana", apellido: "Gómez", fecha_nacimiento: "1990-01-01", edad: "36", dni: "12345678", email: "a@b.com", telefono: "1167497341" };
  const conv = (over: Record<string, unknown> = {}) => ({
    data: { id: "c1", channel: "instagram", external_id: "ig1", lead_id: "l1", last_inbound_at: new Date().toISOString(), ...over },
    error: null,
  });
  beforeEach(() => {
    sendMsg.mockReset();
    sendMsg.mockResolvedValue({ ok: true, messageId: "m1" });
    recordOut.mockReset();
    h.results["conversations.update"] = { data: [{ id: "c1" }], error: null };
    h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
  });

  test("devuelve el chat al bot y le manda la lista con lo que falta: «Bueno, retomando…»", async () => {
    h.results["conversations.select"] = conv();
    h.results["asociacion_borradores.select"] = draftRow(DATA);
    expect(await retomarTramite(C1)).toEqual({ ok: true, sent: true });
    const [patch] = callsOf(h.calls, "conversations.update")[0] as [Record<string, unknown>];
    expect(patch).toMatchObject({ handled_by: "bot", bot_active: true, assigned_to: null, bot_nudged_at: null });
    expect(JSON.parse(patch.bot_state as string)).toMatchObject({ state: "a_datos", consent: true, answers: { flujo: "asociacion" } });
    const m = sendMsg.mock.calls[0][3] as { body: string };
    expect(m.body).toContain("Bueno, retomando desde donde habíamos dejado");
    expect(m.body).toContain("Código de vinculación REPROCANN");
    expect(sendMsg.mock.calls[0].slice(0, 3)).toEqual([A, "instagram", "ig1"]);
    expect(recordOut).toHaveBeenCalledTimes(1);
    expect(callsOf(h.calls, "leads.update")).toEqual([[{ status: "en_seguimiento" }]]);
    expect(callsOf(h.calls, "conversations.or")).toContainEqual(["handled_by.eq.human,bot_active.eq.false"]);
  });

  test("ventana vencida: queda listo pero no escribe (sent:false)", async () => {
    h.results["conversations.select"] = conv({ last_inbound_at: new Date(Date.now() - 30 * 3600_000).toISOString() });
    h.results["asociacion_borradores.select"] = draftRow(DATA);
    expect(await retomarTramite(C1)).toEqual({ ok: true, sent: false });
    expect(sendMsg).not.toHaveBeenCalled();
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(1);
  });

  test("falla el envío: el trámite queda retomado, sent:false", async () => {
    h.results["conversations.select"] = conv();
    h.results["asociacion_borradores.select"] = draftRow(DATA);
    sendMsg.mockResolvedValue({ ok: false, error: "x" });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await retomarTramite(C1)).toEqual({ ok: true, sent: false });
    err.mockRestore();
  });

  test("sin borrador, borrador vacío o ya firmado: no toca nada", async () => {
    h.results["conversations.select"] = conv();
    for (const row of [{ data: null, error: null }, draftRow({}), draftRow(DATA, "2026-12-01T00:00:00Z")]) {
      h.results["asociacion_borradores.select"] = row;
      const res = await retomarTramite(C1);
      expect(res.ok).toBe(false);
    }
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
    expect(sendMsg).not.toHaveBeenCalled();
  });

  test("un chat que atiende el bot, otro canal o un id inválido se rechazan", async () => {
    h.results["asociacion_borradores.select"] = draftRow(DATA);
    h.results["conversations.select"] = { data: null, error: null };
    expect((await retomarTramite(C1)).ok).toBe(false);
    h.results["conversations.select"] = conv({ channel: "web" });
    expect((await retomarTramite(C1)).ok).toBe(false);
    expect((await retomarTramite("no-uuid")).ok).toBe(false);
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
  });

  test("puedeRetomarTramite: solo con chat tomado y borrador con datos sin firmar", async () => {
    h.results["conversations.select"] = { data: { id: "c1" }, error: null };
    h.results["asociacion_borradores.select"] = draftRow(DATA);
    expect(await puedeRetomarTramite(C1)).toBe(true);
    h.results["asociacion_borradores.select"] = draftRow(DATA, "2026-12-01T00:00:00Z");
    expect(await puedeRetomarTramite(C1)).toBe(false);
    h.results["conversations.select"] = { data: null, error: null };
    expect(await puedeRetomarTramite(C1)).toBe(false);
  });
});

describe("guardarDatoTramite", () => {
  const row = (data: Record<string, string>, used_at: string | null = null) => ({ data: { data, used_at }, error: null });
  beforeEach(() => {
    h.results["conversations.select"] = { data: { id: "c1", channel: "instagram" }, error: null };
    h.results["asociacion_borradores.select"] = row({ nombre: "Ana", apellido: "Gómez" });
    h.results["asociacion_borradores.update"] = { data: null, error: null };
  });

  test("valida con las reglas del bot y guarda en el borrador", async () => {
    const r = await guardarDatoTramite(C1, "a_dni", "12.345.678");
    expect(r.ok).toBe(true);
    const [patch] = callsOf(h.calls, "asociacion_borradores.update")[0] as [{ data: Record<string, string> }];
    expect(patch.data).toMatchObject({ nombre: "Ana", dni: "12345678" });
  });
  test("un valor inválido se rechaza con el mensaje del bot y no guarda nada", async () => {
    const r = await guardarDatoTramite(C1, "a_codigo", "corto");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.length).toBeGreaterThan(5);
    expect(callsOf(h.calls, "asociacion_borradores.update")).toHaveLength(0);
  });
  test("un paso que no es de datos, un borrador firmado o un id inválido no guardan", async () => {
    expect((await guardarDatoTramite(C1, "menu", "x")).ok).toBe(false);
    expect((await guardarDatoTramite(C1, "a_firma", "x")).ok).toBe(false);
    expect((await guardarDatoTramite("no-uuid", "a_dni", "12345678")).ok).toBe(false);
    h.results["asociacion_borradores.select"] = row({ nombre: "Ana" }, "2026-12-01T00:00:00Z");
    expect((await guardarDatoTramite(C1, "a_dni", "12345678")).ok).toBe(false);
    expect(callsOf(h.calls, "asociacion_borradores.update")).toHaveLength(0);
  });
});

describe("setConversationStar", () => {
  test("destaca con la fecha y quita con null; pide permiso de bandeja", async () => {
    h.results["conversations.update"] = { data: [{ id: "c1" }], error: null };
    expect(await setConversationStar(C1, true)).toEqual({ ok: true });
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
    const [on] = callsOf(h.calls, "conversations.update")[0] as [{ starred_at: string | null }];
    expect(typeof on.starred_at).toBe("string");
    expect(await setConversationStar(C1, false)).toEqual({ ok: true });
    const [off] = callsOf(h.calls, "conversations.update")[1] as [{ starred_at: string | null }];
    expect(off.starred_at).toBeNull();
  });
  test("chat inexistente o de otra ONG (0 filas), error o id inválido: falla sin romper", async () => {
    h.results["conversations.update"] = { data: [], error: null };
    expect((await setConversationStar(C1, true)).ok).toBe(false);
    h.results["conversations.update"] = { data: null, error: { message: "x" } };
    expect((await setConversationStar(C1, true)).ok).toBe(false);
    expect((await setConversationStar("no-uuid", true)).ok).toBe(false);
  });
});

describe("datos del trámite", () => {
  const row = (data: Record<string, string>, used_at: string | null = null) => ({ data: { data, used_at }, error: null });
  test("devuelve lo cargado y lo que falta (cualquier chat con borrador sin firmar)", async () => {
    h.results["conversations.select"] = { data: { id: "c1", channel: "instagram" }, error: null };
    h.results["asociacion_borradores.select"] = row({ nombre: "Ana", apellido: "Gómez", dni: "12345678" });
    expect(requirePermission).not.toHaveBeenCalled();
    const r = await getDatosTramite(C1);
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
    expect(r.ok && r.datos.completos).toBe(2);
    expect(r.ok && r.datos.texto).toContain("Código de vinculación: — falta —");
    expect(await tieneDatosTramite(C1)).toBe(true);
  });
  test("sin borrador, firmado, de otra ONG o id inválido: no devuelve nada", async () => {
    h.results["conversations.select"] = { data: { id: "c1", channel: "instagram" }, error: null };
    h.results["asociacion_borradores.select"] = row({ nombre: "Ana" }, "2026-12-01T00:00:00Z");
    expect((await getDatosTramite(C1)).ok).toBe(false);
    h.results["asociacion_borradores.select"] = { data: null, error: null };
    expect(await tieneDatosTramite(C1)).toBe(false);
    h.results["conversations.select"] = { data: null, error: null };
    h.results["asociacion_borradores.select"] = row({ nombre: "Ana" });
    expect((await getDatosTramite(C1)).ok).toBe(false);
    expect((await getDatosTramite("no-uuid")).ok).toBe(false);
  });
});

describe("devolverAlBot / previewDevolverAlBot", () => {
  const botState = (over: Record<string, unknown> = {}) => JSON.stringify({ state: "consentimiento", retries: 1, consent: true, answers: { flujo: "asociacion" }, touchedAt: "2026-12-01T00:00:00.000Z", ...over });
  const conv = (over: Record<string, unknown> = {}) => ({
    data: { id: "c1", channel: "whatsapp", external_id: "549110", lead_id: "l1", last_inbound_at: new Date().toISOString(), bot_state: botState(), ...over },
    error: null,
  });
  beforeEach(() => {
    sendMsg.mockReset();
    sendMsg.mockResolvedValue({ ok: true, messageId: "m1" });
    recordOut.mockReset();
    h.results["conversations.update"] = { data: [{ id: "c1" }], error: null };
    h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
    h.results["asociacion_borradores.select"] = { data: null, error: null };
  });

  test("continuar desde consentimiento con ventana abierta: renueva el reloj, devuelve al bot y habla primero", async () => {
    h.results["conversations.select"] = conv();
    expect(await devolverAlBot(C1, "continuar")).toEqual({ ok: true, sent: true });
    const [patch] = callsOf(h.calls, "conversations.update")[0] as [Record<string, unknown>];
    expect(patch).toMatchObject({ handled_by: "bot", bot_active: true, assigned_to: null, bot_nudged_at: null });
    const st = JSON.parse(patch.bot_state as string);
    expect(st).toMatchObject({ state: "consentimiento", retries: 0 });
    expect(Date.now() - Date.parse(st.touchedAt)).toBeLessThan(60_000);
    expect(sendMsg).toHaveBeenCalledTimes(2);
    expect(callsOf(h.calls, "leads.update")).toEqual([[{ status: "en_seguimiento" }]]);
  });

  test("ventana vencida: queda devuelto pero no escribe (sent:false)", async () => {
    h.results["conversations.select"] = conv({ last_inbound_at: new Date(Date.now() - 30 * 3600_000).toISOString() });
    expect(await devolverAlBot(C1, "continuar")).toEqual({ ok: true, sent: false });
    expect(sendMsg).not.toHaveBeenCalled();
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(1);
  });

  test("handoff sin pausedFrom (chat viejo): vuelve al menú en silencio", async () => {
    h.results["conversations.select"] = conv({ bot_state: botState({ state: "handoff" }) });
    expect(await devolverAlBot(C1, "continuar")).toEqual({ ok: true, sent: false });
    const [patch] = callsOf(h.calls, "conversations.update")[0] as [Record<string, unknown>];
    expect(JSON.parse(patch.bot_state as string).state).toBe("menu");
    expect(sendMsg).not.toHaveBeenCalled();
  });

  test("chat que atiende el bot (sin fila con la guardia) o id inválido: ok:false y no escribe", async () => {
    h.results["conversations.select"] = { data: null, error: null };
    expect((await devolverAlBot(C1, "continuar")).ok).toBe(false);
    expect((await devolverAlBot("x", "continuar")).ok).toBe(false);
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
  });

  test("segundo intento (otra persona ya lo devolvió): el update con guardia no toca nada y devuelve ok:false", async () => {
    h.results["conversations.select"] = conv();
    h.results["conversations.update"] = { data: [], error: null };
    expect((await devolverAlBot(C1, "continuar")).ok).toBe(false);
    expect(sendMsg).not.toHaveBeenCalled();
  });

  test("reiniciar hace lo que hacía «Cerrar chat»: sesión fin", async () => {
    h.results["conversations.select"] = conv();
    expect((await devolverAlBot(C1, "reiniciar")).ok).toBe(true);
    const [patch] = callsOf(h.calls, "conversations.update")[0] as [Record<string, unknown>];
    expect(JSON.parse(patch.bot_state as string).state).toBe("fin");
  });

  test("preview: describe el paso y no escribe nada", async () => {
    h.results["conversations.select"] = conv();
    const r = await previewDevolverAlBot(C1);
    expect(r).toEqual({ ok: true, descripcion: expect.stringContaining("consentimiento") });
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
  });
});
