import { describe, expect, test } from "vitest";
import { advance, freshSession, esperaRespuesta, isMidFlow, MAX_RETRIES, retry, toHandoff, welcomeOutcome, type BotSession } from "./state-machine";
import { nodeMessage, temaMessage } from "./flow";
import { NODES } from "@/lib/publico/chat-script";
import { isBotStateId, type BotStateId } from "./flow.types";
import { COPY } from "./copy";

const SITE_URL = "https://ong-b.example";
const ctx = { channel: "whatsapp" as const, siteBase: SITE_URL };
const s = (state: BotStateId, over: Partial<BotSession> = {}): BotSession => ({
  state,
  retries: 0,
  consent: false,
  answers: {},
  ...over,
});

describe("bienvenida / sesión nueva", () => {
  test("sesión nueva arranca en menu", () => {
    expect(freshSession().state).toBe("menu");
  });

  test("bienvenida: 3 botones con títulos exactos y la pregunta en el mismo body", () => {
    const o = welcomeOutcome("whatsapp");
    expect(o.session.state).toBe("menu");
    expect(o.out).toHaveLength(1);
    const m = o.out[0];
    expect(m.buttons?.map((b) => b.title)).toEqual(["🤝 Quiero asociarme", "💬 Consultas", "📚 Guías/Tutoriales"]);
    expect(m.buttons?.map((b) => b.id)).toEqual(["asociarme", "consultas", "guias"]);
    expect(m.body.startsWith("🌿 ¡Hola! ¡Te damos la bienvenida a {{ong.name}}!")).toBe(true);
    expect(m.body).toContain("confidencialidad");
    expect(m.body.endsWith("¿En qué podemos ayudarte hoy? Elegí una de las siguientes opciones 👇")).toBe(true);
    expect(o.effects).toEqual([]);
  });
});

