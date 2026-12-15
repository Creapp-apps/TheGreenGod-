"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, IdCard, LogOut, ShoppingBag } from "lucide-react";
import { salir } from "@/app/paciente/actions";
import { DispenseChat } from "./dispense-chat";

export type PatientView = { firstName: string; lastName: string; dni: string; legajo: string | null; phone: string | null; email: string | null; reprocannVence: string | null };

const tile = "flex aspect-square w-full flex-col items-center justify-center gap-4 rounded-3xl border border-pub-line-dark bg-pub-night-2/60 p-4 text-center text-xl font-semibold transition hover:border-pub-lime active:scale-[.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime sm:text-2xl";

const fmt = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : null);

/** Inicio del paciente: tres iconos grandes y nada más. */
export function PatientApp({ me }: { me: PatientView }) {
  const router = useRouter();
  const [view, setView] = useState<"inicio" | "dispensa" | "datos">("inicio");

  const exit = async () => {
    await salir();
    router.refresh();
  };

  if (view === "dispensa") return <DispenseChat me={me} onExit={() => setView("inicio")} />;

  if (view === "datos") {
    const rows: [string, string | null][] = [
      ["Nombre", `${me.firstName} ${me.lastName}`],
      ["DNI", me.dni],
      ["N° de legajo", me.legajo],
      ["Teléfono", me.phone],
      ["Email", me.email],
      ["REPROCANN vigente hasta", fmt(me.reprocannVence)],
    ];
    return (
      <div className="space-y-6">
        <button type="button" onClick={() => setView("inicio")} className="inline-flex min-h-11 items-center gap-2 text-pub-on-night-dim hover:text-pub-on-night"><ArrowLeft className="size-5" aria-hidden />Volver</button>
        <h1 className="font-pub-serif text-3xl font-semibold">Mis datos</h1>
        <dl className="divide-y divide-pub-line-dark rounded-2xl border border-pub-line-dark bg-pub-night-2/60">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-4 px-5 py-4">
              <dt className="text-sm text-pub-on-night-dim">{k}</dt>
              <dd className="text-right text-lg font-semibold">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-pub-on-night-dim">Si algo no está bien, avisale al equipo: los datos los actualiza la asociación.</p>
      </div>
    );
  }

  return (
    <div className="m-auto w-full space-y-8">
      <h1 className="text-center font-pub-serif text-3xl font-semibold">Hola, {me.firstName}</h1>
      <div className="grid grid-cols-2 gap-4">
        <button type="button" onClick={() => setView("dispensa")} className={`${tile} col-span-2 aspect-[2/1] bg-pub-lime text-pub-night hover:brightness-95`}>
          <ShoppingBag className="size-14" aria-hidden />Dispensarme
        </button>
        <button type="button" onClick={() => setView("datos")} className={tile}><IdCard className="size-12" aria-hidden />Mis datos</button>
        <button type="button" onClick={exit} className={tile}><LogOut className="size-12" aria-hidden />Salir</button>
      </div>
    </div>
  );
}
