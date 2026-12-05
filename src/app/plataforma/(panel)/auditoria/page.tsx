import Link from "next/link";
import { listAudit } from "@/lib/platform/audit";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { AuditTable } from "@/components/plataforma/audit-table";

export const dynamic = "force-dynamic";
export const metadata = { title: "Auditoría" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  await requirePlatformCapability("audit:read");
  const raw = Number((await searchParams).pagina);
  const page = Number.isInteger(raw) && raw >= 0 && raw < 10_000 ? raw : 0;
  const { rows, hasMore } = await listAudit({ page, pageSize: 50 });
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">Auditoría</h1>
      <AuditTable rows={rows} />
      <nav aria-label="Páginas" className="flex justify-between text-sm">
        {page > 0 ? <Link href={`/plataforma/auditoria?pagina=${page - 1}`} className="underline">Más recientes</Link> : <span />}
        {hasMore ? <Link href={`/plataforma/auditoria?pagina=${page + 1}`} className="underline">Más antiguos</Link> : <span />}
      </nav>
    </div>
  );
}
