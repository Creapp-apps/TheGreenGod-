// Backfill: crea el ingreso de caja de los pedidos que se cobraron antes del módulo contable.
// Por defecto es un SIMULACRO (no escribe): imprime cuántos movimientos crearía y por cuánta plata.
//
// Uso:
//   pnpm exec tsx scripts/backfill-pedidos-caja.ts --tenant <uuid> --account <uuid> --user <uuid>
//   pnpm exec tsx scripts/backfill-pedidos-caja.ts --tenant <uuid> --account <uuid> --user <uuid> --apply --confirm-host <host>
//
// --account: caja donde se asume que entró lo cobrado. --user: perfil que figura como quien lo registró.
// --apply contra una base remota exige --confirm-host con el host que el script imprime. Credenciales de Supabase:
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o un Supabase local: pnpm db:start). Idempotente: no repite pedidos ya cargados.
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { planBackfill, type BackfillOrder } from "../src/lib/finanzas/backfill";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function localStatus(): Record<string, string> {
  try {
    const out = execSync("pnpm exec supabase status -o env 2>/dev/null", { encoding: "utf8" });
    return Object.fromEntries(out.split("\n").map((l) => l.match(/^(\w+)="?(.*?)"?$/)).filter((m): m is RegExpMatchArray => m !== null).map((m) => [m[1], m[2]]));
  } catch {
    return {};
  }
}

async function main() {
  const tenant = arg("tenant");
  const account = arg("account");
  const user = arg("user");
  if (!tenant || !account || !user) throw new Error("Faltan --tenant, --account y --user.");
  let url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const st = localStatus();
    url ??= st.API_URL;
    key ??= st.SERVICE_ROLE_KEY;
  }
  if (!url || !key) throw new Error("Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.");
  const host = new URL(url).host;
  const apply = process.argv.includes("--apply");
  const local = /^(127\.0\.0\.1|localhost)/.test(host);
  console.log(`Base: ${host} · ${apply ? "ESCRIBE" : "simulacro (no escribe)"}`);
  if (apply && !local && arg("confirm-host") !== host) throw new Error(`Para escribir en ${host} pasá --confirm-host ${host}.`);

  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: orders, error } = await db.from("patient_orders").select("id,order_number,member_id,status,total,delivery,proof_file,submitted_at,member:members(first_name,last_name,province)").eq("tenant_id", tenant);
  if (error) throw error;
  const { data: existing } = await db.from("finance_movements").select("source_id").eq("tenant_id", tenant).eq("source_type", "pedido");
  const already = new Set(((existing ?? []) as { source_id: string }[]).map((r) => r.source_id));

  let { data: cat } = await db.from("finance_categories").select("id,accounting_account_id").eq("tenant_id", tenant).eq("kind", "ingreso").eq("name", "Pedidos (dispensa)").maybeSingle();
  if (!cat && apply) {
    const ins = await db.from("finance_categories").insert({ tenant_id: tenant, name: "Pedidos (dispensa)", kind: "ingreso", system: true }).select("id,accounting_account_id").single();
    cat = ins.data;
  }

  const rows = planBackfill(
    ((orders ?? []) as unknown as (Omit<BackfillOrder, "member_name" | "province"> & { member: { first_name: string; last_name: string; province: string | null } | null })[]).map((o) => ({ ...o, member_name: o.member ? `${o.member.first_name} ${o.member.last_name}`.trim() : "", province: o.member?.province ?? null })),
    already,
    { accountId: account, categoryId: cat?.id ?? "(se crea al aplicar)", accountingAccountId: cat?.accounting_account_id ?? null, userId: user },
  );
  const total = rows.reduce((s, r) => s + r.amount, 0);
  console.log(`Pedidos a cargar: ${rows.length} · total $${total.toLocaleString("es-AR")}`);
  if (!apply || rows.length === 0) return;
  const { error: insErr } = await db.from("finance_movements").insert(rows.map((r) => ({ ...r, tenant_id: tenant })));
  if (insErr) throw insErr;
  console.log("Listo.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
