"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { ensureCategory } from "@/lib/finanzas/ledger-db";
import { suggestMatches, type Suggestion } from "@/lib/finanzas/reconcile";
import { parseStatement, type StatementKind } from "@/lib/finanzas/statements";

// Importación de extractos y conciliación contra la caja. Solo Presidente y Tesorería (permiso `finanzas`).
const PAGE = "/admin/contable/conciliacion";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CSV_BYTES = 2 * 1024 * 1024;
const MAX_LINES = 5000;
const cents = (n: number) => Math.round(n * 100);

export type Result = { ok: boolean; error?: string };
export type PendingLine = { id: string; occurredOn: string; description: string; amount: number; reference: string | null };
export type PendingMovement = { id: string; occurredOn: string; description: string | null; signedAmount: number };

export async function importStatement(accountId: string, kind: StatementKind, filename: string, csv: string): Promise<Result & { nuevas?: number; repetidas?: number; errores?: number }> {
  const me = await requirePermission("finanzas");
  const db = getTenantDb(me.tenantId);
  if (!UUID.test(accountId) || (kind !== "bbva" && kind !== "mercadopago")) return { ok: false, error: "Elegí la caja y el tipo de extracto." };
  if (typeof csv !== "string" || csv.length === 0) return { ok: false, error: "El archivo está vacío." };
  if (csv.length > MAX_CSV_BYTES) return { ok: false, error: "El archivo es demasiado grande (máximo 2 MB)." };
  const { data: acc } = await db.from("finance_accounts").select("id,kind").eq("id", accountId).maybeSingle();
  if (!acc) return { ok: false, error: "No encontramos esa caja." };
  if ((acc as { kind: string }).kind === "efectivo") return { ok: false, error: "Los extractos se importan en cajas de banco o MercadoPago." };

  const { lines, errors } = parseStatement(kind, csv);
  if (lines.length === 0) return { ok: false, error: errors[0]?.reason ?? "No encontramos movimientos en el archivo." };
  if (lines.length > MAX_LINES) return { ok: false, error: `El archivo tiene más de ${MAX_LINES} movimientos: dividilo por períodos.` };

  // Hashes ya cargados, consultados por tandas (sin traer toda la tabla: PostgREST corta en 1000 filas).
  const known = new Set<string>();
  for (let i = 0; i < lines.length; i += 300) {
    const { data: have } = await db.from("statement_lines").select("line_hash").eq("account_id", accountId).in("line_hash", lines.slice(i, i + 300).map((l) => l.lineHash));
    for (const r of (have ?? []) as unknown as { line_hash: string }[]) known.add(r.line_hash);
  }
  const fresh = lines.filter((l) => !known.has(l.lineHash));
  let saved = 0;
  if (fresh.length > 0) {
    const { data: imp, error: impErr } = await db.from("statement_imports").insert({ account_id: accountId, filename: String(filename ?? "").slice(0, 160) || "extracto.csv", imported_by: me.id } as never).select("id");
    const importId = (imp as { id: string }[] | null)?.[0]?.id;
    if (impErr || !importId) return { ok: false, error: "No se pudo guardar la importación." };
    const toRow = (l: (typeof fresh)[number]) => ({ import_id: importId, account_id: accountId, occurred_on: l.occurredOn, description: l.description, amount: l.amount, reference: l.reference, line_hash: l.lineHash });
    for (let i = 0; i < fresh.length; i += 500) {
      const part = fresh.slice(i, i + 500);
      const { error } = await db.from("statement_lines").insert(part.map(toRow) as never);
      if (!error) {
        saved += part.length;
      } else if (error.code === "23505") {
        // Otra importación simultánea cargó alguna: se guardan una por una las que faltan (una repetida no tira la tanda).
        for (const l of part) {
          const { error: e1 } = await db.from("statement_lines").insert(toRow(l) as never);
          if (!e1) saved++;
          else if (e1.code !== "23505") return { ok: false, error: "No se pudieron guardar los movimientos del extracto." };
        }
      } else return { ok: false, error: "No se pudieron guardar los movimientos del extracto." };
    }
  }
  revalidatePath(PAGE);
  return { ok: true, nuevas: saved, repetidas: lines.length - saved, errores: errors.length };
}

/** Ids ya conciliados, consultados por tandas para no armar URLs enormes. */
async function reconciledSet(db: ReturnType<typeof getTenantDb>, col: "line_id" | "movement_id", ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await db.from("reconciliations").select(col).in(col, ids.slice(i, i + 300));
    for (const r of (data ?? []) as unknown as Record<string, string>[]) out.add(r[col]);
  }
  return out;
}

/** Líneas del extracto sin conciliar, movimientos de la caja sin conciliar y los pares sugeridos. */
export async function getConciliacion(accountId: string): Promise<{ lines: PendingLine[]; movements: PendingMovement[]; suggestions: Suggestion[] }> {
  const me = await requirePermission("finanzas");
  if (!UUID.test(accountId)) return { lines: [], movements: [], suggestions: [] };
  const db = getTenantDb(me.tenantId);
  const [{ data: ls }, { data: ms }] = await Promise.all([
    db.from("statement_lines").select("id,occurred_on,description,amount,reference").eq("account_id", accountId).order("occurred_on", { ascending: false }).limit(2000),
    db.from("finance_movements").select("id,occurred_on,description,amount,kind").eq("account_id", accountId).order("occurred_on", { ascending: false }).limit(2000),
  ]);
  const allLines = (ls ?? []) as unknown as { id: string; occurred_on: string; description: string; amount: number | string; reference: string | null }[];
  const allMovs = (ms ?? []) as unknown as { id: string; occurred_on: string; description: string | null; amount: number | string; kind: string }[];
  const doneL = await reconciledSet(db, "line_id", allLines.map((l) => l.id));
  const doneM = await reconciledSet(db, "movement_id", allMovs.map((m) => m.id));
  const lines: PendingLine[] = allLines.filter((l) => !doneL.has(l.id)).map((l) => ({ id: l.id, occurredOn: l.occurred_on, description: l.description, amount: Number(l.amount), reference: l.reference }));
  const movements: PendingMovement[] = allMovs.filter((m) => !doneM.has(m.id)).map((m) => ({ id: m.id, occurredOn: m.occurred_on, description: m.description, signedAmount: (m.kind === "egreso" ? -1 : 1) * Number(m.amount) }));
  return { lines, movements, suggestions: suggestMatches(lines.map((l) => ({ id: l.id, occurredOn: l.occurredOn, amount: l.amount })), movements) };
}

