import { describe, expect, it } from 'vitest';
import {
  compareOccurredAt,
  fromKoreaDateTimeInput,
  koreaTimeOfDay,
  isSameOccurredAt,
  koreaDateTimeInput,
  POLICY_MAX_LIMITS,
  calculateBudgetSummary,
  getCrossedAlertThresholds,
  getNativeAlertRange,
  getPeriodEndsAt,
  getPolicyPeriodKey,
  getPolicyPeriodRange,
  isDateBeforePolicyPeriod,
  isDateInPolicyPeriod,
  normalizePolicyPeriod,
  roundUsagePercent,
} from './budget';

describe('policy period', () => {
  it('opens on the 11th and ends on the 10th of the next month in Korea time', () => {
    expect(getPolicyPeriodKey(new Date('2026-08-10T14:59:59.000Z'))).toBe('2026-07');
    expect(getPolicyPeriodKey(new Date('2026-08-10T15:00:00.000Z'))).toBe('2026-08');
    expect(isDateInPolicyPeriod(new Date('2026-09-10T14:59:59.000Z'), '2026-08')).toBe(true);
    expect(isDateInPolicyPeriod(new Date('2026-09-10T15:00:00.000Z'), '2026-08')).toBe(false);
  });

  it('counts the 11th through the 14th only after the deposit of that period', () => {
    const pending = { startDay: 11, endDay: 10, start: { periodKey: '2026-08', at: null } };
    const deposited = { startDay: 11, endDay: 10, start: { periodKey: '2026-08', at: '2026-08-13T00:00:00+09:00' } };
    expect(isDateInPolicyPeriod(new Date('2026-08-12T12:00:00+09:00'), '2026-08', pending)).toBe(false);
    expect(isDateInPolicyPeriod(new Date('2026-08-12T23:59:59+09:00'), '2026-08', deposited)).toBe(false);
    expect(isDateInPolicyPeriod(new Date('2026-08-13T00:00:00+09:00'), '2026-08', deposited)).toBe(true);
    expect(getPolicyPeriodRange('2026-08', deposited)).toEqual({ start: '2026-08-13', end: '2026-09-10' });
  });

  it('gives the native listener an empty range while the deposit is pending', () => {
    expect(getNativeAlertRange('2026-08', { startDay: 11, endDay: 10, start: { periodKey: '2026-08', at: null } })).toEqual({ periodStart: '9999-12-31', periodEnd: '2026-09-10' });
    expect(getNativeAlertRange('2026-08', { startDay: 11, endDay: 10, start: { periodKey: '2026-08', at: '2026-08-13T09:00:00+09:00' } })).toEqual({ periodStart: '2026-08-13', periodEnd: '2026-09-10' });
  });

  it('ignores custom start and end days saved by older versions', () => {
    expect(normalizePolicyPeriod({ startDay: 1, endDay: 31 })).toEqual({ startDay: 11, endDay: 10 });
    expect(getPolicyPeriodRange('2026-08', { startDay: 1, endDay: 31 })).toEqual({ start: '2026-08-11', end: '2026-09-10' });
  });

  it('uses December of the previous year before January 10th', () => {
    expect(getPolicyPeriodKey(new Date('2026-01-05T03:00:00.000Z'))).toBe('2025-12');
  });
});

describe('dates before a policy period', () => {
  it('treats the 10th as the previous period and the 11th as this one, in Korea time', () => {
    expect(isDateBeforePolicyPeriod(new Date('2026-10-10T23:59:00+09:00'), '2026-10')).toBe(true);
    expect(isDateBeforePolicyPeriod(new Date('2026-10-11T00:00:00+09:00'), '2026-10')).toBe(false);
    expect(isDateBeforePolicyPeriod(new Date('2026-11-10T12:00:00+09:00'), '2026-10')).toBe(false);
    expect(isDateBeforePolicyPeriod(new Date('invalid'), '2026-10')).toBe(false);
  });
});

