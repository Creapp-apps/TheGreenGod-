import net from "node:net";
import { describe, expect, it } from "vitest";
import { TENANTS } from "../../supabase/tests/isolation/fixtures";
import { BASE, get, hdr, noStore, req, varyHost } from "./helpers";
import { EMAIL, HOSTS, MARK } from "./markers";

const has = (body: string, k: "A" | "B") => body.includes(MARK[k]);
const only = (body: string, k: "A" | "B") => has(body, k) && !has(body, k === "A" ? "B" : "A");
const none = (body: string) => !has(body, "A") && !has(body, "B") && !body.includes(EMAIL.A) && !body.includes(EMAIL.B);

describe("(1) cada ONG sirve lo suyo por su Host", () => {
  for (const k of ["A", "B"] as const) {
    it(`${HOSTS[k]} / y /contacto: solo textos y contacto de ${k}`, async () => {
      for (const p of ["/", "/contacto", "/catalogo", "/turnos", "/guias/reprocann"]) {
        const r = await get(HOSTS[k], p);
        expect(r.status, p).toBe(200);
        expect(only(r.body, k), `${p} debe tener solo ${MARK[k]}`).toBe(true);
        expect(varyHost(r), `${p} Vary: Host`).toBe(true);
      }
      const home = await get(HOSTS[k], "/");
      expect(home.body).toContain(`${MARK[k]}Brand`);
      expect((await get(HOSTS[k], "/contacto")).body).toContain(EMAIL[k]);
    });
  }
  it("dominio propio verificado de A sirve a A (por el Host, sin slug)", async () => {
    const r = await get(HOSTS.customVerifiedA, "/");
    expect(r.status).toBe(200);
    expect(only(r.body, "A")).toBe(true);
  });
  it("host de plataforma: / va al login de plataforma, sin datos de ONG", async () => {
    const r = await get(HOSTS.platform, "/");
    expect(none(r.body)).toBe(true);
    expect([200, 307]).toContain(r.status);
    if (r.status === 307) expect(hdr(r, "location")).toMatch(/\/plataforma\/login$/);
    expect(noStore(r)).toBe(true);
  });
});

describe("(2) 404 uniforme y slug viejo", () => {
  it("host desconocido, dominio sin verificar y misconfigured dan el MISMO 404 (status, cuerpo, cabeceras de caché)", async () => {
    const hosts = [HOSTS.unknown, HOSTS.customPending, HOSTS.customMisconfigured, "otro.example.test", "www.localhost", "localhost", "127.0.0.1"];
    const rs = await Promise.all(hosts.map((h) => get(h, "/")));
    for (const [i, r] of rs.entries()) {
      expect(r.status, hosts[i]).toBe(404);
      expect(noStore(r), hosts[i]).toBe(true);
      expect(none(r.body), hosts[i]).toBe(true);
      expect(r.body, `${hosts[i]} cuerpo igual al de ${hosts[0]}`).toBe(rs[0].body);
      expect(r.setCookies, hosts[i]).toEqual([]);
    }
  });
  it("ONG suspendida (Fase 6): 503 genérico sin caché en todo (público, /admin, /login, /api y POST), sin datos de ninguna ONG", async () => {
    for (const p of ["/", "/admin", "/login", "/catalogo", "/api/pacientes"]) {
      const r = await get(HOSTS.C, p);
      expect(r.status, p).toBe(503);
      expect(noStore(r), p).toBe(true);
      expect(none(r.body), p).toBe(true);
      expect(r.setCookies, p).toEqual([]);
    }
    expect((await get(HOSTS.C, "/", { method: "POST", body: "x" })).status).toBe(503);
  });
  it("slug viejo → 308 al slug nuevo conservando path y query, con Cache-Control no-store", async () => {
    const r = await get(HOSTS.oldSlug, "/catalogo?x=1&y=dos");
    expect(r.status).toBe(308);
    const loc = new URL(hdr(r, "location"));
    expect(loc.hostname).toBe(HOSTS.A);
    expect(loc.pathname + loc.search).toBe("/catalogo?x=1&y=dos");
    expect(hdr(r, "cache-control")).toMatch(/no-store/i);
    expect(hdr(r, "cache-control")).not.toMatch(/public|max-age=[1-9]/i);
    expect(r.body).not.toContain(MARK.A);
  });
  it("plataforma.localhost/admin → 404; ong-a.localhost/plataforma(/login) → 404", async () => {
    expect((await get(HOSTS.platform, "/admin")).status).toBe(404);
    expect((await get(HOSTS.platform, "/catalogo")).status).toBe(404);
    for (const p of ["/plataforma", "/plataforma/login"]) {
      const r = await get(HOSTS.A, p);
      expect(r.status, p).toBe(404);
      expect(none(r.body)).toBe(true);
    }
  });
});

