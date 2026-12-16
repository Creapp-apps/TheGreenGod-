"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, CircleCheck } from "lucide-react";
import { getGuide } from "@/lib/publico/guias";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { BookingFlow, type BookingDoctor } from "@/components/publico/booking-flow";
import { checkActiveMember, type DoctorPayment } from "@/app/(public)/actions";
import { ActiveMemberNotice } from "./active-member-notice";
import { PaymentStep, ProfessionalStep } from "./payment-step";
import { IntakeStep } from "./intake-step";
import { CodeStep } from "./code-step";
import { PostBooking } from "./post-booking";
import type { BookingTicket } from "@/lib/turnos/booking-ticket";
import { IntakeIntro } from "./intake-intro";
import type { IntakeValues } from "@/lib/turnos/intake";
import type { PaymentProof } from "@/lib/turnos/payment-proof";
import { LinkCodeWizard } from "./link-code-wizard";
import { completeStep, parseWizard, serializeWizard, WIZARD_STORAGE_KEY, type WizardState } from "./wizard-state";

// El último paso de la guía («lo coordinamos nosotros») es informativo: en el asistente se termina al obtener el código.
const STEPS = (getGuide("reprocann")?.steps ?? []).slice(0, -1);
const btn =
  "group inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-bold max-md:min-h-[51px] max-md:rounded-full max-md:text-base transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

function readStored(): WizardState {
  try {
    return parseWizard(window.sessionStorage.getItem(WIZARD_STORAGE_KEY), STEPS.length);
  } catch {
    return { phase: "pregunta" };
  }
}

