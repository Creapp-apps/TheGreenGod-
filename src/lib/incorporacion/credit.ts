// Crédito del alta que se descuenta de las primeras expensas. Misma cuenta que finance_register_member_payment (0060):
// el crédito cubre el hueco entre lo que se cobra en caja y la expensa, sin pasar de lo disponible.
export function creditToApply(input: { fee: number | null; cash: number; available: number }): number {
  const { fee, cash, available } = input;
  if (fee === null || !(fee > 0) || !(available > 0)) return 0;
  const gap = Math.max(fee - cash, 0);
  return Math.round(Math.min(available, gap) * 100) / 100;
}
