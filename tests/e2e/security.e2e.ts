import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getDb } from "../../supabase/tests/isolation/db";
import { TENANTS } from "../../supabase/tests/isolation/fixtures";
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

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const sign = (raw: string, secret: string) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
const waBody = (phoneNumberId: string) =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "waba", changes: [{ field: "messages", value: {
      metadata: { phone_number_id: phoneNumberId },
      contacts: [{ wa_id: "5491100009999", profile: { name: "E2E" } }],
      messages: [{ from: "5491100009999", id: "wamid.e2e-security-1", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "hola" } }],
    } }] }],
  });

describe("(6b) crons con secret válido y webhook firmado con el secreto guardado (Fase 5, §12.7)", () => {
  it("cron con CRON_SECRET válido → 200 y JSON solo con conteos (sin ids ni textos)", async () => {
    const secret = process.env.CRON_SECRET ?? "";
    expect(secret.length).toBeGreaterThan(10);
    const before = await dbFingerprint(TABLES);
    for (const p of CRONS) {
      const r = await req(p, { host: "127.0.0.1", headers: { Authorization: `Bearer ${secret}` } });
      expect(r.status, p).toBe(200);
      const json = JSON.parse(r.body) as Record<string, unknown>;
      expect(Object.keys(json).length, p).toBeGreaterThan(0);
      for (const v of Object.values(json)) expect(typeof v, `${p} ${r.body}`).toBe("number");
      expect(r.body).not.toMatch(UUID);
      expect(r.body).not.toContain(process.env.INTEGRATIONS_KEK_1 ?? "no-kek");
    }
    // sin conversaciones ni borradores sembrados, la corrida no cambia nada
    expect(await dbFingerprint(TABLES)).toEqual(before);
  });

  it("webhook por clave: firma del secreto guardado de A → 200; mala firma → 401; clave inexistente → 404", async () => {
    const db = await getDb();
    let key = "";
    try {
      key = (await db.query("select webhook_key from public.tenant_integrations where tenant_id = $1 and provider = 'meta'", [TENANTS.A.id])).rows[0].webhook_key;
    } finally {
      await db.end();
    }
    expect(key).toMatch(/^[0-9a-f]{48}$/);
    const secret = process.env.E2E_META_APP_SECRET_A ?? "";
    expect(secret).not.toBe("");
    const before = await dbFingerprint(TABLES);
    const headers = (sig?: string) => ({ "Content-Type": "application/json", ...(sig ? { "X-Hub-Signature-256": sig } : {}) });
    // cuenta ajena (phone_number_id de otra ONG) con la firma correcta de A: 200 y se descarta, sin efectos
    const foreign = waBody("e2e-phone-de-otra-ong");
    const ok = await req(`/api/webhooks/meta/${key}`, { host: "127.0.0.1", method: "POST", headers: headers(sign(foreign, secret)), body: foreign });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ received: true });
    // la firma de la cuña legada (otro secreto) no valida sobre la URL de A
    const own = waBody("e2e-phone-a");
    const wrong = await req(`/api/webhooks/meta/${key}`, { host: "127.0.0.1", method: "POST", headers: headers(sign(own, process.env.E2E_META_APP_SECRET_LEGACY ?? "x")), body: own });
    expect(wrong.status).toBe(401);
    const none = await req(`/api/webhooks/meta/${key}`, { host: "127.0.0.1", method: "POST", headers: headers(), body: own });
    expect(none.status).toBe(401);
    const unknown = await req(`/api/webhooks/meta/${"0".repeat(48)}`, { host: "127.0.0.1", method: "POST", headers: headers(sign(own, secret)), body: own });
    expect(unknown.status).toBe(404);
    expect(await dbFingerprint(TABLES)).toEqual(before);
  });

  it("webhook por clave GET: verify token de A → 200 con el challenge; otro token → 403", async () => {
    const db = await getDb();
    let key = "";
    try {
      key = (await db.query("select webhook_key from public.tenant_integrations where tenant_id = $1 and provider = 'meta'", [TENANTS.A.id])).rows[0].webhook_key;
    } finally {
      await db.end();
    }
    const token = process.env.E2E_META_VERIFY_TOKEN_A ?? "";
    const ok = await req(`/api/webhooks/meta/${key}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=CHAL123`, { host: "127.0.0.1" });
    expect(ok.status).toBe(200);
    expect(ok.body).toBe("CHAL123");
    const bad = await req(`/api/webhooks/meta/${key}?hub.mode=subscribe&hub.verify_token=mal&hub.challenge=CHAL123`, { host: "127.0.0.1" });
    expect(bad.status).toBe(403);
    expect(bad.body).not.toContain("CHAL123");
  });

  it("cuña legada: firma del secreto guardado de TGG → 200 (cuenta ajena descartada); la de A → 401", async () => {
    const legacy = process.env.E2E_META_APP_SECRET_LEGACY ?? "";
    const foreign = waBody("e2e-phone-de-otra-ong");
    const before = await dbFingerprint(TABLES);
    const hdr = (sig: string) => ({ "Content-Type": "application/json", "X-Hub-Signature-256": sig });
    const ok = await req("/api/webhooks/meta", { host: "127.0.0.1", method: "POST", headers: hdr(sign(foreign, legacy)), body: foreign });
    expect(ok.status).toBe(200);
    const bad = await req("/api/webhooks/meta", { host: "127.0.0.1", method: "POST", headers: hdr(sign(foreign, process.env.E2E_META_APP_SECRET_A ?? "x")), body: foreign });
    expect(bad.status).toBe(401);
    expect(await dbFingerprint(TABLES)).toEqual(before);
  });
});
