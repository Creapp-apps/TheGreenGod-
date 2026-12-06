export type SlotState = { capacity: number; taken: readonly number[] };

export const remaining = (s: SlotState): number => s.capacity - s.taken.length;

function freeSeqs(s: SlotState): number[] {
  const used = new Set(s.taken);
  const free: number[] = [];
  for (let n = 1; n <= s.capacity; n++) if (!used.has(n)) free.push(n);
  return free;
}

/** Ocupa el menor cupo libre. `seq: null` si está lleno (el estado no cambia). */
export function claimNext(s: SlotState): { state: SlotState; seq: number | null } {
  const free = freeSeqs(s);
  if (free.length === 0) return { state: s, seq: null };
  return { state: { ...s, taken: [...s.taken, free[0]] }, seq: free[0] };
}

/** Simula a otro visitante: ocupa un cupo libre al azar. */
export function simulateOther(s: SlotState, rng: () => number): SlotState {
  const free = freeSeqs(s);
  if (free.length === 0) return s;
  const pick = free[Math.min(free.length - 1, Math.floor(rng() * free.length))];
  return { ...s, taken: [...s.taken, pick] };
}
