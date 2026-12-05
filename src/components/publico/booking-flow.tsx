"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { GreenLoader } from "@/components/publico/green-loader";
import { AsociacionSuccess } from "@/components/publico/asociacion/asociacion-success";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { getPublicAvailability, publicBookAppointment } from "@/app/(public)/actions";
import { publicBookingSchema } from "@/lib/publico/schemas";
import { LINK_CODE_MAX, normalizeLinkCode } from "@/lib/reprocann/link-code";
import { BOOKING_SUCCESS, bookingErrorMessage } from "@/lib/publico/booking-messages";
import { bookingRange, groupSlotsByDay, slotDurationMin } from "@/lib/publico/booking-slots";
import { PhoneField } from "@/components/publico/phone-field";
import { DoctorPicker, type PickerDoctor } from "@/components/publico/doctor-picker";
import type { Slot } from "@/lib/turnos/slots";

type FormIn = z.input<typeof publicBookingSchema>;
type FormOut = z.output<typeof publicBookingSchema>;
export type BookingDoctor = PickerDoctor;

const RANGE_DAYS = 21;
const SUCCESS_REDIRECT_MS = 5500;

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700";
const field =
  "w-full max-md:min-h-[50px] max-md:rounded-xl max-md:px-4 max-md:text-left max-md:font-medium rounded-md border border-pub-line bg-white px-3 py-2.5 text-base text-pub-ink placeholder:text-pub-muted/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-green-700 aria-[invalid=true]:border-red-700";
const labelCls = "mb-1 block max-md:px-1 max-md:text-left text-sm font-medium text-pub-ink";
const errCls = "mt-1 max-md:px-1 max-md:text-left text-sm text-red-800";
const h2Cls = "max-md:text-center font-pub-serif text-2xl font-semibold leading-tight text-pub-ink outline-none";

type Status = "idle" | "loading" | "ready" | "error";

const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

