import Link from "next/link";
import { AlertTriangle, AtSign, CalendarDays, FileCheck, Globe, Inbox, MessageCircle, MessageSquare, Users } from "lucide-react";
import { createServerClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { getSessionProfile } from "@/lib/auth/roles";
import { loginEmailOf } from "@/lib/identity/users";
import { ROLE_HOME } from "@/lib/auth/permissions";
import { countMissingOrgDocs, TOTAL_ORG_DOCS } from "@/lib/org/documents-status";
import { getClubTz } from "@/lib/time/zone";
import { getDashboard, type DashboardData } from "@/lib/admin/summary";
import { getPipeline } from "@/lib/admin/pipeline";
import { PatientPipeline } from "@/components/admin/patient-pipeline";
import { LiveRefresh } from "@/components/admin/live-refresh";
import { countOverdueCards, listSignedCards } from "./incorporacion/actions";
import { getTenantDb } from "@/lib/tenant/db";
import { listControlsDue } from "@/lib/clinica/control-alerts";
import { CONTROL_ALERT_DAYS } from "@/lib/clinica/logic";
import { todayInTz } from "@/lib/expedientes/dates";

export const dynamic = "force-dynamic";

const CHANNEL_ICON = { instagram: AtSign, messenger: MessageSquare, whatsapp: MessageCircle } as const;

/** Seguimiento clínico del Panorama. Mejor esfuerzo: si algo falla, el Panorama sigue sin esos avisos. */
async function loadFollowUps(tenantId: string | undefined, tz: string) {
  if (!tenantId) return { controls: [], waitingTerms: 0 };
  try {
    const tdb = getTenantDb(tenantId);
    const controls = await listControlsDue(tdb, todayInTz(new Date(), tz), CONTROL_ALERT_DAYS, { includeOverdue: true });
    const waitingTerms = (await tdb.from("reprocann_cases").select("id", { count: "exact", head: true }).eq("status", "consentimiento")).count ?? 0;
    return { controls, waitingTerms };
  } catch {
    return { controls: [], waitingTerms: 0 };
  }
}

function Badge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span
      role="status"
      aria-label={`${n} sin atender`}
      className="tgg-badge tgg-breathe inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold leading-5 text-white"
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

function Tile({ href, label, value, hint, Icon, alert }: { href: string; label: string; value: number; hint: string; Icon: typeof Inbox; alert?: boolean }) {
  return (
    <Link
      href={href}
      className="group relative flex flex-col gap-1 rounded-xl border border-neutral-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-neutral-400 hover:shadow-sm max-md:bg-pub-mist"
    >
      <div className="flex items-center justify-between text-neutral-500">
        <span className="flex items-center gap-2 text-sm">
          <Icon className="size-4" />
          {label}
        </span>
        {alert ? <Badge n={value} /> : null}
      </div>
      <p className="text-3xl font-semibold tabular-nums text-neutral-900 max-md:text-m-primary">{value}</p>
      <p className="text-xs text-neutral-500">{hint}</p>
    </Link>
  );
}

function Panel({ title, href, count, children }: { title: string; href: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white">
      <header className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold max-md:font-pub-serif max-md:text-lg max-md:font-medium">
          {title}
          {count ? <Badge n={count} /> : null}
        </h2>
        <Link href={href} className="text-xs text-neutral-500 hover:text-neutral-900 max-md:text-sm max-md:font-medium max-md:text-m-primary">
          Ver todo →
        </Link>
      </header>
      <div className="divide-y divide-neutral-100">{children}</div>
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className="px-4 py-6 text-center text-sm text-neutral-500">{text}</p>;

export default async function PanoramaPage() {
  const profile = await getSessionProfile();
  // El Panorama completo es de Presidente y Administración; Tesorería y Médico aterrizan en lo suyo.
  if (profile && ROLE_HOME[profile.role] !== "/admin") redirect(ROLE_HOME[profile.role]);
  const tz = await getClubTz();
  const db = await createServerClient();
  const data: DashboardData = await getDashboard(db, tz);
  const { counts } = data;
  const pipeline = await getPipeline(db);
  const missingDocs = await countMissingOrgDocs(db, profile?.role === "presidente");
  // Incorporaciones: va por el cliente de la ONG (member_onboarding no se lee con la sesión). Los roles del Panorama pueden editar socios.
  const overdueOnboarding = await countOverdueCards();
  const signed = await listSignedCards();
  // Controles clínicos por renovar (≤10 días o ya vencidos) y trámites REPROCANN detenidos hasta que la persona acepte los términos.
  const { controls, waitingTerms } = await loadFollowUps(profile?.tenantId, tz);
  // El email de Auth es un alias interno: se saluda con el email de ingreso real; si no hay, sin email.
  const email = profile ? await loginEmailOf(profile.tenantId, profile.id) : null;

  const now = new Date();
  const dayFmt = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "long", day: "numeric", month: "long" });
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(now));
  const greet = hour < 12 ? "Buen día" : hour < 20 ? "Buenas tardes" : "Buenas noches";
  const timeFmt = new Intl.DateTimeFormat("es-AR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const apptDay = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "short", day: "numeric" });
  const ago = (iso: string | null) => {
    if (!iso) return "";
    const m = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
    if (m < 1) return "ahora";
    if (m < 60) return `hace ${m} min`;
    if (m < 1440) return `hace ${Math.round(m / 60)} h`;
    return `hace ${Math.round(m / 1440)} d`;
  };

  const allClear = counts.bandeja + counts.turnos + counts.expedientes === 0;

  return (
    <div className="space-y-5">
      <LiveRefresh />
      <header>
        <h1 className="text-2xl font-semibold">Panorama</h1>
        <p className="text-sm text-neutral-500">
          {greet}
          {email ? `, ${email}` : ""}. <span className="capitalize">{dayFmt.format(now)}</span>
          {allClear ? " · Todo al día." : ""}
        </p>
      </header>

      {missingDocs > 0 ? (
        <Link
          href="/admin/ajustes/documentos"
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 transition hover:border-red-300 hover:bg-red-100/60"
        >
          <AlertTriangle className="tgg-breathe size-5 shrink-0 text-red-600" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-red-800">Documentación de la ONG incompleta</span>
            <span className="block text-sm text-red-700">Faltan {missingDocs} de {TOTAL_ORG_DOCS} documentos. Cargalos en Ajustes → Documentos.</span>
          </span>
          <span className="text-sm font-medium text-red-800">Cargar →</span>
        </Link>
      ) : null}

      {waitingTerms > 0 ? (
        <Link href="/admin/expedientes" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 transition hover:border-amber-300 hover:bg-amber-100/60">
          <AlertTriangle className="size-5 shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1 text-sm font-semibold text-amber-900">
            {waitingTerms === 1 ? "1 trámite espera que la persona acepte los términos en REPROCANN" : `${waitingTerms} trámites esperan que la persona acepte los términos en REPROCANN`}
          </span>
          <span className="text-sm font-medium text-amber-900">Ver trámites →</span>
        </Link>
      ) : null}

      {controls.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3" aria-label="Controles por renovar">
          <h2 className="text-sm font-semibold text-amber-900">Controles por renovar ({controls.length})</h2>
          <ul className="mt-1 space-y-0.5 text-sm text-amber-900">
            {controls.slice(0, 6).map((c) => (
              <li key={c.key}>
                El control de <strong>{c.name}</strong> necesita renovarse · {c.daysLeft < 0 ? `venció hace ${-c.daysLeft} d` : c.daysLeft === 0 ? "vence hoy" : `vence en ${c.daysLeft} d`} ({c.date.split("-").reverse().join("/")})
              </li>
            ))}
          </ul>
          {controls.length > 6 ? <p className="mt-1 text-xs text-amber-800">y {controls.length - 6} más</p> : null}
        </section>
      ) : null}

      {signed.length > 0 ? (
        <Link
          href="/admin/incorporacion"
          role="status"
          className="tgg-breathe-emerald flex items-center gap-3 rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 transition hover:bg-emerald-100/70"
        >
          <FileCheck className="size-5 shrink-0 text-emerald-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-emerald-950">
              {signed.length === 1 ? `${signed[0].name} firmó la declaración jurada` : `${signed.length} personas firmaron la declaración jurada`}
            </span>
            <span className="block truncate text-sm text-emerald-900">
              {signed.length === 1 ? "Falta finalizar su gestión." : `${signed.slice(0, 3).map((x) => x.name).join(", ")}${signed.length > 3 ? "…" : ""} · falta finalizar su gestión.`}
            </span>
          </span>
          <span className="text-sm font-medium text-emerald-900">Finalizar →</span>
        </Link>
      ) : null}

      {overdueOnboarding > 0 ? (
        <Link
          href="/admin/incorporacion"
          className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 transition hover:border-amber-300 hover:bg-amber-100/60"
        >
          <AlertTriangle className="size-5 shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1 text-sm font-semibold text-amber-900">
            {overdueOnboarding === 1 ? "1 incorporación vencida" : `${overdueOnboarding} incorporaciones vencidas`}
          </span>
          <span className="text-sm font-medium text-amber-900">Ver tablero →</span>
        </Link>
      ) : null}

      <PatientPipeline data={pipeline} tz={tz} />

      <div className="tgg-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile href="/admin/leads" label="Formularios nuevos" value={counts.leadsNuevos} hint="Solicitudes web sin atender" Icon={Globe} alert />
        <Tile href="/admin/leads" label="Mensajes sin leer" value={counts.sinLeer} hint="Instagram, Messenger, WhatsApp" Icon={MessageCircle} alert />
        <Tile href="/admin/turnos" label="Pagos a verificar" value={counts.turnos} hint={`${data.turnosHoy} hoy · próximos 7 días`} Icon={CalendarDays} alert />
        <Tile href="/admin/expedientes" label="Expedientes nuevos" value={counts.expedientes} hint={`${data.socios} socios en total`} Icon={FileCheck} alert />
      </div>

      <div className="tgg-stagger grid gap-4 lg:grid-cols-2">
        <Panel title="Formularios por atender" href="/admin/leads" count={counts.leadsNuevos}>
          {data.leads.length === 0 ? (
            <Empty text="No hay formularios pendientes." />
          ) : (
            data.leads.map((l) => (
              <Link key={l.id} href="/admin/leads" className="flex min-h-[62px] items-center gap-3 px-4 py-3 hover:bg-neutral-50">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-100">
                  <Globe className="size-4 text-emerald-700" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{l.name}</span>
                  <span className="block text-xs text-neutral-500">{l.channel === "asociacion" ? "Asociación" : "Web"}</span>
                </span>
                <span className="shrink-0 text-xs text-neutral-500">{ago(l.at)}</span>
              </Link>
            ))
          )}
        </Panel>

        <Panel title="Mensajes sin leer" href="/admin/leads" count={counts.sinLeer}>
          {data.convs.length === 0 ? (
            <Empty text="No hay mensajes sin leer." />
          ) : (
            data.convs.map((c) => {
              const Icon = CHANNEL_ICON[c.channel as keyof typeof CHANNEL_ICON] ?? Inbox;
              return (
                <Link key={c.id} href="/admin/leads" className="flex min-h-[62px] items-center gap-3 px-4 py-3 hover:bg-neutral-50">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-neutral-100">
                    <Icon className="size-4 text-neutral-600" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    <span className="block truncate text-xs text-neutral-500">{c.preview || "—"}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-neutral-500">
                    {ago(c.at)}
                    <Badge n={c.unread} />
                  </span>
                </Link>
              );
            })
          )}
        </Panel>

        <Panel title="Próximos turnos" href="/admin/turnos">
          {data.appointments.length === 0 ? (
            <Empty text="No hay turnos en los próximos 7 días." />
          ) : (
            data.appointments.map((a) => (
              <Link key={a.id} href="/admin/turnos" className="flex min-h-[62px] items-center gap-3 px-4 py-3 hover:bg-neutral-50">
                <span className="w-16 shrink-0 text-center">
                  <span className="block text-xs capitalize text-neutral-500">{apptDay.format(new Date(a.start))}</span>
                  <span className="block text-sm font-semibold tabular-nums">{timeFmt.format(new Date(a.start))}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.patient}</span>
                  <span className="block truncate text-xs text-neutral-500">{a.doctor}</span>
                </span>
                {a.status === "pendiente_pago" ? (
                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">A verificar pago</span>
                ) : (
                  <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-900">Confirmado</span>
                )}
              </Link>
            ))
          )}
        </Panel>

        <Panel title="REPROCANN por vencer (30 días)" href="/admin/expedientes">
          {data.expiring.length === 0 ? (
            <Empty text="Ningún REPROCANN vence en los próximos 30 días." />
          ) : (
            data.expiring.map((e) => (
              <Link key={e.id} href={`/admin/expedientes/${e.id}`} className="flex min-h-[62px] items-center gap-3 px-4 py-3 hover:bg-neutral-50">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-100">
                  <Users className="size-4 text-amber-800" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{e.name}</span>
                <span className="shrink-0 text-xs text-neutral-500">vence {e.expires.split("-").reverse().join("/")}</span>
              </Link>
            ))
          )}
        </Panel>
      </div>
    </div>
  );
}