describe('Korea time in date and time inputs', () => {
  it('reads an input value as Korea time and turns it back into the same value', () => {
    const stored = fromKoreaDateTimeInput('2026-12-10T02:30').toISOString();
    expect(stored).toBe('2026-12-09T17:30:00.000Z');
    expect(koreaDateTimeInput(stored)).toBe('2026-12-10T02:30');
    expect(fromKoreaDateTimeInput('2026-12-10T02:30:45').toISOString()).toBe('2026-12-09T17:30:45.000Z');
  });
  it('gives the Korea time of day of a stored time', () => {
    expect(koreaTimeOfDay('2026-12-09T17:30:15.000Z')).toBe('02:30:15');
    expect(koreaTimeOfDay('not a date')).toBe('');
  });
});

describe('when a period ends', () => {
  it('is the moment the 10th ends in Korea, the 11th starting the next period', () => {
    expect(getPeriodEndsAt('2026-11')).toBe(Date.parse('2026-12-11T00:00:00+09:00'));
    expect(getPeriodEndsAt('2026-12')).toBe(Date.parse('2027-01-11T00:00:00+09:00'));
    expect(getPolicyPeriodKey(new Date(getPeriodEndsAt('2026-11') - 1))).toBe('2026-11');
    expect(getPolicyPeriodKey(new Date(getPeriodEndsAt('2026-11')))).toBe('2026-12');
    expect(getPeriodEndsAt('bad')).toBe(0);
  });
});

describe('usage percentage rounding', () => {
  it('rounds half up to one decimal like the Android widget', () => {
    expect(roundUsagePercent(23_700, 200_000)).toBe(11.9);
    expect(roundUsagePercent(23_680, 200_000)).toBe(11.8);
    expect(roundUsagePercent(10, 0)).toBe(0);
  });
});

describe('budget summary', () => {
  it('calculates the two fixed support limits independently', () => {
    expect(POLICY_MAX_LIMITS).toEqual({ resident: 500_000, studySpace: 200_000 });
    expect(calculateBudgetSummary(POLICY_MAX_LIMITS.resident, 215_700)).toMatchObject({
      remaining: 284_300,
      usagePercent: 43.1,
    });
  });

  it('keeps over-limit spending visible as a negative remaining amount', () => {
    expect(calculateBudgetSummary(50_000, 60_000)).toMatchObject({
      remaining: -10_000,
      usagePercent: 120,
    });
  });

  it('does not permit a negative spent amount or a percentage for a zero limit', () => {
    expect(calculateBudgetSummary(0, -1_000)).toMatchObject({
      spent: 0,
      remaining: 0,
      usagePercent: 0,
    });
  });
});

describe('alert thresholds', () => {
  it('reports only thresholds crossed by the new spending', () => {
    expect(getCrossedAlertThresholds(240_000, 260_000, POLICY_MAX_LIMITS.resident)).toEqual([50]);
    expect(getCrossedAlertThresholds(260_000, 410_000, POLICY_MAX_LIMITS.resident)).toEqual([80]);
  });

  it('does not repeat an alert after its threshold was already crossed', () => {
    expect(getCrossedAlertThresholds(260_000, 270_000, POLICY_MAX_LIMITS.resident)).toEqual([]);
  });

  it('does not produce alerts when spending did not increase or the limit is invalid', () => {
    expect(getCrossedAlertThresholds(10_000, 10_000, POLICY_MAX_LIMITS.resident)).toEqual([]);
    expect(getCrossedAlertThresholds(0, 10_000, 0)).toEqual([]);
  });
});

describe('stored payment times', () => {
  it('compares instants, not strings, across +09:00 and UTC', () => {
    const notice = '2026-12-02T17:36:00+09:00';
    const manual = new Date('2026-12-03T02:29:00+09:00').toISOString(); // 2026-12-02T17:29:00.000Z
    expect(manual.localeCompare(notice)).toBeLessThan(0); // the old string order put it on 12-02
    expect(compareOccurredAt(manual, notice)).toBeGreaterThan(0);
    expect(isSameOccurredAt('2026-12-03T02:29:00+09:00', manual)).toBe(true);
  });

  it('shows a stored time as the Korean date and minute', () => {
    expect(koreaDateTimeInput('2026-12-02T17:29:00.000Z')).toBe('2026-12-03T02:29');
    expect(koreaDateTimeInput('2026-12-02T22:32:00+09:00')).toBe('2026-12-02T22:32');
  });
});