export function BookingFlow({
  doctors,
  tz = DEFAULT_TZ,
  compact = false,
  initialCode = "",
  onDone,
}: {
  doctors: BookingDoctor[];
  tz?: string;
  compact?: boolean;
  /** Código de vinculación ya ingresado en el asistente previo. */
  initialCode?: string;
  /** Se llama ~5s después de reservar. Sin esto, redirige a la home. */
  onDone?: () => void;
}) {
  const brand = useBrandIdentity();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [doctorId, setDoctorId] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [selected, setSelected] = useState<Slot | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const reqId = useRef(0);
  const slotsHeadingRef = useRef<HTMLHeadingElement>(null);
  const dataHeadingRef = useRef<HTMLHeadingElement>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(publicBookingSchema),
    shouldFocusError: true,
    defaultValues: {
      nombre: "",
      dni: "",
      codigoVinculacion: initialCode,
      telefono: "",
      email: "",
      website: "",
      doctorId: "",
      startsAt: "",
      durationMin: 0,
    },
  });

  const groups = useMemo(() => groupSlotsByDay(slots, tz), [slots, tz]);

  async function loadSlots(id: string) {
    const mine = ++reqId.current;
    setStatus("loading");
    setSlots([]);
    try {
      const res = await getPublicAvailability(id, bookingRange(RANGE_DAYS, Date.now(), tz));
      if (mine !== reqId.current) return; // respuesta vieja
      setSlots(res);
      setStatus("ready");
    } catch {
      if (mine !== reqId.current) return;
      setStatus("error");
    }
  }

  function clearSelection() {
    setSelected(null);
    setValue("startsAt", "");
    setValue("durationMin", 0);
  }

  function onDoctorChange(id: string) {
    setDoctorId(id);
    setServerError(null);
    clearSelection();
    setValue("doctorId", id);
    if (!id) {
      reqId.current++;
      setSlots([]);
      setStatus("idle");
      return;
    }
    void loadSlots(id);
  }

  function pick(slot: Slot) {
    setSelected(slot);
    setServerError(null);
    setValue("startsAt", slot.starts_at, { shouldValidate: false });
    setValue("durationMin", slotDurationMin(slot), { shouldValidate: false });
    // Foco al paso siguiente una vez renderizado.
    setTimeout(() => dataHeadingRef.current?.focus(), 0);
  }

  async function onSubmit(values: FormOut) {
    setServerError(null);
    try {
      const res = await publicBookAppointment(values);
      if (res.ok) {
        setDone(true);
        return;
      }
      setServerError(bookingErrorMessage(res.error));
      if (res.error === "slot_ocupado") {
        clearSelection();
        await loadSlots(doctorId);
        slotsHeadingRef.current?.focus();
      }
    } catch {
      setServerError(bookingErrorMessage("error"));
    }
  }

  // Ref al callback: un onDone inline cambia en cada render del padre y reiniciaría el timer.
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(
      () => (onDoneRef.current ? onDoneRef.current() : router.push("/")),
      SUCCESS_REDIRECT_MS,
    );
    return () => clearTimeout(t);
  }, [done, router]);

  if (done) {
    return (
      <div
        className={`flex items-center justify-center ${compact ? "min-h-[60vh]" : "min-h-[26rem]"}`}
      >
        <AsociacionSuccess
          tone="light"
          title="¡Reserva recibida!"
          message={BOOKING_SUCCESS}
          note="Tu turno figura como pendiente: todavía no está confirmado ni abonado. Te llevamos al inicio…"
        />
      </div>
    );
  }

  let slotIndex = 0;
  const chosenDoctor = doctors.find((d) => d.id === doctorId);

  return (
    <div className={compact ? "space-y-8" : "space-y-12"}>
      <section aria-labelledby="paso-profesional">
        <h2 id="paso-profesional" className={h2Cls}>
          Elegí profesional
        </h2>
        <DoctorPicker doctors={doctors} value={doctorId} onChange={onDoctorChange} compact={compact} />
      </section>

      {doctorId && (
        <section aria-labelledby="paso-horario">
          <h2 id="paso-horario" ref={slotsHeadingRef} tabIndex={-1} className={h2Cls}>
            Elegí horario
          </h2>
          {chosenDoctor && (
            <p className="mt-1 text-sm text-pub-muted">
              Próximos turnos de {chosenDoctor.full_name}. Horarios de Argentina.
            </p>
          )}
          <div aria-live="polite" className="mt-4">
            {status === "loading" && <GreenLoader />}
            {status === "error" && (
              <p role="alert" className="text-red-900">
                No pudimos cargar los horarios.{" "}
                <button
                  type="button"
                  onClick={() => void loadSlots(doctorId)}
                  className={`font-medium underline underline-offset-2 ${focus}`}
                >
                  Reintentar
                </button>
              </p>
            )}
            {status === "ready" && groups.length === 0 && (
              <p className="rounded-md border border-pub-line bg-pub-mist p-4 text-pub-ink">
                No hay horarios disponibles en los próximos días. Probá con otro profesional o
                volvé más tarde.
              </p>
            )}
          </div>
          {status === "ready" && groups.length > 0 && (
            <div className="mt-2 space-y-6">
              {groups.map((g) => (
                <div key={g.key} role="group" aria-labelledby={`dia-${g.key}`}>
                  <h3 id={`dia-${g.key}`} className="text-base font-semibold text-pub-ink">
                    {g.label}
                  </h3>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {g.slots.map(({ slot, time }) => {
                      const on = selected?.starts_at === slot.starts_at;
                      return (
                        <motion.li
                          key={slot.starts_at}
                          initial={reduceMotion ? false : { opacity: 0, x: 14 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: 0.28, delay: Math.min(slotIndex++, 24) * 0.045 }}
                        >
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => pick(slot)}
                            className={`min-h-11 min-w-20 rounded-full border px-4 text-base font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:shadow-lg hover:shadow-pub-green-700/15 active:translate-y-0 active:duration-100 ${focus} ${
                              on
                                ? "border-pub-green-700 bg-pub-green-700 text-white shadow-md shadow-pub-green-700/25"
                                : "border-pub-line bg-white text-pub-ink hover:border-pub-green-600 hover:bg-pub-mist"
                            }`}
                          >
                            {time}
                          </button>
                        </motion.li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {selected && (
        <section aria-labelledby="paso-datos">
          <h2 id="paso-datos" ref={dataHeadingRef} tabIndex={-1} className={h2Cls}>
            Tus datos
          </h2>
          <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="mt-4 space-y-4">
            {/* Honeypot: fuera de pantalla (no display:none) para que los bots lo completen. */}
            <div
              aria-hidden="true"
              className="absolute -left-[9999px] h-px w-px overflow-hidden"
              data-testid="booking-honeypot"
            >
              <label>
                No completar este campo
                <input type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
              </label>
            </div>

            <div>
              <label htmlFor="bk-nombre" className={labelCls}>
                Nombre y apellido
              </label>
              <input
                id="bk-nombre"
                autoComplete="name"
                className={field}
                aria-invalid={errors.nombre ? true : undefined}
                aria-describedby={errors.nombre ? "bk-nombre-err" : undefined}
                {...register("nombre")}
              />
              {errors.nombre && (
                <p id="bk-nombre-err" className={errCls}>
                  {errors.nombre.message}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="bk-codigo" className={labelCls}>
                Código de vinculación REPROCANN
              </label>
              <input
                id="bk-codigo"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={LINK_CODE_MAX + 7}
                className={field}
                aria-invalid={errors.codigoVinculacion ? true : undefined}
                aria-describedby={errors.codigoVinculacion ? "bk-codigo-err" : "bk-codigo-help"}
                {...register("codigoVinculacion", {
                  onChange: (e) => {
                    e.target.value = normalizeLinkCode(e.target.value).slice(0, LINK_CODE_MAX);
                  },
                })}
              />
              {errors.codigoVinculacion ? (
                <p id="bk-codigo-err" className={errCls}>
                  {errors.codigoVinculacion.message}
                </p>
              ) : (
                <p id="bk-codigo-help" className="mt-1 max-md:px-1 max-md:text-left text-sm text-pub-ink/70">
                  Lo necesitamos para tu consulta.{" "}
                  <a href="/guias/reprocann" target="_blank" rel="noreferrer" className="font-medium underline">
                    ¿No lo tenés? Te guiamos paso a paso
                  </a>
                </p>
              )}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="bk-dni" className={labelCls}>
                  DNI
                </label>
                <input
                  id="bk-dni"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  autoComplete="off"
                  className={field}
                  aria-invalid={errors.dni ? true : undefined}
                  aria-describedby={errors.dni ? "bk-dni-err" : undefined}
                  {...register("dni", {
                    onChange: (e) => {
                      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 8);
                    },
                  })}
                />
                {errors.dni && (
                  <p id="bk-dni-err" className={errCls}>
                    {errors.dni.message}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="bk-telefono" className={labelCls}>
                  Teléfono
                </label>
                <PhoneField
                  id="bk-telefono"
                  invalid={!!errors.telefono}
                  describedBy={errors.telefono ? "bk-telefono-err" : "bk-telefono-help"}
                  onValue={(v) => setValue("telefono", v, { shouldValidate: !!errors.telefono })}
                />
                <input type="hidden" {...register("telefono")} />
                {errors.telefono ? (
                  <p id="bk-telefono-err" className={errCls}>
                    {errors.telefono.message}
                  </p>
                ) : (
                  <p id="bk-telefono-help" className="mt-1 max-md:px-1 max-md:text-left text-sm text-pub-muted">
                    Sin 0 ni 15. Ej: 11 5555 0000
                  </p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="bk-email" className={labelCls}>
                Email
              </label>
              <input
                id="bk-email"
                type="email"
                autoComplete="email"
                className={field}
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? "bk-email-err" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="bk-email-err" className={errCls}>
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-start gap-3">
                <input
                  id="bk-consent"
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-pub-green-700"
                  aria-invalid={errors.consentimiento ? true : undefined}
                  aria-describedby={errors.consentimiento ? "bk-consent-err" : undefined}
                  {...register("consentimiento")}
                />
                <label htmlFor="bk-consent" className="text-sm leading-relaxed text-pub-ink">
                  Acepto que {brand.name} guarde mis datos para gestionar esta reserva, de acuerdo
                  con la Ley 25.326 de Protección de Datos Personales. Entiendo que la reserva queda
                  pendiente hasta que una persona del equipo me contacte para confirmarla, y que el
                  pago lo coordina el club. Puedo pedir acceso, corrección o eliminación de mis datos
                  cuando quiera. Más información en la{" "}
                  <a
                    href="/privacidad"
                    className="font-medium text-pub-green-700 underline underline-offset-2"
                  >
                    política de privacidad
                  </a>
                  .
                </label>
              </div>
              {errors.consentimiento && (
                <p id="bk-consent-err" className={errCls}>
                  {errors.consentimiento.message}
                </p>
              )}
            </div>

            <div aria-live="assertive">
              {serverError && (
                <p
                  role="alert"
                  className="rounded-md border border-red-700 bg-red-50 p-3 text-sm text-red-900"
                >
                  {serverError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className={`inline-flex min-h-11 items-center rounded-md max-md:w-full max-md:min-h-[51px] max-md:justify-center max-md:rounded-full max-md:px-8 max-md:text-base bg-pub-green-700 px-6 text-base font-semibold text-white hover:bg-pub-green-800 disabled:opacity-60 ${focus}`}
            >
              {isSubmitting ? "Reservando…" : "Reservar consulta"}
            </button>
          </form>
        </section>
      )}

      {/* Error de slot ocupado cuando el formulario ya se cerró. */}
      {!selected && serverError && (
        <p role="alert" className="rounded-md border border-red-700 bg-red-50 p-3 text-sm text-red-900">
          {serverError}
        </p>
      )}
    </div>
  );
}
