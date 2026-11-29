import { createServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/roles";
import {
  Inbox,
  type Conversation,
  type Staff,
} from "@/components/admin/inbox";

export async function InboxView() {
  const user = await requireUser();
  const supabase = await createServerClient();

  const [{ data: convs }, { data: staff }] = await Promise.all([
    supabase
      .from("conversations")
      .select(
        "id,channel,external_id,contact_name,contact_handle,last_message_at,last_message_preview,last_inbound_at,unread,bot_active,handled_by,assigned_to,lead:leads(status)",
      )
      .order("last_message_at", { ascending: false, nullsFirst: false }),
    supabase.from("profiles").select("id,full_name,role"),
  ]);

  return (
    <Inbox
      conversations={(
        (convs ?? []) as unknown as (Omit<Conversation, "lead_status"> & {
          lead: { status: string } | { status: string }[] | null;
        })[]
      ).map(({ lead, ...c }) => ({
        ...c,
        lead_status: (Array.isArray(lead) ? lead[0]?.status : lead?.status) ?? null,
      }))}
      staff={(staff ?? []) as Staff[]}
      userEmail={user.email ?? "staff"}
    />
  );
}
