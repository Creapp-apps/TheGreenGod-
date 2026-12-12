import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { requirePermission } from "@/lib/auth/roles";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import { getSignatureState } from "../clinica/actions";
import { getMyProfile } from "./actions";
import { ConfigTabs } from "@/components/admin/clinica/config-tabs";
import { ProfileForm } from "@/components/admin/clinica/profile-form";
import { MyCredentials } from "@/components/admin/clinica/my-credentials";
import { MyDocuments } from "@/components/admin/clinica/my-documents";
import { MyPhoto } from "@/components/admin/clinica/my-photo";
import { PaymentForm } from "@/components/admin/clinica/payment-form";
import { SignaturePad } from "@/components/admin/clinica/signature-pad";
import { fmtDay } from "@/components/admin/clinica/messages";

export const dynamic = "force-dynamic";

const TABS = ["datos", "documentacion", "cobros", "firma"];

export default async function ConfiguracionPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requirePermission("clinica.escribir");
  const { tab: tabParam } = await searchParams;
  const tab = TABS.find((t) => t === tabParam) ?? "datos";
  const [me, sig, tz] = await Promise.all([getMyProfile(), getSignatureState(), getClubTz()]);
  const today = todayInTz(new Date(), tz);
  const c = me.completion;
  const complete = c.percent === 100 && me.hasSignature;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Configuración</h1>
        <p className="text-sm text-neutral-500">Tus datos profesionales, tu documentación, tus datos de cobro y tu firma: todo lo que necesitás para operar como prescriptor.</p>
      </div>

      {!me.hasDoctor ? null : (
        <>
          <div role={complete ? "status" : "alert"} className={`rounded-2xl border p-4 ${complete ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
            <div className="flex items-start gap-3">
              {complete ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden="true" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{complete ? "Tu perfil está completo." : `Tu perfil está completo al ${c.percent} %.`}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/70" aria-hidden="true">
                  <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${c.percent}%` }} />
                </div>
                {!complete && (
                  <p className="mt-2 text-xs text-neutral-700">
                    Falta: {[c.missingFields.length ? `${c.missingFields.length} datos` : null, c.missingDocs.length ? `${c.missingDocs.length} documentos` : null, !me.hasSignature ? "la firma" : null].filter(Boolean).join(", ")}.
                  </p>
                )}
                {c.expiringDocs.map((d) => (
                  <p key={d.id} className={`mt-1 text-xs ${d.vencido ? "font-medium text-red-700" : "text-amber-800"}`}>
                    {d.title}: {d.vencido ? "venció" : "vence"} el {fmtDay(d.expires_on)}.
                  </p>
                ))}
              </div>
            </div>
          </div>

          <ConfigTabs
            initial={tab}
            pending={{ datos: c.missingFields.length, documentacion: c.missingDocs.length, cobros: me.payment ? 0 : 1, firma: me.hasSignature ? 0 : 1 }}
            panels={{
              datos: (
                <div className="space-y-4">
                  <MyPhoto url={me.avatarUrl} name={String(me.profile.full_name ?? "")} />
                  <ProfileForm initial={me.profile} afterFormacion={<MyCredentials credentials={me.credentials} />} />
                </div>
              ),
              documentacion: <MyDocuments documents={me.documents} today={today} />,
              cobros: <PaymentForm initial={me.payment} />,
              firma: <SignaturePad currentUrl={sig.url} hasDoctor={sig.hasDoctor} />,
            }}
          />
        </>
      )}
    </div>
  );
}
