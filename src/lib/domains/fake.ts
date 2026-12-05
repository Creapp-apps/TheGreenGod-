import { DomainProviderError, type DnsRecord, type DomainProvider } from "./provider";

type State = { verified: boolean; misconfigured: boolean };

/** Proveedor en memoria para tests y desarrollo. El test controla el estado con `setVerified` / `setMisconfigured`. */
export class FakeDomainProvider implements DomainProvider {
  readonly domains = new Map<string, State>();
  readonly calls: { op: "add" | "verify" | "config" | "remove"; hostname: string }[] = [];
  failNext: "add" | "verify" | "config" | "remove" | null = null;
  /** Desarrollo: los dominios agregados quedan verificados y bien configurados. */
  constructor(private readonly autoVerify = false) {}

  private maybeFail(op: "add" | "verify" | "config" | "remove") {
    if (this.failNext === op) {
      this.failNext = null;
      throw new DomainProviderError(`fake ${op} falló`, 500);
    }
  }
  private recs(h: string): DnsRecord[] {
    return [{ type: "CNAME", name: h, value: "cname.vercel-dns.com" }];
  }
  setVerified(hostname: string, verified: boolean) {
    const s = this.domains.get(hostname);
    if (s) s.verified = verified;
  }
  setMisconfigured(hostname: string, misconfigured: boolean) {
    const s = this.domains.get(hostname);
    if (s) s.misconfigured = misconfigured;
  }
  async add(hostname: string) {
    this.calls.push({ op: "add", hostname });
    this.maybeFail("add");
    if (this.domains.has(hostname)) throw new DomainProviderError("fake: ya existe", 409);
    this.domains.set(hostname, { verified: this.autoVerify, misconfigured: !this.autoVerify });
    return { records: this.recs(hostname) };
  }
  async verify(hostname: string) {
    this.calls.push({ op: "verify", hostname });
    this.maybeFail("verify");
    return { verified: this.domains.get(hostname)?.verified ?? false, records: [] };
  }
  async config(hostname: string) {
    this.calls.push({ op: "config", hostname });
    this.maybeFail("config");
    return { misconfigured: this.domains.get(hostname)?.misconfigured ?? true, records: this.recs(hostname) };
  }
  async remove(hostname: string) {
    this.calls.push({ op: "remove", hostname });
    this.maybeFail("remove");
    this.domains.delete(hostname);
  }
}
