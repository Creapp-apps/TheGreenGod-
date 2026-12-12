import Link from "next/link";
import { AlertTriangle, BellRing, CalendarClock, CalendarDays, ClipboardList, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth/roles";
import { getPanelData } from "../clinica/actions";
import { getMyProfile } from "../configuracion/actions";
import { fmtDay, ghostBtn } from "@/components/admin/clinica/messages";
import { getContactNames, getLinkCodes, listAppointments } from "../turnos/actions";
import { getClubTz } from "@/lib/time/zone";
import { VerifyRequests } from "@/components/admin/turnos/verify-request-card";
import { STATUS_LABEL } from "@/components/admin/turnos/helpers";
import type { ApptStatus } from "@/lib/turnos/types";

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
  const [p, me, tz] = await Promise.all([getPanelData(), getMyProfile(), getClubTz()]);
  // Próximos turnos de MI agenda (el alcance lo aplica listAppointments): incluye los pendientes de pago que reservan desde la web.
  const now = new Date();
  const all = (await listAppointments({ from: new Date(now.getTime() - 90 * 86_400_000).toISOString(), to: new Date(now.getTime() + 60 * 86_400_000).toISOString() })).filter(
    (a) => a.status === "pendiente_pago" || a.status === "confirmado",
  );
  // Las solicitudes a verificar quedan a la vista hasta que se confirmen o cancelen, aunque su fecha ya haya pasado.
  const toVerify = all.filter((a) => a.status === "pendiente_pago");
  const cutoff = now.getTime() - 3_600_000;
  const upcoming = all.filter((a) => new Date(a.starts_at).getTime() >= cutoff).slice(0, 8);
  const contactIds = [...new Set([...upcoming, ...toVerify].map((a) => a.contact_id))];
  const [names, codes] = await Promise.all([getContactNames(contactIds), getLinkCodes(toVerify.map((a) => a.contact_id))]);
  const dayFmt = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  const pendingCount = toVerify.length;
  const verifyItems = toVerify.map((a) => ({
    appointment: a,
    patient: names[a.contact_id] ?? "Paciente",
    whenLabel: dayFmt.format(new Date(a.starts_at)),
    code: codes[a.contact_id],
    href: `/admin/turnos?fecha=${ymdFmt.format(new Date(a.starts_at))}`,
  }));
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
      {!me.hasDoctor && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Tu usuario todavía no tiene una ficha de médico vinculada, por eso no ves turnos. Pedile a la presidencia que la vincule en Ajustes.
        </div>
      )}
      {pendingCount > 0 && (
        <section aria-label="Solicitudes de turno por verificar" className="tgg-breathe-amber space-y-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-3 text-lg font-bold text-amber-950">
              <span className="relative grid size-10 place-items-center rounded-full bg-amber-400 text-amber-950">
                <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/60" aria-hidden="true" />
                <BellRing className="relative size-5" aria-hidden="true" />
              </span>
              {pendingCount === 1 ? "Tenés 1 solicitud de turno para verificar" : `Tenés ${pendingCount} solicitudes de turno para verificar`}
            </h2>
            <Link href="/admin/turnos" className="rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-400">
              Ir a la agenda
            </Link>
          </div>
          <p className="text-sm text-amber-900">El paciente ya subió su comprobante. Revisá que el dinero esté en tu cuenta y confirmá el turno.</p>
          <VerifyRequests items={verifyItems} />
        </section>
      )}
      <section className={`space-y-3 rounded-2xl border-2 p-5 ${upcoming.length > 0 ? "tgg-breathe-emerald border-emerald-500 bg-emerald-50" : "border-neutral-200/70 bg-white shadow-sm"}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-lg font-bold text-emerald-950">
            <span className="grid size-10 place-items-center rounded-full bg-emerald-600 text-white">
              <CalendarDays className="size-5" aria-hidden="true" />
            </span>
            Próximos turnos
            {upcoming.length > 0 && <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-sm font-semibold text-white">{upcoming.length}</span>}
          </h2>
          <Link href="/admin/turnos" className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
            Ver agenda
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="text-sm italic text-neutral-500">No tenés turnos próximos.</p>
        ) : (
          <ul className="space-y-2">
            {upcoming.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/admin/turnos?fecha=${ymdFmt.format(new Date(a.starts_at))}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-white px-4 py-3 transition hover:-translate-y-0.5 hover:border-emerald-500 hover:shadow-md"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-base font-semibold">{names[a.contact_id] ?? "Paciente"}</span>
                    <span className="block text-sm capitalize text-neutral-600">{dayFmt.format(new Date(a.starts_at))}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${a.status === "pendiente_pago" ? "bg-amber-400 text-amber-950" : "bg-emerald-600 text-white"}`}>
                    {STATUS_LABEL[a.status as ApptStatus]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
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
