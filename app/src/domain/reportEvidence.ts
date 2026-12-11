import { getPeriodBounds, type PolicyPeriod } from './budget';
import type { StoredEvidence } from '../native/evidenceVault';
import type { StatementRow } from './statementRedaction';

export type ReportEvidenceSection = 'statement' | 'transactionProof' | 'receipt';

export type ReportEvidenceRecord = {
  id: string;
  stored: StoredEvidence;
  section: ReportEvidenceSection;
  category?: string;
  linkedEntryId?: string;
  receiptDate?: string;
  receiptAmount?: number;
  receiptMerchant?: string;
  /** 이전 버전의 자동 연결 표식. 새 연결은 반드시 사용자가 결제를 선택한다. */
  receiptAutoLinked?: boolean;
  /** 영수증에서 결제 날짜를 읽은 결과. 결제 연결은 항상 사용자가 확정한다. */
  receiptOcrStatus?: 'linked' | 'ambiguous' | 'needs-input' | 'failed' | 'reading';
  receiptOcrMessage?: string;
  statementRows?: StatementRow[];
  excludedStatementRowIds?: string[];
  /** 사용자가 직접 체크하거나 푼 행. 나머지 행은 앱 결제와 맞춰 자동으로 체크한다(2026-12-09). */
  statementManualRowIds?: string[];
  /** 표를 읽지 못한 입출금 PDF는 원본 노출을 막기 위해 제출서류 생성에서 제외한다. */
  statementParseFailed?: boolean;
  /** 사용보고서 작성에서 직접 첨부한 입출금 PDF는 계좌 끝 4자리를 확인한 뒤에만 표를 읽는다. 그동안은 표를 읽지 못한 것과 같이 다룬다. */
  statementNeedsAccount?: boolean;
  /** 원본 은행 PDF를 제출서류에 다시 그릴 때만, 이번 화면에서 비밀번호가 필요하다. 비밀번호 자체는 저장하지 않는다. */
  statementSourceRequiresPassword?: boolean;
  /** 영수증·거래증빙 PDF에 열기 비밀번호가 걸려 있다. 비밀번호 자체는 저장하지 않고, 화면에서 확인한 뒤에만 보고서에 넣는다. */
  sourceRequiresPassword?: boolean;
  order: number;
};

/**
 * Files attached before the current policy period opened (its 11th) were gathered for an
 * earlier report, whose deadline is the 10th. Files attached between the 11th and the deposit
 * belong to this period. Records whose attachment time cannot be read are kept, so nothing is
 * removed by mistake.
 */
export function splitEvidenceByPolicyPeriod(records: ReportEvidenceRecord[], periodKey: string, _period?: PolicyPeriod) {
  const { open: start } = getPeriodBounds(periodKey);
  const startsAt = start ? new Date(`${start}T00:00:00+09:00`).getTime() : Number.NaN;
  const isPrevious = (record: ReportEvidenceRecord) => {
    const attachedAt = new Date(record.stored.attachedAt).getTime();
    return Number.isFinite(startsAt) && Number.isFinite(attachedAt) && attachedAt < startsAt;
  };
  return { current: records.filter((record) => !isPrevious(record)), previous: records.filter(isPrevious) };
}
