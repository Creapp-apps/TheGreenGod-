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
  ["a_nombre", "Ana Pérez"],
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
    if (state === "a_medico" || state === "a_matricula") continue; // los carga el equipo, no se piden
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
      "domicilio", "localidad", "provincia", "diagnostico", "draft_summary",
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

  test("consentimiento acepto (asociación) envía la lista de datos en un solo mensaje", () => {
    const o = advance(sess("consentimiento", { consent: false, answers: { flujo: "asociacion" } }), { kind: "option", optionId: "acepto" }, wa);
    expect(o.session.state).toBe("a_datos");
    expect(o.out).toEqual([nodeMessage("a_datos", "whatsapp")]);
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
    expect(o.out).toEqual([nodeMessage("a_dni", "whatsapp")]);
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
    const m = buildResumen(data, "whatsapp");
    for (const v of ["Ana Pérez", "30123456", "15/03/1990", "ana@mail.com", "ABC123DEF4567", "123456", "Av. Siempre Viva 742", "Rosario", "Santa Fe"]) {
      expect(m.body).toContain(v);
    }
    expect(m.body).not.toContain("ZZ-DIAG-SECRETO-ZZ");
    expect(m.body).not.toContain("Dra. Gómez"); // el médico y la matrícula los asigna el equipo: no se muestran ni se piden
    expect(m.body).not.toContain("Matrícula");
    expect(m.body).toContain("Diagnóstico: cargado ✔");
    expect(m.buttons).toEqual([
      { id: "confirmar", title: "Confirmar" },
      { id: "corregir", title: "Corregir" },
    ]);
  });

  test("buildResumen: el teléfono se muestra fuera de WhatsApp y nunca el diagnóstico", () => {
    const d = { ...data, telefono: "+54 9 341 555 0000" };
    for (const ch of ["instagram", "messenger"]) {
      const m = buildResumen(d, ch);
      expect(m.body).toContain("📞 Teléfono: +54 9 341 555 0000");
      expect(m.body).not.toContain("ZZ-DIAG-SECRETO-ZZ");
    }
    for (const m of [buildResumen(d, "whatsapp")]) {
      expect(m.body).not.toContain("Teléfono");
      expect(m.body).not.toContain("+54 9 341 555 0000");
      expect(m.body).not.toContain("ZZ-DIAG-SECRETO-ZZ");
    }
  });

  test("buildResumen con datos de largo máximo: <= 1000 caracteres en todos los canales, sin diagnóstico", () => {
    const big = (n: number) => "Ñ".repeat(n);
    const max = {
      nombre: big(80), apellido: big(80), dni: "1".repeat(20), fecha_nacimiento: "1990-03-15",
      email: big(254), codigo_vinculacion: big(20), numero_tramite: big(20),
      domicilio: big(160), localidad: big(80), provincia: big(80),
      medico_tratante: big(120), medico_matricula: big(60), telefono: big(30),
      diagnostico: "ZZ-DIAG-SECRETO-ZZ",
    };
    for (const ch of ["whatsapp", "instagram", "messenger"]) {
      const m = buildResumen(max, ch);
      expect(m.body.length).toBeLessThanOrEqual(1000);
      expect(m.body).toContain("…");
      expect(m.body).not.toContain("ZZ-DIAG-SECRETO-ZZ");
      expect(m.buttons).toEqual([
        { id: "confirmar", title: "Confirmar" },
        { id: "corregir", title: "Corregir" },
      ]);
    }
  });

  test("corregir -> a_corregir con la lista de 8 filas (títulos <= 24)", () => {
    const o = advance(sess("a_resumen"), { kind: "option", optionId: "corregir" }, wa);
    expect(o.session.state).toBe("a_corregir");
    expect(o.out).toEqual([nodeMessage("a_corregir", "whatsapp")]);
    const list = o.out[0].list!;
    expect(list.cta).toBe("Elegir dato");
    expect(list.rows.map((r) => r.title)).toEqual([
      "Nombre completo", "Fecha de nacimiento", "DNI", "Email", "Código y trámite",
      "Domicilio", "Diagnóstico", "Volver al resumen",
    ]);
    expect(list.rows.map((r) => r.id)).toEqual([
      "grupo:nombre", "grupo:nacimiento", "grupo:dni", "grupo:email", "grupo:codigo",
      "grupo:domicilio", "grupo:diagnostico", "volver_resumen",
    ]);
    for (const r of list.rows) expect(r.title.length).toBeLessThanOrEqual(24);
  });

  test("confirmar -> a_firma con signing_link y sin mensajes", () => {
    const o = advance(sess("a_resumen"), { kind: "option", optionId: "confirmar" }, wa);
    expect(o.session.state).toBe("a_firma");
    expect(o.effects).toEqual([{ type: "signing_link" }]);
    expect(o.out).toEqual([]);
  });

  test("a_firma: el mensaje ofrece el botón «Nuevo enlace» (≤ 20)", () => {
    const m = nodeMessage("a_firma", "whatsapp");
    expect(m.buttons).toEqual([{ id: "nuevo_enlace", title: "Nuevo enlace" }]);
    expect(m.buttons![0].title.length).toBeLessThanOrEqual(20);
  });

  test("a_firma: texto cuenta reintento (aviso + mensaje) y deriva al llegar a MAX_RETRIES; 'menu' vuelve al menú", () => {
    const o = advance(sess("a_firma"), text("listo, ya firmé"), wa);
    expect(o.session).toMatchObject({ state: "a_firma", retries: 1 });
    expect(o.out).toEqual([{ body: COPY.noEntendido }, nodeMessage("a_firma", "whatsapp")]);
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
    expect(o.out).toEqual([nodeMessage("a_firma", "whatsapp")]);
  });
});

