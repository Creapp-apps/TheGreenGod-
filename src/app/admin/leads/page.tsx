import { InboxView } from "@/components/admin/inbox-view";

export const dynamic = "force-dynamic";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  return <InboxView searchParams={sp} />;
}
