"use client";

import { BlockingToast } from "@/components/admin/blocking-toast";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import type { MemberInput } from "@/app/admin/socios/actions";
import { memberSchema, type MemberFormInput, type MemberFormOutput } from "./member-schema";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { LegajoDocs, type QueuedDocs } from "./legajo-docs";
import { CredencialUpload, DniUpload, DocDrop } from "./legajo-uploads";
import { buildVerificacion, type Ack } from "@/lib/socios/verificacion";
import { CrossCheckPanel } from "./cross-check-panel";
import { crossCheck, type Observations } from "@/lib/socios/cross-check";
import { analizarConsentimiento } from "@/app/admin/socios/consent-extract-actions";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { MODALIDAD_OPTIONS, SEXO_OPTIONS, REPROCANN_YEARS, addYears, LEGAJO_DOCS, type LegajoKey, type LegajoDocKind } from "@/lib/socios/legajo";
import type { MemberFile } from "@/lib/socios/member-extras";
import { uploadMemberFile } from "@/lib/socios/upload-member-file";
import { analizarDni } from "@/app/admin/socios/dni-actions";
import { analizarCredencial } from "@/app/admin/socios/credential-actions";
import { cropPortrait } from "@/lib/files/crop-portrait";
import type { DniData } from "@/lib/socios/dni-check";
import type { CredentialData } from "@/lib/socios/credential-check";
import type { Conflict, DocObservation, Observed } from "@/lib/socios/cross-check";

export type MemberFormMode = "alta" | "edicion" | "conversion";

type SubmitResult = { ok: boolean; error?: string; memberId?: string } | void;
type Props = {
  defaultValues?: Partial<MemberFormInput>;
  mode: MemberFormMode;
  onSubmit: (values: MemberInput) => Promise<SubmitResult>;
  /** Socio existente (edición): los documentos se suben al instante. */
  memberId?: string;
  files?: MemberFile[];
  /** Rótulo del botón final, si no sirve el del modo (p. ej. «Guardar y armar legajo»). */
  submitLabel?: string;
  /** Conversión: se llama cuando el socio ya se creó y sus documentos en cola ya se subieron. */
  onSaved?: (memberId: string) => void;
};

const SUBMIT_LABEL: Record<MemberFormMode, string> = { alta: "Crear socio", edicion: "Guardar cambios", conversion: "Convertir en socio" };

const ERRORS: Record<string, string> = {
  dni_duplicado: "Ya existe un socio con ese DNI.",
  ya_socio: "Este contacto ya es socio.",
  legajo_en_curso: "Esta persona ya tiene el legajo en armado: dala de alta con «Canon pagado» desde Incorporación.",
  cupo_socios: "Llegaste al cupo de socios de tu plan. Pedí una ampliación a MiONG.",
  contacto_error: "No pudimos guardar el contacto. Probá de nuevo.",
  no_autorizado: "Tu sesión expiró. Volvé a iniciar sesión.",
  no_encontrado: "No encontramos el socio.",
};

type StepKey = "personales" | "domicilio" | "reprocann" | "clinica" | "alta" | "documentos";
const STEPS: { key: StepKey; label: string; hint: string }[] = [
  { key: "personales", label: "Datos personales", hint: "Quién es y cómo contactarlo." },
  { key: "domicilio", label: "Domicilio", hint: "Domicilio real, como figura en REPROCANN." },
  { key: "reprocann", label: "REPROCANN", hint: "Credencial, autorización y plantas." },
  { key: "clinica", label: "Información clínica", hint: "Médico tratante, consentimiento y lo que consta en él." },
  { key: "alta", label: "Alta y cuota", hint: "Legajo, fecha de alta y cuota de la asociación." },
  { key: "documentos", label: "Documentos", hint: "DNI, credencial y consentimientos firmados." },
];
/** Campos que se validan al pasar de paso (el resto es opcional). */
const STEP_FIELDS: Partial<Record<StepKey, (keyof MemberFormInput)[]>> = {
  personales: ["first_name", "last_name", "dni", "email", "birth_date", "phone"],
  alta: ["fee_amount", "fee_period"],
};