describe("asociación: corregir un dato", () => {
  const pick = (id: string, session = sess("a_corregir")) => advance(session, { kind: "option", optionId: id }, wa);

  test("domicilio: pregunta solo domicilio, localidad y provincia y vuelve al resumen", () => {
    let o = pick("grupo:domicilio");
    expect(o.session.state).toBe("a_domicilio");
    expect(o.session.answers.corrigiendo).toBe("domicilio");
    expect(o.out).toEqual([nodeMessage("a_domicilio", "whatsapp")]);
    o = advance(o.session, text("Calle 1"), wa);
    expect(o.session.state).toBe("a_localidad");
    expect(o.effects).toEqual([{ type: "draft", field: "domicilio", value: "Calle 1" }]);
    o = advance(o.session, text("Tigre"), wa);
    expect(o.session.state).toBe("a_provincia");
    o = advance(o.session, text("Buenos Aires"), wa);
    expect(o.session.state).toBe("a_resumen");
    expect(o.out).toEqual([]);
    expect(o.effects).toEqual([{ type: "draft", field: "provincia", value: "Buenos Aires" }, { type: "draft_summary" }]);
    expect(o.session.answers).toEqual({ flujo: "asociacion" });
  });

  test("nombre: re-pregunta solo el nombre completo y vuelve al resumen", () => {
    let o = pick("grupo:nombre");
    expect(o.session.state).toBe("a_nombre");
    expect(o.out).toEqual([nodeMessage("a_nombre", "whatsapp")]);
    o = advance(o.session, text("Lucía Inés Gómez"), wa);
    expect(o.session.state).toBe("a_resumen");
    expect(o.effects).toEqual([
      { type: "draft", field: "nombre", value: "Lucía Inés" },
      { type: "draft", field: "apellido", value: "Gómez" },
      { type: "draft_summary" },
    ]);
  });

  test("DNI y diagnóstico: un solo paso, y el diagnóstico no queda en answers", () => {
    let o = advance(pick("grupo:diagnostico").session, text("ZZ-DIAG-NUEVO-ZZ"), wa);
    expect(o.session.state).toBe("a_resumen");
    expect(JSON.stringify(o.session)).not.toContain("ZZ-DIAG-NUEVO-ZZ");
    expect(o.effects).toContainEqual({ type: "draft", field: "diagnostico", value: "ZZ-DIAG-NUEVO-ZZ" });
    o = advance(pick("grupo:dni").session, text("30.111.222"), wa);
    expect(o.session.state).toBe("a_resumen");
    expect(o.effects.at(-1)).toEqual({ type: "draft_summary" });
  });

  test("id ajeno: reenvía la lista sin avanzar ni sumar reintento", () => {
    const o = pick("grupo:inexistente", sess("a_corregir", { retries: 1 }));
    expect(o.session).toMatchObject({ state: "a_corregir", retries: 1 });
    expect(o.out).toEqual([nodeMessage("a_corregir", "whatsapp")]);
    expect(o.effects).toEqual([]);
  });

  test("volver_resumen: solo draft_summary y vuelve al resumen", () => {
    const o = pick("volver_resumen", sess("a_corregir", { answers: { flujo: "asociacion", corrigiendo: "dni" } }));
    expect(o.session.state).toBe("a_resumen");
    expect(o.session.answers).toEqual({ flujo: "asociacion" });
    expect(o.out).toEqual([]);
    expect(o.effects).toEqual([{ type: "draft_summary" }]);
  });

  test("dato inválido al corregir: mismo comportamiento (3.ª inválida deriva)", () => {
    let session = pick("grupo:dni").session;
    for (let i = 0; i < 2; i++) {
      const o = advance(session, text("abc"), wa);
      expect(o.session.state).toBe("a_dni");
      session = o.session;
    }
    expect(advance(session, text("abc"), wa).handoff).toBe(true);
  });

  describe("teléfono (solo canales sin WhatsApp)", () => {
    const pickIg = (id: string, session = sess("a_corregir"), ctx: BotContext = ig) =>
      advance(session, { kind: "option", optionId: id }, ctx);

    test.each(["instagram", "messenger"] as const)("%s: la lista tiene 9 filas con Teléfono, títulos <= 24", (channel) => {
      const o = advance(sess("a_resumen"), { kind: "option", optionId: "corregir" }, { channel });
      const list = o.out[0].list!;
      expect(list.rows).toHaveLength(9);
      expect(list.rows.map((r) => r.title).slice(-2)).toEqual(["Teléfono", "Volver al resumen"]);
      expect(list.rows.map((r) => r.id)).toContain("grupo:telefono");
      expect(list.cta.length).toBeLessThanOrEqual(20);
      for (const r of list.rows) expect(r.title.length).toBeLessThanOrEqual(24);
      expect(o.out).toEqual([nodeMessage("a_corregir", channel)]);
    });

    test("whatsapp: 8 filas, sin Teléfono", () => {
      const rows = nodeMessage("a_corregir", "whatsapp").list!.rows;
      expect(rows).toHaveLength(8);
      expect(rows.map((r) => r.title)).not.toContain("Teléfono");
    });

    test("instagram: corregir teléfono pregunta solo el teléfono y vuelve al resumen con draft_summary", () => {
      let o = pickIg("grupo:telefono");
      expect(o.session.state).toBe("a_telefono");
      expect(o.session.answers.corrigiendo).toBe("telefono");
      expect(o.out).toEqual([nodeMessage("a_telefono", "instagram")]);
      o = advance(o.session, text("11 2345-6789"), ig);
      expect(o.session.state).toBe("a_resumen");
      expect(o.out).toEqual([]);
      expect(o.effects.at(-1)).toEqual({ type: "draft_summary" });
      expect(o.effects[0]).toMatchObject({ type: "draft", field: "telefono" });
      expect(o.session.answers).toEqual({ flujo: "asociacion" });
    });

    test("instagram: teléfono inválido reintenta con el error y la 3.ª deriva", () => {
      let session = pickIg("grupo:telefono").session;
      const o = advance(session, text("abc"), ig);
      expect(o.session).toMatchObject({ state: "a_telefono", retries: 1 });
      expect(o.out).toHaveLength(2);
      expect(o.out[0].body).not.toBe(COPY.noEntendido);
      session = o.session;
      session = advance(session, text("abc"), ig).session;
      expect(advance(session, text("abc"), ig).handoff).toBe(true);
    });

    test("whatsapp: grupo:telefono es ajeno, reenvía la lista de WhatsApp sin avanzar ni sumar reintento", () => {
      const o = pickIg("grupo:telefono", sess("a_corregir", { retries: 1 }), wa);
      expect(o.session).toMatchObject({ state: "a_corregir", retries: 1 });
      expect(o.session.answers.corrigiendo).toBeUndefined();
      expect(o.out).toEqual([nodeMessage("a_corregir", "whatsapp")]);
      expect(o.out[0].list!.rows).toHaveLength(8);
      expect(o.effects).toEqual([]);
    });

    test("instagram: texto en la lista cuenta reintento y reenvía la lista de 9 filas", () => {
      const o = advance(sess("a_corregir"), text("hola"), ig);
      expect(o.session.retries).toBe(1);
      expect(o.out.at(-1)!.list!.rows).toHaveLength(9);
    });
  });

  test("el intent menú sigue funcionando", () => {
    expect(advance(sess("a_corregir"), { kind: "intent", intent: "menu" }, wa).session.state).toBe("menu");
  });

  test("camino feliz completo sigue igual (sin corrección)", () => {
    const { session, visited } = run(wa);
    expect(session.state).toBe("a_resumen");
    expect(visited).toContain("a_diagnostico");
    expect(session.answers.corrigiendo).toBeUndefined();
  });
});

