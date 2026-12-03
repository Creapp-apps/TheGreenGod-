"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { financeErrorMessage, isIsoDate, isUnit, parseAmount, parseQuantity } from "@/lib/finanzas/rules";
import { DEFAULT_TENANT_ID, isTenantPath, tenantPath } from "@/lib/tenant/constants";

// Tablas de finanzas sin tipos generados todavía: cliente sin tipos. Solo admin (y RLS).
async function db(): Promise<{ supabase: SupabaseClient; userId: string }> {
  const me = await requirePermission("finanzas");
  return { supabase: (await createServerClient()) as unknown as SupabaseClient, userId: me.id };
}

type Result = { ok: boolean; error?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECEIPT_BUCKET = "finance-receipts";
const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
const RECEIPT_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export type SupplyRow = { id: string; name: string; unit: string; stock_min: number; active: boolean; stock: number; low: boolean };
export type SupplierRow = { id: string; name: string; contact: string | null };

export async function listSupplies(): Promise<SupplyRow[]> {
  const { supabase } = await db();
  const { data, error } = await supabase.from("supply_stock").select("id,name,unit,stock_min,active,stock,low").order("name");
  if (error) console.error("[finanzas] listSupplies falló");
  return ((data ?? []) as (Omit<SupplyRow, "stock_min" | "stock"> & { stock_min: string | number; stock: string | number })[]).map((r) => ({
    ...r,
    stock_min: Number(r.stock_min),
    stock: Number(r.stock),
  }));
}

export async function listSuppliers(): Promise<SupplierRow[]> {
  const { supabase } = await db();
  const { data } = await supabase.from("suppliers").select("id,name,contact").eq("active", true).order("name");
  return (data ?? []) as SupplierRow[];
}

export async function createSupply(input: { name: string; unit: string; stock_min: string }): Promise<Result> {
  const { supabase } = await db();
  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, error: "Poné un nombre." };
  if (!isUnit(input.unit)) return { ok: false, error: "Elegí una unidad." };
  const min = input.stock_min.trim() === "" ? 0 : parseQuantity(input.stock_min);
  if (min === null) return { ok: false, error: "El stock mínimo no es válido." };
  const { error } = await supabase.from("supplies").insert({ name, unit: input.unit, stock_min: min });
  if (error) return { ok: false, error: financeErrorMessage(error) };
  revalidatePath("/admin/finanzas/insumos");
  return { ok: true };
}

export async function updateSupplyMin(id: string, stockMin: string): Promise<Result> {
  const { supabase } = await db();
  if (!UUID.test(id)) return { ok: false, error: "Insumo inválido." };
  const min = stockMin.trim() === "" ? 0 : parseQuantity(stockMin);
  if (min === null) return { ok: false, error: "El stock mínimo no es válido." };
  const { error } = await supabase.from("supplies").update({ stock_min: min }).eq("id", id);
  if (error) return { ok: false, error: financeErrorMessage(error) };
  revalidatePath("/admin/finanzas/insumos");
  return { ok: true };
}

export async function setSupplyActive(id: string, active: boolean): Promise<Result> {
  const { supabase } = await db();
  if (!UUID.test(id)) return { ok: false, error: "Insumo inválido." };
  const { error } = await supabase.from("supplies").update({ active }).eq("id", id);
  if (error) return { ok: false, error: financeErrorMessage(error) };
  revalidatePath("/admin/finanzas/insumos");
  return { ok: true };
}

export type StockInput = { supply_id: string; reason: "consumo" | "ajuste"; direction?: "sumar" | "restar"; quantity: string; note?: string; occurred_on: string };