describe("advance", () => {
  test("menu + asociarme -> asoc_estado con 2 botones y body exacto", () => {
    const o = advance(s("menu"), { kind: "option", optionId: "asociarme" }, ctx);
    expect(o.session.state).toBe("asoc_estado");
    expect(o.leadUpdate).toBeUndefined();
    expect(o.out).toHaveLength(1);
    expect(o.out[0].body).toBe("¡Perfecto! 🙌 Antes de seguir, necesitamos saber el estado de tu REPROCANN 👇");
    expect(o.out[0].buttons).toEqual([
      { id: "activo", title: "Lo tengo activo" },
      { id: "inactivo", title: "No lo tengo activo" },
    ]);
  });

  test("menu + consultas -> lista de temas; otra_consulta (botón viejo) es alias", () => {
    for (const id of ["consultas", "otra_consulta"]) {
      const o = advance(s("menu"), { kind: "option", optionId: id }, ctx);
      expect(o.session.state).toBe("consultas");
      expect(o.handoff).toBeFalsy();
      expect(o.leadUpdate).toBeUndefined();
      expect(o.out[0].list?.rows).toHaveLength(10);
    }
  });

  test("toHandoff recuerda de dónde venía (pausedFrom), sin la corrección en curso", () => {
    const o = toHandoff({ ...s("consentimiento", { consent: true }), answers: { flujo: "asociacion", corrigiendo: "identidad", faltan: "a_dni" } });
    expect(o.session.state).toBe("handoff");
    expect(o.session.pausedFrom).toEqual({ state: "consentimiento", retries: 0, consent: true, answers: { flujo: "asociacion", faltan: "a_dni" } });
  });
  test("toHandoff no guarda pausedFrom si ya venía de handoff, ofrecer_humano u otra_consulta", () => {
    for (const st of ["handoff", "ofrecer_humano", "otra_consulta"] as const) expect(toHandoff(s(st)).session.pausedFrom).toBeUndefined();
  });
  test("toHandoff limpia answers.corrigiendo", () => {
    const o = toHandoff({ ...s("a_dni"), answers: { flujo: "asociacion", corrigiendo: "identidad" } });
    expect(o.session.state).toBe("handoff");
    expect(o.session.answers).toEqual({ flujo: "asociacion" });
  });

  test("menu + guias -> lista de guías", () => {
    const o = advance(s("menu"), { kind: "option", optionId: "guias" }, ctx);
    expect(o.session.state).toBe("guias");
    expect(o.out[0].list?.cta).toBe("Ver guías");
    expect(o.out[0].list?.rows.map((r) => r.title)).toEqual([
      "Cuenta en Mi Argentina",
      "Alta en REPROCANN",
      "Ley 27.350 explicada",
      "Código de vinculación",
      "Domicilio de cultivo",
    ]);
    expect(o.out[0].list?.rows.map((r) => r.id)).toEqual(["guia:mi-argentina", "guia:reprocann", "guia:ley-27350", "guia:codigo-vinculacion", "guia:domicilio-cultivo"]);
  });

  test("solo las transiciones a handoff emiten leadUpdate", () => {
    const ids = ["asociarme", "otra_consulta", "guias", "activo", "inactivo", "acepto", "no_acepto", "guia:reprocann"];
    for (const st of ["menu", "asoc_estado", "consentimiento", "guias", "fin"] as BotStateId[]) {
      for (const flujo of ["asociacion", "turno"]) {
        for (const id of ids) {
          const o = advance(s(st, { answers: { flujo } }), { kind: "option", optionId: id }, ctx);
          if (o.session.state === "handoff") expect(o.leadUpdate).toEqual({ status: "handoff" });
          else expect(o.leadUpdate).toBeUndefined();
        }
      }
    }
  });

  test("Review Focus 1: id de botón ajeno al estado -> mismo estado, mismo mensaje, retries sin cambios", () => {
    const cases: [BotStateId, string][] = [
      ["asoc_estado", "asociarme"],
      ["consentimiento", "activo"],
      ["menu", "acepto"],
      ["guias", "otra_consulta"],
      ["menu", "guia:reprocann"],
    ];
    for (const [st, id] of cases) {
      const sess = s(st, { retries: 1, answers: { flujo: "asociacion" } });
      const o = advance(sess, { kind: "option", optionId: id }, ctx);
      expect(o.session.state).toBe(st);
      expect(o.session.retries).toBe(1);
      expect(o.handoff).toBeFalsy();
      expect(o.out).toEqual([nodeMessage(st, "whatsapp")]);
    }
  });

  test("guia:reprocann -> resumen + link a /guias/reprocann, se queda en guias", () => {
    const o = advance(s("guias"), { kind: "option", optionId: "guia:reprocann" }, ctx);
    expect(o.session.state).toBe("guias");
    const m = o.out[0];
    expect(m.link?.label).toBe("Leer guía");
    expect(m.link?.url.endsWith("/guias/reprocann")).toBe(true);
    expect(m.body).toContain("Paso a paso para registrarte");
  });

  test("asoc_estado activo/inactivo -> consentimiento con flujo", () => {
    const a = advance(s("asoc_estado"), { kind: "option", optionId: "activo" }, ctx);
    expect(a.session.state).toBe("consentimiento");
    expect(a.session.answers.flujo).toBe("asociacion");
    expect(a.out[0].body).toContain("Ley 25.326");
    expect(a.out[0].buttons?.map((b) => b.title)).toEqual(["Acepto", "No acepto"]);
    const i = advance(s("asoc_estado"), { kind: "option", optionId: "inactivo" }, ctx);
    expect(i.session.state).toBe("consentimiento");
    expect(i.session.answers.flujo).toBe("turno");
  });

  test("asoc_estado inactivo: explica la consulta médica ANTES del consentimiento; el plazo es de la ONG y opcional", () => {
    const sin = advance(s("asoc_estado"), { kind: "option", optionId: "inactivo" }, ctx);
    expect(sin.out).toHaveLength(2);
    expect(sin.out[0].body).toBe(COPY.sinReprocann());
    expect(sin.out[0].body).not.toContain("(");
    expect(sin.out[1].body).toContain("Ley 25.326");
    const con = advance(s("asoc_estado"), { kind: "option", optionId: "inactivo" }, { ...ctx, faq: { plazo: "generalmente demora entre 24 y 48 hs" } });
    expect(con.out[0].body).toContain("(generalmente demora entre 24 y 48 hs)");
    // Con REPROCANN activo no se explica nada: va directo al consentimiento.
    expect(advance(s("asoc_estado"), { kind: "option", optionId: "activo" }, ctx).out).toHaveLength(1);
  });

  test("consentimiento acepto con flujo asociacion -> consent datos_personales_salud, a_datos", () => {
    const o = advance(s("consentimiento", { answers: { flujo: "asociacion" } }), { kind: "option", optionId: "acepto" }, ctx);
    expect(o.effects).toEqual([{ type: "consent", kind: "datos_personales_salud" }]);
    expect(o.session.state).toBe("a_datos");
    expect(o.session.consent).toBe(true);
  });

  test("consentimiento acepto con flujo turno -> consent booking_whatsapp y deriva a la reserva web (fin, con enlace)", () => {
    const o = advance(s("consentimiento", { answers: { flujo: "turno" } }), { kind: "option", optionId: "acepto" }, { ...ctx, siteBase: "https://ong.example" });
    expect(o.effects).toEqual([{ type: "consent", kind: "booking_whatsapp" }]);
    expect(o.session.state).toBe("fin");
    expect(o.out).toHaveLength(1);
    expect(o.out[0].link?.url).toBe("https://ong.example/turnos");
  });
  test("sin sitio configurado, la derivación al turno web va sin enlace pero lo explica", () => {
    const o = advance(s("consentimiento", { answers: { flujo: "turno" } }), { kind: "option", optionId: "acepto" }, { ...ctx, siteBase: null });
    expect(o.out[0].link).toBeUndefined();
    expect(o.out[0].body).toContain("sitio web");
  });

  test("consentimiento no_acepto -> fin, sin efectos", () => {
    const o = advance(s("consentimiento", { answers: { flujo: "asociacion" } }), { kind: "option", optionId: "no_acepto" }, ctx);
    expect(o.session.state).toBe("fin");
    expect(o.session.consent).toBe(false);
    expect(o.effects).toEqual([]);
    expect(o.out).toEqual([nodeMessage("fin", "whatsapp")]);
  });

  test("'volver' (intent menu) desde consentimiento -> menu con bienvenida", () => {
    const o = advance(s("consentimiento", { retries: 1, answers: { flujo: "turno" } }), { kind: "intent", intent: "menu" }, ctx);
    expect(o.session.state).toBe("menu");
    expect(o.session.retries).toBe(0);
    expect(o.out).toEqual([nodeMessage("menu", "whatsapp")]);
  });

  test("intent humano en cualquier estado -> handoff", () => {
    for (const st of ["menu", "asoc_estado", "consentimiento", "guias", "fin", "a_nombre"] as BotStateId[]) {
      const o = advance(s(st), { kind: "intent", intent: "humano" }, ctx);
      expect(o.handoff).toBe(true);
      expect(o.session.state).toBe("handoff");
      expect(o.leadUpdate?.status).toBe("handoff");
    }
  });

  test("no_entendido incrementa retries y al llegar a MAX_RETRIES hace handoff", () => {
    expect(MAX_RETRIES).toBe(2);
    const o1 = advance(s("menu"), { kind: "intent", intent: "no_entendido" }, ctx);
    expect(o1.session.retries).toBe(1);
    expect(o1.handoff).toBeFalsy();
    expect(o1.out.at(-1)).toEqual(nodeMessage("menu", "whatsapp"));
    // Al segundo intento no se deriva de golpe: se ofrece pasar con una persona (Sí deriva, No vuelve al menú).
    const o2 = advance(o1.session, { kind: "text", text: "asdf" }, ctx);
    expect(o2.handoff).toBeFalsy();
    expect(o2.session.state).toBe("ofrecer_humano");
    expect(o2.out.at(-1)?.buttons?.map((b) => b.id)).toEqual(["humano_si", "humano_no"]);
    expect(advance(o2.session, { kind: "option", optionId: "humano_si" }, ctx).handoff).toBe(true);
    const no = advance(o2.session, { kind: "option", optionId: "humano_no" }, ctx);
    expect(no.handoff).toBeFalsy();
    expect(no.session.state).toBe("menu");
  });

  test("el mismo tema dos veces seguidas ofrece una persona en lugar de repetir la respuesta", () => {
    const o1 = advance(s("menu"), { kind: "topic", topic: "cuota" }, ctx);
    expect(o1.session.state).toBe("consulta_tema");
    const o2 = advance(o1.session, { kind: "topic", topic: "cuota" }, ctx);
    expect(o2.session.state).toBe("ofrecer_humano");
    expect(advance(o1.session, { kind: "topic", topic: "envio" }, ctx).session.state).toBe("consulta_tema");
  });

  test("estado viejo/corrupto guardado (salud, constructor) -> menu sin romper", () => {
    for (const st of ["salud", "clasificacion", "constructor"]) {
      const o = advance(s(st as BotStateId), { kind: "text", text: "hola" }, ctx);
      expect(o.session.state).toBe("menu");
      expect(o.out).toEqual([nodeMessage("menu", "whatsapp")]);
    }
  });

  test("sesión guardada en a_apellido (desplegada antes del cambio) -> menu sin romper", () => {
    for (const ev of [{ kind: "text", text: "Pérez" }, { kind: "option", optionId: "x" }] as const) {
      const o = advance(s("a_apellido" as BotStateId), ev, ctx);
      expect(o.session.state).toBe("menu");
      expect(o.out).toEqual([nodeMessage("menu", "whatsapp")]);
      expect(o.effects).toEqual([]);
    }
    expect(isBotStateId("a_apellido")).toBe(false);
  });

  test("handoff: todo es no-op", () => {
    const sess = s("handoff", { retries: 1 });
    for (const ev of [
      { kind: "intent", intent: "humano" },
      { kind: "intent", intent: "menu" },
      { kind: "text", text: "hola" },
    ] as const) {
      const o = advance(sess, ev, ctx);
      expect(o.out).toEqual([]);
      expect(o.handoff).toBeUndefined();
      expect(o.session).toEqual(sess);
    }
  });

  test("fin: escribir de nuevo vuelve a la bienvenida", () => {
    const o = advance(s("fin"), { kind: "text", text: "hola" }, ctx);
    expect(o.session.state).toBe("menu");
    expect(o.out).toEqual([nodeMessage("menu", "whatsapp")]);
  });

  test("no muta la sesión de entrada", () => {
    const input = Object.freeze({ ...s("consentimiento"), answers: Object.freeze({ flujo: "asociacion" }) }) as BotSession;
    const snap = JSON.stringify(input);
    advance(input, { kind: "option", optionId: "acepto" }, ctx);
    advance(input, { kind: "intent", intent: "no_entendido" }, ctx);
    advance(input, { kind: "intent", intent: "menu" }, ctx);
    expect(JSON.stringify(input)).toBe(snap);
  });

  test("COPY expone los textos del bot", () => {
    expect(COPY.asocEstado.body).toBe("¡Perfecto! 🙌 Antes de seguir, necesitamos saber el estado de tu REPROCANN 👇");
  });
});

