import { describe, expect, it } from 'vitest';
import { findAutomaticReceiptMatch, parseReceiptOcr } from './receiptOcr';

describe('receipt OCR extraction', () => {
  it('extracts a labelled total and an explicit receipt date', () => {
    expect(parseReceiptOcr('2026.09.20\n결제금액: 12,300원')).toEqual({ date: '2026-09-20', amount: 12300 });
  });

  it('extracts Korean and space-separated receipt dates', () => {
    expect(parseReceiptOcr('2026년 9월 28일\n결제 합계 2,700원')).toEqual({ date: '2026-09-28', amount: 2700 });
    expect(parseReceiptOcr('승인일시 09 28\n승인 금액: 1,230원', new Date('2026-10-01T12:00:00+09:00'))).toEqual({ date: '2026-09-28', amount: 1230 });
  });

  it('reads a two-digit year and gives a date without a year the latest year not after today (error catalog E26)', () => {
    expect(parseReceiptOcr('26/12/09 14:20\n결제금액 5,000')).toMatchObject({ date: '2026-12-09' });
    expect(parseReceiptOcr('거래일시 26.12.09\n승인금액 5,000')).toMatchObject({ date: '2026-12-09' });
    // A December receipt read in January, even on the 1st in Korea while UTC is still December 31.
    expect(parseReceiptOcr('승인일시 12/28\n승인금액 5,000', new Date('2027-01-01T08:00:00+09:00'))).toMatchObject({ date: '2026-12-28' });
    expect(parseReceiptOcr('승인일시 01/01\n승인금액 5,000', new Date('2027-01-01T08:00:00+09:00'))).toMatchObject({ date: '2027-01-01' });
    // Mixed marks, impossible dates and longer digit runs are not dates.
    expect(parseReceiptOcr('26.12-09\n결제금액 5,000')).not.toHaveProperty('date');
    expect(parseReceiptOcr('26/13/40\n결제금액 5,000')).not.toHaveProperty('date');
    expect(parseReceiptOcr('전화 010-12-34\n결제금액 5,000')).not.toHaveProperty('date');
  });

  it('uses a final payment label even when the receipt has a larger subtotal', () => {
    const result = parseReceiptOcr('결제일시: 2026-09-26 15:09:57\n상품 합계 24,600\n결 제 금 액 18,000\n카드 승인금액 18,000');
    expect(result).toMatchObject({ date: '2026-09-26', amount: 18000 });
  });

  it('recovers an unlabeled total repeated in a scanned receipt', () => {
    const result = parseReceiptOcr('2026-09-24 01:14:46\n초과계금액 1,400\n승인금액 1,400\n부가세 127');
    expect(result).toMatchObject({ date: '2026-09-24', amount: 1400 });
  });

  it('does not fabricate a date from malformed OCR digits or an expiry period', () => {
    expect(parseReceiptOcr('2026-42-74\n주문번호 482')).not.toHaveProperty('date');
    expect(parseReceiptOcr('쿠폰 유효기간 2026-09-28 ~ 2026-10-11')).not.toHaveProperty('date');
  });

  it('only auto-links an unambiguous same-day same-amount payment', () => {
    const details = { date: '2026-09-20', amount: 12000 };
    expect(findAutomaticReceiptMatch(details, [{ id: 'one', occurredAt: '2026-09-20T12:00:00+09:00', amount: 12000, merchant: '카페' }])?.id).toBe('one');
    expect(findAutomaticReceiptMatch(details, [
      { id: 'one', occurredAt: '2026-09-20T12:00:00+09:00', amount: 12000, merchant: '카페' },
      { id: 'two', occurredAt: '2026-09-20T13:00:00+09:00', amount: 12000, merchant: '식당' },
    ])).toBeNull();
  });
});