describe("toMenu", () => {
  test("resetea consent", () => {
    const o = advance(sess("a_dni", { consent: true }), { kind: "intent", intent: "menu" }, wa);
    expect(o.session.state).toBe("menu");
    expect(o.session.consent).toBe(false);
  });
});

describe("asociación: nombre completo en un solo paso", () => {
  test("el prompt de a_nombre pide el nombre completo y conserva la intro", () => {
    expect(COPY.asoc.prompts.a_nombre).toBe("✍️ Por favor, indicanos tu *nombre completo* 👤");
    expect(ASOC_STEPS.map((s) => s.state)).not.toContain("a_apellido");
  });

  test("«Ana María Pérez»: dos drafts en orden y avanza a a_nacimiento", () => {
    const o = advance(sess("a_nombre"), text("  Ana  María Pérez "), wa);
    expect(o.session.state).toBe("a_nacimiento");
    expect(o.session.retries).toBe(0);
    expect(o.effects).toEqual([
      { type: "draft", field: "nombre", value: "Ana María" },
      { type: "draft", field: "apellido", value: "Pérez" },
    ]);
    expect(o.out).toEqual([nodeMessage("a_nacimiento", "whatsapp")]);
  });

  test.each([
    ["Juan Pérez", "Juan", "Pérez"],
    ["Juan Carlos Pérez Gómez", "Juan Carlos Pérez", "Gómez"],
    ["José-Luis Núñez", "José-Luis", "Núñez"],
    ["Ñandú O'Brien", "Ñandú", "O'Brien"],
  ])("«%s» -> %s / %s", (input, nombre, apellido) => {
    const o = advance(sess("a_nombre"), text(input), wa);
    expect(o.effects).toEqual([
      { type: "draft", field: "nombre", value: nombre },
      { type: "draft", field: "apellido", value: apellido },
    ]);
  });

  test("una sola palabra: error amable, retries+1, sin drafts; la 3.ª inválida seguida deriva", () => {
    let o = advance(sess("a_nombre"), text("Ana"), wa);
    expect(o.session.state).toBe("a_nombre");
    expect(o.session.retries).toBe(1);
    expect(o.effects).toEqual([]);
    expect(o.out[0].body).toContain("Necesitamos tu nombre y apellido juntos");
    expect(o.out[0].body).toContain("nombre y apellido juntos");
    o = advance(o.session, text("Ana"), wa);
    expect(o.session.retries).toBe(2);
    expect(o.handoff).toBeFalsy();
    o = advance(o.session, text("Ana"), wa);
    expect(o.handoff).toBe(true);
    expect(o.session.state).toBe("handoff");
  });

  test.each(["Ana 123", "Ana P3rez", "Ana @Pérez", "Ana Pérez!"])("«%s» se rechaza", (input) => {
    const o = advance(sess("a_nombre"), text(input), wa);
    expect(o.session.state).toBe("a_nombre");
    expect(o.session.retries).toBe(1);
    expect(o.effects).toEqual([]);
  });

  test("camino feliz: a_nombre -> a_nacimiento", () => {
    expect(run(wa).visited.slice(0, 2)).toEqual(["a_nombre", "a_nacimiento"]);
  });
});
