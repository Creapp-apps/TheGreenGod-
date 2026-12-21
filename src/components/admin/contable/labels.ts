// Etiquetas compartidas del módulo contable (sin "use client": las usan páginas de servidor y componentes cliente).
export const ORIGIN_LABEL: Record<string, string> = { pedido: "Pedido", cuota: "Cuota", canon: "Canon de alta", donacion: "Donación", compra: "Compra", manual: "Carga manual", extracto: "Extracto", reversa: "Devolución", transferencia: "Transferencia" };
export const fmtDate = (iso: string) => iso.split("-").reverse().join("/");
