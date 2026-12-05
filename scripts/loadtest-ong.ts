// Prueba de carga con N ONG (MiONG Fase 7). Crea N ONG de prueba `carga-<n>-<id>` con el alta real (provisionTenant),
// dispara un escenario (públicas, admin sin sesión y webhook sin clave) contra --base-url con el Host de cada ONG, mide
// latencia y errores, VERIFICA AISLAMIENTO (la respuesta de una ONG lleva su marca y ninguna ajena) y al final cancela y
// purga las ONG con las funciones reales (changeTenantStatus + purgeTenant).
//
// Uso (local, con `pnpm db:start` y un servidor de la app en --base-url con MIONG_ROOT_DOMAIN=localhost):
//   pnpm exec tsx --conditions=react-server scripts/loadtest-ong.ts --tenants 20 --rps 20 --seconds 60 --base-url http://127.0.0.1:3231
// Opcionales: --mix public=70,admin=20,webhook=10  --root-domain localhost
//
// SOLO LOCAL por defecto: se niega si la URL de Supabase o --base-url no son 127.0.0.1/localhost/[::1]. Contra un destino
// hospedado exige --yes-hosted y --target-host <host> (el host hospedado exacto). Las credenciales de Supabase salen del
// entorno (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) o de `supabase status` local; nunca se imprimen.
// Nota: el registro de auditoría de plataforma es de solo agregar; las ONG de prueba dejan filas de auditoría sin PII.
import { execSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import { performance } from "node:perf_hooks";
import { buildScenario, summarize, type Kind, type Sample } from "../src/lib/loadtest/plan";

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

function localStatus(): Record<string, string> {
  try {
    const out = execSync("pnpm exec supabase status -o env 2>/dev/null", { encoding: "utf8" });
    return Object.fromEntries(out.split("\n").map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter((m): m is RegExpMatchArray => m !== null).map((m) => [m[1], m[2]]));
  } catch {
    return {};
  }
}

function parseMix(s: string | undefined): Record<Kind, number> {
  const mix: Record<Kind, number> = { public: 70, admin: 20, webhook: 10 };
  for (const part of (s ?? "").split(",").filter(Boolean)) {
    const [k, v] = part.split("=");
    if (k !== "public" && k !== "admin" && k !== "webhook") throw new Error(`mix: tipo desconocido "${k}"`);
    mix[k] = Number(v);
  }
  return mix;
}

/** Corta si algún destino no es local sin --yes-hosted y --target-host con ese host exacto. */
function guard(supabaseUrl: string, baseUrl: string): void {
  const hosts = [supabaseUrl, baseUrl].map((u) => {
    try {
      const x = new URL(u);
      if (x.protocol !== "http:" && x.protocol !== "https:") throw new Error();
      return x.hostname;
    } catch {
      throw new Error(`URL inválida: ${u === supabaseUrl ? "Supabase" : "--base-url"}.`);
    }
  });
  const remote = hosts.filter((h) => !LOCAL.has(h));
  if (remote.length === 0) return;
  const typed = arg("target-host")?.trim().toLowerCase();
  if (!flag("yes-hosted") || !typed || remote.some((h) => h.toLowerCase() !== typed)) {
    throw new Error(`Me niego: destino no local (${remote.join(", ")}). Solo corre contra hospedado con --yes-hosted --target-host <ese host> (y los dos destinos tienen que ser ese host o locales).`);
  }
}

function request(base: URL, path: string, host: string, method: "GET" | "POST", body?: string): Promise<{ status: number; ms: number; text: string }> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const req = http.request(
      { hostname: base.hostname, port: base.port, path, method, headers: { host, ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}) }, timeout: 15_000, agent },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, ms: performance.now() - t0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", () => resolve({ status: 0, ms: performance.now() - t0, text: "" }));
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve({ status: 0, ms: performance.now() - t0, text: "" }));
    req.end(body);
  });
}
/** El correo de desarrollo se loguea en consola (con el texto del aviso): se acalla mientras corren el alta y la limpieza. */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const orig = { log: console.log, info: console.info, warn: console.warn };
  console.log = console.info = console.warn = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, orig);
  }
}
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });

