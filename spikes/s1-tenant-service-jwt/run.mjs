// SPIKE S1 (descartable): ¿PostgREST aplica un JWT firmado por el servidor con role=tenant_service
// y un claim tenant_id contra una política restrictiva? Uso: node spikes/s1-tenant-service-jwt/run.mjs
import { execSync } from "node:child_process";
import { createHmac } from "node:crypto";
import pg from "pg";

const env = Object.fromEntries(
  execSync("pnpm exec supabase status -o env 2>/dev/null").toString().split("\n")
    .map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (claims, secret) => {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ exp: Math.floor(Date.now() / 1000) + 60, ...claims });
  return `${head}.${body}.${createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url")}`;
};
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

const db = new pg.Client({ connectionString: env.DB_URL });
await db.connect();
await db.query(`
  do $$ begin if not exists (select 1 from pg_roles where rolname='tenant_service') then create role tenant_service nologin noinherit; end if; end $$;
  grant tenant_service to authenticator;
  drop table if exists public.spike_t;
  create table public.spike_t (id uuid default gen_random_uuid() primary key, tenant_id uuid not null, v text);
  alter table public.spike_t enable row level security; alter table public.spike_t force row level security;
  create policy tenant_isolation on public.spike_t as restrictive for all to tenant_service
    using (tenant_id = ((current_setting('request.jwt.claims', true))::jsonb ->> 'tenant_id')::uuid)
    with check (tenant_id = ((current_setting('request.jwt.claims', true))::jsonb ->> 'tenant_id')::uuid);
  create policy allow_all on public.spike_t for all to tenant_service using (true) with check (true);
  grant usage on schema public to tenant_service; grant select, insert, update, delete on public.spike_t to tenant_service;
  insert into public.spike_t (tenant_id, v) values ('${A}','de-A'), ('${B}','de-B');
  notify pgrst, 'reload schema';`);
await new Promise((r) => setTimeout(r, 2500));

const call = async (label, token, method = "GET", body, query = "select=v,tenant_id") => {
  const res = await fetch(`${env.REST_URL}/spike_t?${query}`, {
    method, headers: { apikey: env.ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined,
  });
  console.log(label.padEnd(44), res.status, (await res.text()).slice(0, 140));
};
try {
  await call("A lee (legacy HS256 JWT_SECRET)", sign({ role: "tenant_service", tenant_id: A }, env.JWT_SECRET));
  await call("B lee", sign({ role: "tenant_service", tenant_id: B }, env.JWT_SECRET));
  await call("sin tenant_id en el token", sign({ role: "tenant_service" }, env.JWT_SECRET));
  await call("A intenta insertar fila de B", sign({ role: "tenant_service", tenant_id: A }, env.JWT_SECRET), "POST", { tenant_id: B, v: "intruso" });
  const tA = sign({ role: "tenant_service", tenant_id: A }, env.JWT_SECRET);
  await call("A intenta ACTUALIZAR la fila de B", tA, "PATCH", { v: "hackeada" }, "v=eq.de-B&select=v");
  await call("A intenta BORRAR la fila de B", tA, "DELETE", undefined, "v=eq.de-B&select=v");
  await call("B sigue viendo su fila intacta", sign({ role: "tenant_service", tenant_id: B }, env.JWT_SECRET));
  await call("token firmado con otro secreto", sign({ role: "tenant_service", tenant_id: A }, "otro-secreto-cualquiera-de-32-caracteres!!"));
} finally {
  await db.query("drop table if exists public.spike_t; revoke usage on schema public from tenant_service; revoke tenant_service from authenticator; drop role if exists tenant_service;");
  await db.end();
}