/** Consumo (resta) o ajuste manual (suma o resta). Un consumo no puede dejar el stock negativo. */
export async function adjustStock(input: StockInput): Promise<Result> {
  const { supabase, userId } = await db();
  if (!UUID.test(input.supply_id)) return { ok: false, error: "Insumo inválido." };
  const qty = parseQuantity(input.quantity);
  if (qty === null) return { ok: false, error: "Ingresá una cantidad mayor a cero." };
  if (!isIsoDate(input.occurred_on)) return { ok: false, error: "Elegí una fecha." };
  if (input.reason !== "consumo" && input.reason !== "ajuste") return { ok: false, error: "Motivo inválido." };

  const signed = input.reason === "consumo" || input.direction === "restar" ? -qty : qty;
  if (signed < 0) {
    const { data } = await supabase.from("supply_stock").select("stock").eq("id", input.supply_id).maybeSingle();
    if (!data) return { ok: false, error: "Insumo inexistente." };
    if (Number(data.stock) + signed < 0) return { ok: false, error: "No hay stock suficiente para descontar esa cantidad." };
  }
  if (input.reason === "ajuste" && !input.note?.trim()) return { ok: false, error: "Contá el motivo del ajuste." };

  const { error } = await supabase.from("stock_movements").insert({
    supply_id: input.supply_id,
    quantity: signed,
    reason: input.reason,
    note: input.note?.trim().slice(0, 300) || null,
    occurred_on: input.occurred_on,
    created_by: userId,
  });
  if (error) {
    console.error("[finanzas] adjustStock falló", error.code);
    return { ok: false, error: financeErrorMessage(error) };
  }
  revalidatePath("/admin/finanzas/insumos");
  return { ok: true };
}

export async function createSupplier(input: { name: string; contact?: string }): Promise<Result & { id?: string }> {
  const { supabase } = await db();
  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, error: "Poné un nombre." };
  const { data, error } = await supabase.from("suppliers").insert({ name, contact: input.contact?.trim().slice(0, 120) || null }).select("id").single();
  if (error) return { ok: false, error: financeErrorMessage(error) };
  revalidatePath("/admin/finanzas/compras");
  return { ok: true, id: (data as { id: string }).id };
}

// ── Compras ──────────────────────────────────────────────────────────────────
export type PurchaseRow = {
  id: string;
  purchased_on: string;
  total: number;
  notes: string | null;
  supplier: string | null;
  account: string;
  has_receipt: boolean;
  items: { supply: string; unit: string; quantity: number; unit_price: number }[];
};

