import { describe, expect, it } from 'vitest';
import { parseWholeWonAmount } from './amountInput';

describe('parseWholeWonAmount', () => {
  it('reads whole won amounts, with or without thousands separators', () => {
    expect(parseWholeWonAmount('5000')).toBe(5000);
    expect(parseWholeWonAmount(' 12,300 ')).toBe(12300);
    expect(parseWholeWonAmount('1')).toBe(1);
  });

  it('refuses decimals, zero, negatives, exponents and empty input instead of rounding them', () => {
    for (const value of ['0.5', '1000.9', '0', '-100', '1e3', '', '   ', '원', '99999999999999999999']) {
      expect(parseWholeWonAmount(value)).toBeNull();
    }
  });
});