export async function reconcile(lineId: string, movementId: string): Promise<Result> {
  const me = await requirePermission("finanzas");
  if (!UUID.test(lineId) || !UUID.test(movementId)) return { ok: false, error: "Datos inválidos." };
  const db = getTenantDb(me.tenantId);
  const [{ data: l }, { data: m }] = await Promise.all([
    db.from("statement_lines").select("id,account_id,amount").eq("id", lineId).maybeSingle(),
    db.from("finance_movements").select("id,account_id,amount,kind").eq("id", movementId).maybeSingle(),
  ]);
  const line = l as { id: string; account_id: string; amount: number | string } | null;
  const mov = m as { id: string; account_id: string; amount: number | string; kind: string } | null;
  if (!line || !mov) return { ok: false, error: "No encontramos el movimiento o la línea." };
  if (line.account_id !== mov.account_id) return { ok: false, error: "Son de cajas distintas." };
  if (cents(Number(line.amount)) !== cents((mov.kind === "egreso" ? -1 : 1) * Number(mov.amount))) return { ok: false, error: "Los montos no coinciden (o uno es ingreso y el otro egreso)." };
  const { error } = await db.from("reconciliations").insert({ line_id: lineId, movement_id: movementId, reconciled_by: me.id } as never);
  if (error) return { ok: false, error: error.code === "23505" ? "Alguno de los dos ya está conciliado." : "No se pudo conciliar." };
  revalidatePath(PAGE);
  return { ok: true };
}

export async function unreconcile(lineId: string): Promise<Result> {
  const me = await requirePermission("finanzas");
  if (!UUID.test(lineId)) return { ok: false, error: "Datos inválidos." };
  const { error } = await getTenantDb(me.tenantId).from("reconciliations").delete().eq("line_id", lineId);
  if (error) return { ok: false, error: "No se pudo deshacer." };
  revalidatePath(PAGE);
  return { ok: true };
}

/** Línea de extracto sin movimiento (p. ej. una comisión del banco): crea el movimiento de caja y la concilia. */
export async function createMovementFromLine(lineId: string, categoryId: string): Promise<Result> {
  const me = await requirePermission("finanzas");
  if (!UUID.test(lineId)) return { ok: false, error: "Datos inválidos." };
  const db = getTenantDb(me.tenantId);
  const { data: l } = await db.from("statement_lines").select("id,account_id,occurred_on,description,amount").eq("id", lineId).maybeSingle();
  const line = l as { id: string; account_id: string; occurred_on: string; description: string; amount: number | string } | null;
  if (!line) return { ok: false, error: "No encontramos la línea." };
  const { data: done } = await db.from("reconciliations").select("movement_id").eq("line_id", lineId).maybeSingle();
  if (done) return { ok: false, error: "Esa línea ya está conciliada." };
  const kind = Number(line.amount) > 0 ? "ingreso" : "egreso";
  const { data: c } = await db.from("finance_categories").select("id,kind,active,accounting_account_id").eq("id", categoryId).maybeSingle();
  const cat = c as { id: string; kind: string; active: boolean; accounting_account_id: string | null } | null;
  if (!cat || cat.kind !== kind || !cat.active) return { ok: false, error: `La categoría tiene que ser de ${kind === "ingreso" ? "ingresos" : "egresos"}.` };
  const { data: acc } = await db.from("finance_accounts").select("channel").eq("id", line.account_id).maybeSingle();

  const { error } = await db.from("finance_movements").insert({
    account_id: line.account_id,
    kind,
    amount: Math.abs(Number(line.amount)),
    category_id: cat.id,
    occurred_on: line.occurred_on,
    description: (line.description || "Movimiento del extracto").slice(0, 300),
    created_by: me.id,
    source_type: "extracto",
    source_id: lineId,
    channel: (acc as { channel: string | null } | null)?.channel ?? null,
    accounting_account_id: cat.accounting_account_id,
  } as never);
  // 23505: el movimiento ya se había creado en un intento anterior; solo falta conciliarlo.
  if (error && error.code !== "23505") return { ok: false, error: "No se pudo crear el movimiento." };
  const { data: mv } = await db.from("finance_movements").select("id").eq("source_type", "extracto").eq("source_id", lineId).maybeSingle();
  const movementId = (mv as { id: string } | null)?.id;
  if (!movementId) return { ok: false, error: "No se pudo crear el movimiento." };
  const { error: rErr } = await db.from("reconciliations").insert({ line_id: lineId, movement_id: movementId, reconciled_by: me.id } as never);
  if (rErr && rErr.code !== "23505") return { ok: false, error: "El movimiento se creó pero no se pudo conciliar: probá de nuevo." };
  revalidatePath(PAGE);
  revalidatePath("/admin/finanzas");
  return { ok: true };
}