const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

function Field({ label, error, required, hint, children }: { label: string; error?: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">
        {label}
        {required && " *"}
      </span>
      {children}
      {hint && !error && <span className="block text-xs text-neutral-400">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const Group = ({ title, children, cols = "sm:grid-cols-2" }: { title?: string; children: React.ReactNode; cols?: string }) => (
  <div className="space-y-3">
    {title && <h3 className="text-sm font-semibold text-neutral-800">{title}</h3>}
    <div className={`grid gap-4 ${cols}`}>{children}</div>
  </div>
);

function stepOfErrors(errors: FieldErrors<MemberFormInput>, steps: StepKey[]): number {
  const bad = new Set(Object.keys(errors));
  const i = steps.findIndex((k) => (STEP_FIELDS[k] ?? []).some((f) => bad.has(f)));
  return i < 0 ? 0 : i;
}

/** «THOMÁS nahuel» → «Thomás Nahuel»: solo toca palabras todo en mayúscula o todo en minúscula (respeta «McDonald»). */
const titleCase = (x: string) => x.replace(/\S+/g, (w) => (w === w.toLowerCase() || w === w.toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w));

export function MemberForm({ defaultValues, mode, onSubmit, memberId, files = [], submitLabel, onSaved }: Props) {
  const router = useRouter();
  // «Armar legajo» (conversión): sin Documentos (se suben en sus pasos) ni Alta y cuota (la cuota y el alta se definen al cobrar el canon).
  const steps = STEPS.filter((s) => mode !== "conversion" || (s.key !== "documentos" && s.key !== "alta"));
  const [step, setStep] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [queued, setQueued] = useState<QueuedDocs>({});
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [observed, setObserved] = useState<Observations>({});
  const [acks, setAcks] = useState<Ack[]>([]);
  const top = useRef<HTMLDivElement>(null);
  const {
    register,
    control,
    handleSubmit,
    trigger,
    getValues,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<MemberFormInput, unknown, MemberFormOutput>({
    resolver: zodResolver(memberSchema),
    defaultValues: { cultivation_active: false, ...defaultValues, legajo: { ...(defaultValues?.legajo ?? {}) } },
  });

  const key = steps[step].key;
  const last = step === steps.length - 1;
  const L = (k: LegajoKey) => register(`legajo.${k}`);
  const goto = (n: number) => setStep(n);
  const onQueue = (k: LegajoDocKind, f: File | null) => {
    setQueued((q) => { const n = { ...q }; if (f) n[k] = f; else delete n[k]; return n; });
    if (!f && (k === "dni_frente" || k === "dni_dorso")) setObserved((o) => ({ ...o, dni: undefined }));
    if (!f && (k === "credencial" || k === "credencial_dorso")) setObserved((o) => ({ ...o, credencial: undefined }));
    if (!f && k === "consent_reprocann") setObserved((o) => ({ ...o, consentimiento: undefined }));
  };
  const w = watch();
  const allConflicts = crossCheck({ first_name: w.first_name, last_name: w.last_name, dni: w.dni, birth_date: w.birth_date as string | null, province: w.province as string | null, legajo: w.legajo }, observed);
  const conflicts = allConflicts.filter((c) => !acks.some((a) => a.id === c.id));
  const setAt = (path: string, value: string) => {
    if (path === "@nombre") {
      const [nombres, apellido] = value.split("|");
      setValue("first_name", titleCase(nombres ?? ""), { shouldDirty: true });
      return setValue("last_name", titleCase(apellido ?? ""), { shouldDirty: true });
    }
    setValue(path as never, value as never, { shouldDirty: true });
  };
  const CLINICAL_LABELS: Record<string, string> = { resumen: "historia clínica", diagnostico: "diagnóstico", sintomas: "síntomas", tratamiento: "tratamiento", justificacion: "justificación", producto: "producto" };
  const CONSENT_ERRORS: Record<string, string> = {
    no_es_consentimiento: "Ese archivo no parece el consentimiento bilateral informado. Subí el consentimiento firmado por el paciente.",
    no_legible: "No pudimos leer la información clínica del consentimiento. Probá con un archivo más nítido.",
    sin_ia: "La verificación con IA no está disponible ahora. Cargá los datos a mano.",
    fallo: "No pudimos analizar el consentimiento. Probá de nuevo.",
  };
  async function analyzeConsent(file: File) {
    try {
      const fd = new FormData();
      fd.set("file", (await compressForUpload(file, 4.5 * 1024 * 1024)).file);
      fd.set("nombre", getValues("first_name") ?? "");
      fd.set("apellido", getValues("last_name") ?? "");
      fd.set("dni", getValues("dni") ?? "");
      const res = await analizarConsentimiento(fd);
      if (!res.ok) return { error: ("detalle" in res && res.detalle) || CONSENT_ERRORS[res.error] || CONSENT_ERRORS.fallo };
      for (const [k, v] of Object.entries(res.datos)) setValue(`legajo.${k as LegajoKey}`, v, { shouldDirty: true });
      if (res.observado.medico && !getValues("legajo.medico")) setValue("legajo.medico", res.observado.medico, { shouldDirty: true });
      if (res.observado.matricula && !getValues("legajo.matricula")) setValue("legajo.matricula", res.observado.matricula, { shouldDirty: true });
      setObserved((o) => ({ ...o, consentimiento: { datos: res.observado } }));
      return { loaded: Object.keys(res.datos).map((k) => CLINICAL_LABELS[k] ?? k) };
    } catch (err) {
      return { error: err instanceof UploadCompressError ? err.message : CONSENT_ERRORS.fallo };
    }
  }
  function applyDni(d: DniData, o: DocObservation) {
    setObserved((x) => ({ ...x, dni: o }));
    // El nombre sale tal cual lo dice el DNI (nombres y apellido por separado): nunca se arma partiendo un texto libre.
    const n = o.datos.nombres?.trim();
    const a = o.datos.apellido?.trim();
    if (n && a) {
      setValue("first_name", titleCase(n), { shouldDirty: true });
      setValue("last_name", titleCase(a), { shouldDirty: true });
    }
    // Solo se completa lo que está vacío: lo que ya está cargado se cruza y, si difiere, avisa.
    if (d.dni && !getValues("dni")) setValue("dni", d.dni, { shouldDirty: true });
    if (d.nacimiento && !getValues("birth_date")) setValue("birth_date", d.nacimiento, { shouldDirty: true });
    if (d.sexo && !getValues("legajo.sexo")) setValue("legajo.sexo", d.sexo, { shouldDirty: true });
    if (d.nacionalidad && !getValues("legajo.nacionalidad")) setValue("legajo.nacionalidad", d.nacionalidad, { shouldDirty: true });
    // Domicilio del dorso: mismo criterio (solo campos vacíos). «Partido / localidad» se queda con la localidad.
    const dom = o.datos;
    const loc = dom.localidad?.split("/").pop()?.trim();
    if (dom.calle && !getValues("legajo.calle")) setValue("legajo.calle", dom.calle, { shouldDirty: true });
    if (dom.altura && !getValues("legajo.altura")) setValue("legajo.altura", dom.altura, { shouldDirty: true });
    if (loc && !getValues("legajo.localidad")) setValue("legajo.localidad", loc, { shouldDirty: true });
    if (dom.provincia && !getValues("province")) setValue("province", dom.provincia, { shouldDirty: true });
  }
  function applyCred(d: CredentialData, observado: Observed, alertas?: Conflict[]) {
    for (const [k, v] of Object.entries(d)) setValue(`legajo.${k as LegajoKey}`, v as string, { shouldDirty: true });
    setObserved((o) => ({ ...o, credencial: { datos: observado, alertas } }));
  }
  // Archivos de la solicitud: se bajan por la ruta de documentos y se leen como si se acabaran de subir.
  const grabLead = async (f: MemberFile) => {
    const r = await fetch(`${f.path}?bytes=1`);
    if (!r.ok) throw new Error("fetch");
    const blob = await r.blob();
    return (await compressForUpload(new File([blob], f.name, { type: f.mime || blob.type }), 4.5 * 1024 * 1024)).file;
  };
  const [fotoFalta, setFotoFalta] = useState(false);
  const [fotoBusy, setFotoBusy] = useState(false);
  /** Lee el DNI ya cargado: completa los datos y recorta la foto del legajo. Avisa si no se pudo recortar. */
  async function readLeadDni(dni: MemberFile[]) {
    setFotoFalta(false);
    try {
      const picked = await Promise.all(dni.map(grabLead));
      const fd = new FormData();
      picked.forEach((x) => fd.append("file", x));
      const res = await analizarDni(fd);
      if (!res.ok) return setFotoFalta(true);
      applyDni(res.datos, { datos: res.observado, alertas: res.alertas });
      const src = res.foto ? picked[res.foto.archivo] : undefined;
      if (!res.foto || !src) return setFotoFalta(true);
      try {
        onQueue("foto_legajo", await cropPortrait(src, res.foto.caja, res.foto.rotacion));
      } catch (err) {
        console.error("[legajo] no se pudo recortar la foto del DNI", err);
        setFotoFalta(true);
      }
    } catch (err) {
      console.error("[legajo] no se pudo leer el DNI cargado", err);
      setFotoFalta(true);
    }
  }
  // «Armar legajo» desde una solicitud: los documentos que ya se cargaron se leen con IA al abrir, igual que si se subieran ahora.
  const [leyendo, setLeyendo] = useState(false);
  const leadRan = useRef(false);
  useEffect(() => {
    const lead = files.filter((f) => f.id.startsWith("lead:"));
    if (mode !== "conversion" || leadRan.current || lead.length === 0) return;
    leadRan.current = true;
    let alive = true;
    setLeyendo(true);
    const of = (...k: string[]) => lead.filter((f) => k.includes(f.kind ?? ""));
    (async () => {
      const exp = () => ({ nombre: getValues("first_name") ?? "", apellido: getValues("last_name") ?? "", dni: getValues("dni") ?? "" });
      const dni = of("dni_frente", "dni_dorso");
      const cred = of("credencial", "credencial_dorso");
      const cons = of("consent_reprocann")[0];
      // De a uno: cada lectura completa campos vacíos y la siguiente los cruza con lo ya cargado.
      if (dni.length) await readLeadDni(dni);
      if (cred.length && alive) {
        try {
          const fd = new FormData();
          (await Promise.all(cred.map(grabLead))).forEach((x) => fd.append("file", x));
          const e = exp();
          fd.set("nombre", e.nombre); fd.set("apellido", e.apellido); fd.set("dni", e.dni);
          const res = await analizarCredencial(fd);
          if (alive && res.ok) applyCred(res.datos, res.observado, res.alertas);
        } catch { /* se completa a mano */ }
      }
      if (cons && alive) {
        try { await analyzeConsent(await grabLead(cons)); } catch { /* se completa a mano */ }
      }
    })().finally(() => alive && setLeyendo(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    top.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [step]);
  async function next() {
    const fields = STEP_FIELDS[key];
    if (fields && !(await trigger(fields))) return;
    goto(Math.min(step + 1, steps.length - 1));
  }

  const submit = handleSubmit(
    async (values) => {
      setServerError(null);
      setSaved(false);
      // Lo que dio duda (y lo que una persona verificó) queda en el legajo; el servidor deja constancia de quién.
      const verificacion = Object.keys(observed).length || acks.length ? buildVerificacion(allConflicts, acks) : undefined;
      const toSave = verificacion === undefined ? values : { ...values, legajo: { ...(values.legajo ?? {}), verificacion } };
      const res = await onSubmit(toSave as MemberInput);
      if (res && !res.ok) return setServerError(ERRORS[res.error ?? ""] ?? "No pudimos guardar. Probá de nuevo.");
      if (mode === "edicion") return setSaved(true);
      if (res?.memberId) {
        const failed: string[] = [];
        for (const d of LEGAJO_DOCS) {
          const f = queued[d.kind];
          if (!f) continue;
          const up = await uploadMemberFile(res.memberId, f, d.kind);
          if (!up.ok) failed.push(d.label);
        }
        if (failed.length) {
          setCreatedId(res.memberId);
          return setServerError(`El socio se creó, pero no se pudo subir: ${failed.join(", ")}. Subilos desde su ficha, en Documentos.`);
        }
        if (mode === "alta") router.push(`/admin/socios/${res.memberId}`);
        else onSaved?.(res.memberId);
      }
    },
    (errs) => goto(stepOfErrors(errs, steps.map((s) => s.key))),
  );

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        // Enter en un campo avanza de paso en vez de guardar a medias.
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          if (!last) void next();
        }
      }}
      className="space-y-5"
      noValidate
    >
      <div ref={top} />
      <ol aria-label="Pasos del formulario" className="flex flex-wrap gap-1.5">
        {steps.map((s, i) => (
          <li key={s.key}>
            <button
              type="button"
              onClick={() => (i <= step || mode === "edicion" ? goto(i) : void next())}
              aria-current={i === step ? "step" : undefined}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition ${i === step ? "border-neutral-900 bg-neutral-900 font-medium text-white" : i < step ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-neutral-200 text-neutral-500 hover:bg-neutral-50"}`}
            >
              {i < step ? <Check className="size-3.5" aria-hidden /> : <span className="tabular-nums">{i + 1}</span>}
              {s.label}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-sm text-neutral-500">{steps[step].hint} <span className="text-neutral-400">Solo nombre, apellido y DNI son obligatorios.</span></p>

      <CrossCheckPanel
        conflicts={conflicts}
        verified={allConflicts.filter((c) => c.severity !== "info").length - conflicts.filter((c) => c.severity !== "info").length}
        onApply={setAt}
        onAck={(id) => setAcks((a) => [...a, { id, at: new Date().toISOString() }])}
        onGoto={(k) => goto(Math.max(0, steps.findIndex((x) => x.key === k)))}
      />

      {!leyendo && fotoFalta && !queued.foto_legajo && !files.some((f) => f.kind === "foto_legajo") && files.some((f) => f.id.startsWith("lead:dni")) && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No pudimos recortar la foto del legajo desde el DNI cargado.
          <button
            type="button"
            disabled={fotoBusy}
            onClick={async () => {
              setFotoBusy(true);
              await readLeadDni(files.filter((f) => f.kind === "dni_frente" || f.kind === "dni_dorso"));
              setFotoBusy(false);
            }}
            className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-medium hover:bg-amber-100 disabled:opacity-50"
          >
            {fotoBusy ? "Recortando…" : "Reintentar"}
          </button>
        </p>
      )}
      <BlockingToast open={leyendo} title="Leyendo los documentos con IA…" hint="Estamos completando los datos. Esperá un momento: no cierres ni avances hasta que termine." />
      {key === "personales" && (
        <div className="space-y-6">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-neutral-800">DNI del paciente</h3>
            <DniUpload
              memberId={memberId}
              files={files}
              queued={queued}
              onQueue={onQueue}
              onResult={applyDni}
            />
          </div>
          <Group>
            <Field label="Nombre" required error={errors.first_name?.message}><input className={input} {...register("first_name")} /></Field>
            <Field label="Apellido" required error={errors.last_name?.message}><input className={input} {...register("last_name")} /></Field>
            <Field label="DNI" required error={errors.dni?.message}><input className={input} inputMode="numeric" {...register("dni")} /></Field>
            <Field label="Fecha de nacimiento" error={errors.birth_date?.message}>
              <Controller control={control} name="birth_date" render={({ field }) => <DatePicker value={String(field.value ?? "")} onChange={field.onChange} aria-label="Fecha de nacimiento" />} />
            </Field>
            <Field label="Sexo (según DNI)">
              <Controller control={control} name="legajo.sexo" render={({ field }) => <Select aria-label="Sexo" value={String(field.value ?? "")} onChange={field.onChange} options={SEXO_OPTIONS} />} />
            </Field>
            <Field label="Nacionalidad"><input className={input} {...L("nacionalidad")} /></Field>
            <Field label="Teléfono" error={errors.phone?.message}><input className={input} inputMode="tel" {...register("phone")} /></Field>
            <Field label="Email" error={errors.email?.message}><input type="email" className={input} {...register("email")} /></Field>
            <Field label="Nombre para mostrar" error={errors.display_name?.message}><input className={input} {...register("display_name")} /></Field>
          </Group>
        </div>
      )}

      {key === "domicilio" && (
        <div className="space-y-6">
          <Group cols="sm:grid-cols-4">
            <div className="sm:col-span-2"><Field label="Calle"><input className={input} {...L("calle")} /></Field></div>
            <Field label="Número"><input className={input} inputMode="numeric" {...L("altura")} /></Field>
            <Field label="Localidad"><input className={input} {...L("localidad")} /></Field>
            <div className="sm:col-span-2"><Field label="Provincia" error={errors.province?.message}><input className={input} {...register("province")} /></Field></div>
          </Group>
          <Field label="Domicilio de cultivo (solo si es distinto)" hint="Es el «lugar de cultivo» de la credencial REPROCANN. Vacío = el mismo domicilio.">
            <input className={input} {...L("cultivo_domicilio")} />
          </Field>
        </div>
      )}

      {key === "reprocann" && (
        <div className="space-y-6">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-neutral-800">Credencial REPROCANN</h3>
            <CredencialUpload
              memberId={memberId}
              files={files}
              queued={queued}
              onQueue={onQueue}
              expected={() => ({ nombre: getValues("first_name") ?? "", apellido: getValues("last_name") ?? "", dni: getValues("dni") ?? "" })}
              onDatos={applyCred}
            />
          </div>
          <Group title="Autorización" cols="sm:grid-cols-3">
            <Field label="N° de trámite"><input className={input} {...L("tramite")} /></Field>
            <Field label="Modalidad">
              <Controller control={control} name="legajo.modalidad" render={({ field }) => <Select aria-label="Modalidad" value={String(field.value ?? "")} onChange={field.onChange} options={MODALIDAD_OPTIONS} />} />
            </Field>
            <span />
            <Field label="Fecha de emisión">
              <Controller
                control={control}
                name="legajo.emision"
                render={({ field }) => (
                  <DatePicker
                    value={String(field.value ?? "")}
                    aria-label="Fecha de emisión"
                    onChange={(v) => {
                      field.onChange(v);
                      if (!getValues("legajo.vencimiento")) setValue("legajo.vencimiento", addYears(String(v), REPROCANN_YEARS) ?? "");
                    }}
                  />
                )}
              />
            </Field>
            <Field label="Vencimiento" hint={`Se sugiere a ${REPROCANN_YEARS} años de la emisión.`}>
              <Controller control={control} name="legajo.vencimiento" render={({ field }) => <DatePicker value={String(field.value ?? "")} onChange={field.onChange} aria-label="Vencimiento" />} />
            </Field>
          </Group>
          <p className="-mt-3 text-xs text-neutral-500">Con N° de trámite y emisión, el expediente queda cargado como <strong>aprobado</strong> y se activan los avisos de renovación.</p>
          <Group title="Plantas" cols="sm:grid-cols-3">
            <Field label="Plantas autorizadas (cantidad)"><input className={input} inputMode="numeric" {...L("plantas_cantidad")} /></Field>
          </Group>
        </div>
      )}

      {key === "clinica" && (
        <div className="space-y-6">
          <Group title="Médico tratante">
            <Field label="Nombre y apellido"><input className={input} {...L("medico")} /></Field>
            <Field label="Matrícula"><input className={input} {...L("matricula")} /></Field>
          </Group>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-neutral-800">Consentimiento bilateral informado</h3>
            <DocDrop kind="consent_reprocann" label="consentimiento bilateral informado firmado por el paciente" memberId={memberId} files={files} queued={queued} onQueue={onQueue} analyze={analyzeConsent} />
          </div>
          <div className="space-y-4">
          <Field label="Historia clínica (resumen)"><textarea rows={3} className={input} {...L("resumen")} /></Field>
          <Field label="Diagnóstico(s)"><textarea rows={2} className={input} {...L("diagnostico")} /></Field>
          <Field label="Síntomas"><textarea rows={2} className={input} {...L("sintomas")} /></Field>
          <Field label="Tratamiento indicado"><textarea rows={2} className={input} {...L("tratamiento")} /></Field>
          <Field label="Justificación del esquema terapéutico"><textarea rows={3} className={input} {...L("justificacion")} /></Field>
          <Field label="Producto indicado" hint="Por ejemplo: aceite CBD:THC 20:1."><input className={input} {...L("producto")} /></Field>
          <p className="text-xs text-neutral-500">Se guarda también en la historia clínica del socio, para que la vea el médico.</p>
          </div>
        </div>
      )}

      {key === "alta" && (
        <div className="space-y-6">
          <Group cols="sm:grid-cols-3">
            <Field label="N° de legajo"><input className={input} {...L("numero")} /></Field>
            <Field label="Fecha de alta" hint="Vacío = hoy.">
              <Controller control={control} name="joined_at" render={({ field }) => <DatePicker value={String(field.value ?? "")} onChange={field.onChange} aria-label="Fecha de alta" />} />
            </Field>
            <span />
            <Field label="Cuota (monto)" error={errors.fee_amount?.message}><input type="number" min={0} step="0.01" className={input} {...register("fee_amount")} /></Field>
            <Field label="Periodicidad" error={errors.fee_period?.message}>
              <Controller control={control} name="fee_period" render={({ field }) => <Select aria-label="Periodicidad" value={String(field.value ?? "")} onChange={field.onChange} options={[{ value: "", label: "Sin definir" }, { value: "mensual", label: "Mensual" }, { value: "anual", label: "Anual" }]} />} />
            </Field>
            <Field label="Próxima cuota" error={errors.next_due_date?.message}>
              <Controller control={control} name="next_due_date" render={({ field }) => <DatePicker value={String(field.value ?? "")} onChange={field.onChange} aria-label="Próxima cuota" />} />
            </Field>
          </Group>
          <Checkbox label="Cultivo activo" {...register("cultivation_active")} />
          <Field label="Notas" error={errors.notes?.message}><textarea rows={4} className={input} {...register("notes")} /></Field>
        </div>
      )}

      {key === "documentos" && <LegajoDocs memberId={memberId} files={files} queued={queued} onQueue={onQueue} />}

      {serverError && (
        <p role="alert" className="text-sm text-red-600">
          {serverError}{" "}
          {createdId && <Link href={`/admin/socios/${createdId}?tab=documentos`} className="font-medium underline">Ir a la ficha</Link>}
        </p>
      )}
      <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Cambios guardados!" />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-4">
        <button type="button" onClick={() => goto(step - 1)} disabled={step === 0} className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-50 disabled:invisible">
          <ArrowLeft className="size-4" /> Atrás
        </button>
        <div className="flex items-center gap-2">
          {!last && (
            <button type="button" onClick={() => void next()} className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium ${mode === "edicion" ? "border border-neutral-300 hover:bg-neutral-50" : "bg-neutral-900 text-white hover:bg-neutral-800"}`}>
              Siguiente <ArrowRight className="size-4" />
            </button>
          )}
          {(last || mode === "edicion") && !createdId && (
            <button type="submit" disabled={isSubmitting} className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
              {isSubmitting && <Loader2 className="size-4 animate-spin" />}
              {submitLabel ?? SUBMIT_LABEL[mode]}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
