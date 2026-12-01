import { describe, expect, test } from "vitest";
import { buildResumen } from "./asociacion";
import { COPY } from "../copy";
import { advance, type BotContext, type BotSession, type Effect } from "../state-machine";
import { ASOC_STEPS, nodeMessage } from "../flow";
import type { BotStateId } from "../flow.types";

const wa: BotContext = { channel: "whatsapp" };
const ig: BotContext = { channel: "instagram" };
const sess = (state: BotStateId, over: Partial<BotSession> = {}): BotSession => ({
  state, retries: 0, consent: true, answers: { flujo: "asociacion" }, ...over,
});
const text = (text: string) => ({ kind: "text" as const, text });

const ANSWERS: [BotStateId, string][] = [
  ["a_nombre", "Ana"],
  ["a_apellido", "Pérez"],
  ["a_nacimiento", "15/3/90"],
  ["a_dni", "30.123.456"],
  ["a_email", "Ana@Mail.com"],
  ["a_telefono", "11 2345-6789"],
  ["a_codigo", "ABC123DEF4567"],
  ["a_tramite", "123456"],
  ["a_domicilio", "Av. Siempre Viva 742"],
  ["a_localidad", "Rosario"],
  ["a_provincia", "Santa Fe"],
  ["a_medico", "Dra. Gómez"],
  ["a_matricula", "MN 1234"],
  ["a_diagnostico", "ZZ-DIAG-SECRETO-ZZ"],
];

function run(ctx: BotContext) {
  let session = sess("a_nombre");
  const effects: Effect[] = [];
  const visited: BotStateId[] = [session.state];
  for (const [state, answer] of ANSWERS) {
    if (state === "a_telefono" && ctx.channel === "whatsapp") continue;
    const o = advance(session, text(answer), ctx);
    effects.push(...o.effects);
    session = o.session;
    visited.push(session.state);
  }
  return { session, effects, visited };
}

describe("asociación: camino feliz", () => {
  test("whatsapp: un draft por campo en orden, sin teléfono, termina en a_resumen con draft_summary", () => {
    const { session, effects, visited } = run(wa);
    expect(session.state).toBe("a_resumen");
    expect(visited).not.toContain("a_telefono");
    expect(effects.map((e) => (e.type === "draft" ? e.field : e.type))).toEqual([
      "nombre", "apellido", "fecha_nacimiento", "edad", "dni", "email", "codigo_vinculacion", "numero_tramite",
      "domicilio", "localidad", "provincia", "medico_tratante", "medico_matricula", "diagnostico", "draft_summary",
    ]);
    expect(effects.find((e) => e.type === "draft" && e.field === "fecha_nacimiento")).toEqual({
      type: "draft", field: "fecha_nacimiento", value: "1990-03-15",
    });
    expect(effects.find((e) => e.type === "draft" && e.field === "dni")).toMatchObject({ value: "30123456" });
  });

  test("instagram incluye a_telefono", () => {
    const { visited, effects } = run(ig);
    expect(visited).toContain("a_telefono");
    expect(effects).toContainEqual({ type: "draft", field: "telefono", value: "1123456789" });
  });

  test("el último dato pasa a a_resumen sin mensajes (los arma el runner)", () => {
    const o = advance(sess("a_diagnostico"), text("algo"), wa);
    expect(o.session.state).toBe("a_resumen");
    expect(o.out).toEqual([]);
  });

  test("ASOC_STEPS respeta el orden", () => {
    expect(ASOC_STEPS.map((s) => s.state)).toEqual(ANSWERS.map(([s]) => s));
  });

  test("consentimiento acepto (asociación) envía el prompt de a_nombre", () => {
    const o = advance(sess("consentimiento", { consent: false, answers: { flujo: "asociacion" } }), { kind: "option", optionId: "acepto" }, wa);
    expect(o.session.state).toBe("a_nombre");
    expect(o.out).toEqual([nodeMessage("a_nombre")]);
  });
});

describe("asociación: respuestas inválidas", () => {
  test("inválida: mismo estado, mensaje del validador, retries+1; válida resetea", () => {
    const o1 = advance(sess("a_codigo"), text("corto"), wa);
    expect(o1.session.state).toBe("a_codigo");
    expect(o1.session.retries).toBe(1);
    expect(o1.out[0].body).toContain("13 caracteres");
    expect(o1.effects).toEqual([]);
    const o2 = advance(o1.session, text("ABC123DEF4567"), wa);
    expect(o2.session.retries).toBe(0);
    expect(o2.session.state).toBe("a_tramite");
  });

  test("3 códigos inválidos seguidos -> handoff", () => {
    let o = advance(sess("a_codigo"), text("x"), wa);
    o = advance(o.session, text("y"), wa);
    expect(o.handoff).toBeFalsy();
    o = advance(o.session, text("z"), wa);
    expect(o.handoff).toBe(true);
    expect(o.session.state).toBe("handoff");
    expect(o.leadUpdate).toEqual({ status: "handoff" });
  });

  test("botón viejo en paso de texto: reenvía el prompt sin sumar retries", () => {
    const o = advance(sess("a_dni", { retries: 1 }), { kind: "option", optionId: "acepto" }, wa);
    expect(o.session.state).toBe("a_dni");
    expect(o.session.retries).toBe(1);
    expect(o.out).toEqual([nodeMessage("a_dni")]);
  });
});

