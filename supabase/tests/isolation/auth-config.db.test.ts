import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, test } from "vitest";
import { localEnv } from "./rest";

// Task 10 de la Fase 2: signup público desactivado (todas las cuentas las crea el servidor con service_role)
// y MFA TOTP habilitado. Config en supabase/config.jsonc.

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const PASS = "Iso-AuthCfg-Pass-2030!";
const uniq = () => randomBytes(6).toString("hex");

describe("config de Auth", () => {
  test("signup público responde 4xx y no crea el usuario", async () => {
    const env = localEnv();
    const email = `signup-${uniq()}@iso.test`;
    const res = await fetch(`${env.API_URL}/auth/v1/signup`, {
      method: "POST",
      headers: { apikey: env.ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: PASS }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, opts);
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    expect(data.users.some((u) => u.email === email)).toBe(false);
  });

  test("admin.createUser por service_role sigue funcionando y TOTP enroll anda", async () => {
    const env = localEnv();
    const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, opts);
    const email = `authcfg-${uniq()}@iso.test`;
    const { data: created, error } = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true });
    expect(error).toBeNull();
    try {
      const user = createClient(env.API_URL, env.ANON_KEY, opts);
      const { error: signErr } = await user.auth.signInWithPassword({ email, password: PASS });
      expect(signErr).toBeNull();
      const { data, error: enrollErr } = await user.auth.mfa.enroll({ factorType: "totp" });
      expect(enrollErr).toBeNull();
      expect(data?.id).toBeTruthy();
      expect(data?.totp.qr_code).toBeTruthy();
    } finally {
      await admin.auth.admin.deleteUser(created.user!.id);
    }
  });
});