export function LinkCodeGate({
  doctors,
  tz,
  consulta,
  payments = [],
  compact,
  onDone,
  onFocusMode,
}: {
  doctors: BookingDoctor[];
  tz?: string;
  /** «Valor consulta médica» que cargó la ONG en Ajustes; vacío = no se muestra ningún precio. */
  consulta?: string;
  /** Datos de cobro de los médicos; si hay alguno, es el primer paso tras la bienvenida. */
  payments?: DoctorPayment[];
  compact?: boolean;
  onDone?: () => void;
  /** Avisa al contenedor cuando se está completando la historia clínica, para pasar a pantalla completa. */
  onFocusMode?: (on: boolean, info?: { doctorName?: string; avatarUrl?: string | null }) => void;
}) {
  const [state, setState] = useState<WizardState | null>(null);
  // La bienvenida se ve al entrar al trámite; quien ya avanzó (pasos, código, reserva) la saltea.
  const [welcomed, setWelcomed] = useState(false);
  // 0 = elegir profesional, 1 = confirmar con el pago, 2 = formulario de historia clínica, 3 = listo.
  const [stage, setStage] = useState<0 | 1 | 2 | 3>(0);
  const [proof, setProof] = useState<PaymentProof | null>(null);
  // Historia clínica completada: vive solo en memoria (datos de salud) y viaja con la reserva.
  const [intake, setIntake] = useState<IntakeValues | null>(null);
  // Aviso y aceptación → el panel se agranda ("expandiendo") → recién ahí aparece el formulario ("form").
  // Reserva ya hecha: se ofrece empezar el trámite en el REPROCANN (guía y código) sin salir del panel.
  const [booked, setBooked] = useState<{ ticket?: BookingTicket } | null>(null);
  const [intakePhase, setIntakePhase] = useState<"aviso" | "expandiendo" | "form">("aviso");
  // Profesional elegido: avanzar siempre es una decisión del paciente, aun con uno solo.
  const [payDoctor, setPayDoctor] = useState<string | null>(null);
  // Si ya es socia/o activo, se le avisa acá y no sigue con el alta (el servidor lo vuelve a comprobar al reservar).
  const [activeMember, setActiveMember] = useState<string | null>(null);

  // Se lee tras montar para no desincronizar la hidratación; si falla, arranca en la pregunta.
  useEffect(() => {
    // Solo se retoma la guía o el código; nunca se salta el pago ni la historia clínica.
    const s = readStored();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura única de storage tras montar
    setState(s.phase === "pasos" || s.phase === "codigo" ? s : { phase: "pregunta" });
  }, []);

  const inIntake = state?.phase === "pregunta" && welcomed && !(payments.length > 0 && stage < 2) && stage < 3;
  const intakeActive = inIntake && intakePhase !== "aviso";
  const focusDoctor = payments.find((p) => p.doctorId === payDoctor)?.doctorName;
  const focusAvatar = doctors.find((d) => d.id === payDoctor)?.avatar_url ?? null;
  useEffect(() => {
    onFocusMode?.(intakeActive, intakeActive ? { doctorName: focusDoctor, avatarUrl: focusAvatar } : undefined);
    return () => onFocusMode?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia el modo; el callback del padre es estable por uso
  }, [intakeActive, focusDoctor, focusAvatar]);

  useEffect(() => {
    if (intakePhase !== "expandiendo") return;
    // El formulario aparece cuando el panel ya terminó de agrandarse (la animación dura ~0,5 s).
    const t = setTimeout(() => setIntakePhase("form"), prefersReducedMotion() ? 150 : 600);
    return () => clearTimeout(t);
  }, [intakePhase]);

  function go(next: WizardState) {
    setState(next);
    try {
      window.sessionStorage.setItem(WIZARD_STORAGE_KEY, serializeWizard(next));
    } catch {
      /* sin storage: la página sigue funcionando */
    }
  }

  const reduce = useReducedMotion();
  if (!state) return <GateSkeleton />;

  // Sin ningún profesional activo, o ninguno con datos de cobro cargados, no hay a quién reservarle ni dónde pagar:
  // se corta acá, antes de la historia clínica.
  if (doctors.length === 0 || payments.length === 0) {
    return (
      <p role="alert" className="rounded-xl border border-pub-line bg-pub-mist p-5 text-base leading-relaxed text-pub-ink">
        La ONG todavía no tiene profesionales disponibles. Por favor, comunicate con alguien del equipo para recibir asistencia.
      </p>
    );
  }

  let view: React.ReactNode;
  if (booked) {
    view = <PostBooking ticket={booked.ticket} steps={STEPS} onDone={onDone} stagger={stagger} slideIn={slideIn} btnCls={btn} />;
  } else if (state.phase === "reservar") {
    view = <BookingFlow doctors={payDoctor ? doctors.filter((d) => d.id === payDoctor) : doctors} initialDoctorId={payDoctor ?? undefined} paymentProof={proof ?? undefined} intake={intake ?? undefined} onBooked={(t) => setBooked({ ticket: t })} tz={tz} compact={compact} onDone={onDone} initialCode={state.code} />;
  } else if (state.phase === "pasos") {
    view = (
      <LinkCodeWizard
        steps={STEPS}
        step={state.step}
        done={state.done}
        onStep={(n) => go({ phase: "pasos", step: n, done: state.done })}
        onComplete={(n) => go(completeStep(state, n, STEPS.length))}
      />
    );
  } else if (state.phase === "codigo") {
    view = <CodeStep onBack={() => go({ phase: "pasos", step: 0, done: [] })} onOk={(code) => go({ phase: "reservar", code })} />;
  } else if (!welcomed) {
    view = <Welcome consulta={consulta} onStart={() => setWelcomed(true)} />;
  } else if (payments.length > 0 && stage === 0) {
    view = <ProfessionalStep payments={payments} doctors={doctors} chosen={payDoctor} onChoose={setPayDoctor} onAdvance={() => setStage(1)} stagger={stagger} slideIn={slideIn} btnCls={btn} />;
  } else if (payments.length > 0 && stage === 1 && payments.some((p) => p.doctorId === payDoctor)) {
    view = (
      <PaymentStep
        payment={payments.find((p) => p.doctorId === payDoctor)!}
        consulta={consulta}
        proof={proof}
        onProof={setProof}
        onBack={() => setStage(0)}
        onContinue={() => setStage(2)}
        stagger={stagger}
        slideIn={slideIn}
        btnCls={btn}
      />
    );
  } else if (stage < 3) {
    view = intakePhase !== "form" ? (
      <IntakeIntro
        doctorName={payments.find((p) => p.doctorId === payDoctor)?.doctorName}
        busy={intakePhase === "expandiendo"}
        onAccept={() => (onFocusMode ? setIntakePhase("expandiendo") : setIntakePhase("form"))}
        onBack={payments.length > 0 ? () => setStage(1) : undefined}
        stagger={stagger}
        slideIn={slideIn}
        btnCls={btn}
      />
    ) : (
      <IntakeStep
        initial={intake}
        onBack={() => {
          setIntakePhase("aviso");
          if (payments.length > 0) setStage(1);
        }}
        onComplete={(v) => {
          void (async () => {
            const r = await checkActiveMember({ dni: v.dni, email: v.email, telefono: v.whatsapp }).catch(() => ({ socio: false as const }));
            if (r.socio) return setActiveMember(r.nombre);
            setIntake(v);
            setStage(3);
            // Siguiente paso: elegir día y horario de la videollamada. Sin guardar en sessionStorage (el código es opcional).
            setState({ phase: "reservar", code: "" });
          })();
        }}
        btnCls={btn}
        sidebar={!!onFocusMode}
      />
    );
  } else {
    view = (
      <motion.section aria-labelledby="gate-q" variants={stagger} initial="hidden" animate="show" className="space-y-5 text-center">
        <motion.h2 variants={slideIn} id="gate-q" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          ¿Ya tenés tu código de vinculación?
        </motion.h2>
        <motion.p variants={slideIn} className="mx-auto max-w-xl leading-relaxed text-pub-on-night-dim">
          Es el código que te da el REPROCANN al registrarte como paciente. Lo necesitamos para tu turno con el médico. Si
          todavía no lo tenés, te guiamos paso a paso.
        </motion.p>
        <motion.div variants={slideIn} className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => go({ phase: "codigo" })}
            className={`${btn} bg-pub-lime text-pub-night hover:brightness-110`}
          >
            Sí, ya lo tengo
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => go({ phase: "pasos", step: 0, done: [] })}
            className={`${btn} border-2 border-pub-on-night/40 text-pub-on-night hover:border-pub-lime hover:bg-pub-lime/15 hover:text-pub-lime`}
          >
            No, guiame
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
          </button>
        </motion.div>
      </motion.section>
    );
  }

  const shift = reduce ? 0 : 16;
  return (
    <>
      {activeMember !== null && <ActiveMemberNotice nombre={activeMember} onClose={() => setActiveMember(null)} />}
    <AnimatePresence mode="wait">
      <motion.div
        key={booked ? "reservado" : state.phase === "pregunta" ? (!welcomed ? "bienvenida" : payments.length > 0 && stage < 2 ? `pago-${stage}` : stage < 3 ? (intakePhase === "form" ? "formulario" : "formulario-aviso") : "pregunta") : state.phase}
        initial={{ opacity: 0, y: shift }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -shift }}
        transition={{ duration: reduce ? 0.12 : 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        {view}
      </motion.div>
    </AnimatePresence>
    </>
  );
}

