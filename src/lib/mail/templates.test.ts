import { describe, expect, it } from "vitest";
import { inviteEmail, resetEmail, tenantStatusEmail, welcomeSignedEmail } from "./templates";

const input = { orgName: "Cannabis <Club> & Co", link: "https://x.test/a?b=1&c=2", expiresHours: 48 };

describe.each([
  ["inviteEmail", inviteEmail],
  ["resetEmail", resetEmail],
])("%s", (_n, fn) => {
  const m = fn(input);
  it("incluye nombre de la ONG, link y vencimiento", () => {
    expect(m.text).toContain(input.orgName);
    expect(m.text).toContain(input.link);
    expect(m.text).toContain("48");
    expect(m.subject).toContain(input.orgName);
  });
  it("escapa HTML en orgName y link", () => {
    expect(m.html).not.toContain("<Club>");
    expect(m.html).toContain("Cannabis &lt;Club&gt; &amp; Co");
    expect(m.html).toContain("b=1&amp;c=2");
  });
  it("no contiene miong.invalid", () => {
    expect(m.subject + m.html + m.text).not.toContain("miong.invalid");
  });
});

it("1 hora en singular", () => {
  expect(resetEmail({ ...input, expiresHours: 1 }).text).toContain("vence en 1 hora.");
});

describe("guard del link", () => {
  it.each(["javascript:alert(1)", "data:text/html,x", "//evil.test/x", ""])("lanza con link %s", (link) => {
    expect(() => inviteEmail({ ...input, link })).toThrow(/link/);
    expect(() => resetEmail({ ...input, link })).toThrow(/link/);
  });
  it("acepta http y https", () => {
    expect(() => inviteEmail({ ...input, link: "http://localhost:3000/x" })).not.toThrow();
  });
});

describe("marca por ONG y pie de plataforma", () => {
  const b = { orgName: "ONG B", link: "https://x.test/a", expiresHours: 2 };
  it("el mail de B no contiene el nombre de otra ONG y trae el pie", () => {
    for (const m of [inviteEmail(b), resetEmail(b)]) {
      const all = m.subject + m.html + m.text;
      expect(all).toContain("ONG B");
      expect(all).not.toMatch(/green[\s_-]?god|ONG A/i);
      expect(m.text).toContain("Gestionado con MiONG");
      expect(m.html).toContain("Gestionado con MiONG");
    }
  });
  it("platformFooter:false lo saca", () => {
    const m = inviteEmail({ ...b, platformFooter: false });
    expect(m.text + m.html).not.toContain("Gestionado con MiONG");
  });
  it("nombre con saltos de línea o bidi: asunto saneado en una línea", () => {
    const m = inviteEmail({ ...b, orgName: "ONG\r\nBcc: x@y.com‮evil" });
    expect(m.subject).not.toMatch(/[\r\n‮]/);
    expect(m.text + m.html).not.toMatch(/[‮]/);
  });
});

describe("tenantStatusEmail", () => {
  it.each(["suspended", "cancelled"] as const)("%s: lleva el nombre escapado, es genérico y no trae enlaces ni motivo", (status) => {
    const m = tenantStatusEmail({ orgName: "Cannabis <Club> & Co", status });
    expect(m.subject).toContain("Cannabis");
    expect(m.html).not.toContain("<Club>");
    expect(m.html).toContain("&lt;Club&gt;");
    expect(`${m.text}${m.html}`).not.toMatch(/https?:|motivo|\d{4}-\d{2}-\d{2}/i);
    expect(m.text).toContain("Gestionado con MiONG");
  });
});

describe("welcomeSignedEmail", () => {
  const base = { nombre: "Ana", orgName: "The Green God", primary: "#112233", tint: "#eef2f6", ink: "#101820" };
  it("bienvenida con marca, adjunto mencionado y sin enlaces", () => {
    const m = welcomeSignedEmail({ ...base, logoUrl: "https://cdn.test/l.png" });
    expect(m.subject).toBe("¡Bienvenido/a a The Green God! Ya sos parte de la asociación");
    expect(m.html).toContain("https://cdn.test/l.png");
    expect(m.html).toContain("#112233");
    expect(m.text).toContain("Ya sos parte de la asociación");
    expect(m.html).not.toContain("<a ");
  });
  it("escapa HTML, ignora colores y logos inválidos", () => {
    const m = welcomeSignedEmail({ ...base, nombre: "<b>x</b>", primary: "red;x", logoUrl: "javascript:alert(1)" });
    expect(m.html).not.toContain("<b>x</b>");
    expect(m.html).not.toContain("javascript:");
    expect(m.html).not.toContain("red;x");
  });
});

describe("invitación y recuperación con marca", () => {
  const brand = { logoUrl: "https://x.test/logo.png", primary: "#112233", tint: "#f0f0f0", ink: "#222222" };
  it.each([inviteEmail, resetEmail])("lleva colores, logo y botón con el enlace", (fn) => {
    const m = fn({ orgName: "ONG", link: "https://x.test/t?a=1&b=2", expiresHours: 24, brand });
    expect(m.html).toContain("#112233");
    expect(m.html).toContain("https://x.test/logo.png");
    expect(m.html).toContain("https://x.test/t?a=1&amp;b=2");
    expect(m.text).toContain("https://x.test/t?a=1&b=2");
  });
});
