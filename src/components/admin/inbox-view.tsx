import { getSessionProfile, canProfile, requireUser } from "@/lib/auth/roles";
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
  const { items, staff, webPending, webTotal } = await getInbox(filters);

  return (
    <Inbox
      items={items}
      staff={staff}
      webPending={webPending}
      webTotal={webTotal}
      filters={filters}
      userId={user.id}
      userEmail={user.email ?? "staff"}
      isAdmin={canProfile(profile, "eliminar")}
    />
  );
}