/** Aparición secuencial: cada bloque entra deslizando desde la derecha, uno tras otro. */
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.12, delayChildren: 0.15 } } };
const slideIn = {
  hidden: { opacity: 0, x: 40 },
  show: { opacity: 1, x: 0, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] as const } },
};

const WELCOME_STEPS = [
  "Tenés una consulta médica por llamada, de unos 20 minutos y por única vez",
  "La Dra. carga tu documentación en el sistema",
  "La aprobación demora aprox. 72 hs hábiles",
  "Tu carnet tiene una vigencia de 3 años",
];

/** Inicio del trámite para quien todavía no tiene REPROCANN: qué se hace, en qué orden y cuánto cuesta la consulta. */
function Welcome({ consulta, onStart }: { consulta?: string; onStart: () => void }) {
  return (
    <motion.section aria-labelledby="gate-w" variants={stagger} initial="hidden" animate="show" className="space-y-5 text-left">
      <div className="space-y-2">
        <motion.h2 variants={slideIn} id="gate-w" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          Te acompañamos con tu trámite
        </motion.h2>
        <motion.p variants={slideIn} className="leading-relaxed text-pub-on-night-dim">
          Iniciar el REPROCANN es gratis y lo hacés vos desde tu casa. Así funciona:
        </motion.p>
      </div>
      <ol className="space-y-3">
        {WELCOME_STEPS.map((t) => (
          <motion.li key={t} variants={slideIn} className="flex items-center gap-3 rounded-xl border border-pub-line-dark bg-pub-night-2 p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-pub-lime/15 text-pub-lime">
              <CircleCheck className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 text-sm font-bold text-pub-on-night">{t}</span>
          </motion.li>
        ))}
      </ol>
      <motion.p variants={slideIn} className="text-sm leading-relaxed text-pub-on-night-dim">
        Todo es virtual, y si tenés dificultades con la app Mi Argentina o con algún paso, tenemos personal capacitado que te
        acompaña hasta el final.
      </motion.p>
      {consulta ? (
        <motion.p variants={slideIn} className="rounded-xl border border-pub-lime/40 bg-pub-lime/10 px-4 py-3 text-sm text-pub-on-night">
          <span className="font-bold">Consulta médica: {consulta}.</span> Es lo único que se abona: te lo confirmamos antes de reservar tu turno.
        </motion.p>
      ) : null}
      <motion.button variants={slideIn} type="button" onClick={onStart} className={`${btn} w-full bg-pub-lime text-pub-night hover:brightness-110 sm:w-auto`}>
        Empezar
        <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
      </motion.button>
    </motion.section>
  );
}

/** Esqueleto mientras se lee el estado guardado: evita que el contenido aparezca de golpe. */
function GateSkeleton() {
  return (
    <div className="space-y-5 text-center" aria-busy="true" aria-label="Cargando">
      <div className="mx-auto h-8 w-3/4 animate-pulse rounded-lg bg-pub-on-night/10" />
      <div className="mx-auto h-4 w-full max-w-xl animate-pulse rounded bg-pub-on-night/10" />
      <div className="mx-auto h-4 w-2/3 animate-pulse rounded bg-pub-on-night/10" />
      <div className="flex justify-center gap-3">
        <div className="h-11 w-40 animate-pulse rounded-lg bg-pub-on-night/10" />
        <div className="h-11 w-36 animate-pulse rounded-lg bg-pub-on-night/10" />
      </div>
    </div>
  );
}
