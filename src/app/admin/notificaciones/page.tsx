import { requireStaff } from "@/lib/auth/roles";
import { pushKindsFor } from "@/lib/push/kinds";
import { PushSettings } from "@/components/admin/notificaciones/push-settings";

export const dynamic = "force-dynamic";

// Cada persona activa sus avisos en cada dispositivo: por eso la pantalla es de todos los roles, no solo de Ajustes.
export default async function NotificacionesPage() {
  const me = await requireStaff();
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Notificaciones</h1>
        <p className="text-sm text-neutral-500">
          Avisos en este dispositivo, incluso con la app cerrada. Se activan por dispositivo y por persona. Los avisos no incluyen el contenido de los mensajes.
        </p>
      </div>
      <PushSettings kinds={pushKindsFor(me.role)} vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
    </div>
  );
}
