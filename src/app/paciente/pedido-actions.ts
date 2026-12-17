"use server";

import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { requirePatient } from "@/lib/paciente/session";
import { priceCartForPlan, formatMoney, formatOrderNumber, type CartError, type CartItem, type PricedLine } from "@/lib/paciente/orders";
import { consecutiveMonths, membresiaVigente, offeredPlans, planIncluye, type Plan } from "@/lib/paciente/plans";
import { loadPlans } from "@/lib/paciente/plans-store";
import { leerMembresia } from "@/lib/paciente/membresia";
import { checkProof } from "@/lib/turnos/proof-check";
import { buildProofFlag } from "@/lib/paciente/proof-flag";
import { cleanProofName, pdfHasActiveContent, PROOF_BUCKET, PROOF_MAX_BYTES, sniffProof } from "@/lib/turnos/payment-proof";
import { notifyPush } from "@/lib/push/send";
import { composeAddress, parseLegajo } from "@/lib/socios/legajo";

// Acciones del paciente con sesión. Todo se recalcula y se valida en el servidor; el paciente solo toca lo suyo.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PatientStrain = { id: string; name: string; type: string; description: string | null; effects: string[]; flavors: string[]; thc: string | null; cbd: string | null; images: string[]; /** El plan elegido no la incluye. */ bloqueada: boolean; /** Nombre del primer plan (con cuota) que sí la incluye; null si ninguno. */ bloqueadaPor: string | null };

const COLS = "id,name,type,description,effects,flavors,thc_pct,thc_pct_max,cbd_pct,cbd_pct_max,image_url,images";
const pct = (a: number | null, b: number | null) => (a == null ? null : b != null && b !== a ? `${a}%–${b}%` : `${a}%`);

export type PatientPlan = Plan & { /** Meses seguidos con plan pagado: cada uno gana un sello en la tarjeta. */ mesesSeguidos: number };

const PAID = ["pago_verificado", "preparado", "en_camino", "entregado"];

/** Meses seguidos con plan pagado (sellos de la tarjeta). */
async function mesesSeguidos(db: ReturnType<typeof getTenantDb>, memberId: string): Promise<number> {
  const { data: rows } = await db.from("patient_orders").select("submitted_at").eq("member_id", memberId).not("plan_slug", "is", null).in("status", PAID);
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit" });
  const months = ((rows ?? []) as { submitted_at: string | null }[]).flatMap((r) => (r.submitted_at ? [fmt.format(new Date(r.submitted_at))] : []));
  return consecutiveMonths(months, new Date());
}

/** Los planes que la ONG ofrece (con cuota), con la cuota de este mes para el paciente. Nunca hay precio por gramo. */
export async function planesPaciente(): Promise<PatientPlan[]> {
  const me = await requirePatient();
  const db = getTenantDb(me.tenantId);
  const meses = await mesesSeguidos(db, me.memberId);
  return offeredPlans(await loadPlans(db)).map((p) => ({ ...p, mesesSeguidos: meses }));
}

export type ElegirMembresiaResult = { ok: true } | { ok: false; error: "plan_no_disponible" | "ya_elegida" | "error" | "sesion" };

/** Primera elección de membresía del socio. Solo si todavía no tiene una vigente: cambiarla después no es cosa del portal. */
export async function elegirMembresia(planSlug: string): Promise<ElegirMembresiaResult> {
  let me;
  try {
    me = await requirePatient();
  } catch {
    return { ok: false, error: "sesion" };
  }
  try {
    const db = getTenantDb(me.tenantId);
    const plans = await loadPlans(db);
    const plan = offeredPlans(plans).find((p) => p.slug === planSlug);
    if (!plan) return { ok: false, error: "plan_no_disponible" };
    const actual = await leerMembresia(db, me.memberId);
    if (!actual.habilitada) return { ok: false, error: "error" };
    if (membresiaVigente(actual.slug, plans)) return { ok: false, error: "ya_elegida" };
    const { error } = await db.from("members").update({ membership_plan_slug: plan.slug }).eq("id", me.memberId);
    return error ? { ok: false, error: "error" } : { ok: true };
  } catch {
    return { ok: false, error: "error" };
  }
}

