"use client";

import { useState } from "react";
import type { LeadRow } from "@/app/admin/leads-lista/actions";
import { LeadsTable } from "./leads-table";
import { LeadDrawer } from "./lead-drawer";

export function LeadsTableWithDrawer(props: { rows: LeadRow[]; total: number; page: number }) {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <>
      <LeadsTable {...props} onSelect={setSelected} />
      {selected && <LeadDrawer key={selected} leadId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