describe("(3) spoofing de Host y de headers del cliente", () => {
  const spoof = {
    "X-Forwarded-Host": HOSTS.B,
    Forwarded: `host=${HOSTS.B};proto=http`,
    "X-Original-Host": HOSTS.B,
    "X-Host": HOSTS.B,
    "X-Forwarded-Server": HOSTS.B,
    "X-Tenant-Id": TENANTS.B.id,
    "X-Tenant-Slug": "ong-b",
    "X-Tenant-Name": "ONG B",
    "X-Tenant-Host": HOSTS.B,
    "X-Tenant-Sig": "aaaa",
    "X-Tenant-Signature": "aaaa",
  };
  it("con Host de A, los headers de B del cliente se ignoran: sigue siendo A", async () => {
    for (const p of ["/", "/contacto"]) {
      const r = await get(HOSTS.A, p, { headers: spoof });
      expect(r.status).toBe(200);
      expect(only(r.body, "A"), p).toBe(true);
    }
  });
  it("host desconocido o suspendido + headers de A/B del cliente: 404 (503 si está suspendida), sin datos", async () => {
    for (const h of [HOSTS.unknown, HOSTS.C, HOSTS.customPending]) {
      for (const k of ["A", "B"] as const) {
        const r = await get(h, "/", {
          headers: { "X-Forwarded-Host": HOSTS[k], Forwarded: `host=${HOSTS[k]}`, "X-Original-Host": HOSTS[k], "X-Tenant-Id": TENANTS[k].id, "X-Tenant-Slug": `ong-${k.toLowerCase()}` },
        });
        expect(r.status, `${h} + ${k}`).toBe(h === HOSTS.C ? 503 : 404);
        expect(none(r.body)).toBe(true);
      }
    }
  });
  it("x-tenant-* del cliente no abre el panel ni la plataforma", async () => {
    const r = await get(HOSTS.unknown, "/admin", { headers: { "X-Tenant-Id": TENANTS.A.id } });
    expect(r.status).toBe(404);
    const p = await get(HOSTS.A, "/plataforma", { headers: { "X-Tenant-Id": "00000000-0000-4000-8000-0000000000ff", "X-Tenant-Slug": "_platform" } });
    expect(p.status).toBe(404);
  });
  it("Host con mayúsculas, puerto y punto final resuelve a la misma ONG; con basura, 404", async () => {
    const port = new URL(BASE).port;
    for (const h of [HOSTS.A.toUpperCase(), `${HOSTS.A}:${port}`, `${HOSTS.A}.`, `${HOSTS.A.toUpperCase()}.:${port}`]) {
      const r = await get(h, "/");
      expect(r.status, h).toBe(200);
      expect(only(r.body, "A"), h).toBe(true);
    }
    for (const h of [`${HOSTS.A}@${HOSTS.B}`, `${HOSTS.A}/${HOSTS.B}`, `${HOSTS.A}%20.${HOSTS.B}`, `${HOSTS.A},${HOSTS.B}`, `${HOSTS.A} ${HOSTS.B}`, `.${HOSTS.A}`, `x.${HOSTS.A}`, `${HOSTS.A}.evil.test`, `[::1]`, "2130706433", "127.1"]) {
      const r = await get(h, "/").catch(() => null);
      if (!r) continue; // rechazado por el servidor HTTP (también es válido)
      expect([400, 404], h).toContain(r.status);
      expect(none(r.body), h).toBe(true);
    }
  });
  it("Host duplicado (A y B): nunca mezcla ni sirve B; si responde, es 400/404 o solo la ONG del primer Host", async () => {
    for (const hosts of [[HOSTS.A, HOSTS.B], [HOSTS.B, HOSTS.A], [HOSTS.unknown, HOSTS.A], [HOSTS.A, HOSTS.unknown]]) {
      const r = await req("/", { host: hosts }).catch(() => null);
      if (!r) continue;
      expect(has(r.body, "A") && has(r.body, "B"), hosts.join("+")).toBe(false);
      if (r.status === 200) {
        // lo que haya servido tiene que ser SOLO la ONG de un único Host válido, el primero (Node descarta el resto)
        const first = hosts[0] === HOSTS.A ? "A" : hosts[0] === HOSTS.B ? "B" : null;
        expect(first, hosts.join("+")).not.toBeNull();
        expect(only(r.body, first!)).toBe(true);
      } else {
        expect([400, 404]).toContain(r.status);
      }
    }
  });
  it("request-line absoluta (GET http://B/ con Host A) no sirve B", async () => {
    const u = new URL(BASE);
    const body = await new Promise<string>((resolve, reject) => {
      const s = net.connect(Number(u.port), u.hostname, () => s.write(`GET http://${HOSTS.B}/ HTTP/1.1\r\nHost: ${HOSTS.A}\r\nConnection: close\r\n\r\n`));
      const chunks: Buffer[] = [];
      s.on("data", (c) => chunks.push(c));
      s.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      s.on("error", reject);
      s.setTimeout(20000, () => s.destroy(new Error("timeout")));
    });
    expect(has(body, "A") && has(body, "B")).toBe(false);
    expect(has(body, "B")).toBe(false);
  });
});

describe("(7) assets de TGG no se sirven a otras ONG", () => {
  it("GET /logo-thegreengod.png con Host de B (y A) → 404", async () => {
    for (const k of ["A", "B"] as const) expect((await get(HOSTS[k], "/logo-thegreengod.png")).status, k).toBe(404);
  });
});