/** Genéticas publicadas y disponibles. Las que el plan elegido no incluye vienen marcadas (`bloqueada`). */
export async function catalogoPaciente(planSlug?: string): Promise<PatientStrain[]> {
  const me = await requirePatient();
  const db = getTenantDb(me.tenantId);
  const plans = await loadPlans(db);
  const plan = plans.find((p) => p.slug === planSlug);
  const query = (cols: string) => db.from("strains").select(cols).eq("published", true).eq("unavailable", false).order("sort_order").order("name");
  const { data } = await query(COLS);
  type Row = { id: string; name: string; type: string; description: string | null; effects: string[]; flavors: string[]; thc_pct: number | null; thc_pct_max: number | null; cbd_pct: number | null; cbd_pct_max: number | null; image_url: string | null; images: string[] };
  return ((data ?? []) as unknown as Row[]).map((s) => ({
    id: s.id, name: s.name, type: s.type, description: s.description, effects: s.effects ?? [], flavors: s.flavors ?? [],
    thc: pct(s.thc_pct, s.thc_pct_max), cbd: pct(s.cbd_pct, s.cbd_pct_max),
    images: (s.images?.length ? s.images : s.image_url ? [s.image_url] : []).slice(0, 3),
    bloqueada: !!plan && !planIncluye(plan, s.id),
    bloqueadaPor: plan && !planIncluye(plan, s.id) ? (offeredPlans(plans).find((p) => planIncluye(p, s.id))?.nombre ?? null) : null,
  }));
}

export type Delivery = "retiro" | "envio";
export type ShippingData = { name: string; dni: string; phone: string; email: string; address: string; complete: boolean };

/** Datos de contacto y domicilio del paciente de la sesión, para que los verifique antes de confirmar un envío. */
export async function datosDeEnvio(): Promise<ShippingData> {
  const me = await requirePatient();
  const { data } = await getTenantDb(me.tenantId)
    .from("members")
    .select("first_name,last_name,dni,address,province,legajo,contact:contacts(phone,email)")
    .eq("id", me.memberId)
    .maybeSingle();
  const m = data as unknown as { first_name: string; last_name: string; dni: string | null; address: string | null; province: string | null; legajo: unknown; contact: { phone: string | null; email: string | null } | null } | null;
  const l = parseLegajo(m?.legajo);
  const street = composeAddress(l) ?? m?.address ?? "";
  const address = [street, l.cp ? `CP ${l.cp}` : "", m?.province ?? ""].filter(Boolean).join(", ");
  const out = { name: `${m?.first_name ?? ""} ${m?.last_name ?? ""}`.trim(), dni: m?.dni ?? "", phone: m?.contact?.phone ?? "", email: m?.contact?.email ?? "", address };
  return { ...out, complete: !!out.address && !!(out.phone || out.email) };
}

export type CreateOrderResult =
  | { ok: true; orderId: string; number: string; total: number; lines: PricedLine[] }
  | { ok: false; error: CartError | "sesion" | "error" };

