export type LeadFilters = {
  channel?: string;
  status?: string;
  classification?: string;
  assigned?: string; // 'none' | 'me' | uuid
  q?: string;
  page: number;
};

const clean = (v: string | undefined) => v?.trim() || undefined;

export function parseLeadFilters(
  sp: Record<string, string | undefined>,
): LeadFilters {
  const n = Math.floor(Number(sp.page));
  return {
    channel: clean(sp.channel),
    status: clean(sp.status),
    classification: clean(sp.classification),
    assigned: clean(sp.assigned),
    q: clean(sp.q),
    page: Number.isFinite(n) && n >= 1 ? n : 1,
  };
}