describe("isMidFlow", () => {
  test.each<BotStateId>(["asoc_estado", "consentimiento", "a_nombre", "a_dni", "a_corregir", "a_resumen"])(
    "%s está a medias",
    (st) => expect(isMidFlow(st)).toBe(true),
  );
  test.each<BotStateId>(["menu", "guias", "consultas", "consulta_tema", "fin", "handoff", "a_firma"])("%s no está a medias", (st) => expect(isMidFlow(st)).toBe(false));
});

describe("consultas", () => {
  const opt = (optionId: string) => ({ kind: "option", optionId }) as const;
  const TEMAS = ["asociarme", "reprocann", "costo", "tiempo", "turno", "datos", "cultivo", "catalogo"];

  test("estados declarados y no a medias", () => {
    for (const st of ["consultas", "consulta_tema"] as const) {
      expect(isBotStateId(st)).toBe(true);
      expect(isMidFlow(st)).toBe(false);
    }
  });

  test("la lista tiene 10 filas: 8 temas, Otra consulta e Inicio (WhatsApp admite 10)", () => {
    const rows = nodeMessage("consultas", "whatsapp").list!.rows;
    expect(rows.map((r) => r.id)).toEqual([...TEMAS.map((t) => `tema:${t}`), "otra_consulta", "inicio"]);
    expect(rows.map((r) => r.title)).toEqual([
      "¿Cómo me asocio?", "¿Qué es el REPROCANN?", "¿Cuánto cuesta?", "¿Cuánto demora?", "¿Cómo pido turno?",
      "Mis datos y privacidad", "¿Puedo autocultivar?", "Catálogo", "✍️ Otra consulta", "🏠 Volver al inicio",
    ]);
  });

  test.each(TEMAS)("tema %s: la respuesta del chat web, 3 botones y el enlace solo si hay acción", (t) => {
    const o = advance(s("consultas", { retries: 1 }), opt(`tema:${t}`), ctx);
    const n = NODES.find((x) => x.id === t)!;
    expect(o.session).toMatchObject({ state: "consulta_tema", retries: 0 });
    expect(o.out).toHaveLength(1);
    expect(o.out[0].body.startsWith(n.answer.join("\n\n"))).toBe(true);
    if (n.action) expect(o.out[0].body).toContain(`${n.action.label}: ${SITE_URL}${n.action.href}`);
    else expect(o.out[0].body).toBe(n.answer.join("\n\n"));
    // «¿Cómo me asocio?» suma «Quiero asociarme» como primera opción (cuatro: va en lista); el resto, tres botones
    if (t === "asociarme") expect(o.out[0].list?.rows.map((b) => b.id)).toEqual(["asociarme", "mas_temas", "otra_consulta", "inicio"]);
    else expect(o.out[0].buttons?.map((b) => b.id)).toEqual(["mas_temas", "otra_consulta", "inicio"]);
    expect(o.handoff).toBeFalsy();
  });

  test("tras «¿Cómo me asocio?», «Quiero asociarme» arranca la asociación igual que desde el menú", () => {
    const shown = advance(s("consultas"), opt("tema:asociarme"), ctx);
    expect(shown.session.answers.tema).toBe("asociarme");
    const o = advance(shown.session, opt("asociarme"), ctx);
    expect(o.session.state).toBe("asoc_estado");
    expect(o.session.answers.tema).toBeUndefined();
    expect(o.effects).toEqual([{ type: "check_applicant" }]);
    expect(o.out).toEqual([nodeMessage("asoc_estado", "whatsapp")]);
  });

  test("«asociarme» solo vale si el tema mostrado fue «¿Cómo me asocio?» (un botón viejo no avanza)", () => {
    const other = advance(s("consultas"), opt("tema:costo"), ctx);
    expect(other.session.answers.tema).toBeUndefined();
    const o = advance(other.session, opt("asociarme"), ctx);
    expect(o.session.state).toBe("consulta_tema");
  });

  test("el tema pedido en texto libre también ofrece «Quiero asociarme»", () => {
    const o = advance(s("menu"), { kind: "topic", topic: "asociarme" }, ctx);
    expect(o.session).toMatchObject({ state: "consulta_tema", answers: { tema: "asociarme" } });
    expect(o.out[0].list?.rows[0]).toMatchObject({ id: "asociarme" });
  });

  test("otra_consulta / mas_temas desde ahí no dejan el tema pegado", () => {
    const shown = advance(s("consultas"), opt("tema:asociarme"), ctx);
    expect(advance(shown.session, opt("mas_temas"), ctx).session.answers.tema).toBeUndefined();
  });

  test("mas_temas vuelve a la lista; inicio vuelve a la bienvenida", () => {
    expect(advance(s("consulta_tema"), opt("mas_temas"), ctx).out).toEqual([nodeMessage("consultas", "whatsapp")]);
    for (const st of ["consultas", "consulta_tema"] as const) {
      const o = advance(s(st), opt("inicio"), ctx);
      expect(o.session.state).toBe("menu");
      expect(o.out).toEqual([nodeMessage("menu", "whatsapp")]);
    }
  });

  test("otra_consulta pregunta (temario o equipo) y recién «con el equipo» deriva", () => {
    for (const st of ["consultas", "consulta_tema"] as const) {
      const q = advance(s(st), opt("otra_consulta"), ctx);
      expect(q.session.state).toBe("otra_consulta");
      expect(q.handoff).toBeFalsy();
      expect(q.out).toEqual([nodeMessage("otra_consulta", "whatsapp")]);
      expect(advance(q.session, opt("otra_temario"), ctx).session.state).toBe("consultas");
      expect(advance(q.session, opt("inicio"), ctx).session.state).toBe("menu");
      const o = advance(q.session, opt("otra_equipo"), ctx);
      expect(o.session.state).toBe("handoff");
      expect(o.handoff).toBe(true);
      expect(o.leadUpdate).toEqual({ status: "handoff" });
      expect(o.out).toEqual([{ body: COPY.consultas.derivada }]);
    }
  });

  test("id viejo/ajeno: mismo estado, mismo mensaje, retries sin cambios", () => {
    for (const [st, id] of [["consultas", "guia:reprocann"], ["consultas", "mas_temas"], ["consulta_tema", "guia:reprocann"]] as const) {
      const o = advance(s(st, { retries: 1 }), opt(id), ctx);
      expect(o.session).toMatchObject({ state: st, retries: 1 });
      expect(o.out).toEqual([nodeMessage(st, "whatsapp")]);
      expect(o.handoff).toBeFalsy();
    }
  });

  test("consulta_tema: la lista anterior sigue tocable (otro tema, otra consulta, inicio)", () => {
    const t1 = advance(s("consultas"), opt("tema:costo"), ctx);
    const t2 = advance(t1.session, opt("tema:tiempo"), ctx);
    expect(t2.session.state).toBe("consulta_tema");
    expect(t2.out[0].body.startsWith(NODES.find((n) => n.id === "tiempo")!.answer.join("\n\n"))).toBe(true);
    const h = advance(t1.session, opt("otra_consulta"), ctx);
    expect(h.session.state).toBe("otra_consulta");
    expect(h.handoff).toBeFalsy();
    expect(advance(t1.session, opt("inicio"), ctx).out).toEqual([nodeMessage("menu", "whatsapp")]);
  });

  test("temaMessage: una respuesta larguísima se recorta sin cortar el enlace", () => {
    const n = NODES.find((x) => x.id === "asociarme")!;
    const orig = n.answer;
    n.answer = ["a".repeat(2000)];
    try {
      const b = temaMessage("asociarme", SITE_URL).body;
      expect(b.length).toBeLessThanOrEqual(1024);
      expect(b.endsWith(`${n.action!.label}: ${SITE_URL}${n.action!.href}`)).toBe(true);
      expect(b).toContain("…");
    } finally {
      n.answer = orig;
    }
  });

  test("texto libre dos veces seguidas deriva; «persona» y «menú» siguen andando", () => {
    for (const st of ["consultas", "consulta_tema"] as const) {
      const o1 = advance(s(st), { kind: "intent", intent: "no_entendido" }, ctx);
      expect(o1.session.retries).toBe(1);
      expect(o1.handoff).toBeFalsy();
      const o2 = advance(o1.session, { kind: "intent", intent: "no_entendido" }, ctx);
      expect(o2.handoff).toBeFalsy();
      expect(o2.session.state).toBe("ofrecer_humano");
      expect(advance(s(st), { kind: "intent", intent: "humano" }, ctx).handoff).toBe(true);
      expect(advance(s(st), { kind: "intent", intent: "menu" }, ctx).session.state).toBe("menu");
    }
    expect(advance(s("consultas"), { kind: "text", text: "hola" }, ctx).session.retries).toBe(1);
  });
});

