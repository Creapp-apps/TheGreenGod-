import { z } from "zod";

// Datos de cobro del médico. Los carga él en Configuración > Cobros y los ve el paciente al iniciar el trámite.

const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().optional());
const digits = (len: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.replace(/\D/g, "") === "" ? null : v.replace(/\D/g, "")) : v),
    z.string().length(len).nullable().optional(),
  );

export const ACCOUNT_TYPES = ["Caja de ahorro", "Cuenta corriente"] as const;

export const paymentInfoSchema = z
  .object({
    holder: z.string().trim().min(1).max(120),
    cuit: digits(11),
    bank: optText(80),
    account_type: z.preprocess((v) => (v === "" ? null : v), z.enum(ACCOUNT_TYPES).nullable().optional()),
    account_number: optText(40),
    cbu: digits(22),
    alias: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim().toLowerCase() : v),
      z.string().regex(/^[a-z0-9.\-]{6,20}$/).nullable().optional(),
    ),
    note: optText(300),
  })
  .refine((v) => !!v.cbu || !!v.alias, { message: "cbu_o_alias" });

export type PaymentInfoInput = z.input<typeof paymentInfoSchema>;
export type PaymentInfo = {
  holder: string;
  cuit: string | null;
  bank: string | null;
  account_type: string | null;
  account_number: string | null;
  cbu: string | null;
  alias: string | null;
  note: string | null;
};

/** Lee el jsonb guardado; devuelve null si no hay datos utilizables (sin titular o sin CBU/alias). */
export function asPaymentInfo(v: unknown): PaymentInfo | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim() : null);
  const holder = s("holder");
  const cbu = s("cbu");
  const alias = s("alias");
  if (!holder || (!cbu && !alias)) return null;
  return { holder, cuit: s("cuit"), bank: s("bank"), account_type: s("account_type"), account_number: s("account_number"), cbu, alias, note: s("note") };
}

export const fmtCuit = (c: string) => (c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c);
