// Rotación de la clave de cifrado (KEK) de las credenciales de integraciones: re-cifra con la versión actual
// (INTEGRATIONS_KEK_CURRENT, o la mayor INTEGRATIONS_KEK_<n>) las filas de tenant_integrations que quedaron en una
// versión menor. Las versiones viejas tienen que seguir definidas en el entorno del script hasta terminar.
//
// Uso:
//   pnpm exec tsx --conditions=react-server scripts/rotate-integrations-kek.ts [--yes | --yes-hosted --i-have-a-backup --target-host <host>]
//
// Sin banderas es un SIMULACRO: descifra y re-cifra en memoria (detecta filas ilegibles) e informa cuántas rotaría;
// no escribe. --yes escribe solo contra local; --yes-hosted exige también --i-have-a-backup y --target-host <host>
// (el host que el script imprime). Credenciales de
// Supabase: igual que migrate-tgg-integration.ts. La salida lleva solo conteos e ids de ONG: nunca secretos.
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { confirmHost, parseRunMode, rotateKek, type RotationRow, type RotationStore } from "../src/lib/integrations/cutover";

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
    mode = parseRunMode(process.argv.slice(2), url);
    if (mode.kind === "hosted") confirmHost(process.argv.slice(2), url);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const store: RotationStore = {
    async listOlderThan(version) {
      const { data, error } = await db
        .from("tenant_integrations")
        .select("tenant_id, provider, secrets_encrypted, key_version")
        .not("secrets_encrypted", "is", null)
        .not("key_version", "is", null)
        .lt("key_version", version);
      if (error) throw new Error(`paso lectura: no se pudo leer tenant_integrations (código ${error.code ?? "?"}).`);
      return (data ?? []) as unknown as RotationRow[];
    },
    async update(row, secretsEncrypted, version) {
      const { data, error } = await db
        .from("tenant_integrations")
        .update({ secrets_encrypted: secretsEncrypted, key_version: version })
        .eq("tenant_id", row.tenant_id)
        .eq("provider", row.provider)
        .eq("key_version", row.key_version) // solo si nadie la tocó mientras tanto
        .select("tenant_id");
      if (error) throw new Error(`paso escritura: error de base (código ${error.code ?? "?"}).`);
      return (data ?? []).length === 1;
    },
  };

  const r = await rotateKek(store, { apply: mode.kind !== "dry" });
  console.log(`Destino: ${new URL(url).host}. Modo: ${mode.kind === "dry" ? "SIMULACRO (no escribe)" : mode.kind}.`);
  console.log(`Versión actual de la clave: ${r.current}. Filas en versión menor: ${r.pending}. Re-cifradas: ${r.rotated}. Con error: ${r.failed} (conflicto de versión: ${r.conflicts}, error de base: ${r.dbErrors}).`);
  if (mode.kind === "dry" && r.pending > 0) console.log("Simulacro: no se escribió nada. Para aplicar: --yes (local) o --yes-hosted --i-have-a-backup.");
  if (r.failed > 0) {
    console.error("Hay filas que no se pudieron re-cifrar (clave vieja ausente o credenciales ilegibles). Revisá docs/runbooks/integraciones-meta.md.");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("Error inesperado:", (e as Error).name, (e as Error).message.slice(0, 120));
  process.exit(1);
});