async function main() {
  const tenants = Number(arg("tenants") ?? 5);
  const rps = Number(arg("rps") ?? 10);
  const seconds = Number(arg("seconds") ?? 10);
  const baseUrl = arg("base-url");
  if (!baseUrl) throw new Error("Falta --base-url (p. ej. http://127.0.0.1:3231).");
  const mix = parseMix(arg("mix"));
  if (!Number.isInteger(tenants) || tenants < 1 || tenants > 200) throw new Error("--tenants entre 1 y 200.");

  const st = localStatus();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? st.API_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? st.SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o un Supabase local corriendo: pnpm db:start).");
  guard(supabaseUrl, baseUrl);

  const rootDomain = arg("root-domain") ?? process.env.MIONG_ROOT_DOMAIN ?? "localhost";
  // El alta usa el entorno del proceso: se fija antes de importar los módulos de plataforma.
  process.env.NEXT_PUBLIC_SUPABASE_URL = supabaseUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  process.env.MIONG_ROOT_DOMAIN = rootDomain;
  process.env.PLATFORM_HOST ??= `plataforma.${rootDomain}`;
  process.env.TENANT_HEADER_SECRET ??= randomBytes(48).toString("base64"); // solo para validar la config del alta; el servidor tiene el suyo
  process.env.RESEND_API_KEY = ""; // sin correo: el enlace de invitación no se envía ni se imprime
  const { provisionTenant } = await import("../src/lib/platform/provision");
  const { changeTenantStatus } = await import("../src/lib/platform/admin");
  const { purgeTenant } = await import("../src/lib/platform/purge");

  const actor = { id: randomUUID(), role: "owner" as const };
  const rid = randomBytes(2).toString("hex");
  const list = Array.from({ length: tenants }, (_, i) => ({
    n: i + 1,
    slug: `carga-${i + 1}-${rid}`,
    name: `Carga ${i + 1} ${rid}`,
    host: `carga-${i + 1}-${rid}.${rootDomain}`,
    id: "",
  }));
  const created: typeof list = [];
  const base = new URL(baseUrl);
  let crossings = 0;
  let missingOwn = 0;
  const samples: Sample[] = [];
  let exitCode = 0;

  const cleanup = async () => {
    let ok = 0;
    for (const t of created) {
      try {
        await quiet(async () => {
          await changeTenantStatus(actor, t.id, "cancelled", "prueba de carga: limpieza de ONG de prueba", 0);
          await purgeTenant(t.id);
        });
        ok++;
      } catch (e) {
        console.error(`LIMPIEZA FALLÓ para ${t.slug}: ${(e as Error).message}`);
        exitCode = 1;
      }
    }
    console.log(`Limpieza: ${ok}/${created.length} ONG canceladas y purgadas.`);
  };
  let cleaning = false;
  const onSignal = () => {
    if (cleaning) return;
    cleaning = true;
    void cleanup().finally(() => process.exit(130));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    console.log(`Destino: Supabase ${new URL(supabaseUrl).host}, app ${base.host}. ${tenants} ONG, ${rps} rps, ${seconds} s, mezcla ${JSON.stringify(mix)}.`);
    for (const t of list) {
      const r = await quiet(() => provisionTenant(actor, { slug: t.slug, name: t.name, presidentEmail: `${t.slug}@example.com`, presidentName: `Presidente ${t.n}` }));
      if (r.status !== "active") throw new Error(`El alta de ${t.slug} no quedó activa.`);
      t.id = r.tenantId;
      created.push(t);
    }
    console.log(`Alta: ${created.length} ONG creadas.`);

    // calentamiento: una pasada por ONG (compila rutas en dev; no se mide)
    for (const t of list) for (const p of ["/", "/admin", "/api/webhooks/meta/x"]) await request(base, p, t.host, p.startsWith("/api") ? "POST" : "GET", p.startsWith("/api") ? "{}" : undefined);

    const events = buildScenario({ tenants, rps, seconds, mix });
    const markerOf = (i: number) => list[i].name;
    const t0 = performance.now();
    const inflight: Promise<void>[] = [];
    for (const ev of events) {
      const wait = ev.at - (performance.now() - t0);
      if (wait > 1) await new Promise((r) => setTimeout(r, wait));
      const t = list[ev.tenantIndex];
      const path = ev.kind === "public" ? "/" : ev.kind === "admin" ? "/admin" : "/api/webhooks/meta/carga-sin-clave";
      inflight.push(
        request(base, path, t.host, ev.kind === "webhook" ? "POST" : "GET", ev.kind === "webhook" ? "{}" : undefined).then((res) => {
          samples.push({ kind: ev.kind, ms: res.ms, status: res.status });
          if (res.status === 0) return;
          // Aislamiento: ninguna respuesta lleva la marca de otra ONG; la portada pública tiene que llevar la propia.
          for (let j = 0; j < list.length; j++) if (j !== ev.tenantIndex && res.text.includes(markerOf(j))) crossings++;
          if (ev.kind === "public" && res.status === 200 && !res.text.includes(markerOf(ev.tenantIndex))) missingOwn++;
        }),
      );
    }
    await Promise.all(inflight);
    const wall = (performance.now() - t0) / 1000;

    const s = summarize(samples);
    const row = (k: string, x: { n: number; p50: number; p95: number; p99: number; errorRate: number }) =>
      `| ${k} | ${x.n} | ${x.p50.toFixed(0)} | ${x.p95.toFixed(0)} | ${x.p99.toFixed(0)} | ${(x.errorRate * 100).toFixed(2)} |`;
    console.log(`\nDuración real: ${wall.toFixed(1)} s. Muestras: ${samples.length}.`);
    console.log("| tipo | n | p50 ms | p95 ms | p99 ms | error % |\n|---|---|---|---|---|---|");
    console.log(row("todos", s));
    for (const [k, v] of Object.entries(s.byKind)) console.log(row(k, v));
    const statuses = new Map<string, number>();
    for (const x of samples) statuses.set(`${x.kind}:${x.status}`, (statuses.get(`${x.kind}:${x.status}`) ?? 0) + 1);
    console.log(`Códigos: ${[...statuses].map(([k, v]) => `${k}=${v}`).join(" ")}`);
    console.log(`Cruces de marca: ${crossings}. Portadas sin la marca propia: ${missingOwn}.`);
    if (crossings > 0 || missingOwn > 0) exitCode = 1;
  } catch (e) {
    console.error(`FALLÓ: ${(e as Error).message}`);
    exitCode = 1;
  } finally {
    cleaning = true;
    await cleanup();
    agent.destroy();
  }
  process.exit(exitCode);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(2);
});
