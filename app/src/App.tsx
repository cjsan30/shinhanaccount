import { resetAppData } from './domain/resetData';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { lazy, Suspense } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { BottomSheet } from './components/BottomSheet';
import { Toast } from './components/Toast';
import { previousPanel, type Panel } from './domain/navigation';
import { calculateBudgetSummary, clampAlertThreshold, roundUsagePercent, getNativeAlertRange, getPeriodEndsAt, getPolicyPeriodKey, getPolicyPeriodRange, fromKoreaDateTimeInput, koreaDateTimeInput, type BudgetKey } from './domain/budget';
import { createImportUndo, undoImport, type ImportUndo } from './domain/importUndo';
import { saveOnLatest } from './features/payments/saveOnLatest';
import { parseWholeWonAmount } from './domain/amountInput';
import { ensureListenerConnected } from './native/listenerConnection';
import { applyCancellation, applyPayment, excludeUndecided, findSuspectedDuplicates, getHistoryEntries, getRemainingPaymentAmount, setSupportAmount, markAsUndecided, removeLedgerEntry, removeLedgerEntryForUndo, restoreLedgerEntry, type RemovedLedgerEntry, updateLedgerEntry, importBankTransactions, importCardTransactions, reclassifyUndecided, saveAsUndecided, type ImportResult, type Ledger, type LedgerEntry } from './domain/ledger';
import { isInPeriodScope, selectClassifiedInPeriod, selectItemUsage, selectSpentByBucket, selectSpentByCategory, selectUndecidedByPeriod, sumSupportAmounts } from './domain/periodSelectors';
import { buildReportSummary } from './domain/reportSummary';
import { dismissNotice, enqueueNotice, NOTICE_MS, type Notice } from './domain/noticeQueue';
import { CancellationReview, PaymentCancel, PaymentDelete, PaymentDetail, PaymentEdit } from './features/payments/PaymentPanels';
import { useApprovalSync } from './features/payments/useApprovalSync';
import { usePolicyDraft } from './features/policy/usePolicyDraft';
import { PlanEditor } from './features/policy/PlanEditor';
import { TEST_PAYMENT_PREFIX, addTestPayments, removeTestPayments, resetPeriodForVerification } from './domain/verifyTools';
import { DepositStart } from './features/policy/DepositStart';
import { NewPlan, PlanView, ReincludePayments } from './features/policy/PlanScreen';
import { excludePaymentsBeforeDeposit, getReinclusionCandidates, hasCountedPayments, includeBeforeDepositPayment, restoreBeforeDeposit } from './domain/policyStart';
import { RuleManager } from './features/rules/RuleManager';
import { OperationsSettings, PrivacyNotice, SettingsHub } from './features/settings/SettingsPanels';
import { androidVersionFrom, feedbackMailBody } from './domain/feedbackMail';
import { applyApprovalBatch } from './domain/approvalSync';
import { parseShinhanCardExport, type ImportedCardTransaction } from './domain/shinhanImport';
import { readSelectedFile } from './native/fileRead';
import { filterTransactionsForConfiguredCard } from './domain/cardImportSafety';
import type { TransactionImportPayload } from './components/TransactionImport';
import { summarizeImport, type ImportSummary } from './domain/importSummary';
import {
  confirmPolicyForPeriod,
  emptyPolicy,
  getEffectivePolicy,
  getEffectivePolicyForPeriod,
  getCategoryLabel,
  getCategoryLimit,
  getAlertTargets,
  getPolicyItems,
  setPolicyFunding,
  type PolicyBook,
  type PolicyFunding,
  getPolicyLimit,
  POLICY_ITEMS,
  validatePolicyAgainstProfile,
  type PolicyItem,
  type SupportPolicy,
} from './domain/policy';
import { type PaymentClassification } from './domain/sms';
import { buildNativeRuleSnapshot, classifyWithMerchantRules, createMerchantRule, getMerchantAlias, type MerchantRule } from './domain/merchantRules';
import { SmsBridge, type NativeApproval, type NativeApprovalReview, type NativeCancellation } from './native/smsBridge';
import { NotificationBridge } from './native/notificationBridge';
import { WidgetBridge } from './native/widgetBridge';
import type { BackupPayload } from './domain/backup';
import { createEmptyAppState, initializeAppState, loadLegacyAppState } from './native/appStateStore';
import { createAppRepository } from './native/appRepository';
import { PAY_SERVICES, topUpEntries, type AccountWithdrawal } from './domain/payTopUp';
import { AppHealth } from './native/appHealth';
import { DashboardScreen } from './features/dashboard/DashboardScreen';
import { PaymentHistory } from './components/PaymentHistory';
import { INITIAL_HISTORY_VIEW, type HistoryView } from './domain/historyView';
import { UndecidedPanel } from './components/UndecidedPanel';
import { ImportMergeSummary } from './components/ImportMergeSummary';
import { BudgetAdjustment } from './components/BudgetAdjustment';
import { adjustBudget, type BudgetTransfer } from './domain/budgetAdjustment';
import { storeEvidence } from './native/evidenceVault';
import { toStatementRows } from './domain/statementImport';
import { splitEvidenceByPolicyPeriod, type ReportEvidenceRecord } from './domain/reportEvidence';
import { removeStoredEvidence, retryPendingEvidenceRemovals } from './native/evidenceVault';
import { loadAccessibilityPreferences, saveAccessibilityPreferences, type AccessibilityPreferences } from './domain/accessibility';
import { AccessibilitySettings } from './components/AccessibilitySettings';
import { createVerificationState, type VerificationState } from './domain/verification';
import { SpotlightGuide } from './components/SpotlightGuide';
import { APP_GUIDE_STEPS } from './components/appGuideSteps';
import { mergeClassifyDuplicate, reconcileImportedEntries, resolveImportDuplicate } from './domain/importReconciliation';
import { AppInformationContent, AppInformationNotice } from './components/AppInformation';
import { hasConfirmedAppInformation } from './domain/appInformation';
import { loadInformationConfirmation, saveInformationConfirmation } from './native/appInformationPreference';
import './styles/index.css';
import { Sentences } from './components/Sentences';
import { LOCAL_STORAGE_KEYS } from './domain/storageKeys';

const EvidenceExport = lazy(() => import('./features/evidence/EvidenceExport').then((module) => ({ default: module.EvidenceExport })));
const DataManagementPanel = lazy(() => import('./components/DataManagementPanel').then((module) => ({ default: module.DataManagementPanel })));
const TransactionImport = lazy(() => import('./components/TransactionImport').then((module) => ({ default: module.TransactionImport })));
const OnboardingFlow = lazy(() => import('./components/OnboardingFlow').then((module) => ({ default: module.OnboardingFlow })));
const VerificationPanel = import.meta.env.MODE === 'internal'
  ? lazy(() => import('./components/VerificationPanel').then((module) => ({ default: module.VerificationPanel })))
  : null;
const VerifyToolsPanel = import.meta.env.MODE === 'internal'
  ? lazy(() => import('./features/verify/VerifyToolsPanel').then((module) => ({ default: module.VerifyToolsPanel })))
  : null;
const LoadingPanel = () => <p className="panel-loading" role="status">화면을 준비하고 있습니다…</p>;

type ManualClassificationChoice = 'auto' | 'undecided' | string;
const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;
// The payment form shows and reads Korea time, whatever time zone the phone is set to (error catalog E09).
const manualDateTimeValue = (date = new Date()) => koreaDateTimeInput(date.toISOString());
const categoryNames: Record<string, string> = { lodging: '주거비', food: '식비', education: '교육비', transport: '교통비', studyCafe: '스터디카페', generalCafe: '카페', readingRoom: '독서실' };
const RECOVERY_DISMISSED_EVENT_KEY = LOCAL_STORAGE_KEYS.forceStopRecoveryDismissed.key;
// Decision 2026-12-10 (error catalog E25): a decimal or sub-1-won amount is not saved.
const WHOLE_WON_AMOUNT_MESSAGE = '금액은 1원 단위로 입력해 주세요.';

