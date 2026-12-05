import Link from "next/link";
import { AlertTriangle, CalendarClock, ClipboardList, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth/roles";
import { getPanelData } from "../clinica/actions";
import { getMyProfile } from "../configuracion/actions";
import { fmtDay, ghostBtn } from "@/components/admin/clinica/messages";

export const dynamic = "force-dynamic";

function Kpi({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: number; tone: string }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm">
      <span className={`grid size-11 place-items-center rounded-xl ${tone}`}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div>
        <p className="text-2xl font-semibold leading-none">{value}</p>
        <p className="mt-1 text-sm text-neutral-500">{label}</p>
      </div>
    </div>
  );
}

function List({ title, empty, items }: { title: string; empty: string; items: { member_id: string; name: string; right: string }[] }) {
  return (
    <section className="space-y-2 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm italic text-neutral-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-neutral-100">
          {items.map((i, n) => (
            <li key={`${i.member_id}-${n}`}>
              <Link href={`/admin/socios/${i.member_id}?tab=clinica`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-neutral-900">
                <span className="truncate font-medium">{i.name}</span>
                <span className="shrink-0 text-neutral-500">{i.right}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function PanelMedicoPage() {
  const profile = await requirePermission("clinica.escribir");
  const [p, me] = await Promise.all([getPanelData(), getMyProfile()]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Hola{profile.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}</h1>
        <p className="text-sm text-neutral-500">Tu resumen clínico.</p>
      </div>
      {!p.hasSignature && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Todavía no cargaste tu firma profesional: la necesitás para registrar evoluciones y emitir documentos.</span>
          <Link href="/admin/configuracion?tab=firma" className={ghostBtn}>
            Cargar mi firma
          </Link>
        </div>
      )}
      {me.hasDoctor && me.completion.percent < 100 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Tu perfil profesional está completo al {me.completion.percent} %. Completá tus datos y documentación para operar como prescriptor.</span>
          <Link href="/admin/configuracion" className={ghostBtn}>
            Ir a Configuración
          </Link>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi icon={Users} label="Pacientes a tu cargo" value={p.patients} tone="bg-emerald-100 text-emerald-800" />
        <Kpi icon={AlertTriangle} label="Controles vencidos" value={p.overdue.length} tone="bg-red-100 text-red-700" />
        <Kpi icon={CalendarClock} label="Controles en 30 días" value={p.expiring.length} tone="bg-amber-100 text-amber-800" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <List title="Controles vencidos" empty="No hay controles vencidos." items={p.overdue.map((i) => ({ member_id: i.member_id, name: i.name, right: `Venció ${fmtDay(i.date)}` }))} />
        <List title="Próximos controles" empty="No hay controles en los próximos 30 días." items={p.expiring.map((i) => ({ member_id: i.member_id, name: i.name, right: fmtDay(i.date) }))} />
      </div>
      <section className="space-y-2 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ClipboardList className="size-4" aria-hidden="true" /> Actividad reciente
        </h2>
        {p.recent.length === 0 ? (
          <p className="text-sm italic text-neutral-500">Todavía no registraste evoluciones.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {p.recent.map((e) => (
              <li key={e.id}>
                <Link href={`/admin/socios/${e.member_id}?tab=clinica`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-neutral-900">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{e.name}</span> · {e.title}
                  </span>
                  <span className="shrink-0 text-neutral-500">
                    {e.eva_score != null && `Dolor ${e.eva_score}/10 · `}
                    {fmtDay(e.evolved_on)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
