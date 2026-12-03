// SPIKE S2 (descartable): ¿el JWT de un usuario ya trae app_metadata.tenant_id (solo escribible con
// service_role) sin necesidad de Custom Access Token Hook? ¿Puede el usuario alterarlo?
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  execSync("pnpm exec supabase status -o env 2>/dev/null").toString().split("\n")
    .map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const API = env.API_URL;
const admin = createClient(API, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const decode = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
const email = `spike-${Date.now()}@ejemplo.invalid`;
const TENANT = "11111111-1111-1111-1111-111111111111";
let userId;
try {
  const { data, error } = await admin.auth.admin.createUser({ email, password: "Spike-12345!", email_confirm: true, app_metadata: { tenant_id: TENANT }, user_metadata: { tenant_id: "EVIL" } });
  if (error) throw error;
  userId = data.user.id;
  const user = createClient(API, env.ANON_KEY, { auth: { persistSession: false } });
  const { data: s, error: e2 } = await user.auth.signInWithPassword({ email, password: "Spike-12345!" });
  if (e2) throw e2;
  const c1 = decode(s.session.access_token);
  console.log("claims del token:", JSON.stringify({ role: c1.role, app_metadata: c1.app_metadata, user_metadata: c1.user_metadata, alg: JSON.parse(Buffer.from(s.session.access_token.split(".")[0], "base64url")).alg }));
  // El usuario intenta pisar su tenant desde el cliente.
  const r = await user.auth.updateUser({ data: { tenant_id: "OTRA" } });
  console.log("updateUser(data) ->", r.error ? r.error.message : "ok (solo user_metadata)");
  const r2 = await fetch(`${API}/auth/v1/user`, { method: "PUT", headers: { apikey: env.ANON_KEY, Authorization: `Bearer ${s.session.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ app_metadata: { tenant_id: "OTRA" } }) });
  const { data: s2 } = await user.auth.refreshSession();
  console.log("PUT app_metadata como usuario ->", r2.status, "| tras refrescar, app_metadata:", JSON.stringify(decode(s2.session.access_token).app_metadata));
} finally {
  if (userId) await admin.auth.admin.deleteUser(userId);
}
