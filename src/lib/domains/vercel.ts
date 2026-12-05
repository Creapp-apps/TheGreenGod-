// Implementación de DomainProvider sobre la REST API de Vercel (sin SDK). Documentación oficial vigente:
//  - Add:    POST   /v10/projects/{idOrName}/domains            body { name } → { verified, verification[{type,domain,value,reason}] }; 409 si ya existe
//            https://vercel.com/docs/rest-api/projects/add-a-domain-to-a-project
//  - Verify: POST   /v9/projects/{idOrName}/domains/{domain}/verify → { verified }; un desafío incumplido responde 400
//            (missing_txt_record, incorrect_txt_record, ...) https://vercel.com/docs/rest-api/projects/verify-project-domain
//  - Config: GET    /v6/domains/{domain}/config?projectIdOrName= → { misconfigured, recommendedCNAME[{rank,value}], recommendedIPv4[{rank,value[]}] }
//            https://vercel.com/docs/rest-api/domains/get-a-domain-s-configuration
//  - Remove: DELETE /v9/projects/{idOrName}/domains/{domain}   (404 = ya no existe)
// Todas aceptan `?teamId=`. Ningún error incluye el token ni el cuerpo de la respuesta.
import { DomainProviderError, type DnsRecord, type DomainProvider } from "./provider";

const BASE = "https://api.vercel.com";
const DEFAULT_TIMEOUT_MS = 10_000;

export function createVercelDomainProvider(opts: {
  token: string;
  projectId: string;
  teamId?: string;
  fetch?: typeof fetch;
  /** Tiempo máximo por llamada (por defecto 10 s). */
  timeoutMs?: number;
}): DomainProvider {
  const doFetch = opts.fetch ?? fetch;
  const project = encodeURIComponent(opts.projectId);

  async function call(method: string, path: string, query: Record<string, string> = {}, body?: unknown) {
    const qs = new URLSearchParams(query);
    if (opts.teamId) qs.set("teamId", opts.teamId);
    const q = qs.toString();
    let res: Response;
    try {
      res = await doFetch(`${BASE}${path}${q ? `?${q}` : ""}`, {
      method,
      headers: {
        Authorization: `Bearer ${opts.token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch {
      // Timeout o red caída: error genérico (el original podría nombrar la URL o el encabezado).
      throw new DomainProviderError("Vercel: sin respuesta a tiempo");
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* sin cuerpo JSON */
    }
    return { status: res.status, ok: res.ok, json: json as Record<string, unknown> | null };
  }
  const fail = (op: string, status: number) => new DomainProviderError(`Vercel ${op}: respuesta ${status}`, status);
  const dom = (h: string) => encodeURIComponent(h);

  function configRecords(j: Record<string, unknown> | null, hostname: string): DnsRecord[] {
    const out: DnsRecord[] = [];
    const cnames = (j?.recommendedCNAME as { rank: number; value: string }[] | undefined) ?? [];
    const best = [...cnames].sort((a, b) => a.rank - b.rank)[0];
    if (best) out.push({ type: "CNAME", name: hostname, value: best.value });
    const ips = (j?.recommendedIPv4 as { rank: number; value: string[] }[] | undefined) ?? [];
    const bestIp = [...ips].sort((a, b) => a.rank - b.rank)[0];
    for (const v of bestIp?.value ?? []) out.push({ type: "A", name: hostname, value: v });
    return out;
  }

  return {
    async add(hostname) {
      const r = await call("POST", `/v10/projects/${project}/domains`, {}, { name: hostname });
      if (!r.ok) throw fail("add", r.status);
      const records: DnsRecord[] = [];
      for (const v of (r.json?.verification as { type: string; domain: string; value: string }[] | undefined) ?? []) {
        if (v.type === "TXT") records.push({ type: "TXT", name: v.domain, value: v.value });
      }
      // Registros A/CNAME recomendados: mejor esfuerzo, no es un error si no se pueden leer.
      try {
        const c = await call("GET", `/v6/domains/${dom(hostname)}/config`, { projectIdOrName: opts.projectId });
        if (c.ok) records.push(...configRecords(c.json, hostname));
      } catch {
        /* se completan al verificar */
      }
      return { records };
    },
    async verify(hostname) {
      const r = await call("POST", `/v9/projects/${project}/domains/${dom(hostname)}/verify`);
      if (r.ok) return { verified: r.json?.verified === true, records: [] };
      // 400: el desafío todavía no se cumple (no es una falla del servicio).
      if (r.status === 400) return { verified: false, records: [] };
      throw fail("verify", r.status);
    },
    async config(hostname) {
      const r = await call("GET", `/v6/domains/${dom(hostname)}/config`, { projectIdOrName: opts.projectId });
      if (!r.ok) throw fail("config", r.status);
      return { misconfigured: r.json?.misconfigured !== false, records: configRecords(r.json, hostname) };
    },
    async remove(hostname) {
      const r = await call("DELETE", `/v9/projects/${project}/domains/${dom(hostname)}`);
      if (!r.ok && r.status !== 404) throw fail("remove", r.status);
    },
  };
}
