"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { useEffect, useState } from "react";
import { BookOpen, Check, HelpCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion, type Variants } from "motion/react";
import type { z } from "zod";
import { previewDeclaracion, submitAsociacion } from "@/app/(public)/actions";
import { asociacionWebDatosSchema as asociacionDatosSchema } from "@/lib/publico/schemas";
import { PhoneField } from "@/components/publico/phone-field";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { leadErrorMessage } from "@/lib/publico/lead-messages";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { DatePicker, ageFromDate } from "@/components/publico/date-picker";
import { AsociacionCelebration } from "./asociacion-celebration";
import { FirmaStage } from "./firma-stage";
import { DocsStage } from "./docs-stage";
import type { DocKind } from "@/lib/asociacion/documentos";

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

export function AsociacionForm({ onClose }: { onClose?: () => void } = {}) {
  const brand = useBrandIdentity();
  const reduced = prefersReducedMotion();
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [dob, setDob] = useState<Date | null>(null);
  // Paso 2: declaración jurada + firma. Los datos validados del paso 1 se guardan acá.
  const [datos, setDatos] = useState<FormOut | null>(null);
  const [doc, setDoc] = useState<DjDocument | null>(null);
  // Solicitud de membresía: se firma en el paso de documentos; la firma espera acá hasta enviar (el servidor rearma el texto).
  const [solicitud, setSolicitud] = useState<DjDocument | null>(null);
  const [firmaAlta, setFirmaAlta] = useState<string | null>(null);
  const [firmaAltaAt, setFirmaAltaAt] = useState<string | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  // Enviada: la hoja firmada se dispersa y recién después se muestra el cierre.
  const [sent, setSent] = useState(false);
  // Paso de documentos (DNI y credencial) entre los datos y la firma.
  const [docsDone, setDocsDone] = useState(false);
  const [docRefs, setDocRefs] = useState<Partial<Record<DocKind, { file: string; name: string }>>>({});
  const [cultivoOk, setCultivoOk] = useState(false);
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

  // Paso 1 -> 2: arma la declaración jurada con los datos cargados y abre la hoja para firmar.
  async function onContinue(values: FormOut) {
    setServerError(null);
    setSignError(null);
    try {
      const res = await previewDeclaracion(values);
      if (res.ok) {
        setDatos(values);
        setDocsDone(false);
        // Si los datos cambiaron, el texto de la solicitud cambió: hay que firmarla de nuevo.
        if (JSON.stringify(res.solicitud) !== JSON.stringify(solicitud)) setFirmaAlta(null);
        setSolicitud(res.solicitud);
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
      const { consentimiento, ...otros } = docRefs;
      const res = await submitAsociacion({ ...datos, firma, firma_alta: firmaAlta, firma_alta_at: firmaAltaAt, documentos: otros, consentimiento_doc: consentimiento ?? null, cultivo_ok: cultivoOk });
      if (res.ok) setSent(true);
      else setSignError(leadErrorMessage(res.error, res.retryAfter));
    } catch {
      setSignError(leadErrorMessage("error"));
    } finally {
      setSigning(false);
    }
  }

  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setDone(true), reduced ? 150 : 1250);
    return () => clearTimeout(t);
  }, [sent, reduced]);

  if (done) {
    return <AsociacionCelebration onClose={onClose} />;
  }

  return (
    <form onSubmit={handleSubmit(onContinue)} noValidate className="@container">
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
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @md:grid-cols-2">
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
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @md:grid-cols-2">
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
                  setValue("fecha_nacimiento", `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
                }}
              />
              {errors.edad && <p id="as-edad-err" className={errCls}>{errors.edad.message?.includes("18") ? errors.edad.message : "Elegí tu fecha de nacimiento."}</p>}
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
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0">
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
          <fieldset className="min-w-0 rounded-md border border-pub-line-dark p-4">
            <legend className="px-1 max-md:mx-auto text-sm font-semibold text-pub-lime">Datos de tu REPROCANN</legend>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @md:grid-cols-2">
              <div>
                <label htmlFor="as-codigo" className={`${labelCls} inline-flex items-center gap-1.5 max-md:flex max-md:justify-center`}>
                  Código de vinculación
                  <HelpTip text="Son 13 caracteres (letras y números), p.ej. geQaSJR596596. Lo encontrás en tu constancia o perfil del REPROCANN, junto a los datos de tu vinculación." href="/guias/codigo-vinculacion" linkLabel="Guía paso a paso" />
                </label>
                <input id="as-codigo" maxLength={13} className={field}
                  aria-invalid={errors.codigo_vinculacion ? true : undefined} {...register("codigo_vinculacion")} />
                {errors.codigo_vinculacion && <p className={errCls}>{errors.codigo_vinculacion.message}</p>}
                <a href="/guias/codigo-vinculacion" target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-pub-lime/60 bg-pub-lime/10 px-4 text-sm font-semibold text-pub-lime transition hover:bg-pub-lime hover:text-pub-night active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime max-md:w-full max-md:justify-center">
                  <BookOpen className="size-4" aria-hidden="true" />
                  ¿Cómo obtengo mi código? Ver la guía paso a paso
                </a>
              </div>
            </div>
          </fieldset>
        </Item>

        <Item>
          <fieldset className="min-w-0 rounded-md border border-pub-line-dark p-4">
            <legend className="px-1 max-md:mx-auto text-sm font-semibold text-pub-lime">Tu domicilio</legend>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @md:grid-cols-2">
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
            <motion.button type="submit" disabled={isSubmitting || Boolean(doc)}
              whileHover={reduced || isSubmitting || doc ? undefined : { scale: 1.05 }}
              whileTap={reduced || isSubmitting || doc ? undefined : { scale: 0.97 }}
              transition={{ type: "spring", stiffness: 380, damping: 26 }}
              className="inline-flex min-h-11 items-center rounded-md max-md:w-full max-md:min-h-[51px] max-md:justify-center max-md:rounded-full max-md:px-8 max-md:text-base bg-pub-lime px-6 text-base font-semibold text-pub-night transition-[filter,opacity] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:opacity-60">
              {/* Se queda en «Preparando…» hasta que la pantalla siguiente tapa el formulario: si no, vuelve un instante a «Continuar» y parpadea. */}
              {isSubmitting || doc ? "Preparando documento…" : "Continuar a la firma"}
            </motion.button>
          </div>
        </Item>
      </motion.div>
      <AnimatePresence>
      {doc && solicitud && !docsDone && (
        <DocsStage
          key="docs"
          solicitud={solicitud}
          solicitudFirmada={!!firmaAlta}
          onSignSolicitud={async (firma) => {
            setFirmaAlta(firma);
            setFirmaAltaAt(new Date().toISOString());
            return { ok: true };
          }}
          initial={docRefs}
          cultivoOk={cultivoOk}
          onBack={() => setDoc(null)}
          onDone={() => setDocsDone(true)}
          onUploaded={(kind, ref) =>
            setDocRefs((d) => {
              const next = { ...d };
              if (ref) next[kind] = ref;
              else delete next[kind];
              return next;
            })
          }
          onCultivo={setCultivoOk}
        />
      )}
      {doc && docsDone && (
        <FirmaStage
          key="firma"
          doc={doc}
          submitting={signing}
          leaving={sent}
          error={signError}
          onBack={() => setDocsDone(false)}
          onConfirm={onSign}
        />
      )}
      </AnimatePresence>
    </form>
  );
}
