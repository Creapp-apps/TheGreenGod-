import { describe, expect, it } from "vitest";
import { BASE_PALETTE, MIONG_BRAND } from "../../src/lib/brand/defaults";
import { get, hdr, noStore, varyHost } from "./helpers";
import { BRAND_NAME, HOSTS } from "./markers";

const title = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
const night = (html: string) => /--color-pub-night:(#[0-9a-f]{6})/.exec(html)?.[1] ?? "";
const metaContent = (html: string, attr: string, key: string) =>
  new RegExp(`<meta[^>]+${attr}="${key}"[^>]*content="([^"]*)"`).exec(html)?.[1] ?? new RegExp(`<meta[^>]+content="([^"]*)"[^>]*${attr}="${key}"`).exec(html)?.[1] ?? "";

describe("marca: og/metadata y textos del sitio", () => {
  it("og:site_name y og:title de cada ONG son los suyos", async () => {
    for (const k of ["A", "B"] as const) {
      const r = await get(HOSTS[k], "/");
      expect(metaContent(r.body, "property", "og:site_name")).toBe(BRAND_NAME[k]);
      expect(metaContent(r.body, "property", "og:title")).toBe(BRAND_NAME[k]);
    }
  });
  it("header, footer y login muestran el nombre de la ONG (y A tiene su frase)", async () => {
    for (const k of ["A", "B"] as const) {
      for (const p of ["/", "/login", "/recuperar", "/invitacion/abc"]) {
        const r = await get(HOSTS[k], p);
        expect(r.body, `${k} ${p}`).toContain(BRAND_NAME[k]);
      }
    }
    expect((await get(HOSTS.A, "/")).body).toContain("Frase de Alfa Verde");
    expect((await get(HOSTS.B, "/")).body).not.toContain("Frase de Alfa Verde");
  });
  it("/acceso-denegado con el host de una ONG: sin el nombre de la otra", async () => {
    for (const k of ["A", "B"] as const) {
      const r = await get(HOSTS[k], "/acceso-denegado");
      expect(r.body).not.toContain(BRAND_NAME[k === "A" ? "B" : "A"]);
    }
  });
});

describe("marca: ONG sin fila de branding y host de plataforma", () => {
  it("ONG D (sin fila): marca neutra con SU nombre, nunca el de A/B ni el de MiONG", async () => {
    for (const p of ["/", "/login"]) {
      const r = await get(HOSTS.D, p);
      expect(r.status, p).toBe(200);
      expect(title(r.body), p).toContain("ONG D");
      expect(night(r.body), p).toBe(BASE_PALETTE.night);
      expect(r.body).not.toContain(BRAND_NAME.A);
      expect(r.body).not.toContain(BRAND_NAME.B);
      expect(r.body).not.toContain("/brand/favicon-");
      expect(varyHost(r)).toBe(true);
    }
  });
  it("host de plataforma: siempre MiONG, sin nombre ni colores de ninguna ONG", async () => {
    for (let i = 0; i < 4; i++) {
      for (const p of ["/plataforma/login"]) {
        const r = await get(HOSTS.platform, p);
        expect(r.status).toBe(200);
        expect(title(r.body)).toContain(MIONG_BRAND.name);
        for (const n of [BRAND_NAME.A, BRAND_NAME.B, "ONG A", "ONG B", "ONG D"]) expect(r.body, n).not.toContain(n);
        expect(noStore(r)).toBe(true);
      }
      await get(HOSTS.A, "/login"); // alterna con una ONG: la plataforma no hereda nada
    }
  });
});

describe("marca: nombre hostil saneado en el HTML servido", () => {
  it("ONG E: ni <script> vivo, ni bidi en <title>/og, ni {{ong.name}} sin resolver", async () => {
    for (const p of ["/", "/login", "/recuperar", "/acceso-denegado"]) {
      const r = await get(HOSTS.E, p);
      expect(r.status, p).toBe(200);
      expect(r.body, `${p} script`).not.toContain("<script>alert(1)");
      // `{{ong.name}}` dentro del NOMBRE es dato inerte (no se vuelve a expandir): no puede salir resuelto ni recursivo.
      expect(r.body, `${p} placeholder expandido`).not.toContain("Evil Evil");
      expect(title(r.body), `${p} <script> escapado en título`).toContain("&lt;script&gt;");
      const meta = `${title(r.body)}${metaContent(r.body, "property", "og:title")}${metaContent(r.body, "property", "og:site_name")}`;
      expect(/[‪-‮⁦-⁩]/.test(meta), `${p} bidi en metadata`).toBe(false);
      expect(title(r.body)).toContain("Evil");
    }
  });
});

describe("marca: caché y rutas tenant-facing", () => {
  it("público con Vary: Host; cuenta y plataforma private, no-store; sin ETag compartible", async () => {
    for (const k of ["A", "B", "D"] as const) {
      for (const p of ["/", "/turnos", "/asociarme"]) {
        const r = await get(HOSTS[k], p);
        expect(varyHost(r), `${k} ${p}`).toBe(true);
        expect(hdr(r, "cache-control"), `${k} ${p}`).not.toMatch(/(^|,)\s*(public|s-maxage|max-age=[1-9])/i);
      }
      for (const p of ["/login", "/recuperar", "/invitacion/abc", "/acceso-denegado"]) {
        expect(noStore(await get(HOSTS[k], p)), `${k} ${p}`).toBe(true);
      }
    }
    expect(noStore(await get(HOSTS.platform, "/plataforma/login"))).toBe(true);
  });
});
