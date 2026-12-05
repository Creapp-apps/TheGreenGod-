import { beforeAll, describe, expect, it } from "vitest";
import { seedEmail } from "../../supabase/tests/isolation/fixtures";
import { get, hdr, loginCookies, noStore, varyHost, type Res } from "./helpers";
import { TENANTS } from "../../supabase/tests/isolation/fixtures";
import { BASE_PALETTE } from "../../src/lib/brand/defaults";
import { BRAND_NAME, BRAND_NIGHT, BRAND_PRIMARY_B, EMAIL, HOSTS, MARK } from "./markers";

const PUBLIC = ["/", "/catalogo", "/guias/reprocann", "/turnos", "/contacto", "/terminos"];
const others = (k: "A" | "B") => (k === "A" ? "B" : "A");
const sessions: Record<"A" | "B", string> = { A: "", B: "" };

beforeAll(async () => {
  sessions.A = (await loginCookies(seedEmail("A", "presidente"))).header;
  sessions.B = (await loginCookies(seedEmail("B", "presidente"))).header;
});

/** Pedidos alternados A,B,A,B... (x rounds) a las mismas rutas; verifica cada respuesta contra su ONG. */
async function alternate(paths: string[], rounds: number, check: (k: "A" | "B", path: string, r: Res) => void, cookie?: boolean) {
  for (const p of paths) {
    for (let i = 0; i < rounds * 2; i++) {
      const k = i % 2 === 0 ? "A" : "B";
      const r = await get(HOSTS[k], p, cookie ? { cookie: sessions[k] } : {});
      check(k, p, r);
    }
  }
}

describe("(5) caché A/B: nunca se mezcla contenido", () => {
  it("público: A/B/A/B x10 en /, /catalogo, /guias/<slug>, /turnos, /contacto, /terminos", async () => {
    await alternate(PUBLIC, 10, (k, p, r) => {
      expect(r.status, `${k} ${p}`).toBe(200);
      if (p !== "/terminos" && p !== "/guias/reprocann") {
        expect(r.body, `${k} ${p} tiene lo suyo`).toContain(MARK[k]);
      }
      // el pie (footer.about) está en todas las páginas públicas
      expect(r.body, `${k} ${p} pie propio`).toContain(MARK[k]);
      expect(r.body, `${k} ${p} NO tiene lo de ${others(k)}`).not.toContain(MARK[others(k)]);
      expect(r.body).not.toContain(EMAIL[others(k)]);
      expect(varyHost(r), `${k} ${p} Vary: Host`).toBe(true);
      expect(hdr(r, "cache-control"), `${k} ${p}`).not.toMatch(/(^|,)\s*(public|s-maxage|max-age=[1-9])/i);
    });
  });
  it("público con ráfaga concurrente A y B mezclados", async () => {
    const jobs = Array.from({ length: 24 }, (_, i) => ({ k: (i % 2 ? "B" : "A") as "A" | "B", p: PUBLIC[i % 4] }));
    const rs = await Promise.all(jobs.map((j) => get(HOSTS[j.k], j.p)));
    rs.forEach((r, i) => {
      const { k, p } = jobs[i];
      expect(r.status).toBe(200);
      expect(r.body, `${k} ${p}`).toContain(MARK[k]);
      expect(r.body, `${k} ${p}`).not.toContain(MARK[others(k)]);
    });
  });
  it("validadores de A (ETag / If-None-Match) no producen 304 ni contenido en B", async () => {
    const ra = await get(HOSTS.A, "/");
    const etag = hdr(ra, "etag");
    const rb = await get(HOSTS.B, "/", { headers: etag ? { "If-None-Match": etag } : {} });
    expect(rb.status).toBe(200);
    expect(rb.body).toContain(MARK.B);
    expect(rb.body).not.toContain(MARK.A);
  });
  it("panel: A/B/A/B x10 en /admin y /admin/ajustes con la sesión de cada ONG, siempre private, no-store", async () => {
    await alternate(["/admin", "/admin/ajustes"], 10, (k, p, r) => {
      expect(r.status, `${k} ${p}`).toBe(200);
      expect(noStore(r), `${k} ${p} cache-control=${hdr(r, "cache-control")}`).toBe(true);
      expect(r.body).not.toContain(MARK[others(k)]);
      expect(r.body).not.toContain(EMAIL[others(k)]);
      expect(r.body).not.toContain(`presidente ${others(k)}`);
      expect(r.body).not.toContain(seedEmail(others(k), "presidente"));
      expect(hdr(r, "etag")).toBe("");
    }, true);
  });
  it("cuenta y plataforma: /login, /recuperar, /invitacion/x, /acceso-denegado, /admin sin sesión, /plataforma/login → private, no-store", async () => {
    for (const k of ["A", "B"] as const) {
      for (const p of ["/login", "/recuperar", "/invitacion/abc", "/acceso-denegado"]) {
        const r = await get(HOSTS[k], p);
        expect(noStore(r), `${k} ${p} ${hdr(r, "cache-control")}`).toBe(true);
        expect(r.body).not.toContain(MARK[others(k)]);
      }
      const adm = await get(HOSTS[k], "/admin"); // sin sesión
      expect(adm.status).toBe(307);
      expect(noStore(adm)).toBe(true);
    }
    for (const p of ["/plataforma/login", "/plataforma"]) {
      const r = await get(HOSTS.platform, p);
      expect(noStore(r), `${HOSTS.platform}${p}`).toBe(true);
    }
  });
  it("sin sesión, el panel de A no devuelve nada de A ni B aunque se pida alternado", async () => {
    await alternate(["/admin", "/admin/socios"], 3, (k, p, r) => {
      expect(r.status).toBe(307);
      expect(r.body).not.toContain(MARK.A);
      expect(r.body).not.toContain(MARK.B);
    });
  });
});

