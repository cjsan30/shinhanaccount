import { useEffect, useRef, useState } from 'react';
import { PencilSimple } from '@phosphor-icons/react';
import { getRemainingPaymentAmount, getSupportAmount, type LedgerEntry } from '../domain/ledger';
import { type AnyPolicyItemDefinition } from '../domain/policy';
import { getPaymentAmountDisplay } from '../domain/paymentAmountDisplay';
import { koreaDateTimeInput } from '../domain/budget';
import { findClassifyDuplicates } from '../domain/importReconciliation';
import { Sentences } from './Sentences';
import { SwipeDeleteRow } from './SwipeDeleteRow';

const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;
type PolicyDefinition = AnyPolicyItemDefinition;
type Props = { entries: LedgerEntry[]; allEntries?: LedgerEntry[]; items: readonly PolicyDefinition[]; onResolveDuplicate?: (incomingId: string, existingId: string, same: boolean) => void; onMergeDuplicate?: (incomingId: string, existingId: string) => void; onClassify: (ids: string[], item: PolicyDefinition, saveRule: boolean) => void; onExclude: (ids: string[]) => boolean | void; onSupportAmountChange?: (id: string, amount: number) => void; onDelete?: (entry: LedgerEntry) => void };

export function UndecidedPanel({ entries, allEntries = entries, items, onResolveDuplicate, onMergeDuplicate, onClassify, onExclude, onSupportAmountChange, onDelete }: Props) {
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  // Decision 2026-12-03: the amount itself becomes the input; leaving it (scroll, a touch
  // elsewhere, [완료]) saves it, and an invalid value falls back to the saved amount.
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const errorTimer = useRef<number | undefined>(undefined);
  const editingId = editing?.id;
  useEffect(() => {
    if (!editingId) return;
    // The keypad covers the lower screen, so bring the input up once it has opened.
    // Scrolls in the first moment come from that and from the keypad, not the person.
    const armedAt = Date.now() + 700;
    const reveal = window.setTimeout(() => amountInput.current?.scrollIntoView?.({ block: 'center' }), 300);
    const leave = () => { if (Date.now() >= armedAt) amountInput.current?.blur(); };
    document.addEventListener('scroll', leave, true);
    return () => { window.clearTimeout(reveal); document.removeEventListener('scroll', leave, true); };
  }, [editingId]);
  useEffect(() => () => window.clearTimeout(errorTimer.current), []);
  /** False when the typed amount was rejected; the saved amount stays. */
  const commitAmount = (entry: LedgerEntry): boolean => {
    if (!editing || editing.id !== entry.id) return true;
    const text = editing.value.replace(/[,\s]/g, '');
    setEditing(null);
    const value = Number(text);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value <= 0 || value > getRemainingPaymentAmount(entry)) {
      setAmountError('지원금 반영 금액은 결제 금액 이하로 입력해 주세요.');
      window.clearTimeout(errorTimer.current);
      errorTimer.current = window.setTimeout(() => setAmountError(null), 4000);
      return false;
    }
    if (value !== getSupportAmount(entry)) onSupportAmountChange?.(entry.id, value);
    return true;
  };
  const [selected, setSelected] = useState<string[]>([]);
  const [itemKey, setItemKey] = useState<string>(items[0]?.key ?? 'food');
  const [saveRule, setSaveRule] = useState(false);
  const item = items.find((candidate) => candidate.key === itemKey) ?? items[0];
  const selectable = entries.filter((entry) => !entry.duplicateCandidateIds?.length);
  useEffect(() => {
    const availableIds = new Set(entries.filter((entry) => !entry.duplicateCandidateIds?.length).map((entry) => entry.id));
    setSelected((current) => {
      const next = current.filter((id) => availableIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [entries]);
  // Decision 2026-12-09: payments that match a registered one wait here for 같은 결제 / 다른 결제.
  const [review, setReview] = useState<{ ids: string[]; itemKey: string; saveRule: boolean } | null>(null);
  useEffect(() => {
    setReview((current) => {
      if (!current) return current;
      const ids = current.ids.filter((id) => entries.some((entry) => entry.id === id && !entry.duplicateCandidateIds?.length));
      return ids.length === current.ids.length ? current : ids.length ? { ...current, ids } : null;
    });
  }, [entries]);
  const finishReview = (id: string) => setReview((current) => {
    if (!current) return current;
    const ids = current.ids.filter((candidate) => candidate !== id);
    return ids.length ? { ...current, ids } : null;
  });
  // The question sits under the payment's card, often far above the classify bar: bring it into view.
  const panelRef = useRef<HTMLElement>(null);
  const firstReviewId = review?.ids[0];
  useEffect(() => {
    if (firstReviewId) panelRef.current?.querySelector('.classify-duplicate-review')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [firstReviewId]);
  const reviewItem = review ? items.find((candidate) => candidate.key === review.itemKey) : undefined;
  const itemName = (candidate: PolicyDefinition) => `${candidate.bucket === 'resident' ? '정주비' : '학습공간비'} · ${candidate.label}`;
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((candidate) => candidate !== id) : [...current, id]);
  const classifySelected = () => {
    // An amount still being typed is saved first; a rejected one stops the classification.
    const pending = editing && entries.find((entry) => entry.id === editing.id);
    if (pending && !commitAmount(pending)) return;
    const duplicates = onMergeDuplicate ? selected.filter((id) => findClassifyDuplicates(allEntries, id).length) : [];
    const clean = selected.filter((id) => !duplicates.includes(id));
    if (clean.length) onClassify(clean, item!, saveRule && selected.length === 1);
    if (duplicates.length) setReview({ ids: duplicates, itemKey: item!.key, saveRule: saveRule && selected.length === 1 });
    setSelected([]);
    setSaveRule(false);
  };
  const excludeSelected = () => {
    if (onExclude(selected) === false) return;
    setSelected([]);
    setSaveRule(false);
  };
  if (!entries.length || !item) return <p>현재 기간에 분류할 결제가 없습니다.</p>;
  return <section className="undecided-panel" ref={panelRef}>
    <div className="undecided-bulk"><label><input type="checkbox" aria-label="분류 필요 결제 전체 선택" disabled={!selectable.length} checked={selectable.length > 0 && selected.length === selectable.length} onChange={(event) => setSelected(event.target.checked ? selectable.map((entry) => entry.id) : [])} /> 전체 선택</label><span>{selected.length}건 선택</span></div>
    <div className="undecided-list" aria-label="분류 필요 목록">
      {entries.map((entry) => { const { isPortion, primaryAmount } = getPaymentAmountDisplay(entry); const date = koreaDateTimeInput(entry.occurredAt).replace('T', ' '); const card = <article className={`reclassify-card${isPortion ? ' reclassify-card--portion' : ''}${entry.duplicateCandidateIds?.length ? ' reclassify-card--duplicate' : ''}`}>
          <label className="undecided-check"><input type="checkbox" aria-label={`${entry.merchant} 선택`} disabled={Boolean(entry.duplicateCandidateIds?.length)} checked={selected.includes(entry.id)} onChange={() => toggle(entry.id)} /></label>
          <div className="reclassify-card__merchant"><strong>{entry.merchant}</strong>{isPortion && <time>{date}</time>}</div>
          <div className="reclassify-card__meta">{!isPortion && <time>{date}</time>}{onSupportAmountChange && !entry.duplicateCandidateIds?.length ? (editing?.id === entry.id ? <input ref={amountInput} className="support-amount-input" aria-label={`${entry.merchant} 지원금 반영 금액`} inputMode="numeric" enterKeyHint="done" autoFocus value={editing.value} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setEditing({ id: entry.id, value: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setEditing(null); }} onBlur={() => { commitAmount(entry); }} /> : <button type="button" className="support-amount-toggle" aria-label={`${entry.merchant} 지원금 반영 금액 수정`} onClick={() => { setAmountError(null); setEditing({ id: entry.id, value: String(getSupportAmount(entry)) }); }}><span>{isPortion && <em>지원금 </em>}{won(primaryAmount)}</span><PencilSimple aria-hidden="true" focusable="false" /></button>) : <b>{isPortion && <em>지원금 </em>}{won(primaryAmount)}</b>}{isPortion && <small className="payment-original-amount">원결제 {won(entry.amount)}</small>}</div>
          {onSupportAmountChange && !entry.duplicateCandidateIds?.length && (entry.previousClassification || entry.supportAmountReviewRequired) && <div className="support-amount-controls">
            {entry.previousClassification && <small>이전 분류 · {items.find((candidate) => candidate.bucket === entry.previousClassification?.bucket && candidate.ledgerCategories.includes(entry.previousClassification.category))?.label ?? entry.previousClassification.category}</small>}
            {entry.supportAmountReviewRequired && <strong className="support-amount-review">{entry.supportAmountReviewReason === 'amountChanged' ? '결제 금액 변경' : '부분 취소'} · 금액 재확인 필요{entry.previousSupportAmount !== undefined && <small>이전 지원금 반영 {won(entry.previousSupportAmount)}</small>}</strong>}
          </div>}
        </article>;
        return <div key={entry.id}>
        {onDelete ? <SwipeDeleteRow label={entry.merchant} radius={12} open={openRowId === entry.id} onOpenChange={(open) => setOpenRowId(open ? entry.id : null)} onDelete={() => { setOpenRowId(null); onDelete(entry); }}>{card}</SwipeDeleteRow> : card}
        {review?.ids.includes(entry.id) && reviewItem && <section className="duplicate-review classify-duplicate-review" aria-label={`${entry.merchant} 등록된 결제와 중복 확인`}><strong>이미 등록된 결제와 같은 결제인가요?</strong>{findClassifyDuplicates(allEntries, entry.id).map((existing) => <div key={existing.id} className="classify-duplicate-review__match"><p>{existing.merchant} · {won(existing.amount)}<br />{koreaDateTimeInput(existing.occurredAt).replace('T', ' ')} · {existing.status === 'excluded' ? '사업 무관 제외' : existing.category ? items.find((candidate) => candidate.bucket === existing.bucket && candidate.ledgerCategories.includes(existing.category!))?.label ?? existing.category : '기존 결제'}</p><button type="button" onClick={() => { finishReview(entry.id); onMergeDuplicate?.(entry.id, existing.id); }}>같은 결제 · 합치기</button></div>)}<div><button type="button" onClick={() => { finishReview(entry.id); onClassify([entry.id], reviewItem, review.saveRule); }}>다른 결제 · {itemName(reviewItem)}로 분류</button><button type="button" className="secondary-action" onClick={() => finishReview(entry.id)}>취소</button></div></section>}
        {entry.duplicateCandidateIds?.map((id) => { const existing = allEntries.find((candidate) => candidate.id === id); return existing && <section className="duplicate-review" key={id} aria-label={`${entry.merchant} 중복 확인`}><strong>같은 거래인가요?</strong><p>{existing.merchant} · {won(existing.amount)}<br />{koreaDateTimeInput(existing.occurredAt).replace('T', ' ')} · {existing.status === 'undecided' ? '분류 필요' : '기존 결제'}{existing.category ? ` · ${items.find((candidate) => candidate.ledgerCategories.includes(existing.category!))?.label ?? existing.category}` : ''}</p><div><button type="button" onClick={() => onResolveDuplicate?.(entry.id, id, true)}>Yes</button><button type="button" onClick={() => onResolveDuplicate?.(entry.id, id, false)}>No</button></div></section>; })}
      </div>; })}
    </div>
    {amountError && <p role="alert" className="import-warning"><Sentences text={amountError} /></p>}
    {selected.length > 0 && <div className="undecided-quick-action"><label>분류 항목<select aria-label="분류 필요 결제 일괄 분류" value={itemKey} onChange={(event) => setItemKey(event.target.value)}>{items.map((candidate) => <option key={candidate.key} value={candidate.key}>{itemName(candidate)}</option>)}</select></label><div className="undecided-quick-action__buttons"><span>{selected.length}건 선택</span><button className="sheet-action" onClick={classifySelected}>바로 분류</button><button className="sheet-action secondary-action" onClick={excludeSelected}>사업 무관 제외</button></div>{selected.length === 1 && <label className="undecided-rule"><input type="checkbox" checked={saveRule} onChange={(event) => setSaveRule(event.target.checked)} disabled={item.ledgerCategories[0]?.startsWith('custom:')} /> 이 상호명도 자동 분류 규칙으로 저장</label>}{item.ledgerCategories[0]?.startsWith('custom:') && <small>사용자 항목은 직접 분류에만 사용합니다.</small>}</div>}
  </section>;
}