describe("asociación: resumen y firma", () => {
  const data = Object.fromEntries([
    ["nombre", "Ana"], ["apellido", "Pérez"], ["dni", "30123456"], ["fecha_nacimiento", "1990-03-15"],
    ["email", "ana@mail.com"], ["codigo_vinculacion", "ABC123DEF4567"], ["numero_tramite", "123456"],
    ["domicilio", "Av. Siempre Viva 742"], ["localidad", "Rosario"], ["provincia", "Santa Fe"],
    ["medico_tratante", "Dra. Gómez"], ["medico_matricula", "MN 1234"], ["diagnostico", "ZZ-DIAG-SECRETO-ZZ"],
  ]);

  test("buildResumen incluye los datos, no el diagnóstico, y trae los botones", () => {
    const m = buildResumen(data);
    for (const v of ["Ana Pérez", "30123456", "15/03/1990", "ana@mail.com", "ABC123DEF4567", "123456", "Av. Siempre Viva 742", "Rosario", "Santa Fe", "Dra. Gómez", "MN 1234"]) {
      expect(m.body).toContain(v);
    }
    expect(m.body).not.toContain("ZZ-DIAG-SECRETO-ZZ");
    expect(m.body).toContain("Diagnóstico: cargado ✔");
    expect(m.buttons).toEqual([
      { id: "confirmar", title: "Confirmar" },
      { id: "corregir", title: "Corregir" },
    ]);
  });

  test("corregir -> a_nombre con su prompt", () => {
    const o = advance(sess("a_resumen"), { kind: "option", optionId: "corregir" }, wa);
    expect(o.session.state).toBe("a_nombre");
    expect(o.out).toEqual([nodeMessage("a_nombre")]);
  });

  test("confirmar -> a_firma con signing_link y sin mensajes", () => {
    const o = advance(sess("a_resumen"), { kind: "option", optionId: "confirmar" }, wa);
    expect(o.session.state).toBe("a_firma");
    expect(o.effects).toEqual([{ type: "signing_link" }]);
    expect(o.out).toEqual([]);
  });

  test("a_firma: el mensaje ofrece el botón «Nuevo enlace» (≤ 20)", () => {
    const m = nodeMessage("a_firma");
    expect(m.buttons).toEqual([{ id: "nuevo_enlace", title: "Nuevo enlace" }]);
    expect(m.buttons![0].title.length).toBeLessThanOrEqual(20);
  });

  test("a_firma: texto cuenta reintento (aviso + mensaje) y deriva al llegar a MAX_RETRIES; 'menu' vuelve al menú", () => {
    const o = advance(sess("a_firma"), text("listo, ya firmé"), wa);
    expect(o.session).toMatchObject({ state: "a_firma", retries: 1 });
    expect(o.out).toEqual([{ body: COPY.noEntendido }, nodeMessage("a_firma")]);
    const h = advance(o.session, text("hola?"), wa);
    expect(h.handoff).toBe(true);
    expect(h.session.state).toBe("handoff");
    expect(advance(sess("a_firma"), { kind: "intent", intent: "menu" }, wa).session.state).toBe("menu");
  });

  test("a_firma: «Nuevo enlace» re-emite signing_link sin mensajes", () => {
    const o = advance(sess("a_firma", { retries: 1 }), { kind: "option", optionId: "nuevo_enlace" }, wa);
    expect(o.session).toMatchObject({ state: "a_firma", retries: 0 });
    expect(o.effects).toEqual([{ type: "signing_link" }]);
    expect(o.out).toEqual([]);
  });

  test("a_firma: botón viejo reenvía sin sumar reintento", () => {
    const o = advance(sess("a_firma"), { kind: "option", optionId: "confirmar" }, wa);
    expect(o.session).toMatchObject({ state: "a_firma", retries: 0 });
    expect(o.effects).toEqual([]);
    expect(o.out).toEqual([nodeMessage("a_firma")]);
  });
});

describe("toMenu", () => {
  test("resetea consent", () => {
    const o = advance(sess("a_dni", { consent: true }), { kind: "intent", intent: "menu" }, wa);
    expect(o.session.state).toBe("menu");
    expect(o.session.consent).toBe(false);
  });
});
