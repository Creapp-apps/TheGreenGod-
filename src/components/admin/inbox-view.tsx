import { createServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/roles";
import {
  Inbox,
  type Conversation,
  type Staff,
} from "@/components/admin/inbox";

type LeadJoin = { status: string; converted_member_id: string | null; channel_source: string | null };

export async function InboxView() {
  const user = await requireUser();
  const supabase = await createServerClient();

  const [{ data: convs }, { data: staff }] = await Promise.all([
    supabase
      .from("conversations")
      .select(
        "id,channel,external_id,contact_name,contact_handle,last_message_at,last_message_preview,last_inbound_at,unread,bot_active,handled_by,assigned_to,lead_id,lead:leads(status,converted_member_id,channel_source)",
      )
      .order("last_message_at", { ascending: false, nullsFirst: false }),
    supabase.from("profiles").select("id,full_name,role"),
  ]);

  return (
    <Inbox
      conversations={(
        (convs ?? []) as unknown as (Omit<Conversation, "lead_status" | "converted_member_id" | "lead_channel_source"> & {
          lead: LeadJoin | LeadJoin[] | null;
        })[]
      ).map(({ lead, ...c }) => {
        const l = Array.isArray(lead) ? lead[0] : lead;
        return {
          ...c,
          lead_status: l?.status ?? null,
          converted_member_id: l?.converted_member_id ?? null,
          lead_channel_source: l?.channel_source ?? null,
        };
      })}
      staff={(staff ?? []) as Staff[]}
      userEmail={user.email ?? "staff"}
    />
  );
}
