// Cutover de la Fase 5: pasa las credenciales de Meta de TGG (variables de entorno) a tenant_integrations (cifradas).
//
// Uso (hay que correrlo con la condición react-server para que `server-only` no corte el script):
//   pnpm exec tsx --conditions=react-server scripts/migrate-tgg-integration.ts [--yes | --yes-hosted --i-have-a-backup --target-host <host>]
//
// Lee del entorno DEL SCRIPT: META_APP_SECRET, META_VERIFY_TOKEN, META_GRAPH_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
// IG_USER_ID, PAGE_ID, WHATSAPP_CHAT_NUMBER, más INTEGRATIONS_KEK_<n> / INTEGRATIONS_KEK_CURRENT y las de Supabase
// (SUPABASE_URL o NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY; si faltan, las toma del Supabase local).
// Sin banderas es un SIMULACRO: imprime qué escribiría (secretos con los últimos 4) y no toca nada.
//   --yes                          escribe, solo contra Supabase local.
//   --yes-hosted --i-have-a-backup --target-host <host>  escribe contra el hospedado (respaldo antes). El script imprime
//                                  el host destino y exige tipearlo igual en --target-host.
//   --force                        necesario si la ONG ya tiene credenciales guardadas (las pisa). Los ids públicos se combinan.
// La salida nunca incluye un secreto completo. Imprime la URL nueva del webhook para registrar en Meta.
// No importa `server-only` por su cuenta (como create-platform-admin.ts); los módulos de la app sí, por eso la condición.
import { execSync } from "node:child_process";
import { assessExisting, buildTggPlan, confirmHost, describePlan, mergePublicIdentifiers, parseRunMode, redact } from "../src/lib/integrations/cutover";
import { LEGACY_INTEGRATION_TENANT_ID } from "../src/lib/tenant/constants";

function localStatus(): Record<string, string> {
  try {
    const out = execSync("pnpm exec supabase status -o env 2>/dev/null", { encoding: "utf8" });
    return Object.fromEntries(
      out
        .split("\n")
        .map((l) => l.match(/^(\w+)="?(.*?)"?$/))
        .filter((m): m is RegExpMatchArray => m !== null)
        .map((m) => [m[1], m[2]]),
    );
  } catch {
    return {};
  }
}

async function main() {
  const args = process.argv.slice(2);
  let url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const st = localStatus();
    url ??= st.API_URL;
    key ??= st.SERVICE_ROLE_KEY;
  }
  if (!url || !key) {
    console.error("Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o un Supabase local corriendo: pnpm db:start).");
    process.exit(2);
  }

  let mode;
  try {
    mode = parseRunMode(args, url);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }

  if (mode.kind === "hosted") {
    try {
      confirmHost(args, url);
    } catch (e) {
      console.error((e as Error).message);
      process.exit(2);
    }
  }

  const plan = buildTggPlan(process.env);
  if (!plan.ok) {
    console.error(`Faltan variables en el entorno del script: ${plan.missing.join(", ")}.`);
    process.exit(2);
  }
  const secrets = Object.values(plan.secrets);
  const say = (s: string) => console.log(redact(s, secrets));

  say(`ONG: ${LEGACY_INTEGRATION_TENANT_ID} (TGG). Destino: ${new URL(url).host}. Modo: ${mode.kind === "dry" ? "SIMULACRO (no escribe)" : mode.kind}.`);
  say("Se guardaría la integración meta con:");
  describePlan(plan).forEach(say);

  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = key;
  const { getIntegration, saveIntegration } = await import("../src/lib/integrations/service");
  const { getTenantSiteBase } = await import("../src/lib/platform/tenants");

  let row: Awaited<ReturnType<typeof getIntegration>> = null;
  try {
    row = await getIntegration(LEGACY_INTEGRATION_TENANT_ID, "meta");
  } catch {
    if (mode.kind !== "dry") throw new Error("lectura");
    say("(No se pudo leer la integración actual; el simulacro sigue.)");
  }
  const existing = assessExisting(row, { force: args.includes("--force"), applying: mode.kind !== "dry" });
  existing.warnings.forEach(say);
  if (existing.abort) {
    console.error(existing.abort);
    process.exit(2);
  }
  if (mode.kind !== "dry") {
    row = await saveIntegration(LEGACY_INTEGRATION_TENANT_ID, "meta", {
      publicIdentifiers: mergePublicIdentifiers(row?.publicIdentifiers, plan.publicIdentifiers),
      secrets: plan.secrets,
    });
    say(`Listo: integración meta guardada (estado: ${row.status}).`);
  } else say("Simulacro: no se escribió nada. Para aplicar: --yes (local) o --yes-hosted --i-have-a-backup.");

  const base = (await getTenantSiteBase(LEGACY_INTEGRATION_TENANT_ID)) ?? "https://<host de la ONG>";
  say(`URL nueva del webhook para Meta: ${base}/api/webhooks/meta/${row?.webhookKey ?? "<se genera al guardar>"}`);
  say("Token de verificación para Meta: el mismo META_VERIFY_TOKEN que cargaste (no se imprime).");
}

main().catch((e) => {
  // Solo el nombre del error y el paso (sin mensaje: puede traer valores).
  console.error(`Error inesperado (${(e as Error).name}) en el paso: ${(e as Error).message === "lectura" ? "lectura de la integración" : "ejecución"}.`);
  process.exit(1);
});
