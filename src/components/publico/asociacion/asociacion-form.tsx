"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { useEffect, useState } from "react";
import { Check, HelpCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, type Variants } from "motion/react";
import type { z } from "zod";
import { previewDeclaracion, submitAsociacion, uploadConsentimiento } from "@/app/(public)/actions";
import { asociacionWebDatosSchema as asociacionDatosSchema, missingManualTreatment } from "@/lib/publico/schemas";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { PROOF_ACCEPT, PROOF_MAX_BYTES, PROOF_PICK_MAX_BYTES } from "@/lib/turnos/payment-proof";
import { PhoneField } from "@/components/publico/phone-field";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { leadErrorMessage } from "@/lib/publico/lead-messages";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { DatePicker, ageFromDate } from "@/components/publico/date-picker";
import { AsociacionSuccess } from "./asociacion-success";
import { FirmaStage } from "./firma-stage";

type FormIn = z.input<typeof asociacionDatosSchema>;
type FormOut = z.output<typeof asociacionDatosSchema>;

const field =
  "w-full max-md:min-h-[50px] max-md:rounded-xl max-md:px-4 max-md:text-left max-md:font-medium rounded-md border border-pub-line-dark bg-pub-night px-3 py-2.5 text-base text-pub-on-night placeholder:text-pub-on-night-dim/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-lime aria-[invalid=true]:border-red-500";
const labelCls = "mb-1 block max-md:px-1 max-md:text-left text-sm font-medium text-pub-on-night";
const errCls = "mt-1 max-md:px-1 max-md:text-left text-sm text-red-400";

function HelpTip({ text, href, linkLabel }: { text: string; href?: string; linkLabel?: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label="Más información"
        className="text-pub-on-night-dim transition hover:text-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
      >
        <HelpCircle className="size-4" aria-hidden="true" />
      </button>
      {/* pb-2 (no mb-2): el puente invisible deja pasar el mouse al enlace sin que se cierre el globo. */}
      <span
        role="tooltip"
        className="invisible absolute bottom-full left-1/2 z-30 w-60 -translate-x-1/2 pb-2 opacity-0 transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        <span className="block rounded-lg border border-pub-line-dark bg-pub-night-2 p-3 text-left text-xs font-normal leading-relaxed text-pub-on-night-dim shadow-xl">
          {text}
          {href && (
            <a href={href} target="_blank" rel="noopener noreferrer" className="mt-2 block font-semibold text-pub-lime underline underline-offset-2">
              {linkLabel ?? "Ver la guía"} →
            </a>
          )}
        </span>
      </span>
    </span>
  );
}

const container: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } };
const itemV: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  },
};

// Módulo-level (no dentro del render) para que React no remonte los campos en cada render.
function Item({ children }: { children: React.ReactNode }) {
  return prefersReducedMotion() ? <div>{children}</div> : <motion.div variants={itemV}>{children}</motion.div>;
}

