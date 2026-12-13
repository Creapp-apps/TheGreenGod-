"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Columns3, Loader2 } from "lucide-react";
import { getLeadOnboardingStep, sendConversationToOnboarding, sendToOnboarding } from "@/app/admin/incorporacion/actions";
import type { OnboardingStep } from "@/lib/incorporacion/steps";
import { STEP_LABEL } from "@/components/admin/incorporacion/card";

const ERRORS: Record<string, string> = {
  ya_es_socio: "Esta persona ya es socia.",
  conversacion_inexistente: "No encontramos esta conversación.",
  lead_inexistente: "No encontramos la solicitud de esta persona.",
};

/** Botón del chat: manda a la persona al tablero de Incorporación («En proceso»). Si ya está, muestra en qué columna. */
export function SendToOnboardingButton({ leadId, conversationId }: { leadId: string | null; conversationId: string }) {
  const [step, setStep] = useState<OnboardingStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    setStep(null);
    setError(null);
    if (!leadId) return;
    getLeadOnboardingStep(leadId)
      .then((s) => alive && setStep(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [leadId, conversationId]);

  if (step) {
    return (
      <Link
        href="/admin/incorporacion"
        title="Ver en el tablero de Incorporación"
        className="ml-auto inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-800"
      >
        <Columns3 className="size-3" aria-hidden /> En incorporaciones · {STEP_LABEL[step]}
      </Link>
    );
  }

  return (
    <span className="ml-auto flex flex-col items-end gap-0.5">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await sendConversationToOnboarding(conversationId);
            if (res.ok && res.step) setStep(res.step);
            else setError(ERRORS[res.error ?? ""] ?? "No pudimos enviarla. Probá de nuevo.");
          })
        }
        className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs disabled:opacity-60"
      >
        {pending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Columns3 className="size-3" aria-hidden />}
        Enviar a incorporaciones
      </button>
      {error && (
        <span role="alert" className="text-[10px] text-red-600">
          {error}
        </span>
      )}
    </span>
  );
}

/** Igual que el del chat, pero desde la solicitud (panel de la Bandeja): manda a la persona a «En proceso» del tablero. */
export function SendLeadToOnboardingButton({ leadId }: { leadId: string }) {
  const [step, setStep] = useState<OnboardingStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    setStep(null);
    setError(null);
    getLeadOnboardingStep(leadId)
      .then((s) => alive && setStep(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [leadId]);

  if (step) {
    return (
      <Link href="/admin/incorporacion" className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-emerald-800">
        <Columns3 className="size-4" aria-hidden /> En incorporaciones · {STEP_LABEL[step]}
      </Link>
    );
  }
  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await sendToOnboarding(leadId);
            if (res.ok && res.step) setStep(res.step);
            else setError(ERRORS[res.error ?? ""] ?? "No pudimos enviarla. Probá de nuevo.");
          })
        }
        className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50 disabled:opacity-60"
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Columns3 className="size-4" aria-hidden />}
        Enviar a incorporaciones
      </button>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
