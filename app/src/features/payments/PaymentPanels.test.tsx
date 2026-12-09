import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Ledger, LedgerEntry } from '../../domain/ledger';
import { getPolicyItems } from '../../domain/policy';
import { CancellationReview, PaymentCancel, PaymentDelete, PaymentDetail, PaymentEdit } from './PaymentPanels';

const entry = (patch: Partial<LedgerEntry> = {}): LedgerEntry => ({ id: 'p1', cardLast4: '0000', occurredAt: '2026-09-20T12:00:00+09:00', amount: 12000, merchant: '테스트 식당', status: 'classified', bucket: 'resident', category: 'food', ...patch });
const items = getPolicyItems({ customItems: [{ id: 'books', label: '테스트 도서', bucket: 'resident', amount: 30000 }] });
const names = { food: '식비', transport: '교통비', 'custom:books': '테스트 도서' };
const detailProps = (patch: Partial<Parameters<typeof PaymentDetail>[0]> = {}) => ({
  entry: entry(), merchantAlias: undefined, categoryNames: { food: '식비' }, inActivePeriod: true, hasSuspectedDuplicate: false,
  onEdit: vi.fn(), onMarkUndecided: vi.fn(), onIncludeBeforeDeposit: vi.fn(), onCancel: vi.fn(), onDelete: vi.fn(), ...patch,
});