export function AsociacionForm() {
  const brand = useBrandIdentity();
  const reduced = prefersReducedMotion();
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [dob, setDob] = useState<Date | null>(null);
  // Paso 2: declaración jurada + firma. Los datos validados del paso 1 se guardan acá.
  const [datos, setDatos] = useState<FormOut | null>(null);
  const [doc, setDoc] = useState<DjDocument | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  // Consentimiento informado subido (reemplaza a los datos del tratamiento) o carga manual.
  const up = useUploadItems();
  const [consent, setConsent] = useState<{ file: string; name: string } | null>(null);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [manualError, setManualError] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(asociacionDatosSchema),
    shouldFocusError: true,
  });

  // Viene del portal de ingreso: pre-llena nombre y apellido una sola vez (la cookie la deja la action del portal).
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )tgg_ingreso_nombre=([^;]*)/);
    if (!m) return;
    document.cookie = "tgg_ingreso_nombre=; Max-Age=0; Path=/; SameSite=Lax";
    try {
      const [n, a] = decodeURIComponent(m[1]).split("|");
      if (n) setValue("nombre", n);
      if (a) setValue("apellido", a);
    } catch {
      /* cookie corrupta: se ignora */
    }
  }, [setValue]);

  async function pickConsent(f: File | undefined) {
    setConsentError(null);
    setManualError(false);
    up.clear();
    setConsent(null);
    if (!f) return;
    if (!matchesAccept(f, PROOF_ACCEPT)) return void up.add(f, { status: "error", errorMessage: "Subí un PDF o una imagen (JPG, PNG, WebP)." });
    if (f.size > PROOF_PICK_MAX_BYTES) return void up.add(f, { status: "error", errorMessage: "El archivo pesa demasiado. Elegí uno de menos de 30 MB." });
    const id = up.add(f, { progress: 10 });
    let toSend = f;
    if (f.size > PROOF_MAX_BYTES) {
      up.patch(id, { progress: 20, message: "Comprimiendo para que entre en el límite…" });
      try {
        toSend = (await compressForUpload(f, PROOF_MAX_BYTES, undefined, (x) => up.patch(id, { progress: 20 + Math.round(x * 30) }))).file;
      } catch (e) {
        return up.patch(id, { status: "error", errorMessage: e instanceof UploadCompressError ? e.message : "No se pudo comprimir el archivo." });
      }
    }
    up.patch(id, { progress: 60, message: "Subiendo…" });
    const fd = new FormData();
    fd.set("file", toSend);
    try {
      const r = await uploadConsentimiento(fd);
      if (r.ok) {
        up.patch(id, { status: "completed", progress: 100, message: undefined });
        setConsent(r.doc);
      } else {
        up.patch(id, { status: "error", errorMessage: r.error === "demasiados_intentos" ? "Hiciste demasiados intentos. Esperá un rato y probá de nuevo." : r.error === "tipo_no_permitido" ? "Ese archivo no es válido. Subí un PDF o una imagen." : "No pudimos subir el documento. Probá de nuevo." });
      }
    } catch {
      up.patch(id, { status: "error", errorMessage: "No pudimos subir el documento. Probá de nuevo." });
    }
  }

  // Paso 1 -> 2: arma la declaración jurada con los datos cargados y abre la hoja para firmar.
  async function onContinue(values: FormOut) {
    setServerError(null);
    setSignError(null);
    setManualError(false);
    if (up.items.some((i) => i.status === "uploading")) return setConsentError("Esperá a que termine de subir el documento.");
    const withDoc = { ...values, consentimiento_doc: consent };
    if (missingManualTreatment(withDoc)) {
      setManual(true);
      setManualError(true);
      setConsentError("Subí tu consentimiento informado o cargá los datos de tu tratamiento a mano.");
      return;
    }
    setConsentError(null);
    try {
      const res = await previewDeclaracion(withDoc);
      if (res.ok) {
        setDatos(withDoc);
        setDoc(res.doc);
      } else {
        setServerError(leadErrorMessage(res.error));
      }
    } catch {
      setServerError(leadErrorMessage("error"));
    }
  }

  // Paso 2: envía la solicitud con la firma dibujada.
  async function onSign(firma: string) {
    if (!datos) return;
    setSigning(true);
    setSignError(null);
    try {
      const res = await submitAsociacion({ ...datos, firma });
      if (res.ok) setDone(true);
      else setSignError(leadErrorMessage(res.error));
    } catch {
      setSignError(leadErrorMessage("error"));
    } finally {
      setSigning(false);
    }
  }

  if (done) {
    return <AsociacionSuccess />;
  }

  return (
    <form onSubmit={handleSubmit(onContinue)} noValidate>
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          No completar este campo
          <input type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
        </label>
      </div>

      <motion.div
        className="space-y-4"
        variants={reduced ? undefined : container}
        initial={reduced ? undefined : "hidden"}
        animate={reduced ? undefined : "show"}
      >
        <Item>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="as-nombre" className={labelCls}>Nombre</label>
              <input id="as-nombre" autoComplete="given-name" className={field}
                aria-invalid={errors.nombre ? true : undefined} {...register("nombre")} />
              {errors.nombre && <p className={errCls}>{errors.nombre.message}</p>}
            </div>
            <div>
              <label htmlFor="as-apellido" className={labelCls}>Apellido</label>
              <input id="as-apellido" autoComplete="family-name" className={field}
                aria-invalid={errors.apellido ? true : undefined} {...register("apellido")} />
              {errors.apellido && <p className={errCls}>{errors.apellido.message}</p>}
            </div>
          </div>
        </Item>

        <Item>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="as-dob" className={labelCls}>Fecha de nacimiento</label>
              <input type="hidden" {...register("edad")} />
              <DatePicker
                id="as-dob"
                value={dob}
                max={new Date()}
                invalid={!!errors.edad}
                describedBy={errors.edad ? "as-edad-err" : undefined}
                onChange={(d) => {
                  setDob(d);
                  setValue("edad", ageFromDate(d), { shouldValidate: true });
                }}
              />
              {errors.edad && <p id="as-edad-err" className={errCls}>Elegí tu fecha de nacimiento.</p>}
            </div>
            <div>
              <label htmlFor="as-dni" className={labelCls}>DNI</label>
              <input id="as-dni" inputMode="numeric" className={field}
                aria-invalid={errors.dni ? true : undefined} {...register("dni")} />
              {errors.dni && <p className={errCls}>{errors.dni.message}</p>}
            </div>
          </div>
        </Item>

        <Item>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="as-telefono" className={labelCls}>Teléfono</label>
              <PhoneField
                id="as-telefono"
                tone="night"
                invalid={!!errors.telefono}
                onValue={(v) => setValue("telefono", v, { shouldValidate: !!errors.telefono })}
              />
              <input type="hidden" {...register("telefono")} />
              {errors.telefono ? (
                <p className={errCls}>{errors.telefono.message}</p>
              ) : (
                <p className="mt-1 max-md:px-1 max-md:text-left text-sm text-pub-on-night-dim">Sin 0 ni 15. Ej: 11 5555 0000</p>
              )}
            </div>
            <div>
              <label htmlFor="as-email" className={labelCls}>Email</label>
              <input id="as-email" type="email" autoComplete="email" className={field}
                aria-invalid={errors.email ? true : undefined} {...register("email")} />
              {errors.email && <p className={errCls}>{errors.email.message}</p>}
            </div>
          </div>
        </Item>

        <Item>
          <fieldset className="rounded-md border border-pub-line-dark p-4">
            <legend className="px-1 max-md:mx-auto text-sm font-semibold text-pub-lime">Datos de tu REPROCANN</legend>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="as-codigo" className={`${labelCls} inline-flex items-center gap-1.5 max-md:flex max-md:justify-center`}>
                  Código de vinculación
                  <HelpTip text="Son 13 caracteres (letras y números), p.ej. geQaSJR596596. Lo encontrás en tu constancia o perfil del REPROCANN, junto a los datos de tu vinculación." href="/guias/codigo-vinculacion" linkLabel="Guía paso a paso" />
                </label>
                <input id="as-codigo" maxLength={13} className={field}
                  aria-invalid={errors.codigo_vinculacion ? true : undefined} {...register("codigo_vinculacion")} />
                {errors.codigo_vinculacion && <p className={errCls}>{errors.codigo_vinculacion.message}</p>}
                <a href="/guias/codigo-vinculacion" target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 max-md:px-1 text-sm font-medium text-pub-lime underline underline-offset-2">
                  ¿Cómo obtengo mi código? Ver la guía paso a paso
                </a>
              </div>
            </div>
          </fieldset>
        </Item>

        <Item>
          <fieldset className="rounded-md border border-pub-line-dark p-4">
            <legend className="px-1 max-md:mx-auto text-sm font-semibold text-pub-lime">Tu domicilio</legend>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="as-domicilio" className={labelCls}>Calle y número</label>
                <input id="as-domicilio" autoComplete="street-address" className={field}
                  aria-invalid={errors.domicilio ? true : undefined} {...register("domicilio")} />
                {errors.domicilio && <p className={errCls}>{errors.domicilio.message}</p>}
              </div>
              <div>
                <label htmlFor="as-localidad" className={labelCls}>Localidad</label>
                <input id="as-localidad" autoComplete="address-level2" className={field}
                  aria-invalid={errors.localidad ? true : undefined} {...register("localidad")} />
                {errors.localidad && <p className={errCls}>{errors.localidad.message}</p>}
              </div>
              <div>
                <label htmlFor="as-provincia" className={labelCls}>Provincia</label>
                <input id="as-provincia" autoComplete="address-level1" className={field}
                  aria-invalid={errors.provincia ? true : undefined} {...register("provincia")} />
                {errors.provincia && <p className={errCls}>{errors.provincia.message}</p>}
              </div>
            </div>
          </fieldset>
        </Item>

        <Item>
          <fieldset className="rounded-md border border-pub-line-dark p-4">
            <legend className="px-1 max-md:mx-auto text-sm font-semibold text-pub-lime">Tu tratamiento</legend>
            <div className="space-y-4">
              <p className="max-md:text-center text-sm leading-relaxed text-pub-on-night-dim">
                Subí tu <strong className="text-pub-on-night">Consentimiento Informado</strong>: el documento firmado por tu médico tratante, que ya tenés si tenés REPROCANN.
                De ahí tomamos tu médico, su matrícula y tu diagnóstico.
              </p>
              <FileUploadCard
                compact
                tone="dark"
                ariaLabel="Adjuntar el consentimiento informado"
                dropLabel="Elegí tu consentimiento informado o arrastralo acá."
                hint="PDF, JPG, PNG o WebP. Si pesa mucho, se comprime solo."
                accept={PROOF_ACCEPT}
                files={up.items}
                onFilesChange={(fs) => void pickConsent(fs[0])}
                onFileRemove={() => {
                  up.clear();
                  setConsent(null);
                }}
              />
              {consentError && <p role="alert" className={errCls}>{consentError}</p>}
              {!consent && !manual && (
                <button type="button" onClick={() => setManual(true)} className="text-sm font-medium text-pub-lime underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                  No lo tengo a mano: cargar los datos a mano
                </button>
              )}
              {!consent && manual && (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="as-medico" className={labelCls}>Médico tratante</label>
                    <input id="as-medico" className={field}
                      aria-invalid={errors.medico_tratante || manualError ? true : undefined} {...register("medico_tratante")} />
                    {errors.medico_tratante && <p className={errCls}>{errors.medico_tratante.message}</p>}
                  </div>
                  <div>
                    <label htmlFor="as-matricula" className={labelCls}>Matrícula del médico</label>
                    <input id="as-matricula" className={field}
                      aria-invalid={errors.medico_matricula || manualError ? true : undefined} {...register("medico_matricula")} />
                    {errors.medico_matricula && <p className={errCls}>{errors.medico_matricula.message}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="as-diagnostico" className={`${labelCls} inline-flex items-center gap-1.5 max-md:flex max-md:justify-center`}>
                      Diagnóstico
                      <HelpTip text="El diagnóstico que fundamenta tu tratamiento, tal como figura en tu historia clínica o receta. Solo lo ve el personal de la asociación." />
                    </label>
                    <textarea id="as-diagnostico" rows={3} maxLength={600} className={field}
                      aria-invalid={errors.diagnostico || manualError ? true : undefined} {...register("diagnostico")} />
                    {errors.diagnostico && <p className={errCls}>{errors.diagnostico.message}</p>}
                  </div>
                  {manualError && <p role="alert" className={`${errCls} sm:col-span-2`}>Completá médico, matrícula y diagnóstico, o subí tu consentimiento informado.</p>}
                </div>
              )}
            </div>
          </fieldset>
        </Item>

        <Item>
          <div className="flex flex-col items-center gap-2">
            <label className="flex max-w-md cursor-pointer items-start gap-3 text-left">
              <input id="as-consent" type="checkbox" className="peer sr-only"
                aria-invalid={errors.consentimiento ? true : undefined} {...register("consentimiento")} />
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border-2 border-pub-line-dark bg-pub-night text-pub-night transition peer-checked:border-pub-lime peer-checked:bg-pub-lime peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pub-lime peer-aria-[invalid=true]:border-red-500">
                <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
              </span>
              <span className="text-sm leading-relaxed text-pub-on-night-dim">
                Acepto que {brand.name} guarde mis datos para gestionar mi asociación, de acuerdo con
                la Ley 25.326 de Protección de Datos Personales. Más información en la{" "}
                <a href="/privacidad" className="font-medium text-pub-lime underline underline-offset-2">
                  política de privacidad
                </a>.
              </span>
            </label>
            {errors.consentimiento && <p className={errCls}>{errors.consentimiento.message}</p>}
          </div>
        </Item>

        <Item>
          {serverError && (
            <p role="alert" className="mb-4 rounded-md border border-red-500 bg-red-950/40 p-3 text-center text-sm text-red-300">
              {serverError}
            </p>
          )}
          <div className="flex justify-center">
            <button type="submit" disabled={isSubmitting}
              className="inline-flex min-h-11 items-center rounded-md max-md:w-full max-md:min-h-[51px] max-md:justify-center max-md:rounded-full max-md:px-8 max-md:text-base bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:opacity-60">
              {isSubmitting ? "Preparando documento…" : "Continuar a la firma"}
            </button>
          </div>
        </Item>
      </motion.div>
      {doc && (
        <FirmaStage
          doc={doc}
          submitting={signing}
          error={signError}
          onBack={() => setDoc(null)}
          onConfirm={onSign}
        />
      )}
    </form>
  );
}
