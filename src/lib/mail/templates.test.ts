import { describe, expect, it } from "vitest";
import { inviteEmail, resetEmail } from "./templates";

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