describe('payment detail', () => {
  it('tells an amount change apart from a partial cancellation in the review notice', () => {
    render(<PaymentDetail {...detailProps({ entry: entry({ supportAmount: 8000, supportAmountReviewRequired: true, supportAmountReviewReason: 'amountChanged' }) })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('결제 금액 변경 · 금액 재확인 필요분류 필요로 되돌려 지원금 반영 금액과 분류를 다시 확인해 주세요.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('부분 취소');
  });
  it('shows the alias with the original merchant and the classification', () => {
    render(<PaymentDetail {...detailProps({ merchantAlias: '점심' })} />);
    expect(screen.getByText('점심')).toBeInTheDocument();
    expect(screen.getByText('원본 결제처 · 테스트 식당')).toBeInTheDocument();
    expect(screen.getByText('정주비 · 식비')).toBeInTheDocument();
    expect(screen.queryByText(/현재 적용 기간 외 결제/)).not.toBeInTheDocument();
  });

  it('offers all four actions for a classified payment and passes the entry back', () => {
    const props = detailProps();
    render(<PaymentDetail {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '수정 · 분류 변경' }));
    fireEvent.click(screen.getByRole('button', { name: '분류 필요로 되돌리기' }));
    fireEvent.click(screen.getByRole('button', { name: '취소 확인' }));
    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    for (const handler of [props.onEdit, props.onMarkUndecided, props.onCancel, props.onDelete]) expect(handler).toHaveBeenCalledWith(props.entry);
  });

  it('offers only restore and delete for an excluded payment', () => {
    render(<PaymentDetail {...detailProps({ entry: entry({ status: 'excluded' }) })} />);
    expect(screen.getByText('사업 무관 제외')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['분류 필요로 되돌리기', '삭제']);
  });

  it('offers to count a payment made before the deposit instead of restoring it to 분류 필요', () => {
    const props = detailProps({ entry: entry({ status: 'excluded', bucket: undefined, category: undefined, beforeDeposit: { status: 'classified', bucket: 'resident', category: 'food' } }) });
    render(<PaymentDetail {...props} />);
    expect(screen.getByText('입금 전 결제')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['이 결제 예산에 포함', '삭제']);
    fireEvent.click(screen.getByRole('button', { name: '이 결제 예산에 포함' }));
    expect(props.onIncludeBeforeDeposit).toHaveBeenCalledWith(props.entry);
  });

  it('notes out-of-period, duplicate and partial-cancellation states', () => {
    render(<PaymentDetail {...detailProps({ entry: entry({ cancelledAmount: 2000, supportAmountReviewRequired: true }), inActivePeriod: false, hasSuspectedDuplicate: true })} />);
    expect(screen.getByText(/현재 적용 기간 외 결제/)).toBeInTheDocument();
    expect(screen.getByText(/유사 결제가 있습니다/)).toBeInTheDocument();
    expect(screen.getByText('취소 2,000원 · 남은 결제 10,000원')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('금액 재확인 필요');
  });

  it('reports a missing payment', () => {
    render(<PaymentDetail {...detailProps({ entry: null })} />);
    expect(screen.getByText('결제 내역을 찾지 못했습니다.')).toBeInTheDocument();
  });
});

describe('payment edit', () => {
  it('saves with the bucket and ledger category of the selected item', () => {
    const onSave = vi.fn();
    render(<PaymentEdit entry={entry({ category: 'transport' })} items={items} categoryNames={names} onSave={onSave} />);
    expect(screen.getByLabelText('수정 분류')).toHaveValue('transport');
    fireEvent.change(screen.getByLabelText('수정 분류'), { target: { value: 'cafe' } });
    fireEvent.click(screen.getByRole('button', { name: '수정 저장' }));
    expect(onSave).toHaveBeenCalledWith('studySpace', 'generalCafe');
  });
  it('lists the user own support items and keeps one when only the memo changes', () => {
    const onSave = vi.fn();
    render(<PaymentEdit entry={entry({ category: 'custom:books' })} items={items} categoryNames={names} onSave={onSave} />);
    expect(screen.getByLabelText('수정 분류')).toHaveValue('books');
    expect(screen.getByRole('option', { name: '정주비 · 테스트 도서' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('결제 메모'), { target: { value: '메모만 수정' } });
    fireEvent.click(screen.getByRole('button', { name: '수정 저장' }));
    expect(onSave).toHaveBeenCalledWith('resident', 'custom:books');
  });
  it('keeps a classification that is no longer in the list unless another item is chosen', () => {
    const onSave = vi.fn();
    render(<PaymentEdit entry={entry({ category: 'custom:deleted' })} items={items} categoryNames={names} onSave={onSave} />);
    expect(screen.getByLabelText('수정 분류')).toHaveValue('__keep');
    expect(screen.getByRole('option', { name: '현재 분류 유지 · 정주비 · 분류 없음' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '수정 저장' }));
    expect(onSave).toHaveBeenLastCalledWith('resident', 'custom:deleted');
    fireEvent.change(screen.getByLabelText('수정 분류'), { target: { value: 'food' } });
    fireEvent.click(screen.getByRole('button', { name: '수정 저장' }));
    expect(onSave).toHaveBeenLastCalledWith('resident', 'food');
  });
  it('offers no keep option for a payment in a listed item', () => {
    render(<PaymentEdit entry={entry()} items={items} categoryNames={names} onSave={vi.fn()} />);
    expect(screen.queryByRole('option', { name: /현재 분류 유지/ })).not.toBeInTheDocument();
  });
});

describe('payment delete', () => {
  it('confirms deletion of the shown payment', () => {
    const onConfirm = vi.fn();
    render(<PaymentDelete entry={entry()} onConfirm={onConfirm} />);
    expect(screen.getByText('2026-09-20 · 12,000원')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '결제 내역 삭제' }));
    expect(onConfirm).toHaveBeenCalled();
  });
});

describe('payment cancel', () => {
  it('labels a full cancellation only when the amount equals the remaining payment', () => {
    const { rerender } = render(<PaymentCancel entry={entry({ cancelledAmount: 2000 })} amount="10000" onAmountChange={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole('button', { name: '전체 취소 확정' })).toBeInTheDocument();
    rerender(<PaymentCancel entry={entry({ cancelledAmount: 2000 })} amount="3000" onAmountChange={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole('button', { name: '부분 취소 확정' })).toBeInTheDocument();
    expect(screen.getByLabelText('취소 금액')).toHaveAttribute('max', '10000');
  });
});

describe('cancellation review', () => {
  const ledger: Ledger = { entries: [entry()], alertThresholds: [50, 80] };
  const notice = { id: 'c1', cardLast4: '0000', occurredAt: '2026-09-21T09:00:00+09:00', amount: 12000, merchant: '테스트 식당' };

  it('lets the user pick the cancelled payment among the candidates', () => {
    const onConfirm = vi.fn();
    render(<CancellationReview ledger={ledger} notices={[notice]} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: /전체 취소/ }));
    expect(onConfirm).toHaveBeenCalledWith(notice, ledger.entries[0]);
  });

  it('explains when no payment matches and when nothing is pending', () => {
    const { rerender } = render(<CancellationReview ledger={{ ...ledger, entries: [] }} notices={[notice]} onConfirm={vi.fn()} />);
    expect(screen.getByText(/일치하는 결제가 없습니다/)).toBeInTheDocument();
    rerender(<CancellationReview ledger={ledger} notices={[]} onConfirm={vi.fn()} />);
    expect(screen.getByText('확인할 취소 알림이 없습니다.')).toBeInTheDocument();
  });
});

describe('payment edit time', () => {
  it('opens a payment entered by hand (stored in UTC) at its Korean time, so saving unchanged keeps the time', () => {
    render(<PaymentEdit entry={entry({ occurredAt: '2026-12-02T17:29:00.000Z' })} items={items} categoryNames={names} onSave={vi.fn()} />);
    expect(screen.getByLabelText('수정 결제일시')).toHaveValue('2026-12-03T02:29');
  });
});