function classificationText(result: PaymentClassification) {
  if (result.status === 'excluded') return '제외 대상으로 분류';
  if (result.status === 'undecided') return '분류 필요 — 직접 분류해 주세요';
  return `${result.bucket === 'resident' ? '정주비' : '학습공간비'} · ${categoryNames[result.category]}`;
}
function Table({ rows }: { rows: Array<[string, number, number]> }) {
  return <div className="table"><div><span>항목</span><span>계획</span><span>사용</span><span>잔액</span></div>{rows.map(([name, plan, used]) => <div key={name}><strong>{name}</strong><span>{won(plan)}</span><span>{won(used)}</span><span>{won(plan - used)}</span></div>)}</div>;
}
function App() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);
  const startupDate = useRef(now).current;
  const nativePlatform = Capacitor.isNativePlatform();
  const initialState = useMemo(() => nativePlatform ? createEmptyAppState() : loadLegacyAppState(window.localStorage, startupDate), [nativePlatform, startupDate]);
  const [panel, setPanel] = useState<Panel>(null);
  const [appGuideOpen, setAppGuideOpen] = useState(false);
  const [informationConfirmed, setInformationConfirmed] = useState(() => !nativePlatform && hasConfirmedAppInformation(window.localStorage));
  const [informationReady, setInformationReady] = useState(!nativePlatform);
  const [informationSaving, setInformationSaving] = useState(false);
  const [informationError, setInformationError] = useState<string | null>(null);
  useEffect(() => {
    if (!nativePlatform) return;
    let active = true;
    void loadInformationConfirmation(window.localStorage).then((confirmed) => {
      if (active) { setInformationConfirmed(confirmed); setInformationReady(true); }
    }).catch(() => {
      if (active) { setInformationError('안내 확인 여부를 불러오지 못했습니다. 내용을 확인한 뒤 확인 버튼을 눌러 주세요.'); setInformationReady(true); }
    });
    return () => { active = false; };
  }, [nativePlatform]);
  const [pdfHelpRequest, setPdfHelpRequest] = useState(0);
  const [merchantRules, setMerchantRules] = useState<MerchantRule[]>(initialState.merchantRules);
  const merchantRulesRef = useRef(merchantRules);
  const [card, setCard] = useState('');
  const [showCard, setShowCard] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeId = useRef(0);
  const toast = notices[0]?.text ?? null;
  // E05: stays until [확인], since the card number must be entered again (decision 2026-12-10).
  const [settingsResetNotice, setSettingsResetNotice] = useState(false);
  const [accessibilityPreferences, setAccessibilityPreferences] = useState<AccessibilityPreferences>(() => loadAccessibilityPreferences(window.localStorage));
  const [manualPayment, setManualPayment] = useState({ occurredAt: manualDateTimeValue(), merchant: '', amount: '' });
  const [manualClassification, setManualClassification] = useState<ManualClassificationChoice>('auto');
  const [approvalReview, setApprovalReview] = useState<NativeApprovalReview | null>(null);
  const [cancellationReviews, setCancellationReviews] = useState<NativeCancellation[]>([]);
  const [ledger, setLedger] = useState<Ledger>(initialState.ledger);
  const [historyView, setHistoryView] = useState<HistoryView>(INITIAL_HISTORY_VIEW);
  const historyScroll = useRef(0);
  const [reportEvidence, setReportEvidence] = useState<ReportEvidenceRecord[]>(initialState.reportEvidence ?? []);
  const [verification, setVerification] = useState<VerificationState>(initialState.verification ?? createVerificationState());
  const ledgerRef = useRef(ledger);
  const reportEvidenceRef = useRef(reportEvidence);
  // The 사용보고서 statement attached by the latest import, removed again by its undo (decision 2026-11-18).
  const undoImportStatementIdRef = useRef<string | null>(null);
  const verificationRef = useRef(verification);
  const [importTransactions, setImportTransactions] = useState<ImportedCardTransaction[] | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [latestImportSummary, setLatestImportSummary] = useState<ImportSummary | null>(null);
  const [importReading, setImportReading] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [pendingImportUndo, setPendingImportUndo] = useState<ImportUndo | null>(null);
  const [importSafety, setImportSafety] = useState<ReturnType<typeof filterTransactionsForConfiguredCard> | null>(null);
  const [policyBook, setPolicyBook] = useState(initialState.policyBook);
  const policyBookRef = useRef(policyBook);
  // Every save fills in what it did not change from these refs, the newest in-memory copy.
  const repository = useMemo(() => createAppRepository(window.localStorage, () => ({ ledger: ledgerRef.current, policyBook: policyBookRef.current, merchantRules: merchantRulesRef.current, reportEvidence: reportEvidenceRef.current, verification: verificationRef.current })), []);
  const [storageReady, setStorageReady] = useState(!nativePlatform);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [forceStopRecovery, setForceStopRecovery] = useState(false);
  const [forceStopRecoveryEventId, setForceStopRecoveryEventId] = useState('');
  const [paymentAlertsEnabled, setPaymentAlertsEnabled] = useState(false);
  const [listenerDisconnected, setListenerDisconnected] = useState(false);
  const [budgetAlertsEnabled, setBudgetAlertsEnabled] = useState(false);
  // The policy changes only with the plan book or the period, not with every render or minute tick; a new
  // object each time re-sent budget state and widget data and re-registered the approval listener (error catalog E12).
  const nowPeriodKey = getPolicyPeriodKey(now);
  const activePolicy = useMemo(() => getEffectivePolicyForPeriod(policyBook, nowPeriodKey), [policyBook, nowPeriodKey]);
  const policy = activePolicy.policy;
  const allPolicyItems = useMemo(() => getPolicyItems(policy), [policy]);
  const entryCategoryNames = useMemo(() => ({ ...categoryNames, ...Object.fromEntries((policy.customItems ?? []).map((item) => [`custom:${item.id}`, item.label])) }), [policy]);
  const periodScope = useMemo(() => ({ periodKey: activePolicy.periodKey, period: policy.period }), [activePolicy.periodKey, policy.period]);
  const itemUsage = useMemo(() => selectItemUsage(ledger, allPolicyItems, periodScope), [ledger, allPolicyItems, periodScope]);
  const spentByBucket = useMemo(() => selectSpentByBucket(ledger, periodScope), [ledger, periodScope]);
  const [cancellationTarget, setCancellationTarget] = useState<LedgerEntry | null>(null);
  const [cancellationAmount, setCancellationAmount] = useState('');
  const [editTarget, setEditTarget] = useState<LedgerEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LedgerEntry | null>(null);
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [importAfterOnboarding, setImportAfterOnboarding] = useState(false);
  const [initialImportRoute, setInitialImportRoute] = useState(false);
  const leaveImport = () => { setInitialImportRoute(false); setPanel(null); };
  const close = () => { if (panel === 'import') { leaveImport(); return; } setPanel(null); };
  const show = (message: string) => { noticeId.current += 1; const id = noticeId.current; setNotices((queue) => enqueueNotice(queue, message, id)); };
  const shownNoticeId = notices[0]?.id;
  useEffect(() => {
    if (shownNoticeId === undefined) return;
    const timer = window.setTimeout(() => setNotices((queue) => dismissNotice(queue, shownNoticeId)), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [shownNoticeId]);
  const policyDraft = usePolicyDraft(policy, show);
  const refreshNotificationStates = useCallback(async () => {
    if (!nativePlatform) return;
    const [payment, budget] = await Promise.all([
      SmsBridge.getNotificationAccessStatus().catch(() => ({ granted: false })),
      NotificationBridge.getPermissionStatus().catch(() => ({ granted: false })),
    ]);
    setPaymentAlertsEnabled(payment.granted);
    setBudgetAlertsEnabled(budget.granted);
    // Allowed access is not enough: Android may stop handing notices over; ask it to connect again first (E20).
    const connection = await ensureListenerConnected(SmsBridge, (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))).catch(() => 'off' as const);
    setListenerDisconnected(connection === 'disconnected');
  }, [nativePlatform]);
  useEffect(() => { ledgerRef.current = ledger; }, [ledger]);
  useEffect(() => { policyBookRef.current = policyBook; }, [policyBook]);
  useEffect(() => { reportEvidenceRef.current = reportEvidence; }, [reportEvidence]);
  useEffect(() => { verificationRef.current = verification; }, [verification]);
  useEffect(() => {
    let active = true;
    void initializeAppState(window.localStorage, startupDate).then(({ state, migrated }) => {
      if (!active) return;
      ledgerRef.current = state.ledger;
      setLedger(state.ledger);
      policyBookRef.current = state.policyBook;
      setPolicyBook(state.policyBook);
      setMerchantRules(state.merchantRules);
      setReportEvidence(state.reportEvidence ?? []);
      setVerification(state.verification ?? createVerificationState());
      setStorageReady(true);
      if (migrated) show('기존 데이터를 암호화 저장소로 안전하게 이전했습니다.');
    }).catch(() => { if (active) setStorageError('암호화 저장소를 열지 못했습니다. 앱을 다시 실행해 주세요.'); });
    return () => { active = false; };
  }, [startupDate]);
  useEffect(() => {
    if (!storageReady) return;
    void repository.save({ ledger, policyBook, merchantRules, reportEvidence, verification }).catch(() => setStorageError('변경 내용을 암호화 저장소에 저장하지 못했습니다.'));
  }, [ledger, merchantRules, policyBook, reportEvidence, repository, storageReady, verification]);
  useEffect(() => { merchantRulesRef.current = merchantRules; }, [merchantRules]);
  // Once per start: delete again any stored file whose deletion failed last time.
  const retriedRemovals = useRef(false);
  useEffect(() => {
    if (!storageReady || retriedRemovals.current) return;
    retriedRemovals.current = true;
    void retryPendingEvidenceRemovals(new Set(reportEvidenceRef.current.map((record) => record.stored.id))).catch(() => undefined);
  }, [storageReady]);
  // When a new policy period begins, files gathered for the previous report are removed.
  useEffect(() => {
    if (!storageReady) return;
    const { current, previous } = splitEvidenceByPolicyPeriod(reportEvidence, activePolicy.periodKey, policy.period);
    if (!previous.length) return;
    reportEvidenceRef.current = current;
    setReportEvidence(current);
    void Promise.all(previous.map((record) => removeStoredEvidence(record.stored).catch(() => undefined)));
    show(`새 기간이 시작되어 이전 기간 PDF 자료 ${previous.length}개를 정리했습니다.`);
  }, [storageReady, reportEvidence, activePolicy.periodKey, policy.period]);
  useEffect(() => {
    saveAccessibilityPreferences(window.localStorage, accessibilityPreferences);
    document.body.dataset.textScale = accessibilityPreferences.textScale;
  }, [accessibilityPreferences]);
  useEffect(() => {
    if (!accessibilityPreferences.vibration || !navigator.vibrate) return;
    const feedback = (event: MouseEvent) => { if ((event.target as Element | null)?.closest('button')) navigator.vibrate(10); };
    document.addEventListener('click', feedback, true);
    return () => document.removeEventListener('click', feedback, true);
  }, [accessibilityPreferences.vibration]);

  useEffect(() => {
    if (!nativePlatform) return;
    void AppHealth.getStartupStatus().then(({ forceStopped, eventId }) => {
      setForceStopRecoveryEventId(eventId);
      setForceStopRecovery(forceStopped && window.localStorage.getItem(RECOVERY_DISMISSED_EVENT_KEY) !== eventId);
    }).catch(() => undefined);
  }, [nativePlatform]);
  useEffect(() => {
    if (!nativePlatform) return;
    void refreshNotificationStates();
    let handle: { remove: () => Promise<void> } | null = null;
    // Payment notices have done their job once the person is looking at the app (decision 2026-12-03).
    const clearNotices = () => { void SmsBridge.clearPaymentNotifications().catch(() => undefined); };
    clearNotices();
    void CapacitorApp.addListener('appStateChange', ({ isActive }) => { if (isActive) { void refreshNotificationStates(); clearNotices(); } })
      .then((listener) => { handle = listener; })
      .catch(() => undefined);
    return () => { if (handle) void handle.remove(); };
  }, [nativePlatform, refreshNotificationStates]);
  useEffect(() => { if (panel === 'operations') void refreshNotificationStates(); }, [panel, refreshNotificationStates]);
  useEffect(() => {
    if (!nativePlatform) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('backButton', () => {
      if (document.querySelector('[data-app-information-notice]')) return;
      if (document.querySelector('.spotlight-layer')) { window.dispatchEvent(new Event('close-help-guide')); return; }
      if (document.querySelector('.pdf-preview')) { window.dispatchEvent(new Event('close-pdf-preview')); return; }
      setPanel((current) => {
        if (current === 'import') { setInitialImportRoute(false); return null; }
        if (current) return previousPanel(current);
        void CapacitorApp.exitApp();
        return current;
      });
    }).then((listener) => { handle = listener; }).catch(() => undefined);
    return () => { if (handle) void handle.remove(); };
  }, [initialImportRoute, nativePlatform]);

  useEffect(() => {
    void SmsBridge.getConfiguration().then(async (configuration) => {
      if (/^\d{4}$/.test(configuration.cardLast4)) {
        setCard(configuration.cardLast4);
      }
      if (/^\d{4}$/.test(configuration.topUpAccountLast4 ?? '')) setTopUpAccount(configuration.topUpAccountLast4 ?? '');
      // Decision 2026-12-10 (error catalog E05): the app stays open and says why the card digits are empty.
      if (configuration.settingsReset) setSettingsResetNotice(true);
    }).catch(() => undefined);
  }, [nativePlatform]);
  const approvalQueueId = (approval: NativeApproval) => approval.id ?? `${approval.cardLast4}|${approval.occurredAt}|${approval.amount}|${approval.merchant}`;
  const acknowledgeApprovals = (approvals: NativeApproval[]) => SmsBridge.acknowledgePendingApprovals({ ids: approvals.map(approvalQueueId) }).catch(() => undefined);

  const budgetLimits = useMemo(() => ({ resident: getPolicyLimit(policy, 'resident'), studySpace: getPolicyLimit(policy, 'studySpace') }), [policy]);
  const categoryLimits = useMemo(() => Object.fromEntries(allPolicyItems.flatMap((item) => item.ledgerCategories.map((category) => [category, getCategoryLimit(policy, category)]))), [allPolicyItems, policy]);
  const reportSummary = useMemo(() => buildReportSummary({
    periodKey: activePolicy.periodKey,
    planConfirmed: activePolicy.confirmed,
    budgetLimits,
    categoryLimits,
    totalUsed: sumSupportAmounts(selectClassifiedInPeriod(ledger, periodScope)),
    spentByBucket,
    itemUsage,
  }), [activePolicy.periodKey, activePolicy.confirmed, budgetLimits, categoryLimits, ledger, periodScope, itemUsage, spentByBucket]);
  const alertCategories = useMemo(() => getAlertTargets(policy).flatMap((key) => POLICY_ITEMS.find((item) => item.key === key)?.ledgerCategories ?? []), [policy]);
  const [first, second] = ledger.alertThresholds;
  const resident = calculateBudgetSummary(budgetLimits.resident, spentByBucket.resident);
  const study = calculateBudgetSummary(budgetLimits.studySpace, spentByBucket.studySpace);
  const totalSpent = resident.spent + study.spent;
  const totalLimit = budgetLimits.resident + budgetLimits.studySpace;
  const totalUsage = roundUsagePercent(totalSpent, totalLimit);
  const rowsFor = (bucket: BudgetKey): Array<[string, number, number]> => itemUsage.filter(({ item }) => item.bucket === bucket).map(({ item, spent }) => [item.label, item.key in policy.plans ? policy.plans[item.key as PolicyItem] : policy.customItems?.find((custom) => custom.id === item.key)?.amount ?? 0, spent]);
  const { current: currentUndecided, previous: previousUndecided } = useMemo(() => selectUndecidedByPeriod(ledger, periodScope), [ledger, periodScope]);
  const undecidedCount = currentUndecided.length;
  // The app can remain open across midnight. History must therefore not be
  // constrained by the date captured at startup: a newly received, already
  // classified approval would affect the budget but otherwise disappear here.
  const recent = useMemo(() => getHistoryEntries(ledger), [ledger]);
  const detailTarget = detailTargetId ? ledger.entries.find((entry) => entry.id === detailTargetId) ?? null : null;
  const categorySpent = useMemo(() => selectSpentByCategory(ledger, allPolicyItems, periodScope), [ledger, allPolicyItems, periodScope]);
  const widgetDetailRows = useMemo(() => itemUsage.map(({ item, spent, count }) => ({ label: item.label, limit: getCategoryLimit(policy, item.ledgerCategories[0]), spent, count })).filter((item) => item.limit > 0).sort((left, right) => right.count - left.count || right.spent - left.spent || right.limit - left.limit).slice(0, 7).map(({ label, limit, spent }) => ({ label, limit, spent })), [itemUsage, policy]);
  const nativeRules = useMemo(() => buildNativeRuleSnapshot(merchantRules, allPolicyItems), [merchantRules, allPolicyItems]);
  useEffect(() => {
    void SmsBridge.syncBudgetState({ categoryLimits, categorySpent, alertCategories, thresholds: ledger.alertThresholds, periodKey: activePolicy.periodKey, ...getNativeAlertRange(activePolicy.periodKey, policy.period), rules: nativeRules, payServices: PAY_SERVICES }).catch(() => undefined);
  }, [policy.period, activePolicy.periodKey, alertCategories, categoryLimits, categorySpent, ledger.alertThresholds, nativeRules]);

  useEffect(() => {
    void WidgetBridge.sync({
      ready: activePolicy.confirmed,
      hideAmounts: false,
      totalLimit,
      totalSpent,
      residentLimit: budgetLimits.resident,
      residentSpent: resident.spent,
      studyLimit: budgetLimits.studySpace,
      studySpent: study.spent,
      undecidedCount,
      detailRows: widgetDetailRows,
      // A new period starts on the 11th even if the app is not opened; the widget must not keep the old balance (error catalog E21).
      periodEndsAt: getPeriodEndsAt(activePolicy.periodKey),
    }).catch(() => undefined);
  }, [activePolicy.periodKey, activePolicy.confirmed, budgetLimits.resident, budgetLimits.studySpace, resident.spent, study.spent, totalLimit, totalSpent, undecidedCount, widgetDetailRows]);
  // The Android queue is read first and acknowledged only after the web ledger is persisted.
  const processPendingApprovals = useCallback(async (isDisposed: () => boolean) => {
    const result = await SmsBridge.consumePendingApprovals();
    const [reviewResult, cancellationResult, withdrawalResult] = await Promise.all([
      SmsBridge.consumePendingApprovalReviews().catch(() => ({ items: [] as NativeApprovalReview[] })),
      SmsBridge.consumePendingCancellations().catch(() => ({ items: [] as NativeCancellation[] })),
      SmsBridge.consumePendingWithdrawals().catch(() => ({ items: [] as AccountWithdrawal[] })),
    ]);
    if (isDisposed()) return;
    if (!result.items.length && !reviewResult.items.length && !cancellationResult.items.length && !withdrawalResult.items.length) return;
    const build = (base: Ledger) => {
      const batch = applyApprovalBatch({
        ledger: base,
        approvals: result.items,
        reviews: reviewResult.items,
        cancellations: cancellationResult.items,
        scope: periodScope,
        limits: { resident: budgetLimits.resident, studySpace: budgetLimits.studySpace },
        categoryLimits,
        classify: (merchant) => classifyWithMerchantRules(merchant, merchantRulesRef.current),
      });
      // Pay top-ups join as undecided payments; other withdrawals are only acknowledged.
      // A statement row imported earlier absorbs its notice instead of adding a second entry.
      const topUpResult = reconcileImportedEntries(batch.ledger.entries, topUpEntries(withdrawalResult.items));
      return { batch, topUpResult, nextLedger: { ...batch.ledger, entries: topUpResult.entries } };
    };
    // A change the user makes while this is being saved is built on again, not overwritten (error catalog E17).
    const { batch, topUpResult, nextLedger } = await saveOnLatest(() => ledgerRef.current, build, (built) => repository.save({ ledger: built.nextLedger }));
    ledgerRef.current = nextLedger;
    setLedger(nextLedger);
    await acknowledgeApprovals(result.items);
    if (withdrawalResult.items.length) await SmsBridge.acknowledgePendingWithdrawals({ ids: withdrawalResult.items.map((item) => item.id) }).catch(() => undefined);
    if (batch.skippedReviewIds.length) await SmsBridge.acknowledgePendingApprovalReviews({ ids: batch.skippedReviewIds });
    if (batch.autoCancelled.length) await SmsBridge.acknowledgePendingCancellations({ ids: batch.autoCancelled.map((item) => item.id ?? '') });
    if (batch.reviews.length) {
      const review = batch.reviews[0];
      setApprovalReview(review);
      setManualPayment({ occurredAt: review.occurredAt ? manualDateTimeValue(new Date(review.occurredAt)) : manualDateTimeValue(), merchant: review.merchant ?? '', amount: review.amount?.toString() ?? '' });
      setManualClassification('auto');
      setPanel('payment');
      show('결제 정보를 확인한 뒤 등록해 주세요. 확인 전에는 예산에 반영되지 않습니다.');
    }
    if (batch.reviewCancellations.length) {
      setCancellationReviews(batch.reviewCancellations);
      if (!reviewResult.items.length) setPanel('cancel-review');
    }
    batch.crossedAlerts.forEach((item) => { void sendBudgetAlerts(item.alerts, item.bucket, item.category); });
    if (document.visibilityState === 'visible') void SmsBridge.clearPaymentNotifications().catch(() => undefined);
    if (topUpResult.imported) show(`페이 충전 출금 ${topUpResult.imported}건을 분류 필요에 추가했습니다.`);
    const appliedNotice = batch.appliedApprovals.length || batch.autoCancelled.length ? `${batch.appliedApprovals.length}건의 승인 결제를 자동 반영했습니다.${batch.autoCancelled.length ? ` 취소 ${batch.autoCancelled.length}건도 반영했습니다.` : ''}` : '';
    // A late notice of an ended period is kept there; say so, since it does not show in this period (decision 2026-12-10).
    const pastNotice = batch.pastPeriodApprovals.length ? `지난 기간 결제 ${batch.pastPeriodApprovals.length}건을 지난 기간 내역에 기록했습니다.` : '';
    if (appliedNotice || pastNotice) show([appliedNotice, pastNotice].filter(Boolean).join(' '));
  }, [periodScope, budgetLimits.resident, budgetLimits.studySpace, categoryLimits, repository]);
  // Payments of a new period are stored before its plan exists; they count only after the deposit.
  useApprovalSync(activePolicy.confirmed || (policyBook.versions.length > 0 && policyBook.mode !== 'not-applicant'), processPendingApprovals);
  const completeOnboarding = async (
    payload: {
      applicantStatus: 'applicant' | 'not-applicant';
      cardLast4: string;
      policy: SupportPolicy | null;
      funding?: PolicyFunding;
      pendingApprovals: NativeApproval[];
      historyAction: 'keep-undecided' | 'discard';
      nextAction: 'dashboard' | 'import';
    },
  ) => {
    const policyForPeriod = payload.applicantStatus === 'applicant' && payload.policy ? payload.policy : emptyPolicy;
    const confirmed = payload.applicantStatus === 'applicant'
      ? confirmPolicyForPeriod(policyBook, policyForPeriod, activePolicy.periodKey, new Date().toISOString(), payload.funding)
      : { versions: [], mode: 'not-applicant' as const };
    let nextLedger = ledgerRef.current;
    if (
      payload.applicantStatus === 'applicant'
      && payload.historyAction === 'keep-undecided'
      && payload.pendingApprovals.length
    ) {
      for (const approval of payload.pendingApprovals) nextLedger = saveAsUndecided(nextLedger, approval).ledger;
    }
    try {
      await repository.save({ ledger: nextLedger, policyBook: confirmed, merchantRules, verification });
      setCard(payload.cardLast4);
      setPolicyBook(confirmed);
      ledgerRef.current = nextLedger;
      setLedger(nextLedger);
      if (payload.nextAction === 'import') setImportAfterOnboarding(true);
      if (payload.applicantStatus === 'applicant') {
        await acknowledgeApprovals(payload.pendingApprovals);
        show(payload.historyAction === 'keep-undecided' && payload.pendingApprovals.length ? `${payload.pendingApprovals.length}건을 분류 필요 목록으로 불러왔습니다.` : '정책을 확정했습니다.');
      } else {
        show('초기 설정을 건너뛰었습니다. 계획표는 대시보드에서 나중에 등록할 수 있어요.');
      }
    } catch { setStorageError('정책을 암호화 저장소에 저장하지 못했습니다. 다시 실행해 주세요.'); }
  };
  useEffect(() => {
    if (!importAfterOnboarding || !activePolicy.confirmed) return;
    setInitialImportRoute(true);
    setPanel('import');
    setImportAfterOnboarding(false);
  }, [activePolicy.confirmed, importAfterOnboarding]);
  const updateAlertThreshold = (index: 0 | 1, rawValue: number) => {
    setLedger((current) => ({ ...current, alertThresholds: clampAlertThreshold(index, rawValue, current.alertThresholds) }));
  };
  const toggleBudgetNotifications = async () => {
    try {
      if (budgetAlertsEnabled) {
        await NotificationBridge.openNotificationSettings();
        show('알림 설정에서 신청해 계산기 알림을 해제해 주세요.');
        return;
      }
      const result = await NotificationBridge.requestPermission();
      setBudgetAlertsEnabled(result.granted);
      show(result.granted ? '예산 경고 알림을 사용합니다.' : '알림 권한이 필요합니다.');
    } catch { show('이 기능은 Android 앱에서 사용할 수 있습니다.'); }
  };
  const sendBudgetAlerts = async (alerts: number[], bucket: BudgetKey, category?: string) => {
    if (!alerts.length) return;
    const target = category ? getCategoryLabel(category) : (bucket === 'resident' ? '정주비' : '학습공간비');
    try { await NotificationBridge.show({ title: '지원금 사용 경고', body: `${target} 잔액이 ${alerts.map((value) => `${100 - value}%`).join(', ')} 남았습니다.` }); }
    catch { show('경고 기준에 도달했습니다. 알림 권한을 확인해 주세요.'); }
  };
  const [topUpAccount, setTopUpAccount] = useState('');
  const changeTopUpAccount = (rawValue: string) => {
    const value = rawValue.replace(/\D/g, '').slice(0, 4);
    setTopUpAccount(value);
    if (value.length === 4 || value.length === 0) void SmsBridge.configureTopUpAccount({ accountLast4: value }).catch(() => undefined);
  };
  const changeCard = (rawValue: string) => {
    const value = rawValue.replace(/\D/g, '');
    const clearsConfiguredCard = card.length === 4 && value.length !== 4;
    setCard(value);
    if (value.length === 4) void SmsBridge.configure({ cardLast4: value });
    else if (clearsConfiguredCard) void SmsBridge.clearConfiguration();
  };
  const togglePaymentNotifications = async () => {
    if (card.length !== 4) { show('카드 끝 4자리를 입력해 주세요.'); return; }
    try {
      await SmsBridge.configure({ cardLast4: card });
      await SmsBridge.openNotificationAccessSettings();
      show(paymentAlertsEnabled ? '알림 접근에서 신청해 계산기를 해제해 주세요.' : '알림 접근에서 신청해 계산기를 허용해 주세요.');
    } catch { show('이 기능은 Android 앱에서 사용할 수 있습니다.'); }
  };
  const restoreBackup = (payload: BackupPayload) => {
    // A restored ledger is not the one the last import changed, so that import can no longer be taken back.
    setPendingImportUndo(null);
    undoImportStatementIdRef.current = null;
    setLedger(payload.ledger);
    setPolicyBook(payload.policyBook);
    setMerchantRules(payload.merchantRules);
    ledgerRef.current = payload.ledger;
  };
  const previewImportFile = async () => {
    if (!importFile) return;
    setImportReading(true);
    setImportMessage('파일을 읽고 있습니다…');
    try {
      const transactions = await parseShinhanCardExport(await readSelectedFile(importFile));
      const safety = filterTransactionsForConfiguredCard(transactions, card);
      setImportSafety(safety);
      setImportResult(null);
      if (safety.status === 'rejected') {
        setImportTransactions(null);
        const message = safety.reason === 'ambiguous-card-identity'
          ? '카드 하나만 선택해 결제 내역을 다시 받아 주세요.'
          : safety.reason === 'missing-card'
            ? '카드 끝 4자리를 먼저 설정해 주세요.'
            : '설정한 카드와 일치하는 결제 내역을 찾지 못했습니다.';
        setImportMessage(message);
        show(message);
        return;
      }
      setImportTransactions(safety.transactions);
      const excluded = safety.skippedOtherCards ? ` · 다른 카드 ${safety.skippedOtherCards}건 제외` : '';
      const message = `${safety.transactions.length}\uac74\uc758 \uc2e0\ud55c\uce74\ub4dc CSV·Excel \ub0b4\uc5ed\uc744 \ud655\uc778\ud588\uc2b5\ub2c8\ub2e4.${excluded}`;
      setImportMessage(message);
      show(message);
    } catch (error) {
      setImportTransactions(null);
      setImportSafety(null);
      const message = error instanceof Error ? `읽지 못했습니다: ${error.message}` : '읽지 못했습니다: 파일 형식 또는 비밀번호를 확인해 주세요.';
      setImportMessage(message);
      show(message);
    } finally { setImportReading(false); }
  };
  const applyCardExport = () => {
    if (!importTransactions) return;
    const result = importCardTransactions(ledger, importTransactions, card, activePolicy.periodKey, policy.period, (merchant) => classifyWithMerchantRules(merchant, merchantRules));
    setPendingImportUndo(createImportUndo(ledger, result.ledger));
    setLedger(result.ledger);
    if (approvalReview) {
      void SmsBridge.acknowledgePendingApprovalReviews({ ids: [approvalReview.id] });
      setApprovalReview(null);
    }
    setImportResult(result);
    setLatestImportSummary(summarizeImport(result));
    setPanel('undecided');
    setImportTransactions(null);
    setImportFile(null);
    show(result.replacedDemo ? `데모 내역을 실제 ${result.imported}건으로 교체했습니다.` : `${result.imported}건을 가져왔습니다.`);
  };
  const undoLatestImport = () => {
    if (!pendingImportUndo) return;
    // Take back only what the import changed: payments recorded or edited since stay (error catalog E02).
    const next = undoImport(ledgerRef.current, pendingImportUndo);
    setLedger(next);
    ledgerRef.current = next;
    setPendingImportUndo(null);
    setImportResult(null);
    setLatestImportSummary(null);
    const statementId = undoImportStatementIdRef.current;
    undoImportStatementIdRef.current = null;
    const statement = statementId ? reportEvidenceRef.current.find((record) => record.id === statementId) : undefined;
    if (statement) {
      const remaining = reportEvidenceRef.current.filter((record) => record.id !== statementId);
      reportEvidenceRef.current = remaining;
      setReportEvidence(remaining);
      void removeStoredEvidence(statement.stored).catch(() => undefined);
    }
    show(statement ? '방금 가져온 결제 내역과 사용보고서에 추가한 입출금내역 PDF를 되돌렸습니다.' : '방금 가져온 결제 내역을 되돌렸습니다.');
  };
  const resetSelectedData = (scopes: Array<'ledger' | 'rules' | 'policy'>) => {
    const next = resetAppData({ ledger: ledgerRef.current, policyBook: policyBookRef.current, merchantRules: merchantRulesRef.current, reportEvidence: reportEvidenceRef.current, verification: verificationRef.current }, scopes);
    ledgerRef.current = next.ledger; policyBookRef.current = next.policyBook; merchantRulesRef.current = next.merchantRules;
    setLedger(next.ledger); setPolicyBook(next.policyBook); setMerchantRules(next.merchantRules); setReportEvidence(next.reportEvidence ?? []);
    if (scopes.includes('ledger')) { setPendingImportUndo(null); undoImportStatementIdRef.current = null; setImportResult(null); setLatestImportSummary(null); }
    show('선택한 데이터를 초기화했습니다.');
  };
  const applyBudgetAdjustment = async (transfer: BudgetTransfer) => {
    const previousBook = policyBookRef.current;
    const current = getEffectivePolicy(previousBook, new Date());
    if (!current.confirmed || previousBook.mode === 'not-applicant') throw new Error('먼저 이번 기간의 계획표를 확정해 주세요.');
    // Recompute using the latest ledger, including any approval/cancellation received
    // while the form was open. Neither a stale preview nor a tampered UI can bypass limits.
    const spent = selectSpentByCategory(ledgerRef.current, getPolicyItems(current.policy), { periodKey: current.periodKey, period: current.policy.period });
    const adjusted = adjustBudget(current.policy, transfer, spent);
    const nextBook = confirmPolicyForPeriod(previousBook, adjusted, current.periodKey);
    policyBookRef.current = nextBook;
    try {
      await repository.save({ policyBook: nextBook });
    } catch {
      if (policyBookRef.current === nextBook) policyBookRef.current = previousBook;
      throw new Error('예산 조정을 기기에 저장하지 못했습니다. 다시 시도해 주세요.');
    }
    setPolicyBook(nextBook);
    policyDraft.clearDraft();
  };
  /** Persists a new plan book (and ledger) before showing it, like every other policy change. */
  const savePolicyChange = async (nextBook: PolicyBook, nextLedger: Ledger = ledgerRef.current) => {
    const previousBook = policyBookRef.current;
    // Notification handling can finish while this screen is open. Point every
    // concurrent persistence path to the new book before awaiting I/O.
    policyBookRef.current = nextBook;
    try {
      await repository.save({ ledger: nextLedger, policyBook: nextBook });
    } catch {
      if (policyBookRef.current === nextBook) policyBookRef.current = previousBook;
      show('계획표를 기기에 저장하지 못했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.');
      return false;
    }
    ledgerRef.current = nextLedger;
    setLedger(nextLedger);
    setPolicyBook(nextBook);
    return true;
  };
  // An existing user whose new period opened (from the 11th) without a plan yet, or one who
  // skipped the plan in onboarding: both register it from the dashboard.
  const notApplicant = policyBook.mode === 'not-applicant';
  const planMissing = notApplicant || (!activePolicy.confirmed && policyBook.versions.length > 0);
  const [planToRegister, setPlanToRegister] = useState<SupportPolicy | null>(null);
  const [depositMode, setDepositMode] = useState<'register' | 'deposited' | 'change'>('register');
  const [reincludeEntries, setReincludeEntries] = useState<LedgerEntry[]>([]);
  const [planEditing, setPlanEditing] = useState(false);
  const [planAdjusting, setPlanAdjusting] = useState(false);
  const beginRegistration = (plan: SupportPolicy | null) => {
    if (!plan) return;
    const issues = validatePolicyAgainstProfile(plan);
    if (issues.length) { show(issues[0]); return; }
    setPlanToRegister(plan);
    setDepositMode('register');
    setPanel('deposit');
  };
  const openDeposit = (mode: 'deposited' | 'change') => { setDepositMode(mode); setPanel('deposit'); };
  const applyFunding = async (funding: PolicyFunding) => {
    const periodKey = activePolicy.periodKey;
    const registering = depositMode === 'register';
    if (registering && !planToRegister) return;
    const nextBook = registering && planToRegister ? confirmPolicyForPeriod(policyBookRef.current, planToRegister, periodKey, new Date().toISOString(), funding) : setPolicyFunding(policyBookRef.current, periodKey, funding);
    const nextLedger = excludePaymentsBeforeDeposit(ledgerRef.current, periodKey, funding);
    if (!await savePolicyChange(nextBook, nextLedger)) return;
    if (registering) { setPlanToRegister(null); policyDraft.clear(); }
    const candidates = getReinclusionCandidates(nextLedger, periodKey, funding);
    if (candidates.length) { setReincludeEntries(candidates); setPanel('reinclude'); return; }
    setPanel(null);
    show(funding.status === 'pending' ? '계획을 확정했습니다. 지원금이 입금되면 대시보드에서 알려 주세요.' : '입금 후 결제부터 예산에 반영합니다.');
  };
  const confirmReinclusion = async (entryIds: string[]) => {
    if (!await savePolicyChange(policyBookRef.current, restoreBeforeDeposit(ledgerRef.current, entryIds))) return;
    setReincludeEntries([]);
    setPanel(null);
    show(entryIds.length ? `${entryIds.length}건을 다시 포함했습니다.` : '선택한 결제가 없어 그대로 두었습니다.');
  };
  const savePlanEdit = async () => {
    const draft = policyDraft.draft;
    if (!draft) return;
    const issues = validatePolicyAgainstProfile(draft);
    if (issues.length) { show(issues[0]); return; }
    if (!await savePolicyChange(confirmPolicyForPeriod(policyBookRef.current, draft, activePolicy.periodKey))) return;
    policyDraft.clear();
    setPlanEditing(false);
    show('이번 적용 기간 정책을 반영했습니다. 대시보드와 위젯 사용률을 다시 계산합니다.');
  };
  // Verification build only: the period can be set up again without reinstalling.
  const resetPeriodState = async () => {
    const reset = resetPeriodForVerification(policyBookRef.current, ledgerRef.current, activePolicy.periodKey);
    if (!await savePolicyChange(reset.book, reset.ledger)) return;
    setPanel(null);
    show('이번 기간 계획과 입금 상태를 지웠습니다.');
  };
  const answerNotYet = async () => { await savePolicyChange(setPolicyFunding(policyBookRef.current, activePolicy.periodKey, { status: 'pending' })); };
  // Plans confirmed before the deposit start are asked once, only when nothing counts yet.
  const askDeposit = activePolicy.funding?.status === 'deposited' && Boolean(activePolicy.funding.migrated) && !hasCountedPayments(ledger, (entry) => isInPeriodScope(entry, periodScope));
  const dashboardStatus = planMissing
    ? { kind: 'no-plan' as const, onRegister: () => { policyDraft.clear(); setPanel('plan-new'); } }
    : activePolicy.funding?.status === 'pending'
      ? { kind: 'pending' as const, onDeposited: () => openDeposit('deposited') }
      : askDeposit ? { kind: 'ask' as const, onDeposited: () => openDeposit('deposited'), onNotYet: () => { void answerNotYet(); } } : undefined;
  const periodRange = getPolicyPeriodRange(activePolicy.periodKey, policy.period);
  const shortDate = (date: string) => { const [, month, day] = date.split('-').map(Number); return `${month}월 ${day}일`; };
  // Payments made before the deposit, including ones that arrive later, stay recorded as 사업 무관.
  useEffect(() => {
    if (!storageReady) return;
    const next = excludePaymentsBeforeDeposit(ledger, activePolicy.periodKey, activePolicy.funding);
    if (next !== ledger) { ledgerRef.current = next; setLedger(next); }
  }, [storageReady, ledger, activePolicy.periodKey, activePolicy.funding]);
  const openSettings = () => {
    policyDraft.clear();
    setPanel('settings');
  };
  const openPayment = () => {
    setApprovalReview(null);
    setManualPayment({ occurredAt: manualDateTimeValue(), merchant: '', amount: '' });
    setManualClassification('auto');
    setPanel('payment');
  };
  const submitManualPayment = () => {
    const merchant = manualPayment.merchant.trim();
    const amountText = manualPayment.amount.trim();
    const amount = parseWholeWonAmount(amountText);
    const occurredAt = fromKoreaDateTimeInput(manualPayment.occurredAt);
    if (!merchant || !amountText || Number.isNaN(occurredAt.getTime())) { show('결제일시, 상호명, 금액을 확인해 주세요.'); return; }
    if (amount === null) { show(WHOLE_WON_AMOUNT_MESSAGE); return; }
    const payment: NativeApproval = { id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, cardLast4: card, occurredAt: occurredAt.toISOString(), merchant, amount, source: 'manual' };
    const suspected = findSuspectedDuplicates(ledger, payment);
    if (suspected.length && !window.confirm(`같은 상호명·금액의 결제가 ${suspected.length}건 있습니다.\n그래도 등록할까요?`)) return;
    let result: ReturnType<typeof applyPayment>;
    let message: string;
    if (manualClassification === 'undecided') {
      result = saveAsUndecided(ledger, payment);
      message = '분류 필요로 저장했습니다.';
    } else if (manualClassification === 'auto') {
      result = applyPayment(ledger, payment, budgetLimits, categoryLimits, (value) => classifyWithMerchantRules(value, merchantRules), policy.period);
      message = `${classificationText(classifyWithMerchantRules(merchant, merchantRules))}로 저장했습니다.`;
    } else {
      const item = allPolicyItems.find((candidate) => candidate.key === manualClassification);
      if (!item) return;
      const undecided = saveAsUndecided(ledger, payment);
      result = reclassifyUndecided(undecided.ledger, undecided.entry.id, { bucket: item.bucket, category: item.ledgerCategories[0] }, budgetLimits, categoryLimits, policy.period);
      message = `${item.label}로 저장했습니다.`;
    }
    setLedger(result.ledger);
    if (approvalReview) {
      void SmsBridge.acknowledgePendingApprovalReviews({ ids: [approvalReview.id] });
      setApprovalReview(null);
    }
    if (result.alerts.length) void sendBudgetAlerts(result.alerts, result.entry.bucket ?? 'resident', result.entry.category);
    const alert = result.alerts.length ? ` · ${result.alerts.map((threshold) => `${threshold}% 경고`).join(', ')}` : '';
    close(); show(`${message}${alert}`);
  };
  const beginDetail = (entry: LedgerEntry) => { setDetailTargetId(entry.id); setPanel('detail'); };
  const beginEdit = (entry: LedgerEntry) => { setEditTarget(entry); setPanel('edit'); };
  const saveEditedEntry = (bucket: BudgetKey, category: string) => {
    if (!editTarget) return;
    const merchant = (document.getElementById('edit-merchant') as HTMLInputElement | null)?.value ?? editTarget.merchant;
    const amountText = (document.getElementById('edit-amount') as HTMLInputElement | null)?.value ?? String(editTarget.amount);
    const amount = parseWholeWonAmount(amountText);
    if (amount === null && amountText.trim()) { show(WHOLE_WON_AMOUNT_MESSAGE); return; }
    const occurredAt = (document.getElementById('edit-occurred-at') as HTMLInputElement | null)?.value ?? koreaDateTimeInput(editTarget.occurredAt);
    const memo = (document.getElementById('edit-memo') as HTMLInputElement | null)?.value ?? editTarget.memo ?? '';
    try { setLedger(updateLedgerEntry(ledger, editTarget.id, { merchant, amount: amount ?? Number.NaN, occurredAt, bucket, category, memo })); setPanel('recent'); show('결제 내역을 수정했습니다.'); }
    catch { show('결제일시, 상호명, 금액을 확인해 주세요.'); }
  };
  // Decision 2026-12-03: a swipe delete removes the payment at once and offers undo for a few seconds.
  const [deletedForUndo, setDeletedForUndo] = useState<RemovedLedgerEntry | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);
  const deleteFromList = (entry: LedgerEntry) => {
    const result = removeLedgerEntryForUndo(ledgerRef.current, entry.id);
    if (!result.removed) return;
    ledgerRef.current = result.ledger;
    setLedger(result.ledger);
    setDeletedForUndo(result.removed);
    window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setDeletedForUndo(null), 5000);
  };
  const undoDelete = () => {
    if (!deletedForUndo) return;
    window.clearTimeout(undoTimer.current);
    const restored = restoreLedgerEntry(ledgerRef.current, deletedForUndo);
    ledgerRef.current = restored;
    setLedger(restored);
    setDeletedForUndo(null);
    show('결제 내역을 되돌렸습니다.');
  };
  const confirmDelete = () => { if (!deleteTarget) return; setLedger(removeLedgerEntry(ledger, deleteTarget.id)); setDetailTargetId(null); setPanel('recent'); show('결제 내역을 삭제했습니다.'); };
  const confirmCancellation = () => {
    if (!cancellationTarget) return;
    const amount = parseWholeWonAmount(cancellationAmount);
    if (amount === null) { show(WHOLE_WON_AMOUNT_MESSAGE); return; }
    const next = applyCancellation(ledger, cancellationTarget.id, amount, new Date().toISOString());
    if (next === ledger) { show('취소 금액은 남아 있는 결제 금액 이하여야 합니다.'); return; }
    setLedger(next);
    setPanel('recent');
    show(amount === getRemainingPaymentAmount(cancellationTarget) ? '취소 결제로 처리했습니다. 예산 사용액에서 제외됩니다.' : '부분 취소를 반영했습니다. 결제 상세에서 분류 필요로 되돌려 지원금 반영 금액을 확인해 주세요.');
  };
  const mergeUndecidedDuplicate = (incomingId: string, existingId: string) => {
    const updated = mergeClassifyDuplicate(ledgerRef.current, incomingId, existingId);
    if (updated === ledgerRef.current) return;
    setLedger(updated);
    setReportEvidence((current) => current.map((evidence) => evidence.linkedEntryId === incomingId ? { ...evidence, linkedEntryId: existingId } : evidence));
    show('등록된 결제와 합쳤습니다. 기존 분류를 그대로 둡니다.');
  };
  const applyUndecidedBatch = (entryIds: string[], item: ReturnType<typeof getPolicyItems>[number], saveRule: boolean) => {
    let nextLedger = ledgerRef.current;
    const alerts: number[] = [];
    for (const entryId of entryIds) {
      const result = reclassifyUndecided(nextLedger, entryId, { bucket: item.bucket, category: item.ledgerCategories[0] }, budgetLimits, categoryLimits, policy.period);
      nextLedger = result.ledger;
      alerts.push(...result.alerts);
    }
    if (saveRule && !item.ledgerCategories[0]?.startsWith('custom:') && entryIds.length === 1) {
      const entry = ledger.entries.find((candidate) => candidate.id === entryIds[0]);
      if (entry) {
        const created = createMerchantRule(entry.merchant, { bucket: item.bucket, category: item.ledgerCategories[0] });
        const remaining = merchantRules.filter((current) => current.normalizedMerchant !== created.normalizedMerchant);
        if (remaining.length < 50) setMerchantRules([...remaining, created]);
        else show('분류는 완료했지만 자동 분류 규칙은 최대 50개까지 저장할 수 있습니다.');
      }
    }
    setLedger(nextLedger);
    void sendBudgetAlerts(alerts, item.bucket, item.ledgerCategories[0]);
    show(`${entryIds.length}건을 ${item.label}로 분류했습니다.${saveRule && entryIds.length === 1 ? ' 다음 결제부터 같은 상호명도 자동 분류합니다.' : ''}`);
  };
  const confirmCancellationReview = (notice: NativeCancellation, target: LedgerEntry) => {
    const next = applyCancellation(ledger, target.id, notice.amount, notice.occurredAt);
    setLedger(next);
    ledgerRef.current = next;
    void SmsBridge.acknowledgePendingCancellations({ ids: [notice.id ?? ''] });
    setCancellationReviews((current) => current.filter((item) => item.id !== notice.id));
    show(notice.amount === getRemainingPaymentAmount(target) ? '취소 결제로 처리했습니다. 예산 사용액에서 제외됩니다.' : '부분 취소를 반영했습니다. 결제 상세에서 분류 필요로 되돌려 지원금 반영 금액을 확인해 주세요.');
  };

  const changeSupportAmount = (id: string, amount: number) => {
    const next = setSupportAmount(ledgerRef.current, id, amount);
    ledgerRef.current = next; setLedger(next);
  };
  // Feedback mail: device facts and recent payment-notification records, no personal data (decision 2026-11-17).
  const buildFeedbackBody = async () => {
    const events = nativePlatform ? await SmsBridge.getSmsDiagnostics().then((result) => result.items).catch(() => []) : [];
    return feedbackMailBody({ appVersion: __APP_VERSION__, androidVersion: androidVersionFrom(navigator.userAgent), notificationAccess: paymentAlertsEnabled, cardRegistered: card.length === 4, events, now: Date.now() });
  };
  let content: ReactNode;
  if (panel === 'resident') content = <Table rows={rowsFor('resident')} />;
  else if (panel === 'study') content = <Table rows={rowsFor('studySpace')} />;
  else if (panel === 'undecided') content = <><ImportMergeSummary summary={latestImportSummary} entries={ledger.entries} onUndo={pendingImportUndo ? undoLatestImport : undefined} /><p className="undecided-summary">분류 필요 {undecidedCount}건 · 분류 전에는 예산과 경고에 반영되지 않습니다.</p><UndecidedPanel onDelete={deleteFromList} entries={currentUndecided} items={allPolicyItems} allEntries={ledger.entries} onResolveDuplicate={(incomingId, existingId, same) => { const updated = resolveImportDuplicate(ledger, incomingId, existingId, same); if (updated === ledger) return; setLedger(updated); if (same) setReportEvidence((current) => current.map((evidence) => evidence.linkedEntryId === incomingId ? { ...evidence, linkedEntryId: existingId } : evidence)); }} onMergeDuplicate={mergeUndecidedDuplicate} onSupportAmountChange={changeSupportAmount} onClassify={applyUndecidedBatch} onExclude={(ids) => { if (!window.confirm(`선택한 ${ids.length}건을 사업 무관 지출로 제외할까요?\n제외한 내역은 결제 상세에서 분류 필요로 되돌릴 수 있습니다.`)) return false; setLedger((current) => excludeUndecided(current, ids)); show(`${ids.length}건을 사업 무관 지출로 제외했습니다.`); return true; }} />{previousUndecided.length > 0 && <details className="previous-undecided"><summary>이전 기간 분류 필요 {previousUndecided.length}건</summary><UndecidedPanel entries={previousUndecided} items={allPolicyItems} allEntries={ledger.entries} onResolveDuplicate={(incomingId, existingId, same) => { const updated = resolveImportDuplicate(ledger, incomingId, existingId, same); if (updated === ledger) return; setLedger(updated); if (same) setReportEvidence((current) => current.map((evidence) => evidence.linkedEntryId === incomingId ? { ...evidence, linkedEntryId: existingId } : evidence)); }} onMergeDuplicate={mergeUndecidedDuplicate} onSupportAmountChange={changeSupportAmount} onClassify={applyUndecidedBatch} onExclude={(ids) => { if (!window.confirm(`선택한 ${ids.length}건을 사업 무관 지출로 제외할까요?\n제외한 내역은 결제 상세에서 분류 필요로 되돌릴 수 있습니다.`)) return false; setLedger((current) => excludeUndecided(current, ids)); show(`${ids.length}건을 사업 무관 지출로 제외했습니다.`); return true; }} /></details>}</>;
  else if (panel === 'recent') content = <PaymentHistory onDelete={deleteFromList} view={historyView} onViewChange={setHistoryView} entries={recent} categoryNames={entryCategoryNames} filterOptions={allPolicyItems.map((item) => ({ key: item.ledgerCategories[0], label: item.label }))} isEntryInActivePeriod={(entry) => isInPeriodScope(entry, periodScope)} displayMerchant={(entry) => getMerchantAlias(entry.merchant, merchantRules) || entry.merchant} isSuspectedDuplicate={(entry) => findSuspectedDuplicates(ledger, entry, entry.id).length > 0} onOpen={beginDetail} />;
  else if (panel === 'detail') content = <PaymentDetail entry={detailTarget} merchantAlias={detailTarget ? getMerchantAlias(detailTarget.merchant, merchantRules) : undefined} categoryNames={entryCategoryNames} inActivePeriod={detailTarget ? isInPeriodScope(detailTarget, periodScope) : true} hasSuspectedDuplicate={detailTarget ? findSuspectedDuplicates(ledger, detailTarget, detailTarget.id).length > 0 : false} onEdit={beginEdit} onMarkUndecided={(entry) => { setLedger(markAsUndecided(ledger, entry.id)); setDetailTargetId(null); setPanel('undecided'); show('분류 필요로 되돌렸습니다. 분류 전에는 예산과 경고에 반영되지 않습니다.'); }} onIncludeBeforeDeposit={(entry) => { const next = includeBeforeDepositPayment(ledger, entry.id); ledgerRef.current = next; setLedger(next); show(next.entries.find((item) => item.id === entry.id)?.status === 'classified' ? '이 결제를 예산에 포함했습니다.' : '분류 필요로 옮겼습니다. 분류하면 예산에 반영됩니다.'); }} onCancel={(entry) => { setCancellationTarget(entry); setCancellationAmount(String(getRemainingPaymentAmount(entry))); setPanel('cancel'); }} onDelete={(entry) => { setDeleteTarget(entry); setPanel('delete'); }} />;
  else if (panel === 'edit') content = <PaymentEdit entry={editTarget} items={allPolicyItems} categoryNames={entryCategoryNames} onSave={saveEditedEntry} />;
  else if (panel === 'delete') content = <PaymentDelete entry={deleteTarget} onConfirm={confirmDelete} />;
  else if (panel === 'cancel') content = <PaymentCancel entry={cancellationTarget} amount={cancellationAmount} onAmountChange={setCancellationAmount} onConfirm={confirmCancellation} />;
  else if (panel === 'cancel-review') content = <CancellationReview ledger={ledger} notices={cancellationReviews} onConfirm={confirmCancellationReview} />;
  else if (panel === 'evidence') content = <EvidenceExport helpRequest={pdfHelpRequest} reportEvidence={reportEvidence} onReportEvidenceChange={setReportEvidence} summary={reportSummary} entries={ledger.entries} periodKey={activePolicy.periodKey} period={policy.period} onNotify={show} />;
  else if (panel === 'import') content = <TransactionImport cardLast4={card} periodKey={activePolicy.periodKey} period={policy.period} notify={show} onImport={(payload: TransactionImportPayload) => { undoImportStatementIdRef.current = null; if (payload.statement) { const statement = payload.statement; const total = reportEvidenceRef.current.reduce((sum, item) => sum + item.stored.size, 0); if (total + statement.file.size > 120 * 1024 * 1024) show('거래내역은 가져오지만 제출 원본 합계 120MB를 초과해 PDF 첨부는 추가하지 않습니다.'); else { const statementId = crypto.randomUUID(); undoImportStatementIdRef.current = statementId; void storeEvidence(statement.file).then((stored) => setReportEvidence((current) => [...current, { id: statementId, stored, section: 'statement', statementRows: toStatementRows(statement.transactions), excludedStatementRowIds: [], statementParseFailed: false, statementSourceRequiresPassword: statement.requiresPassword, order: Math.max(-1, ...current.filter((item) => item.section === 'statement').map((item) => item.order)) + 1 }])).catch(() => show('거래내역은 가져왔지만 사용보고서 원본 저장에 실패했습니다. 사용보고서 작성 화면에서 다시 추가해 주세요.')); } } const result = payload.source === 'account' ? importBankTransactions(ledger, payload.bankTransactions ?? [], payload.identifierLast4, activePolicy.periodKey, policy.period) : importCardTransactions(ledger, payload.cardTransactions ?? [], payload.identifierLast4, activePolicy.periodKey, policy.period, (merchant) => classifyWithMerchantRules(merchant, merchantRules)); setPendingImportUndo(createImportUndo(ledger, result.ledger)); setLedger(result.ledger); leaveImport(); setLatestImportSummary(summarizeImport(result)); setPanel('undecided'); const outside = payload.excludedOutsidePeriod ? ` 기간 외 ${payload.excludedOutsidePeriod}건은 저장하지 않았습니다.` : ''; show(result.replacedDemo ? `데모 내역을 실제 ${result.imported}건으로 교체했습니다.${outside}` : `${result.imported}건을 가져왔습니다.${outside}`); }} />;
  else if (panel === 'rules') content = <RuleManager rules={merchantRules} categoryNames={categoryNames} onRulesChange={setMerchantRules} notify={show} />;
  else if (panel === 'settings') content = <SettingsHub onOpen={setPanel} feedbackBody={buildFeedbackBody} />;
  else if (panel === 'accessibility') content = <AccessibilitySettings preferences={accessibilityPreferences} onChange={setAccessibilityPreferences} />;
  else if (panel === 'information') content = <><AppInformationContent /><PrivacyNotice /></>;
  else if (panel === 'operations') content = <OperationsSettings card={card} showCard={showCard} onToggleShowCard={() => setShowCard((current) => !current)} onCardChange={changeCard} account={topUpAccount} onAccountChange={changeTopUpAccount} paymentAlertsEnabled={paymentAlertsEnabled} budgetAlertsEnabled={budgetAlertsEnabled} onTogglePaymentAlerts={() => void togglePaymentNotifications()} onToggleBudgetAlerts={() => void toggleBudgetNotifications()} thresholds={[first, second]} onThresholdChange={updateAlertThreshold} />;
  else if (panel === 'verification' && VerificationPanel) content = <VerificationPanel storageReady={storageReady} storageError={Boolean(storageError)} policyBook={policyBook} ledger={ledger} evidence={reportEvidence} value={verification} onChange={setVerification} notify={show} />;
  else if (panel === 'plan') content = planAdjusting
    ? <BudgetAdjustment policy={policy} spent={categorySpent} onApply={applyBudgetAdjustment} />
    : planEditing
    ? <PlanEditor text={policyDraft.text} draft={policyDraft.draft} focusToken={policyDraft.focusToken} submitLabel="계획 저장" onTextChange={policyDraft.setText} onReviewText={policyDraft.reviewText} onReadScreenshot={() => void policyDraft.readScreenshot()} onUpdateAmount={policyDraft.updateAmount} onUpdateProfile={policyDraft.updateProfile} onToggleAlertTarget={policyDraft.toggleAlertTarget} onSubmit={() => { void savePlanEdit(); }} />
    : <PlanView policy={policy} funding={activePolicy.funding} range={periodRange} onEditPlan={() => { policyDraft.editSaved(); setPlanEditing(true); }} onAdjust={activePolicy.confirmed && policyBook.mode !== 'not-applicant' ? () => setPlanAdjusting(true) : undefined} onEditStart={() => openDeposit('change')} onDeposited={() => openDeposit('deposited')} />;
  else if (panel === 'plan-new') content = <NewPlan canReuse={validatePolicyAgainstProfile(activePolicy.policy).length === 0} onReuse={() => beginRegistration(structuredClone(activePolicy.policy))} editor={<PlanEditor text={policyDraft.text} draft={policyDraft.draft} focusToken={policyDraft.focusToken} submitLabel="다음" onTextChange={policyDraft.setText} onReviewText={policyDraft.reviewText} onReadScreenshot={() => void policyDraft.readScreenshot()} onUpdateAmount={policyDraft.updateAmount} onUpdateProfile={policyDraft.updateProfile} onToggleAlertTarget={policyDraft.toggleAlertTarget} onSubmit={() => beginRegistration(policyDraft.draft)} />} />;
  else if (panel === 'deposit') content = <DepositStart periodKey={activePolicy.periodKey} now={now} ledger={ledger} askDeposited={depositMode === 'register'} onConfirm={(funding) => { void applyFunding(funding); }} />;
  else if (panel === 'verify-tools' && VerifyToolsPanel) content = <VerifyToolsPanel testPaymentCount={ledger.entries.filter((entry) => entry.id.startsWith(TEST_PAYMENT_PREFIX)).length} onResetPeriod={() => { void resetPeriodState(); }} onAddTestPayments={(date) => { void savePolicyChange(policyBookRef.current, addTestPayments(ledgerRef.current, date)).then((saved) => { if (saved) show('테스트 결제 3건을 넣었습니다.'); }); }} onRemoveTestPayments={() => { void savePolicyChange(policyBookRef.current, removeTestPayments(ledgerRef.current)).then((saved) => { if (saved) show('테스트 결제를 지웠습니다.'); }); }} />;
  else if (panel === 'reinclude') content = <ReincludePayments entries={reincludeEntries} onConfirm={(ids) => { void confirmReinclusion(ids); }} />;
  else if (panel === 'data') content = <DataManagementPanel importFile={importFile} importTransactions={importTransactions} importResult={importResult} importReading={importReading} importMessage={importMessage} hasMaskedCardWarning={Boolean(importSafety?.hasMaskedCardWarning)} merchantRules={merchantRules} ledger={ledger} policyBook={policyBook} onResetData={resetSelectedData} onFileSelected={(file) => { setImportFile(file); setImportTransactions(null); setImportResult(null); setImportSafety(null); setImportMessage(file ? '파일을 선택했습니다. 파일 읽기를 눌러 확인하세요.' : null); }} onPreviewImport={() => void previewImportFile()} onApplyImport={applyCardExport} onOpenRules={() => setPanel('rules')} onRestore={restoreBackup} notify={show} />;
  else content = <><p><Sentences text={approvalReview ? '알림에서 일부 결제 정보만 확인했습니다. 빈 항목을 보완하고 등록해 주세요. 확인 전에는 예산과 경고에 반영되지 않습니다.' : '직접 입력한 지출은 자동 인식된 승인 내역과 별도로 저장됩니다. 같은 결제를 중복 등록하지 않도록 확인해 주세요.'} /></p><label>결제일시<input aria-label="결제일시" type="datetime-local" onClick={(event) => event.currentTarget.showPicker?.()} value={manualPayment.occurredAt} onChange={(event) => setManualPayment((current) => ({ ...current, occurredAt: event.target.value }))} /></label><label>상호명<input aria-label="상호명" value={manualPayment.merchant} onChange={(event) => setManualPayment((current) => ({ ...current, merchant: event.target.value }))} placeholder="예: 스타벅스" /></label><label>금액<input aria-label="금액" type="number" inputMode="numeric" min="1" step="1" value={manualPayment.amount} onChange={(event) => setManualPayment((current) => ({ ...current, amount: event.target.value }))} placeholder="0" /></label><label>분류<select aria-label="지출 분류" value={manualClassification} onChange={(event) => setManualClassification(event.target.value as ManualClassificationChoice)}><option value="auto">자동 분류</option><option value="undecided">분류 필요로 저장</option>{allPolicyItems.map((item) => <option key={item.key} value={item.key}>{item.bucket === 'resident' ? '정주비' : '학습공간비'} · {item.label}</option>)}</select></label>{manualClassification === 'auto' && <p className="prediction">{manualPayment.merchant.trim() && Number(manualPayment.amount) > 0 ? <>자동 분류 예상: <strong>{classificationText(classifyWithMerchantRules(manualPayment.merchant, merchantRules))}</strong></> : '상호명과 금액을 입력하면 예상 분류를 보여드립니다.'}</p>}<button className="sheet-action" onClick={submitManualPayment}>{approvalReview ? '확인 후 등록' : '지출 등록'}</button></>;
  const title = panel === 'plan' ? (planAdjusting ? '예산 조정' : planEditing ? '계획 수정' : '이번 기간 계획') : panel === 'plan-new' ? '새 계획 등록' : panel === 'deposit' ? (depositMode === 'change' ? '정책 시작 날짜 수정' : depositMode === 'deposited' ? '지원금 입금' : '계획 확정') : panel === 'reinclude' ? '다시 포함할 결제' : panel === 'verify-tools' ? '검증 도구' : panel === 'resident' ? '정주비 상세' : panel === 'study' ? '학습공간비 상세' : panel === 'undecided' ? '분류 필요' : panel === 'recent' ? '결제 내역 확인' : panel === 'detail' ? '결제 상세' : panel === 'cancel' ? '취소 확인' : panel === 'cancel-review' ? '취소 결제 확인' : panel === 'edit' ? '결제 내역 수정' : panel === 'delete' ? '결제 내역 삭제' : panel === 'settings' ? '설정' : panel === 'information' ? '앱 안내 · 개인정보' : panel === 'operations' ? '카드 · 알림' : panel === 'data' ? '데이터 관리' : panel === 'rules' ? '자동 분류 규칙' : panel === 'accessibility' ? '접근성 · 개인화' : panel === 'verification' ? '실기기 검증' : panel === 'evidence' ? '사용보고서 작성' : panel === 'import' ? '거래내역 등록' : approvalReview ? '결제 정보 확인' : '직접 지출 등록';
  if (storageError) return <main className="storage-status"><h1>데이터를 열지 못했습니다</h1><p><Sentences text={storageError} /></p><button onClick={() => window.location.reload()}>다시 시도</button></main>;
  if (!storageReady) return <main className="storage-status"><h1>데이터를 안전하게 불러오는 중</h1><p>암호화 저장소를 확인하고 있습니다.</p></main>;
  if (!activePolicy.confirmed && !planMissing) return <Suspense fallback={<main className="storage-status"><LoadingPanel /></main>}><OnboardingFlow onComplete={completeOnboarding} /></Suspense>;
  if (!informationReady) return <main className="storage-status"><LoadingPanel /></main>;
  if (panel === 'import') return <main className="import-page">
    <header className="import-page__header"><span>지원금 관리</span><button type="button" onClick={leaveImport}>나중에 등록하기</button></header>
    <h1>결제내역을<br />등록할까요?</h1>
    <p>이미 결제한 내역은 카드 CSV·Excel 또는 은행 입출금내역 PDF를 가져와 등록하세요.</p>
    <Suspense fallback={<LoadingPanel />}>{content}</Suspense>
  </main>;

  const informationNoticeOpen = !informationConfirmed && !panel && !appGuideOpen;
  const confirmInformation = async () => {
    if (informationSaving) return;
    setInformationSaving(true);
    try {
      if (!await saveInformationConfirmation(window.localStorage)) throw new Error('Not saved');
      setInformationError(null);
      setInformationConfirmed(true);
    } catch { setInformationError('안내 확인 여부를 저장하지 못했습니다. 다시 눌러 주세요.'); }
    finally { setInformationSaving(false); }
  };
  return <main className="app">
    <div className="dashboard-surface" aria-hidden={panel || informationNoticeOpen ? true : undefined} inert={Boolean(panel) || informationNoticeOpen}><DashboardScreen
      totalLimit={totalLimit}
      totalSpent={totalSpent}
      totalUsage={totalUsage}
      resident={{ remaining: resident.remaining, usage: resident.usagePercent }}
      study={{ remaining: study.remaining, usage: study.usagePercent }}
      undecidedCount={undecidedCount}
      status={dashboardStatus}
      period={activePolicy.confirmed && policyBook.mode !== 'not-applicant' && !dashboardStatus ? { label: `${shortDate(periodRange.start)} ~ ${shortDate(periodRange.end)}`, onOpen: () => { setPlanEditing(false); setPlanAdjusting(false); policyDraft.clear(); setPanel('plan'); } } : undefined}
      forceStopRecovery={forceStopRecovery && card.length === 4 && paymentAlertsEnabled}
      listenerDisconnected={listenerDisconnected}
      onReconnectListener={() => { void SmsBridge.openNotificationListenerSettings().then(() => show('신청해 계산기를 껐다가 다시 켜 주세요.')).catch(() => show('이 기능은 Android 앱에서 사용할 수 있습니다.')); }}
      onOpenHelp={() => setAppGuideOpen(true)}
      onImportTransactions={() => { setInitialImportRoute(false); setPanel('import'); }}
      onOpenSettings={openSettings}
      onDismissRecovery={() => { if (forceStopRecoveryEventId) window.localStorage.setItem(RECOVERY_DISMISSED_EVENT_KEY, forceStopRecoveryEventId); setForceStopRecovery(false); }}
      onRecoverTransactions={() => { if (forceStopRecoveryEventId) window.localStorage.setItem(RECOVERY_DISMISSED_EVENT_KEY, forceStopRecoveryEventId); setForceStopRecovery(false); setInitialImportRoute(false); setPanel('import'); }}
      onNewPayment={openPayment}
      onOpenResident={() => setPanel('resident')}
      onOpenStudy={() => setPanel('study')}
      onOpenUndecided={() => setPanel('undecided')}
      onOpenRecent={() => setPanel('recent')}
      onOpenEvidence={() => { setPdfHelpRequest(0); setPanel('evidence'); }}
      onOpenVerifyTools={VerifyToolsPanel ? () => setPanel('verify-tools') : undefined}
    /></div>
    {panel && <BottomSheet initialScrollTop={panel === 'recent' ? historyScroll.current : 0} onScrollPosition={panel === 'recent' ? (top) => { historyScroll.current = top; } : undefined} title={title} titleAction={panel === 'evidence' ? <button className="evidence-help-trigger" type="button" onClick={() => setPdfHelpRequest((value) => value + 1)}>도움말</button> : undefined} onClose={close} onBack={previousPanel(panel) ? () => setPanel(previousPanel(panel)) : undefined}><Suspense fallback={<LoadingPanel />}>{content}</Suspense></BottomSheet>}
    {appGuideOpen && <SpotlightGuide title="앱 사용 도움말" steps={APP_GUIDE_STEPS} onClose={() => setAppGuideOpen(false)} />}
    {informationNoticeOpen && <AppInformationNotice onConfirm={() => { void confirmInformation(); }} error={informationError} saving={informationSaving} />}
    {deletedForUndo ? <Toast message="결제 내역을 삭제했습니다." action={{ label: '되돌리기', onClick: undoDelete }} /> : toast ? <Toast message={toast} /> : settingsResetNotice && <Toast message="결제 알림 설정을 읽지 못해 새로 만들었습니다. 카드 끝 4자리를 다시 입력해 주세요." action={{ label: '확인', onClick: () => setSettingsResetNotice(false) }} />}
  </main>;
}
export default App;