/** Crea el pedido (en borrador) desde el carrito. Un paciente tiene un solo borrador abierto: se reemplaza. */
export async function crearPedido(items: CartItem[], entrega: Delivery = "retiro", planSlug = ""): Promise<CreateOrderResult> {
  let me;
  try {
    me = await requirePatient();
  } catch {
    return { ok: false, error: "sesion" };
  }
  try {
    const db = getTenantDb(me.tenantId);
    const plan = offeredPlans(await loadPlans(db)).find((p) => p.slug === planSlug);
    if (!plan) return { ok: false, error: "plan_no_disponible" };
    const ids = [...new Set((Array.isArray(items) ? items : []).map((i) => i?.strainId).filter((x): x is string => typeof x === "string" && UUID.test(x)))];
    const q = (cols: string) => db.from("strains").select(cols).in("id", ids).eq("published", true).eq("unavailable", false);
    const strains = ids.length ? (await q("id,name")).data : [];
    const catalog = ((strains ?? []) as unknown as { id: string; name: string }[]).map((s) => ({ id: s.id, name: s.name }));
    const priced = priceCartForPlan(items, plan, catalog);
    if (!priced.ok) return { ok: false, error: priced.error };

    await db.from("patient_orders").delete().eq("member_id", me.memberId).eq("status", "borrador");
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: last } = await db.from("patient_orders").select("order_number").order("order_number", { ascending: false }).limit(1).maybeSingle();
      const n = ((last as { order_number: number } | null)?.order_number ?? 0) + 1;
      const base = { order_number: n, member_id: me.memberId, total: priced.total };
      const planCols = { plan_slug: plan.slug, plan_name: plan.nombre, plan_gramos: plan.gramos };
      // El envío guarda una copia del domicilio y contacto que el paciente verificó. Sin la columna (migración 0095 sin aplicar) se crea igual.
      const ship = entrega === "envio" ? await datosDeEnvio() : null;
      let { data: created, error } = await db.from("patient_orders").insert({ ...base, ...planCols, delivery: entrega, delivery_address: ship ? `${ship.name} · DNI ${ship.dni} · ${[ship.phone, ship.email].filter(Boolean).join(" · ")} · ${ship.address}` : null } as never).select("id").single();
      if (error && (error as { code?: string }).code !== "23505") ({ data: created, error } = await db.from("patient_orders").insert(base).select("id").single());
      if (error) {
        if ((error as { code?: string }).code === "23505") continue;
        return { ok: false, error: "error" };
      }
      const orderId = (created as { id: string }).id;
      const { error: ie } = await db.from("patient_order_items").insert(priced.lines.map((l) => ({ order_id: orderId, strain_id: l.strainId, strain_name: l.name, unit_price: l.unitPrice, quantity: l.quantity })));
      if (ie) {
        await db.from("patient_orders").delete().eq("id", orderId);
        return { ok: false, error: "error" };
      }
      return { ok: true, orderId, number: formatOrderNumber(n), total: priced.total, lines: priced.lines };
    }
    return { ok: false, error: "error" };
  } catch (e) {
    console.error("[paciente] crearPedido falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

export type PaymentInfo = { alias: string | null; cbu: string | null; titular: string | null };

export async function datosDePago(): Promise<PaymentInfo> {
  const me = await requirePatient();
  const { data } = await getTenantDb(me.tenantId).from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle();
  const o = parseOrg((data as { value?: unknown } | null)?.value);
  return { alias: o.pago_alias, cbu: o.pago_cbu, titular: o.pago_titular };
}

export type ProofResult = { ok: true; name: string } | { ok: false; error: "sesion" | "pedido" | "archivo_invalido" | "archivo_grande" | "tipo_no_permitido" | "error" };

/** FormData: file (PDF/JPG/PNG/WebP, hasta 4 MB: lo comprime el navegador). Adjunta el comprobante a un pedido propio sin finalizar. */
export async function adjuntarComprobante(orderId: string, form: FormData): Promise<ProofResult> {
  let me;
  try {
    me = await requirePatient();
  } catch {
    return { ok: false, error: "sesion" };
  }
  if (!UUID.test(orderId)) return { ok: false, error: "pedido" };
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "archivo_invalido" };
  if (file.size > PROOF_MAX_BYTES) return { ok: false, error: "archivo_grande" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffProof(bytes);
  if (!sniffed || (sniffed.mime === "application/pdf" && pdfHasActiveContent(bytes))) return { ok: false, error: "tipo_no_permitido" };
  try {
    const db = getTenantDb(me.tenantId);
    const { data: o } = await db.from("patient_orders").select("id,status,total").eq("id", orderId).eq("member_id", me.memberId).maybeSingle();
    if (!o || (o as { status: string }).status !== "borrador") return { ok: false, error: "pedido" };
    const stored = `${crypto.randomUUID()}.${sniffed.ext}`;
    const name = cleanProofName(file instanceof File ? file.name : "");
    await getTenantStorage(me.tenantId).upload(PROOF_BUCKET, `pedidos/${stored}`, new Blob([bytes as BlobPart], { type: sniffed.mime }), { contentType: sniffed.mime, upsert: false });
    // Marca informativa para administración (nunca bloquea): ¿es un comprobante a la cuenta de la ONG por el monto del pedido?
    let flag: import("@/types/database.types").Json | null = null;
    try {
      const { data: s } = await db.from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle();
      const org = parseOrg((s as { value?: unknown } | null)?.value);
      const verdict = await checkProof(bytes, sniffed.mime, { holder: org.pago_titular ?? "", cuit: null, bank: null, account_type: null, account_number: null, cbu: org.pago_cbu, alias: org.pago_alias, note: null });
      flag = { ...buildProofFlag(verdict, Number((o as { total: number }).total)) };
    } catch {
      flag = null;
    }
    let { error } = await db.from("patient_orders").update({ proof_file: stored, proof_name: name, proof_check: flag }).eq("id", orderId).eq("member_id", me.memberId);
    // Si la columna proof_check todavía no existe (migración 0092 sin aplicar), se guarda el comprobante igual.
    if (error) ({ error } = await db.from("patient_orders").update({ proof_file: stored, proof_name: name }).eq("id", orderId).eq("member_id", me.memberId));
    return error ? { ok: false, error: "error" } : { ok: true, name };
  } catch (e) {
    console.error("[paciente] adjuntarComprobante falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

/** Retiro en la sede: no lleva pago por adelantado. El pedido queda para que el equipo se comunique y coordine el retiro. */
export async function confirmarRetiro(orderId: string): Promise<FinalizeResult> {
  let me;
  try {
    me = await requirePatient();
  } catch {
    return { ok: false, error: "sesion" };
  }
  if (!UUID.test(orderId)) return { ok: false, error: "pedido" };
  try {
    const db = getTenantDb(me.tenantId);
    const { data: o } = await db.from("patient_orders").select("id,status,order_number,total,delivery").eq("id", orderId).eq("member_id", me.memberId).maybeSingle();
    const order = o as { id: string; status: string; order_number: number; total: number; delivery?: string } | null;
    if (!order || order.status !== "borrador" || (order.delivery ?? "retiro") !== "retiro") return { ok: false, error: "pedido" };
    const { data: done, error } = await db.from("patient_orders").update({ status: "pago_por_verificar", submitted_at: new Date().toISOString() }).eq("id", orderId).eq("status", "borrador").select("id");
    if (error || !done?.length) return { ok: false, error: "error" };
    const number = formatOrderNumber(order.order_number);
    await notifyPush(me.tenantId, "pedido", { title: "Pedido nuevo (retiro en sede)", body: `${me.firstName} ${me.lastName} hizo el pedido ${number} por ${formatMoney(Number(order.total))}: pasa a retirarlo.`, url: "/admin/pedidos", tag: `pedido-${number}` });
    return { ok: true, number };
  } catch (e) {
    console.error("[paciente] confirmarRetiro falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

export type FinalizeResult = { ok: true; number: string } | { ok: false; error: "sesion" | "pedido" | "sin_comprobante" | "error" };

/** Finaliza: el pedido pasa a «pago por verificar» y el equipo recibe el aviso. Solo con comprobante adjunto. */
export async function finalizarPedido(orderId: string): Promise<FinalizeResult> {
  let me;
  try {
    me = await requirePatient();
  } catch {
    return { ok: false, error: "sesion" };
  }
  if (!UUID.test(orderId)) return { ok: false, error: "pedido" };
  try {
    const db = getTenantDb(me.tenantId);
    const { data: o } = await db.from("patient_orders").select("id,status,proof_file,order_number,total").eq("id", orderId).eq("member_id", me.memberId).maybeSingle();
    const order = o as { id: string; status: string; proof_file: string | null; order_number: number; total: number } | null;
    if (!order || order.status !== "borrador") return { ok: false, error: "pedido" };
    if (!order.proof_file) return { ok: false, error: "sin_comprobante" };
    const { data: done, error } = await db.from("patient_orders").update({ status: "pago_por_verificar", submitted_at: new Date().toISOString() }).eq("id", orderId).eq("status", "borrador").select("id");
    if (error || !done?.length) return { ok: false, error: "error" };
    const number = formatOrderNumber(order.order_number);
    await notifyPush(me.tenantId, "pedido", { title: "Pedido nuevo", body: `${me.firstName} ${me.lastName} hizo el pedido ${number} por ${formatMoney(Number(order.total))}.`, url: "/admin/pedidos", tag: `pedido-${orderId}` });
    return { ok: true, number };
  } catch (e) {
    console.error("[paciente] finalizarPedido falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

export type MyOrder = { id: string; number: string; status: string; total: number; submittedAt: string | null; rejectReason: string | null; items: { name: string; quantity: number }[] };

/** Los pedidos finalizados del paciente de la sesión (nunca los de otro socio). */
export async function misPedidos(): Promise<MyOrder[]> {
  const me = await requirePatient();
  const db = getTenantDb(me.tenantId);
  const { data } = await db
    .from("patient_orders")
    .select("id,order_number,status,total,submitted_at,reject_reason")
    .eq("member_id", me.memberId)
    .neq("status", "borrador")
    .order("submitted_at", { ascending: false })
    .limit(50);
  const orders = (data ?? []) as unknown as { id: string; order_number: number; status: string; total: number; submitted_at: string | null; reject_reason: string | null }[];
  if (orders.length === 0) return [];
  const { data: items } = await db.from("patient_order_items").select("order_id,strain_name,quantity").in("order_id", orders.map((o) => o.id));
  const by = new Map<string, MyOrder["items"]>();
  for (const i of (items ?? []) as { order_id: string; strain_name: string; quantity: number }[]) by.set(i.order_id, [...(by.get(i.order_id) ?? []), { name: i.strain_name, quantity: Number(i.quantity) }]);
  return orders.map((o) => ({ id: o.id, number: formatOrderNumber(o.order_number), status: o.status, total: Number(o.total), submittedAt: o.submitted_at, rejectReason: o.reject_reason, items: by.get(o.id) ?? [] }));
}
