// Proveedor de dominios del hosting (hoy Vercel). El resto de la app solo conoce esta interfaz: los tests usan
// FakeDomainProvider y nunca hacen red.

export type DnsRecord = { type: "A" | "CNAME" | "TXT"; name: string; value: string };

export interface DomainProvider {
  /** Agrega el dominio al proyecto. Devuelve los registros DNS que el cliente debe cargar. */
  add(hostname: string): Promise<{ records: DnsRecord[] }>;
  /** Pide al proveedor que verifique el dominio. Un desafío incumplido NO lanza: devuelve verified=false. */
  verify(hostname: string): Promise<{ verified: boolean; records: DnsRecord[] }>;
  /** Estado de la configuración DNS (apunta o no al proveedor). */
  config(hostname: string): Promise<{ misconfigured: boolean; records: DnsRecord[] }>;
  /** Quita el dominio del proyecto. Si ya no existe, no falla. */
  remove(hostname: string): Promise<void>;
}

/** Falla del proveedor. El mensaje nunca lleva credenciales ni el cuerpo de la respuesta. */
export class DomainProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "DomainProviderError";
  }
}
