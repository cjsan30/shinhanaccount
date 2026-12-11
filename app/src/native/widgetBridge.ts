import { registerPlugin } from '@capacitor/core';

export type WidgetSnapshot = {
  ready: boolean;
  hideAmounts: boolean;
  totalLimit: number;
  totalSpent: number;
  residentLimit: number;
  residentSpent: number;
  studyLimit: number;
  studySpent: number;
  undecidedCount: number;
  detailRows: Array<{ label: string; limit: number; spent: number }>;
  /** When this snapshot's period ends (epoch ms): the widget stops showing its amounts then, even if the app is not opened. */
  periodEndsAt: number;
};

type WidgetBridgePlugin = { sync(snapshot: WidgetSnapshot): Promise<void> };
export const WidgetBridge = registerPlugin<WidgetBridgePlugin>('WidgetBridge');
