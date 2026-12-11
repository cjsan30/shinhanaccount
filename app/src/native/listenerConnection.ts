export type ListenerConnection = 'off' | 'connected' | 'disconnected';

type ListenerBridge = {
  getNotificationListenerStatus(): Promise<{ granted: boolean; connected: boolean }>;
  reconnectNotificationListener(): Promise<void>;
};

/**
 * Checks that Android hands payment notices to the app, not only shows access as allowed (error catalog E20).
 * A dropped connection is first asked to connect again; only if it is still down after `settleMs` is the
 * person told. Access turned off by the person is `off`: the payment-notice settings cover that case.
 */
export async function ensureListenerConnected(bridge: ListenerBridge, wait: (ms: number) => Promise<void>, settleMs = 3000): Promise<ListenerConnection> {
  const first = await bridge.getNotificationListenerStatus();
  if (!first.granted) return 'off';
  if (first.connected) return 'connected';
  await bridge.reconnectNotificationListener();
  await wait(settleMs);
  const second = await bridge.getNotificationListenerStatus();
  if (!second.granted) return 'off';
  return second.connected ? 'connected' : 'disconnected';
}
