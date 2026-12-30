"use client";

import { LegajoDocs, type ExtraDocRow } from "./legajo-docs";
import type { LegajoDocKind } from "@/lib/socios/legajo";
import type { MemberFile } from "@/lib/socios/member-extras";

const REQUIRED: readonly LegajoDocKind[] = ["consent_reprocann", "dni_frente", "dni_dorso", "credencial", "credencial_dorso"];

/** Documentación obligatoria del alta: lo que está y lo que falta, con la carga ahí mismo. Solicitud y DJ se firman desde Incorporación. */
export function RequiredDocs({ memberId, files, firmas }: { memberId: string; files: MemberFile[]; firmas: { solicitud: boolean; dj: boolean } }) {
  const extra: ExtraDocRow[] = [
    { label: "Solicitud de alta (membresía)", done: firmas.solicitud, hint: "Se firma online o en papel desde Incorporación, en la solicitud de origen." },
    { label: "Declaración jurada", done: firmas.dj, hint: "Se firma online o en papel desde Incorporación, en la solicitud de origen." },
  ];
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-lg font-semibold">Documentación obligatoria</h3>
        <p className="text-sm text-neutral-600">Lo que falta para completar el legajo. Cargalo acá y se marca solo.</p>
      </div>
      <LegajoDocs memberId={memberId} files={files} queued={{}} onQueue={() => {}} only={REQUIRED} extra={extra} />
    </section>
  );
}
