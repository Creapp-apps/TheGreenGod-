import { describe, expect, it } from "vitest";
import { TENANTS } from "../../supabase/tests/isolation/fixtures";
import { get } from "./helpers";
import { HOSTS } from "./markers";

// Precedencia real de iconos (metadata.icons de la ONG vs. el del layout raíz): contra `next start`.
const icons = (html: string) => [...html.matchAll(/<link[^>]+rel="icon"[^>]*>/g)].map((m) => m[0]);

describe("favicon por superficie", () => {
  it("ONG CON favicon: emite SU icono y no el de MiONG", async () => {
    for (const p of ["/login", "/"]) {
      const links = icons((await get(HOSTS.B, p)).body).join("\n");
      expect(links, p).toContain(`${TENANTS.B.id}/brand/favicon-`);
      expect(links, p).not.toContain("/miong/favicon.png");
    }
  });
  it("ONG SIN favicon: el icono neutro de MiONG, nunca el de otra ONG", async () => {
    for (const p of ["/login", "/"]) {
      const links = icons((await get(HOSTS.A, p)).body).join("\n");
      expect(links, p).toContain("/miong/favicon.png");
      expect(links, p).not.toContain("/brand/favicon-");
    }
  });
  it("plataforma: icono y logo de MiONG, sin /favicon.ico", async () => {
    const r = await get(HOSTS.platform, "/plataforma/login");
    expect(icons(r.body).join("\n")).toContain("/miong/favicon.png");
    expect(icons(r.body).join("\n")).not.toContain("favicon.ico");
    expect(r.body).toContain("/miong/logo-texto.png");
    expect(r.body).not.toContain("/brand/");
  });
});