// ---- Marca (Fase 4): cada Host con SU marca y nunca la de la otra, en pedidos alternados ----
const title = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
const night = (html: string) => /--color-pub-night:(#[0-9a-f]{6})/.exec(html)?.[1] ?? "";
const iconHrefs = (html: string) => [...html.matchAll(/<link[^>]+rel="icon"[^>]*>/g)].map((m) => /href="([^"]*)"/.exec(m[0])?.[1] ?? "");

describe("(6) marca A/B/A/B sin mezcla", () => {
  it("8 pedidos alternados a /, /login y /turnos: título, --color-pub-night y favicon de cada ONG", async () => {
    for (const p of ["/", "/login", "/turnos"]) {
      for (let i = 0; i < 8; i++) {
        const k = i % 2 === 0 ? "A" : "B";
        const o = others(k);
        const r = await get(HOSTS[k], p);
        expect(r.status, `${k} ${p}`).toBe(200);
        expect(title(r.body), `${k} ${p} título`).toContain(BRAND_NAME[k]);
        expect(title(r.body), `${k} ${p} título sin ${o}`).not.toContain(BRAND_NAME[o]);
        expect(r.body, `${k} ${p} nombre de ${o}`).not.toContain(BRAND_NAME[o]);
        expect(night(r.body), `${k} ${p} --color-pub-night`).toBe(k === "B" ? BRAND_NIGHT.B : BASE_PALETTE.night);
        expect(r.body, `${k} ${p} color primario de la otra`).not.toContain(k === "B" ? BASE_PALETTE.primary : BRAND_PRIMARY_B);
        const icons = iconHrefs(r.body).join("\n");
        if (k === "B") {
          expect(icons, `B ${p} favicon`).toContain(`${TENANTS.B.id}/brand/favicon-`);
        } else {
          expect(icons, `A ${p} favicon neutro`).toContain("/miong/favicon.png");
          expect(icons, `A ${p} sin favicon de B`).not.toContain(TENANTS.B.id);
        }
      }
    }
  });
  it("ráfaga concurrente A/B/D/E mezclados: cada una con su marca", async () => {
    const ks = ["A", "B", "D", "E"] as const;
    const jobs = Array.from({ length: 24 }, (_, i) => ks[i % 4]);
    const rs = await Promise.all(jobs.map((k) => get(HOSTS[k], "/login")));
    rs.forEach((r, i) => {
      const k = jobs[i];
      expect(r.status).toBe(200);
      expect(night(r.body), k).toBe(k === "B" ? BRAND_NIGHT.B : BASE_PALETTE.night);
      if (k !== "E") expect(title(r.body), k).toContain(BRAND_NAME[k]);
      for (const o of ["A", "B", "D"] as const) if (o !== k) expect(title(r.body), `${k} sin ${o}`).not.toContain(BRAND_NAME[o]);
    });
  });
  it("cuenta (login, recuperar, invitación, acceso denegado): nombre propio y nunca el de la otra", async () => {
    for (const p of ["/login", "/recuperar", "/invitacion/abc", "/acceso-denegado"]) {
      for (let i = 0; i < 4; i++) {
        const k = i % 2 === 0 ? "A" : "B";
        const r = await get(HOSTS[k], p);
        expect(noStore(r), `${k} ${p}`).toBe(true);
        expect(r.body, `${k} ${p}`).not.toContain(BRAND_NAME[others(k)]);
        if (p !== "/acceso-denegado") expect(r.body, `${k} ${p} su nombre`).toContain(BRAND_NAME[k]);
      }
    }
  });
});
