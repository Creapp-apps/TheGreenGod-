import { resolveTxt } from "node:dns/promises";

/** Lectura de registros TXT (solo consulta: la app nunca modifica DNS). */
export interface DnsVerifier {
  txt(name: string): Promise<string[]>;
}

/** DNS real. NXDOMAIN / sin datos → lista vacía; otros errores se propagan (el servicio los trata como "error"). */
export const nodeDnsVerifier: DnsVerifier = {
  async txt(name) {
    try {
      return (await resolveTxt(name)).map((chunks) => chunks.join(""));
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "ENOTFOUND" || code === "ENODATA") return [];
      throw e;
    }
  },
};

export class FakeDnsVerifier implements DnsVerifier {
  readonly records = new Map<string, string[]>();
  set(name: string, values: string[]) {
    this.records.set(name, values);
  }
  async txt(name: string) {
    return this.records.get(name) ?? [];
  }
}
