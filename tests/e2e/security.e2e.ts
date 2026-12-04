import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { dbFingerprint, get, req } from "./helpers";
import { HOSTS } from "./markers";

const TABLES = ["asociacion_borradores", "conversations", "messages", "leads", "lead_events", "business_settings", "profiles"];
const CRONS = ["/api/cron/limpiar-borradores", "/api/cron/inactividad", "/api/cron/instagram-sync"];
const payload = JSON.stringify({ object: "page", entry: [{ id: "1", messaging: [{ sender: { id: "x" }, message: { text: "hola" } }] }] });

describe("(6) webhook y cron sin firma/secret: 401 sin efectos", () => {
  it("cron sin Authorization, con secret erróneo, con Host de ONG o con headers falsos → 401", async () => {
    const before = await dbFingerprint(TABLES);
    for (const p of CRONS) {
      for (const host of [undefined, HOSTS.A, HOSTS.B, HOSTS.platform, HOSTS.unknown]) {
        for (const headers of <Record<string, string>[]>[{}, { Authorization: "Bearer mal" }, { Authorization: "Bearer " }, { Authorization: "" }, { "X-Vercel-Cron": "1", "X-Forwarded-Host": HOSTS.A }, { Authorization: `Basic ${Buffer.from("a:b").toString("base64")}` }]) {
          for (const method of ["GET", "POST"]) {
            const r = await (host ? get(host, p, { headers, method }) : req(p, { host: "127.0.0.1", headers, method }));
            // POST no está definido en las rutas de cron: 405 también es "sin efectos"; lo que NO puede ser es 2xx
            expect(method === "GET" ? [401] : [401, 405], `${method} ${host ?? "sin Host"} ${p} ${JSON.stringify(headers)}`).toContain(r.status);
            expect(r.body).not.toMatch(/deleted|borrad|"ok":\s*true|sent/i);
          }
        }
      }
    }
    expect(await dbFingerprint(TABLES)).toEqual(before);
  });
  it("webhook de Meta: sin firma, firma inválida, firma de otro secreto o sin prefijo → 401 sin efectos", async () => {
    const before = await dbFingerprint(TABLES);
    const bad: Record<string, string>[] = [
      {},
      { "X-Hub-Signature-256": "" },
      { "X-Hub-Signature-256": "sha256=" },
      { "X-Hub-Signature-256": `sha256=${"0".repeat(64)}` },
      { "X-Hub-Signature-256": `sha256=${createHmac("sha256", "otro-secreto").update(payload).digest("hex")}` },
      { "X-Hub-Signature-256": createHmac("sha256", "otro-secreto").update(payload).digest("hex") },
    ];
    for (const host of [HOSTS.A, HOSTS.B, HOSTS.platform, HOSTS.unknown, HOSTS.C]) {
      for (const headers of bad) {
        const r = await get(host, "/api/webhooks/meta", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: payload });
        expect(r.status, `${host} ${JSON.stringify(headers)}`).toBe(401);
        expect(r.body).toBe("Invalid signature");
      }
    }
    expect(await dbFingerprint(TABLES)).toEqual(before);
  });
  it("webhook GET de verificación con token erróneo → 403 (sin eco del challenge)", async () => {
    const r = await get(HOSTS.A, "/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=mal&hub.challenge=XYZ123");
    expect(r.status).toBe(403);
    expect(r.body).not.toContain("XYZ123");
  });
});
