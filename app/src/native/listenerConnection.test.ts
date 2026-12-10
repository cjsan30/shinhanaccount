import { describe, expect, it, vi } from 'vitest';
import { ensureListenerConnected } from './listenerConnection';

const bridge = (...statuses: Array<{ granted: boolean; connected: boolean }>) => {
  const getNotificationListenerStatus = vi.fn();
  for (const status of statuses) getNotificationListenerStatus.mockResolvedValueOnce(status);
  return { getNotificationListenerStatus, reconnectNotificationListener: vi.fn().mockResolvedValue(undefined) };
};
const noWait = vi.fn().mockResolvedValue(undefined);

describe('ensureListenerConnected', () => {
  it('leaves a working connection alone', async () => {
    const native = bridge({ granted: true, connected: true });
    expect(await ensureListenerConnected(native, noWait)).toBe('connected');
    expect(native.reconnectNotificationListener).not.toHaveBeenCalled();
  });

  it('asks Android to connect again and stays quiet when that works (error catalog E20)', async () => {
    const native = bridge({ granted: true, connected: false }, { granted: true, connected: true });
    expect(await ensureListenerConnected(native, noWait, 3000)).toBe('connected');
    expect(native.reconnectNotificationListener).toHaveBeenCalledOnce();
    expect(noWait).toHaveBeenCalledWith(3000);
  });

  it('reports a connection still down after asking, so the home screen can say so', async () => {
    const native = bridge({ granted: true, connected: false }, { granted: true, connected: false });
    expect(await ensureListenerConnected(native, noWait)).toBe('disconnected');
  });

  it('treats access turned off by the person as off, not as a broken connection', async () => {
    const native = bridge({ granted: false, connected: false });
    expect(await ensureListenerConnected(native, noWait)).toBe('off');
    expect(native.reconnectNotificationListener).not.toHaveBeenCalled();
  });
});
