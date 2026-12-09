import { describe, expect, it } from 'vitest';
import { POLICY_ITEM_ALIASES, emptyPolicy } from './policy';
import { POLICY_BOOK_STORAGE_KEY, POLICY_STORAGE_KEY, confirmPolicyForPeriod, createPolicyBook, getAlertTargets, getCategoryLabel, getCategoryLimit, getEffectivePolicy, getEffectivePolicyForPeriod, getNextPolicyPeriodKey, getPolicyItems, getPolicyLimit, getPolicyVersion, loadPolicy, loadPolicyBook, parsePolicyText, savePolicy, savePolicyBook, validatePolicyAgainstProfile, getPlanIssueItems } from './policy';

describe('policy text import', () => {
  it.each(Object.entries(POLICY_ITEM_ALIASES).flatMap(([item, aliases]) => aliases.map((alias) => ({ item, alias }))))('reads $alias only as $item', ({ item, alias }) => {
    expect(parsePolicyText(`${alias} 50,000원`).plans).toEqual({ ...emptyPolicy.plans, [item]: 50000 });
  });
  it('accepts all category aliases on one line without cross-mapping cafes', () => {
    expect(parsePolicyText('주거 비용 50,000원 식사비 200000원 학원비 100000원 유류비 150000원 스터디 카페 이용료 100000원 일반 카페 50000원 열람실 이용료 50000원').plans).toEqual({ housing: 50000, food: 200000, education: 100000, transport: 150000, studyCafe: 100000, cafe: 50000, readingRoom: 50000 });
  });
  it('does not borrow another category or a subtotal when an amount is absent', () => {
    expect(parsePolicyText('주거비\n식사비 200000원\n스터디카페\n일반카페 200000원\n교통비\n합계 700000원').plans).toEqual({ ...emptyPolicy.plans, food: 200000, cafe: 200000 });
    expect(parsePolicyText('학습공간비 200000원 정주비 500000원').plans).toEqual(emptyPolicy.plans);
  });
  it('keeps repeated names in table rows as one category and supports explicit money units', () => {
    expect(parsePolicyText('주거비 숙박비 5만원 식비 식대 20만원 교통비 유류비 250천원 스터디카페 10만원 카페 10만원').plans).toMatchObject({ housing: 50000, food: 200000, transport: 250000, studyCafe: 100000, cafe: 100000 });
  });
  it('does not interpret negative amounts or ratios as positive budget', () => {
    expect(parsePolicyText('주거비 -50,000원\n카페 100%').plans).toEqual(emptyPolicy.plans);
  });
  it('keeps the current policy stable and schedules a confirmed policy for the next period', () => {
    const now = new Date('2026-08-01T12:00:00+09:00');
    const initial = { ...parsePolicyText(''), plans: { housing: 50_000, food: 200_000, education: 0, transport: 250_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 } };
    const book = createPolicyBook(initial, now);
    const scheduled = { ...getEffectivePolicy(book, now).policy, plans: { ...getEffectivePolicy(book, now).policy.plans, housing: 100000, transport: 200000 } };
    const nextBook = confirmPolicyForPeriod(book, scheduled, getNextPolicyPeriodKey(now));
    expect(getEffectivePolicy(nextBook, now).policy.plans.housing).toBe(50000);
    expect(getEffectivePolicy(nextBook, new Date('2026-08-15T00:00:00+09:00')).policy.plans.housing).toBe(100000);
  });

  it('gives the same policy for a period key as for any date in that period', () => {
    const now = new Date('2026-08-01T12:00:00+09:00');
    const book = createPolicyBook({ ...parsePolicyText(''), plans: { housing: 50_000, food: 200_000, education: 0, transport: 250_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 } }, now);
    expect(getEffectivePolicyForPeriod(book, '2026-07')).toEqual(getEffectivePolicy(book, now));
    expect(getEffectivePolicyForPeriod(book, '2026-08')).toEqual(getEffectivePolicy(book, new Date('2026-08-15T00:00:00+09:00')));
  });

  it('maps pasted rows by support item and ignores the user-defined usage name', () => {
    const copied = `구분\t사용처\t예상금액\t비율\n정주비\n(50만원)\t주거비\t\n숙박비\n50,000\n 원\t\n10\n %\n식비\t\n식비\n200,000\n 원\t\n40\n %\n교육비\t\n직접입력\n0\n 원\t\n0\n %\n교통비\t\n고속열차 및 유류비\n250,000\n 원\t\n50\n %\n학습공간 지원비\n(20만원)\t스터디카페\t\n직접입력\n0\n 원\t\n0\n %\n카페\t\n학습공간\n200,000\n 원\t\n100\n %\n독서실\t\n직접입력\n0\n 원\t\n0\n %`;
    const policy = parsePolicyText(copied);
    expect(policy.plans).toMatchObject({ housing: 50000, food: 200000, education: 0, transport: 250000, studyCafe: 0, cafe: 200000, readingRoom: 0 });
    expect(getPolicyLimit(policy, 'resident')).toBe(500000);
  });

  it('recovers item amounts from real OCR rows when units or zero values are omitted', () => {
    const ocr = [
      '구분 사용처 예상금액 비율',
      '주거비 숙박비 50,000 10',
      '정주비 식비 식비 200,000 원원 40 %',
      '(50만원) 교육비 직접입력 원 %',
      '교통비 고속열차 및 유류비 250,000 원 50 %',
      '스터디카페 직접입력 0 원 %',
      '학습공간 지원비 (20만원) 카페 학습공간 200,000 원 100 %',
      '독서실 직접입력 0 원 %',
      '정주비 소계 500,000 원 100 %',
      '학습공간 지원비 소계 200,000 원 100 %',
      '합계 700,000 100 %',
    ].join(String.fromCharCode(10));
    const policy = parsePolicyText(ocr);
    expect(policy.plans).toEqual({
      housing: 50000,
      food: 200000,
      education: 0,
      transport: 250000,
      studyCafe: 0,
      cafe: 200000,
      readingRoom: 0,
    });
  });

  it('applies the selected 40만원 profile total and item caps', () => {
    const policy = { ...parsePolicyText(''), profileId: 'shinhanhae-40' as const, plans: { housing: 200_000, food: 0, education: 0, transport: 0, studyCafe: 0, cafe: 200_000, readingRoom: 0 } };
    expect(validatePolicyAgainstProfile(policy)).toEqual([]);
    expect(validatePolicyAgainstProfile({ ...policy, plans: { ...policy.plans, food: 90_000, housing: -10_000 } })).toContain('식비는 최대 80,000원까지 설정할 수 있습니다.');
  });

  it('includes a user-defined item in the selected budget while keeping it out of fixed item caps', () => {
    const policy = { ...parsePolicyText(''), plans: { housing: 0, food: 200_000, education: 0, transport: 250_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 }, customItems: [{ id: 'equipment', label: '장비 대여', bucket: 'resident' as const, amount: 50_000 }] };
    expect(getPolicyLimit(policy, 'resident')).toBe(500_000);
    expect(validatePolicyAgainstProfile(policy)).toEqual([]);
  });

  it('reads space-separated plain text for both resident and study-space items', () => {
    const policy = parsePolicyText('식비 200000원 교육비 160000원 교통비 140000원 카페 200000원');
    expect(policy.plans).toMatchObject({ food: 200000, education: 160000, transport: 140000, cafe: 200000 });
  });

  it('does not let a malformed negative plan or custom item bypass a policy total', () => {
    const policy = {
      ...parsePolicyText(''),
      plans: { housing: -50_000, food: 200_000, education: 0, transport: 350_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 },
      customItems: [{ id: 'bad-item', label: '오류 항목', bucket: 'resident' as const, amount: -10_000 }],
    };

    expect(getPolicyLimit(policy, 'resident')).toBe(550_000);
    expect(validatePolicyAgainstProfile(policy)).toEqual(expect.arrayContaining([
      '주거비 항목은 0원 이상으로 설정해 주세요.',
      '사용자 정의 항목의 이름과 금액을 확인해 주세요.',
    ]));
    expect(getPolicyItems(policy).map((item) => item.key)).not.toContain('bad-item');
  });

  it('does not treat a persisted all-zero draft as a confirmed policy', () => {
    const now = new Date('2026-08-01T12:00:00+09:00');
    const emptyVersion = { ...parsePolicyText(''), periodKey: '2026-08', confirmedAt: now.toISOString() };
    expect(getEffectivePolicy({ versions: [emptyVersion] }, now).confirmed).toBe(false);
  });

  it('uses enabled fixed items as default alert targets and preserves explicit choices', () => {
    const policy = { ...parsePolicyText(''), plans: { housing: 0, food: 200_000, education: 0, transport: 250_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 } };
    expect(getAlertTargets(policy)).toEqual(['food', 'transport', 'cafe']);
    expect(getAlertTargets({ ...policy, alertTargets: ['food'] })).toEqual(['food']);
  });

  it('exposes custom categories in limits and labels without affecting fixed definitions', () => {
    const policy = { ...parsePolicyText(''), customItems: [{ id: 'equipment', label: '장비 대여', bucket: 'resident' as const, amount: 50_000 }] };
    expect(getPolicyItems(policy)).toContainEqual(expect.objectContaining({ key: 'equipment', ledgerCategories: ['custom:equipment'] }));
    expect(getCategoryLimit(policy, 'custom:equipment')).toBe(50_000);
    expect(getCategoryLabel('custom:equipment', policy)).toBe('장비 대여');
    expect(getCategoryLabel('food', policy)).toBe('식비');
  });

  it('loads and saves resilient policy snapshots', () => {
    const policy = { ...parsePolicyText(''), plans: { housing: 50_000, food: 200_000, education: 0, transport: 250_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 } };
    localStorage.clear();
    savePolicy(localStorage, policy);
    expect(loadPolicy(localStorage)).toMatchObject({ plans: policy.plans, profileId: 'shinhanhae-70', alertTargets: [] });
    localStorage.setItem(POLICY_STORAGE_KEY, '{bad json');
    expect(loadPolicy(localStorage)).toBeNull();
    const book = createPolicyBook(policy, new Date('2026-08-01T12:00:00+09:00'));
    savePolicyBook(localStorage, book);
    expect(loadPolicyBook(localStorage)).toMatchObject({ versions: [{ periodKey: '2026-07', plans: policy.plans, profileId: 'shinhanhae-70', alertTargets: [] }] });
    localStorage.setItem(POLICY_BOOK_STORAGE_KEY, '{bad json');
    expect(loadPolicyBook(localStorage)).toEqual({ versions: [] });
  });

  it('uses the special non-applicant mode and leaves an unconfirmed fallback visible', () => {
    const now = new Date('2026-09-20T12:00:00+09:00');
    expect(getEffectivePolicy({ versions: [], mode: 'not-applicant' }, now)).toMatchObject({ confirmed: true, periodKey: '2026-09' });
    const prior = { ...parsePolicyText(''), plans: { housing: 50_000, food: 200_000, education: 0, transport: 250_000, studyCafe: 0, cafe: 200_000, readingRoom: 0 }, periodKey: '2026-08', confirmedAt: now.toISOString() };
    const fallback = getEffectivePolicy({ versions: [prior] }, now);
    expect(fallback).toMatchObject({ confirmed: false, policy: { plans: prior.plans } });
    expect(getPolicyVersion({ versions: [prior] }, '2026-08')).toBe(prior);
  });
});

describe('plan review issues', () => {
  const valid = { ...emptyPolicy, plans: { ...emptyPolicy.plans, food: 200_000, education: 150_000, transport: 150_000, cafe: 200_000 } };

  it('marks nothing for a plan that meets every limit', () => {
    expect(getPlanIssueItems(valid)).toEqual([]);
  });

  it('marks every item of a group whose sum misses the group limit, not the other group', () => {
    const short = { ...valid, plans: { ...valid.plans, education: 130_000 } };
    expect(getPlanIssueItems(short)).toEqual(['housing', 'food', 'education', 'transport']);
    expect(validatePolicyAgainstProfile(short)).toContain('정주비 합계를 500,000원으로 맞춰 주세요.');
  });

  it('marks only the item that is above its own cap when the group sum is right', () => {
    const overFood = { ...valid, plans: { ...valid.plans, food: 300_000, education: 50_000 } };
    expect(getPlanIssueItems(overFood)).toEqual(['food']);
  });
});
