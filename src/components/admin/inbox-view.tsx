import { getSessionProfile, canProfile, requireUser } from "@/lib/auth/roles";
import { loginEmailOf } from "@/lib/identity/users";
import { Inbox } from "@/components/admin/inbox";
import { getInbox } from "@/app/admin/inbox-data";
import { parseLeadFilters } from "@/lib/leads/filters";

export async function InboxView({
  searchParams,
}: {
  searchParams: Record<string, string | undefined>;
}) {
  const [user, profile] = await Promise.all([requireUser(), getSessionProfile()]);
  const filters = parseLeadFilters(searchParams);
  const { items, staff, webPending, webTotal, messageMatchIds } = await getInbox(filters);
  // El email de Auth es un alias interno: se muestra el email de ingreso real.
  const email = profile ? await loginEmailOf(profile.tenantId, profile.id) : null;

  return (
    <Inbox
      items={items}
      staff={staff}
      webPending={webPending}
      webTotal={webTotal}
      messageMatchIds={messageMatchIds}
      filters={filters}
      userId={user.id}
      userEmail={email ?? "staff"}
      isAdmin={canProfile(profile, "eliminar")}
    />
  );
}
