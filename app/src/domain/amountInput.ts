/**
 * Reads a typed payment or cancellation amount. Amounts are whole won: '0.5', '1e3', '-100' or '0' are
 * refused rather than rounded, so a decimal can no longer save a 0-won payment (error catalog E25).
 */
export function parseWholeWonAmount(value: string): number | null {
  const digits = value.trim().replaceAll(',', '');
  if (!/^\d+$/.test(digits)) return null;
  const amount = Number(digits);
  return Number.isSafeInteger(amount) && amount >= 1 ? amount : null;
}
