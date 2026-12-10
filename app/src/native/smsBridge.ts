import { registerPlugin } from '@capacitor/core';
import type { NativeMerchantRule } from '../domain/merchantRules';
import type { AccountWithdrawal } from '../domain/payTopUp';

export type NativeApproval = { id?: string; cardLast4: string; occurredAt: string; amount: number; merchant: string; notificationPostedAt?: number; source?: 'demo' | 'sms' | 'notification' | 'excel' | 'cardPdf' | 'bankCsv' | 'manual'; quickCategory?: string };
export type NativeApprovalReview = { id: string; cardLast4: string; occurredAt?: string; amount?: number; merchant?: string; notificationPostedAt?: number; source?: 'notification' };
export type NativeCancellation = NativeApproval;
export type NativeBudgetState = { categoryLimits: Record<string, number>; categorySpent: Record<string, number>; alertCategories: string[]; thresholds: [number, number]; periodKey: string; periodStart?: string; periodEnd?: string; rules: NativeMerchantRule[]; payServices?: Array<{ name: string; patterns: string[] }> };
export type SmsDiagnosticEvent = {
  id: string;
  eventId: string;
  recordedAt: number;
  stage: string;
  status: 'info' | 'success' | 'ignored' | 'skipped' | 'blocked' | 'error';
  segmentCount?: number;
  bodyLength?: number;
  markerFound?: boolean;
  cardConfigured?: boolean;
  cardMatched?: boolean;
  queueSize?: number;
  scannedCount?: number;
  matchedCount?: number;
  recoveredCount?: number;
  errorType?: string;
  sourceApp?: string;
};
type SmsBridgePlugin = {
  addListener(eventName: 'approvalReceived', listener: () => void): Promise<{ remove: () => Promise<void> }>;
  configure(options: { cardLast4: string }): Promise<void>;
  clearConfiguration(): Promise<void>;
  /** `settingsReset`: the encrypted settings could not be read and were made again, so the card digits are gone (error catalog E05). */
  getConfiguration(): Promise<{ cardLast4: string; topUpAccountLast4?: string; settingsReset?: boolean }>;
  /** Four digits register the pay top-up account; an empty string removes it. */
  configureTopUpAccount(options: { accountLast4: string }): Promise<void>;
  syncBudgetState(state: NativeBudgetState): Promise<void>;
  injectTestApproval(approval: NativeApproval): Promise<void>;
  injectTestNotificationApproval(approval: NativeApproval): Promise<void>;
  scheduleTestApproval(options: { approval: NativeApproval; delayMs: number }): Promise<void>;
  getNotificationAccessStatus(): Promise<{ granted: boolean }>;
  openNotificationAccessSettings(): Promise<void>;
  /** `connected`: Android hands notices to the app now; access can show as allowed while it does not (error catalog E20). */
  getNotificationListenerStatus(): Promise<{ granted: boolean; connected: boolean }>;
  reconnectNotificationListener(): Promise<void>;
  /** Opens this app's own notification-access switch where Android has that screen (`singleSwitch`), otherwise the list. */
  openNotificationListenerSettings(): Promise<{ singleSwitch: boolean }>;
  consumePendingApprovals(): Promise<{ items: NativeApproval[] }>;
  acknowledgePendingApprovals(options: { ids: string[] }): Promise<void>;
  consumePendingApprovalReviews(): Promise<{ items: NativeApprovalReview[] }>;
  acknowledgePendingApprovalReviews(options: { ids: string[] }): Promise<void>;
  consumePendingCancellations(): Promise<{ items: NativeCancellation[] }>;
  acknowledgePendingCancellations(options: { ids: string[] }): Promise<void>;
  consumePendingWithdrawals(): Promise<{ items: AccountWithdrawal[] }>;
  acknowledgePendingWithdrawals(options: { ids: string[] }): Promise<void>;
  /** Removes payment notices; call only while the app is in front. */
  clearPaymentNotifications(): Promise<void>;
  getSmsDiagnostics(): Promise<{ items: SmsDiagnosticEvent[] }>;
  clearSmsDiagnostics(): Promise<void>;
};
export const SmsBridge = registerPlugin<SmsBridgePlugin>('SmsBridge');
