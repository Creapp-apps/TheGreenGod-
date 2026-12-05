import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ names: {} as Record<string, string>, orgs: {} as Record<string, unknown> }));
vi.mock("./branding", () => ({
  getBrandingForTenant: async (id: string) => {
    if (!(id in state.names)) throw new Error("sin marca");
    return { tenantId: id, displayName: state.names[id] };
  },
}));
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: (id: string) => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: id in state.orgs ? { value: state.orgs[id] } : null }) }) }) }),
  }),
}));

import { COPY } from "@/lib/bot/copy";
import { fillOutMessage } from "@/lib/bot/out-message";
import { welcomeOutcome } from "@/lib/bot/state-machine";
import { GREETING } from "@/lib/publico/chat-script";
import { DEFAULT_SITE_COPY, fillSiteCopy } from "@/lib/site-copy/copy";
import { fillOng, type OngTextVars } from "./ong-fill";
import { getOngTextVars } from "./ong-text";

const vars = (name: string, over: Partial<OngTextVars> = {}): OngTextVars => ({
  name, legalName: null, email: null, phone: null, address: null, ...over,
});
const A = vars("ONG A");
const B = vars("ONG B");

describe("fillOng", () => {
  test("reemplaza el nombre", () => expect(fillOng("Hola, soy {{ong.name}}", A)).toBe("Hola, soy ONG A"));
  test("reemplaza todos los datos y un valor nulo queda vacío", () => {
    const o = vars("X", { legalName: "X SA", email: "a@x.org", phone: "+54 11", address: "Calle 1" });
    expect(fillOng("{{ong.legalName}}|{{ong.email}}|{{ong.phone}}|{{ong.address}}", o)).toBe("X SA|a@x.org|+54 11|Calle 1");
    expect(fillOng("[{{ong.email}}]", A)).toBe("[]");
  });
  test("un valor con un placeholder adentro no se re-expande", () => {
    const o = vars("{{ong.email}}", { email: "secreto@x.org" });
    expect(fillOng("Hola {{ong.name}}", o)).not.toContain("secreto@x.org");
    const p = vars("x{{ong.name}}", { legalName: "{{ong.name}}" });
    expect(fillOng("{{ong.legalName}}", p)).not.toBe("x{{ong.name}}");
    expect(fillOng("{{ong.legalName}}", p)).not.toMatch(/\{\{ong\.name\}\}/);
  });
  test("placeholders desconocidos quedan visibles y no lanzan", () => {
    expect(fillOng("{{otra}} {{ong.nope}} {{ong.name}}", A)).toBe("{{otra}} {{ong.nope}} ONG A");
  });
  test("caracteres de control y bidi del nombre se limpian", () => {
    expect(fillOng("{{ong.name}}", vars("Ana‮\u0000 B\n\n  C"))).toBe("Ana B C");
  });
  test("nombre larguísimo se acota", () => {
    expect(fillOng("{{ong.name}}", vars("x".repeat(5000))).length).toBe(200);
  });
});

describe("dos ONG sin mezcla", () => {
  const texts = (o: OngTextVars) => {
    const bienvenida = fillOutMessage(welcomeOutcome("whatsapp").out[0], o).body;
    const socio = fillOng(COPY.solicitante.socio("Ana"), o);
    const firma = fillOng(COPY.asoc.firmaConfirmada, o);
    const existente = fillOng(COPY.asoc.existente.socio, o);
    return [bienvenida, socio, firma, existente, ...GREETING.map((t) => fillOng(t, o))];
  };
  test("cada ONG ve su nombre y ninguno ve el de la otra ni el de TGG", () => {
    for (const t of texts(A)) expect(t).not.toMatch(/ONG B|The Green God|\{\{/);
    for (const t of texts(B)) expect(t).not.toMatch(/ONG A|The Green God|\{\{/);
    expect(texts(A).join("\n")).toContain("ONG A");
    expect(texts(B).join("\n")).toContain("ONG B");
  });
  test("textos del sitio por defecto: cada ONG con su nombre", () => {
    expect(DEFAULT_SITE_COPY.v["hero.brand"]).toBe("{{ong.name}}");
    expect(fillSiteCopy(DEFAULT_SITE_COPY, A).v["hero.brand"]).toBe("ONG A");
    expect(fillSiteCopy(DEFAULT_SITE_COPY, B).v["hero.brand"]).toBe("ONG B");
    expect(JSON.stringify(fillSiteCopy(DEFAULT_SITE_COPY, B))).not.toMatch(/ONG A|The Green God|\{\{ong/);
  });
  test("overrides de la ONG con placeholders se completan; un nombre con {{ no se re-expande", () => {
    const copy = { v: { k: "Bienvenidos a {{ong.name}}" }, faq: [{ q: "¿Qué es {{ong.name}}?", a: "{{ong.legalName}}" }] };
    const out = fillSiteCopy(copy, vars("Sol {{ong.email}}", { email: "e@x.org", legalName: "Sol SA" }));
    expect(out.v.k).toBe("Bienvenidos a Sol { {ong.email}}");
    expect(out.faq[0]).toEqual({ q: "¿Qué es Sol { {ong.email}}?", a: "Sol SA" });
  });
});

describe("getOngTextVars", () => {
  test("nombre de la marca y datos de la organización de ESA ONG", async () => {
    state.names = { ta: "ONG A", tb: "ONG B" };
    state.orgs = { ta: { legal_name: "A SA", contact_email: "a@a.org", legal_address: "Calle 1", city: "Rosario" }, tb: {} };
    expect(await getOngTextVars("ta")).toEqual({ name: "ONG A", legalName: "A SA", email: "a@a.org", phone: null, address: "Calle 1, Rosario" });
    expect(await getOngTextVars("tb")).toEqual(vars("ONG B"));
  });
  test("si falla la marca: nombre neutro de la plataforma, nunca el de otra ONG", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await getOngTextVars("desconocida")).name).toBe("MiONG");
    spy.mockRestore();
  });
});
