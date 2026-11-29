"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { getPublicAvailability, publicBookAppointment } from "@/app/(public)/actions";
import { publicBookingSchema } from "@/lib/publico/schemas";
import { BOOKING_SUCCESS, bookingErrorMessage } from "@/lib/publico/booking-messages";
import { bookingRange, groupSlotsByDay, slotDurationMin } from "@/lib/publico/booking-slots";
import type { Slot } from "@/lib/turnos/slots";

type FormIn = z.input<typeof publicBookingSchema>;
type FormOut = z.output<typeof publicBookingSchema>;
export type BookingDoctor = { id: string; full_name: string; especialidad: string | null };

const RANGE_DAYS = 21;

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700";
const field =
  "w-full rounded-md border border-pub-line bg-white px-3 py-2.5 text-base text-pub-ink placeholder:text-pub-muted/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-green-700 aria-[invalid=true]:border-red-700";
const labelCls = "mb-1 block text-sm font-medium text-pub-ink";
const errCls = "mt-1 text-sm text-red-800";
const h2Cls = "font-pub-serif text-2xl font-semibold leading-tight text-pub-ink outline-none";

type Status = "idle" | "loading" | "ready" | "error";

const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

export function BookingFlow({ doctors, tz = DEFAULT_TZ }: { doctors: BookingDoctor[]; tz?: string }) {
  const [doctorId, setDoctorId] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [selected, setSelected] = useState<Slot | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const reqId = useRef(0);
  const slotsHeadingRef = useRef<HTMLHeadingElement>(null);
  const dataHeadingRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  if (doctors.length === 0) {
    return (
      <p role="status" className="rounded-md border border-pub-line bg-pub-mist p-5 text-pub-ink">
        Por ahora no hay profesionales con agenda abierta. Dejanos tus datos en el formulario de
        contacto y te escribimos apenas haya turnos.
      </p>
    );
  }

  if (done) {
    return (
      <div
        ref={doneRef}
        tabIndex={-1}
        role="status"
        className="rounded-md border border-pub-green-600 bg-pub-green-100 p-6 outline-none"
      >
        <h2 className="font-pub-serif text-2xl font-semibold text-pub-green-800">
          Recibimos tu reserva
        </h2>
        <p className="mt-2 text-base font-medium text-pub-green-800">{BOOKING_SUCCESS}</p>
        <p className="mt-2 text-sm text-pub-green-800">
          Hasta entonces, tu turno figura como pendiente: todavía no está confirmado ni abonado.
        </p>
      </div>
    );
  }

  const chosenDoctor = doctors.find((d) => d.id === doctorId);

  return (
    <div className="space-y-12">
      <section aria-labelledby="paso-profesional">
        <h2 id="paso-profesional" className={h2Cls}>
          Elegí profesional
        </h2>
        <label htmlFor="bk-doctor" className="sr-only">
          Profesional
        </label>
        <select
          id="bk-doctor"
          value={doctorId}
          onChange={(e) => onDoctorChange(e.target.value)}
          className={`${field} mt-4`}
        >
          <option value="">Seleccioná un profesional</option>
          {doctors.map((d) => (
            <option key={d.id} value={d.id}>
              {d.full_name}
              {d.especialidad ? ` · ${d.especialidad}` : ""}
            </option>
          ))}
        </select>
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
            {status === "loading" && <p className="text-pub-muted">Buscando horarios…</p>}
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
                        <li key={slot.starts_at}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => pick(slot)}
                            className={`min-h-11 min-w-20 rounded-md border px-3 text-base font-medium ${focus} ${
                              on
                                ? "border-pub-green-700 bg-pub-green-700 text-white"
                                : "border-pub-line bg-white text-pub-ink hover:border-pub-green-600 hover:bg-pub-mist"
                            }`}
                          >
                            {time}
                          </button>
                        </li>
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

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="bk-dni" className={labelCls}>
                  DNI
                </label>
                <input
                  id="bk-dni"
                  inputMode="numeric"
                  autoComplete="off"
                  className={field}
                  aria-invalid={errors.dni ? true : undefined}
                  aria-describedby={errors.dni ? "bk-dni-err" : undefined}
                  {...register("dni")}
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
                <input
                  id="bk-telefono"
                  type="tel"
                  autoComplete="tel"
                  className={field}
                  aria-invalid={errors.telefono ? true : undefined}
                  aria-describedby={errors.telefono ? "bk-telefono-err" : undefined}
                  {...register("telefono")}
                />
                {errors.telefono && (
                  <p id="bk-telefono-err" className={errCls}>
                    {errors.telefono.message}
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
                  Acepto que The Green God guarde mis datos para gestionar esta reserva, de acuerdo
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
              className={`inline-flex min-h-11 items-center rounded-md bg-pub-green-700 px-6 text-base font-semibold text-white hover:bg-pub-green-800 disabled:opacity-60 ${focus}`}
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