describe("enlaces del bot por ONG", () => {
  const B = "https://ong-b.example";
  test("el enlace usa el host de la ONG y nunca el de TGG", () => {
    const g = advance(s("guias"), { kind: "option", optionId: "guia:reprocann" }, { channel: "whatsapp", siteBase: B });
    expect(g.out[0].link?.url.startsWith(`${B}/guias/`)).toBe(true);
    const t = temaMessage("asociarme", B).body;
    expect(t).toContain(B);
    for (const body of [JSON.stringify(g.out), t]) expect(body).not.toMatch(/green[\s_-]?god|vercel\.app/i);
  });
  test("sin base de la ONG no hay enlace (falla cerrado)", () => {
    const g = advance(s("guias"), { kind: "option", optionId: "guia:reprocann" }, { channel: "whatsapp" });
    expect(g.out[0].link).toBeUndefined();
    expect(temaMessage("asociarme").body).not.toContain("http");
  });
});

describe("esperaRespuesta", () => {
  test.each<BotStateId>(["menu", "guias", "consultas", "consulta_tema", "asoc_estado", "a_nombre", "a_firma"])("%s tiene reloj", (st) =>
    expect(esperaRespuesta(st)).toBe(true));
  test.each<BotStateId>(["handoff", "fin"])("%s no tiene reloj", (st) => expect(esperaRespuesta(st)).toBe(false));
});

describe("trabado en el consentimiento o en el estado del REPROCANN", () => {
  test("al tercer mensaje sin entender ofrece hablar con alguien (no deriva en silencio)", () => {
    for (const st of ["asoc_estado", "consentimiento"] as const) {
      const o = retry(s(st, { retries: 2 }), "whatsapp");
      expect(o.session.state).toBe("ofrecer_humano");
      expect(o.handoff).toBeFalsy();
    }
  });
});