export async function listPurchases(): Promise<PurchaseRow[]> {
  const { supabase } = await db();
  const { data, error } = await supabase
    .from("purchases")
    .select("id,purchased_on,total,notes,receipt_path,supplier:suppliers(name),account:finance_accounts(name),items:purchase_items(quantity,unit_price,supply:supplies(name,unit))")
    .order("purchased_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) console.error("[finanzas] listPurchases falló");
  type R = {
    id: string; purchased_on: string; total: string | number; notes: string | null; receipt_path: string | null;
    supplier: { name: string } | { name: string }[] | null; account: { name: string } | { name: string }[] | null;
    items: { quantity: string | number; unit_price: string | number; supply: { name: string; unit: string } | { name: string; unit: string }[] | null }[];
  };
  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
  return ((data ?? []) as R[]).map((r) => ({
    id: r.id,
    purchased_on: r.purchased_on,
    total: Number(r.total),
    notes: r.notes,
    supplier: one(r.supplier)?.name ?? null,
    account: one(r.account)?.name ?? "—",
    has_receipt: Boolean(r.receipt_path),
    items: (r.items ?? []).map((i) => {
      const s = one(i.supply);
      return { supply: s?.name ?? "—", unit: s?.unit ?? "", quantity: Number(i.quantity), unit_price: Number(i.unit_price) };
    }),
  }));
}

/** URL firmada (5 min) del comprobante. Solo admin; el bucket es privado. */
export async function getReceiptUrl(purchaseId: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  const { supabase } = await db();
  if (!UUID.test(purchaseId)) return { ok: false, error: "Compra inválida." };
  const { data } = await supabase.from("purchases").select("receipt_path").eq("id", purchaseId).maybeSingle();
  const path = (data as { receipt_path: string | null } | null)?.receipt_path;
  if (!path) return { ok: false, error: "Esta compra no tiene comprobante." };
  // service_role saltea las políticas de storage: solo se firma una ruta de la carpeta de la ONG.
  if (!isTenantPath(DEFAULT_TENANT_ID, path)) return { ok: false, error: "No se pudo abrir el comprobante." };
  const { data: signed, error } = await createAdminClient().storage.from(RECEIPT_BUCKET).createSignedUrl(path, 300);
  if (error || !signed) return { ok: false, error: "No se pudo abrir el comprobante." };
  return { ok: true, url: signed.signedUrl };
}

/**
 * Alta de compra. FormData: supplier_id?, account_id, purchased_on, notes?, items (JSON),
 * receipt? (PDF/JPG/PNG/WebP, hasta 8 MB). Si falla el guardado, se borra el comprobante subido.
 */
export async function createPurchase(form: FormData): Promise<Result> {
  const { supabase } = await db();
  const supplier = String(form.get("supplier_id") ?? "");
  const account = String(form.get("account_id") ?? "");
  const date = String(form.get("purchased_on") ?? "");
  const notes = String(form.get("notes") ?? "").trim().slice(0, 300);
  if (supplier && !UUID.test(supplier)) return { ok: false, error: "Proveedor inválido." };
  if (!UUID.test(account)) return { ok: false, error: "Elegí de qué caja salió la plata." };
  if (!isIsoDate(date)) return { ok: false, error: "Elegí la fecha." };

  let raw: unknown;
  try { raw = JSON.parse(String(form.get("items") ?? "[]")); } catch { raw = null; }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) return { ok: false, error: "Agregá al menos un insumo." };
  const items: { supply_id: string; quantity: number; unit_price: number }[] = [];
  for (const it of raw as { supply_id?: string; quantity?: string; unit_price?: string }[]) {
    const quantity = parseQuantity(it.quantity);
    const unit_price = parseAmount(it.unit_price);
    if (!it.supply_id || !UUID.test(it.supply_id) || quantity === null || unit_price === null) {
      return { ok: false, error: "Revisá los insumos: cada uno necesita cantidad y precio mayores a cero." };
    }
    items.push({ supply_id: it.supply_id, quantity, unit_price });
  }

  let receiptPath: string | null = null;
  const file = form.get("receipt");
  if (file instanceof File && file.size > 0) {
    const ext = RECEIPT_TYPES[file.type];
    if (!ext) return { ok: false, error: "El comprobante debe ser PDF, JPG, PNG o WebP." };
    if (file.size > MAX_RECEIPT_BYTES) return { ok: false, error: "El comprobante pesa más de 8 MB." };
    // Carpeta de la ONG (migración 0031); receipt_path guarda la ruta completa.
    receiptPath = tenantPath(DEFAULT_TENANT_ID, `${date.slice(0, 7)}/${crypto.randomUUID()}.${ext}`);
    const up = await createAdminClient().storage.from(RECEIPT_BUCKET).upload(receiptPath, file, { contentType: file.type, upsert: false });
    if (up.error) {
      console.error("[finanzas] subida de comprobante falló");
      return { ok: false, error: "No se pudo subir el comprobante." };
    }
  }

  const { error } = await supabase.rpc("finance_register_purchase", {
    p_supplier: supplier || null,
    p_account: account,
    p_purchased_on: date,
    p_notes: notes,
    p_items: items,
    p_receipt_path: receiptPath,
  });
  if (error) {
    console.error("[finanzas] createPurchase falló", error.code);
    if (receiptPath) await createAdminClient().storage.from(RECEIPT_BUCKET).remove([receiptPath]);
    return { ok: false, error: financeErrorMessage(error) };
  }
  revalidatePath("/admin/finanzas", "layout");
  return { ok: true };
}
