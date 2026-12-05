import { z } from "zod";
import { FIELD_TYPES } from "./logic";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().optional());
const optNum = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().min(min).max(max).nullable().optional());

export const admissionSchema = z.object({
  diagnosis: optText(4000),
  medications: optText(4000),
  baseline_qol: optNum(0, 100),
  baseline_pain_avg: optNum(0, 10),
  baseline_pain_worst: optNum(0, 10),
  notes: optText(8000),
});
export type AdmissionInput = z.input<typeof admissionSchema>;

export const evolutionSchema = z.object({
  title: z.string().trim().min(1).max(160),
  evolved_on: ymd,
  eva_score: optNum(0, 10),
  adverse_effects: optText(4000),
  notes: optText(8000),
  template_id: z.string().uuid().nullable().optional(),
  template_data: z.record(z.string(), z.unknown()).optional(),
  /** Meses hasta el próximo control; null = sin control programado. */
  follow_up_months: z.number().int().min(1).max(24).nullable().optional(),
  ai_summary: z
    .object({
      motivo: z.string().max(2000).default(""),
      sintomas: z.string().max(2000).default(""),
      observaciones: z.string().max(2000).default(""),
      recomendaciones: z.string().max(2000).default(""),
      eva: z.number().min(0).max(10).nullable().default(null),
    })
    .nullable()
    .optional(),
});
export type EvolutionInput = z.input<typeof evolutionSchema>;

export const templateFieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: z.string().trim().min(1).max(120),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
});

export const templateSchema = z
  .object({
    kind: z.enum(["evolucion", "documento"]),
    name: z.string().trim().min(1).max(120),
    description: optText(400),
    fields: z.array(templateFieldSchema).max(40).default([]),
    body: optText(8000),
  })
  .refine((t) => t.kind !== "documento" || !!t.body, { message: "body_requerido", path: ["body"] })
  .refine((t) => t.fields.every((f) => f.type !== "select" || (f.options?.length ?? 0) >= 2), { message: "opciones_requeridas", path: ["fields"] });
export type TemplateInput = z.input<typeof templateSchema>;

export const documentSchema = z.object({
  kind: z.enum(["receta", "certificado", "indicaciones"]),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(8000),
});
export type DocumentInput = z.input<typeof documentSchema>;
