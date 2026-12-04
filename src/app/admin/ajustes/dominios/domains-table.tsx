"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Globe, Loader2, RefreshCw, Star, Trash2 } from "lucide-react";
import type { DomainView } from "@/lib/domains/service";
import type { DnsRecord } from "@/lib/domains/provider";
import { HoldToConfirmButton } from "@/components/admin/ui/hold-to-confirm-button";
import { addDomainAction, checkDomainAction, removeDomainAction, setPrimaryDomainAction } from "./actions";
import { domainErrorMessage, STATUS_LABEL } from "./messages";

const STATUS_STYLE: Record<string, string> = {
  verified: "bg-emerald-100 text-emerald-800",
  pending: "bg-amber-100 text-amber-800",
  misconfigured: "bg-red-100 text-red-800",
  error: "bg-neutral-200 text-neutral-700",
};

/** Registros a cargar. React escapa cada valor: nada de lo que viene del proveedor o de la base se interpreta como HTML. */
export function RecordsList({ records }: { records: DnsRecord[] }) {
  return (
    <div className="mt-2 space-y-2">
      <p className="text-sm font-medium">Cargá estos registros en tu proveedor de DNS</p>
      <div className="overflow-x-auto rounded-lg border border-neutral-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-neutral-50 text-neutral-500">
            <tr>
              <th className="px-2 py-1.5 font-medium">Tipo</th>
              <th className="px-2 py-1.5 font-medium">Nombre</th>
              <th className="px-2 py-1.5 font-medium">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {records.map((r, i) => (
              <tr key={`${r.type}-${r.name}-${i}`}>
                <td className="px-2 py-1.5 font-mono">{r.type}</td>
                <td className="break-all px-2 py-1.5 font-mono">{r.name}</td>
                <td className="break-all px-2 py-1.5 font-mono">{r.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-neutral-500">Los cambios de DNS pueden tardar un rato en llegar. Después tocá «Verificar ahora».</p>
    </div>
  );
}

function Row({ d, onError }: { d: DomainView; onError: (m: string | null) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      onError(null);
      const res = await fn();
      if (!res.ok) onError(domainErrorMessage(res.error));
      router.refresh();
    });
  const canPrimary = d.status === "verified" && !d.isPrimary;
  // El TXT propio no se guarda en claro: se muestra el nombre y se explica dónde está el valor.
  const records: DnsRecord[] =
    d.status === "verified" ? [] : [...d.records, { type: "TXT", name: d.txtName, value: "miong-verify=… (el valor que te mostramos al agregar el dominio)" }];

  return (
    <li className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Globe className="size-4 text-neutral-500" aria-hidden />
        <span className="break-all font-medium">{d.hostname}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[d.status] ?? STATUS_STYLE.error}`}>{STATUS_LABEL[d.status] ?? STATUS_LABEL.error}</span>
        {d.isPrimary ? <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-medium text-white">Principal</span> : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {d.status !== "verified" ? (
            <button type="button" disabled={pending} onClick={() => run(async () => {
              const r = await checkDomainAction(d.id);
              return r.ok && r.status !== "verified" ? { ok: false, error: r.status === "pending" ? "pendiente" : "error" } : r;
            })} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50">
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
              Verificar ahora
            </button>
          ) : null}
          {canPrimary ? (
            <button type="button" disabled={pending} onClick={() => run(() => setPrimaryDomainAction(d.id))} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50">
              <Star className="size-4" aria-hidden />
              Usar como principal
            </button>
          ) : null}
          <HoldToConfirmButton label="Quitar" holdingLabel="Seguí apretando…" pending={pending} onConfirm={() => run(() => removeDomainAction(d.id))} className="text-sm" />
        </div>
      </div>
      {d.status === "misconfigured" ? (
        <p className="text-sm text-red-700">El dominio dejó de apuntar bien a MiONG. Revisá los registros de DNS y volvé a verificar. Mientras tanto no se muestra el sitio en este dominio.</p>
      ) : null}
      {records.length > 0 ? <RecordsList records={records} /> : null}
    </li>
  );
}

export function DomainsTable({ domains, fixedHost }: { domains: DomainView[]; fixedHost: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ hostname: string; records: DnsRecord[] } | null>(null);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    start(async () => {
      setError(null);
      const res = await addDomainAction(fd);
      if (!res.ok) return setError(domainErrorMessage(res.error));
      setCreated({ hostname: String(fd.get("hostname") ?? ""), records: res.records ?? [] });
      form.reset();
      router.refresh();
    });
  };

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h2 className="text-base font-semibold">Dominios de tu ONG</h2>
        <p className="text-sm text-neutral-500">Tu sitio ya funciona en la dirección de MiONG. Si tenés un dominio propio, podés sumarlo acá.</p>
      </div>

      <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
        <p className="text-xs uppercase tracking-wider text-neutral-500">Dirección de MiONG (fija)</p>
        <p className="break-all font-medium">{fixedHost}</p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <label className="min-w-64 flex-1 text-sm">
          <span className="mb-1 block font-medium">Agregar un dominio propio</span>
          <input name="hostname" required autoComplete="off" placeholder="www.miong.org" className="w-full rounded-lg border border-neutral-300 px-3 py-2" />
        </label>
        <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Agregar
        </button>
      </form>

      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}

      {created ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm">
            Agregamos <span className="break-all font-medium">{created.hostname}</span>. El valor del registro TXT se muestra una sola vez: copialo ahora.
            Si lo perdés, volvé a agregar el dominio y te damos uno nuevo.
          </p>
          <RecordsList records={created.records} />
        </div>
      ) : null}

      {domains.length === 0 ? (
        <p className="text-sm text-neutral-500">Todavía no cargaste dominios propios.</p>
      ) : (
        <ul className="space-y-3">
          {domains.map((d) => (
            <Row key={d.id} d={d} onError={setError} />
          ))}
        </ul>
      )}
    </div>
  );
}
