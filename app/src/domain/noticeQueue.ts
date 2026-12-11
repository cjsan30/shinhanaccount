export type Notice = { id: number; text: string };

/** How long one notice stays before the next one shows. */
export const NOTICE_MS = 3200;

/**
 * Decision 2026-12-11 (error catalog E27): notices show one after another, each for its
 * full time. Before, a second notice replaced the first at once and the first one's timer
 * also cleared the second early. The same text right behind itself is kept once.
 */
export function enqueueNotice(queue: Notice[], text: string, id: number): Notice[] {
  if (queue.at(-1)?.text === text) return queue;
  return [...queue, { id, text }];
}

/** Removes the shown notice once its time is up; a stale timer changes nothing. */
export function dismissNotice(queue: Notice[], id: number): Notice[] {
  return queue[0]?.id === id ? queue.slice(1) : queue;
}
